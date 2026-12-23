import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import puppeteer from "puppeteer-core";

const here = new URL("./", import.meta.url);
const htmlPath = fileURLToPath(new URL("DNA_PROFILE_PROTOTYPE_V2.html", here));
const outputPath = fileURLToPath(new URL("screenshots-v2/commander-genesis-v2-walkthrough.mp4", here));
const frameDir = await mkdtemp(join(tmpdir(), "frontier-genesis-v2-frames-"));
const profileDir = await mkdtemp(join(tmpdir(), "frontier-genesis-v2-edge-"));
const edgePath = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ffmpegPath = "C:/Users/domin/AppData/Local/Microsoft/WinGet/Links/ffmpeg.exe";
const browser = await puppeteer.launch({
  executablePath: edgePath,
  userDataDir: profileDir,
  headless: true,
  args: ["--no-sandbox"],
});

let frameNumber = 0;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function recordFor(page, durationMs) {
  const stopAt = Date.now() + durationMs;
  while (Date.now() < stopAt) {
    const frame = await page.screenshot({ type: "jpeg", quality: 80 });
    await writeFile(join(frameDir, `frame-${String(frameNumber++).padStart(5, "0")}.jpg`), frame);
    await delay(85);
  }
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await page.goto(new URL(`file:///${htmlPath.replaceAll("\\", "/")}`).href, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#heroPortrait")?.naturalWidth > 0);
  await mkdir(fileURLToPath(new URL("screenshots-v2/", here)), { recursive: true });

  await recordFor(page, 1100);
  for (const archetype of ["phantom", "reaper", "architect", "diplomat", "sentinel"]) {
    await page.click(`[data-archetype="${archetype}"]`);
    await recordFor(page, 850);
  }

  await page.evaluate(() => document.querySelector("#dna").scrollIntoView({ behavior: "smooth", block: "start" }));
  await recordFor(page, 800);
  await page.click('[data-trait="INT"]');
  await recordFor(page, 850);

  await page.evaluate(() => document.querySelector("#evolution").scrollIntoView({ behavior: "smooth", block: "start" }));
  await recordFor(page, 800);
  for (const node of ["specialization", "mastery", "prestige", "legacy"]) {
    await page.click(`[data-node="${node}"]`);
    await recordFor(page, 700);
  }

  await page.evaluate(() => document.querySelector("#voice").scrollIntoView({ behavior: "smooth", block: "start" }));
  await recordFor(page, 800);
  for (const scenario of ["corridor", "signal", "treaty"]) {
    await page.click(`[data-scenario="${scenario}"]`);
    await recordFor(page, 900);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await recordFor(page, 1200);

  assert.ok(frameNumber >= 60, `walkthrough should contain a meaningful sequence; received ${frameNumber} frames`);
  const ffmpeg = spawnSync(ffmpegPath, [
    "-hide_banner", "-loglevel", "error", "-y", "-framerate", "8",
    "-i", join(frameDir, "frame-%05d.jpg"), "-an", "-c:v", "libx264",
    "-preset", "medium", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", outputPath,
  ], { encoding: "utf8", windowsHide: true });
  assert.equal(ffmpeg.status, 0, `ffmpeg exited ${ffmpeg.status}: ${ffmpeg.stderr || ffmpeg.error?.message || "unknown error"}`);
  console.log(JSON.stringify({ outputPath, frames: frameNumber, nominalFps: 8, recordedSeconds: Number((frameNumber / 8).toFixed(1)) }));
} finally {
  await browser.close();
  await rm(frameDir, { recursive: true, force: true });
  await rm(profileDir, { recursive: true, force: true });
}
