/** A local rehearsal of moving the real files: plan, copy, verify, and the AWS command line reading and writing the same storage. Nothing leaves this computer. */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { buildManifest, copyAssets, plan, summarize, verifyAssets } from "../server/objectStore/manifest";
import { sha256Hex } from "../server/objectStore/sigv4";
import { S3Store } from "../server/objectStore/store";
import { startTestS3 } from "../server/objectStore/testS3";

const run = promisify(execFile);
async function main() {
  const who = { keyId: "local-key", secret: "local-only-secret" }, s3 = await startTestS3(who), dir = await mkdtemp(path.join(os.tmpdir(), "frontier-witness-"));
  const env = { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, HOME: dir, USERPROFILE: dir, AWS_ACCESS_KEY_ID: who.keyId, AWS_SECRET_ACCESS_KEY: who.secret, AWS_DEFAULT_REGION: "auto", AWS_EC2_METADATA_DISABLED: "true" } as unknown as NodeJS.ProcessEnv;
  const aws = (...a: string[]) => run("aws", ["--endpoint-url", s3.url, ...a], { env, timeout: 60_000 });
  try {
    const store = new S3Store({ endpoint: s3.url, region: "auto", bucket: "game-public", credentials: who }), shut = new S3Store({ endpoint: s3.url, region: "auto", bucket: "game-private", credentials: who });
    const out: Record<string, unknown> = {}, timed = async <T>(name: string, f: () => Promise<T>) => { const t = Date.now(), r = await f(); out[name] = { ms: Date.now() - t, result: r }; return r; };
    const m = await buildManifest("client/public"), sum = summarize(m);
    out.catalog = { version: m.version, files: sum.files, bytes: sum.bytes, stored: new Set(m.files.map((f) => f.key)).size, wasted: sum.duplicates.reduce((n, d) => n + d.wasted, 0) };
    await timed("dryRun", async () => (await plan(m, store)).filter((s) => s.state === "to copy").length);
    out.writtenByDryRun = s3.objects.size;
    await timed("copy", () => copyAssets("client/public", m, store));
    await timed("copyAgain", () => copyAssets("client/public", m, store));
    await timed("verify", async () => (await verifyAssets(m, store)).length);
    const one = m.files.find((f) => f.size > 1e6)!, got = path.join(dir, "got"), mine = path.join(dir, "mine");
    await aws("s3api", "get-object", "--bucket", "game-public", "--key", one.key, got);
    out.awsReadsOurs = sha256Hex(await readFile(got)) === one.sha256;
    await writeFile(mine, "written by the AWS command line");
    await aws("s3api", "put-object", "--bucket", "game-private", "--key", "replays/x.json", "--body", mine);
    out.weReadAws = (await shut.get("replays/x.json"))?.toString() === "written by the AWS command line";
    const link = (await aws("s3", "presign", "s3://game-private/replays/x.json", "--expires-in", "60")).stdout.trim();
    out.awsLinkOpens = (await fetch(link)).status; out.ourLinkOpens = (await fetch(shut.link("replays/x.json", 60))).status; out.withoutLink = (await fetch(link.split("?")[0])).status;
    out.awsWrongSecret = await run("aws", ["--endpoint-url", s3.url, "s3api", "get-object", "--bucket", "game-private", "--key", "replays/x.json", got], { env: { ...env, AWS_SECRET_ACCESS_KEY: "wrong" }, timeout: 60_000 }).then(() => "opened", () => "refused");
    console.log(JSON.stringify(out, null, 1));
  } finally { await s3.close(); await rm(dir, { recursive: true, force: true }); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message.slice(0, 600) : "failed"); process.exitCode = 1; });
