import assert from "node:assert/strict";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("./", import.meta.url));
const sourceDir = join(root, "assets");
const outputDir = join(sourceDir, "responsive");
const manifestPath = join(outputDir, "portrait-manifest.json");
const ffmpegPath = "C:/Users/domin/AppData/Local/Microsoft/WinGet/Links/ffmpeg.exe";
const sourceNames = [
  "commander-architect.png",
  "commander-diplomat.png",
  "commander-phantom.png",
  "commander-reaper.png",
  "commander-sentinel.png",
];
const widths = [384, 768, 1080];

await mkdir(outputDir, { recursive: true });
const available = await readdir(sourceDir);
assert.deepEqual(sourceNames.filter((name) => !available.includes(name)), [], "all five preserved source portraits exist");

const images = [];
for (const sourceName of sourceNames) {
  const sourcePath = join(sourceDir, sourceName);
  const sourceBuffer = await readFile(sourcePath);
  assert.equal(sourceBuffer.subarray(1, 4).toString("ascii"), "PNG", `${sourceName} is a PNG source`);
  const sourceWidth = sourceBuffer.readUInt32BE(16);
  const sourceHeight = sourceBuffer.readUInt32BE(20);
  const sourceBytes = sourceBuffer.length;
  const slug = sourceName.replace(/^commander-/, "").replace(/\.png$/, "");
  const variants = [];

  for (const width of widths) {
    assert.ok(width <= sourceWidth, `${slug} ${width}px variant must not upscale`);
    const variantName = `commander-${slug}-${width}.webp`;
    const variantPath = join(outputDir, variantName);
    const encoded = spawnSync(ffmpegPath, [
      "-hide_banner", "-loglevel", "error", "-y", "-i", sourcePath,
      "-frames:v", "1", "-vf", `scale=${width}:-2:flags=lanczos`,
      "-c:v", "libwebp", "-preset", "picture", "-quality", "82", "-compression_level", "6",
      variantPath,
    ], { encoding: "utf8", windowsHide: true });
    assert.equal(encoded.status, 0, `${variantName} encoder status: ${encoded.stderr || encoded.error?.message || encoded.status}`);

    const output = await readFile(variantPath);
    assert.equal(output.subarray(0, 4).toString("ascii"), "RIFF", `${variantName} RIFF header`);
    assert.equal(output.subarray(8, 12).toString("ascii"), "WEBP", `${variantName} WebP signature`);
    const outputBytes = (await stat(variantPath)).size;
    const expectedHeight = Math.floor((sourceHeight * width) / sourceWidth / 2) * 2;
    variants.push({
      path: `responsive/${variantName}`,
      width,
      height: expectedHeight,
      bytes: outputBytes,
      reductionPercent: Number(((1 - outputBytes / sourceBytes) * 100).toFixed(1)),
    });
  }

  images.push({ source: sourceName, sourceWidth, sourceHeight, sourceBytes, variants });
}

const manifest = {
  format: "WebP",
  quality: 82,
  sourcePreserved: true,
  responsiveWidths: widths,
  intendedUse: {
    cards: "384w source candidate; use sizes for card width and device pixel ratio",
    profile: "768w or 1080w source candidate; use sizes for hero width and device pixel ratio",
  },
  images,
};
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
const originalTotal = images.reduce((sum, image) => sum + image.sourceBytes, 0);
const allVariantsTotal = images.reduce((sum, image) => sum + image.variants.reduce((part, item) => part + item.bytes, 0), 0);
console.log(JSON.stringify({ manifest: manifestPath, portraits: images.length, variantsPerPortrait: widths.length, originalBytes: originalTotal, variantsBytes: allVariantsTotal, allVariantsVsOriginalPercent: Number(((1 - allVariantsTotal / originalTotal) * 100).toFixed(1)), images }));
