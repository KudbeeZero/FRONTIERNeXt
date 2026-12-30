// Renders the Armory pictures: one per weapon, 800x600 WebP. Offline: three.js in the installed Chrome.
// node script/weapon-art/render.mjs [weapon ids…]
import { build } from "esbuild";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), out = path.join(here, "../../client/public/images/weapons/catalog");
const require = createRequire(import.meta.url);
// Not a dependency of the game: point PLAYWRIGHT_CORE at any installed copy.
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const js = (await build({ entryPoints: [path.join(here, "page.js")], bundle: true, format: "iife", write: false, minify: true })).outputFiles[0].text;
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"] });
let page; const open = async () => { await page?.close(); page = await browser.newPage(); page.on("pageerror", (e) => console.error("page:", e.message)); page.on("console", (m) => m.type() === "error" && console.error(m.text()));
await page.setContent("<body style='margin:0;background:#000'></body>"); await page.addScriptTag({ content: js }); await page.waitForFunction("window.ready"); }; await open();
if (!existsSync(out)) mkdirSync(out, { recursive: true });
const all = await page.evaluate("IDS"), wanted = process.argv.slice(2); let bytes = 0;
let n = 0;
// A new page now and then gives the graphics memory back.
for (const id of wanted.length ? wanted : all) { if (n && n % 6 === 0) await open(); n++; const url = await page.evaluate((i) => window.shootWeapon(i), id); const b = Buffer.from(url.split(",")[1], "base64"); bytes += b.length; writeFileSync(path.join(out, `${id}.webp`), b); console.log(id, Math.round(b.length / 1024) + " KB"); }
console.log("total", Math.round(bytes / 1024), "KB"); await browser.close();
