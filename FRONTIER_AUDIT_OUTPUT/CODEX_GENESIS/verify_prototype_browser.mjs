import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const htmlPath = fileURLToPath(new URL("./DNA_PROFILE_PROTOTYPE.html", import.meta.url));
const shotsPath = fileURLToPath(new URL("./screenshots/", import.meta.url));
const chromePath = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const userDataDir = join(tmpdir(), `frontier-genesis-browser-${process.pid}-${Date.now()}`);
const browser = await puppeteer.launch({ executablePath: chromePath, userDataDir, headless: true, args: ["--no-sandbox"] });

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  const networkRequests = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("file:")) networkRequests.push(request.url());
  });
  await page.goto(new URL(`file:///${htmlPath.replaceAll("\\", "/")}`).href, { waitUntil: "load" });
  const desktopDimensions = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    profilePanelRight: Math.round(document.querySelector(".layout > .panel").getBoundingClientRect().right),
    profileTotalRight: Math.round(document.querySelector(".total").getBoundingClientRect().right),
  }));
  assert.equal(desktopDimensions.innerWidth, 1440);
  assert.equal(desktopDimensions.scrollWidth, 1440, "desktop page should not overflow horizontally");
  assert.ok(desktopDimensions.profileTotalRight <= desktopDimensions.profilePanelRight, "desktop total budget must stay inside its panel");

  const aliasOptions = await page.$$eval('#archetype option[value="guardian"]', (items) => items.length);
  assert.equal(aliasOptions, 1, "Guardian must be selectable as a distinct legacy alias");
  await mkdir(shotsPath, { recursive: true });

  const expected = {
    sentinel: [50,62,42,58,46,50,54,42,58,38],
    phantom: [60,45,55,40,60,45,45,40,65,45],
    reaper: [45,50,65,40,55,45,45,40,60,55],
    architect: [60,45,35,55,50,65,65,45,45,35],
    diplomat: [58,60,40,60,50,42,45,65,40,40],
  };
  const profileScreens = [];
  for (const [archetype, vector] of Object.entries(expected)) {
    await page.select("#archetype", archetype);
    const view = await page.evaluate(() => ({
      selected: document.querySelector("#archetype").value,
      total: Number(document.querySelector("#total").textContent),
      values: [...document.querySelectorAll("#bars .bar-row output")].map((item) => Number(item.textContent)),
      bias: document.querySelector("#balance").textContent,
    }));
    assert.equal(view.selected, archetype);
    assert.equal(view.total, 500, `${archetype} budget`);
    assert.deepEqual(view.values, vector, `${archetype} profile`);
    assert.equal(view.bias, "Net bias 0", `${archetype} net bias`);
    profileScreens.push(archetype);
    await page.screenshot({ path: `${shotsPath}genesis-desktop-${archetype}.png`, captureBeyondViewport: false });
  }

  await page.select("#archetype", "guardian");
  const guardianProfile = await page.evaluate(() => ({
    selected: document.querySelector("#archetype").value,
    total: Number(document.querySelector("#total").textContent),
    values: [...document.querySelectorAll("#bars .bar-row output")].map((item) => Number(item.textContent)),
    note: document.querySelector("#profileNote").textContent,
  }));
  assert.equal(guardianProfile.selected, "guardian");
  assert.equal(guardianProfile.total, 500);
  assert.deepEqual(guardianProfile.values, expected.sentinel, "Guardian alias resolves to Sentinel DNA");
  assert.match(guardianProfile.note, /legacy display alias/i);
  await page.screenshot({ path: `${shotsPath}genesis-desktop-guardian-alias.png`, captureBeyondViewport: false });

  for (const [score, expectedBp] of [[10, -800], [50, 0], [90, 800]]) {
    await page.$eval("#score", (el, value) => {
      el.value = String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, score);
    const actual = await page.$eval("#modifierValue", (el) => el.textContent);
    assert.match(actual, new RegExp(`${expectedBp > 0 ? "\\+" : ""}${(expectedBp / 100).toFixed(2)}%`), `curve at ${score}`);
  }
  for (const month of [0, 3, 5]) {
    await page.$eval("#months", (el, value) => {
      el.value = String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, month);
    assert.equal(await page.$eval("#monthValue", (el) => el.value), `${month} / 5`);
  }
  await page.$eval("#score", (el) => {
    el.value = "70";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.$eval("#months", (el) => {
    el.value = "3";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const milestoneText = await page.$$eval("#steps .step", (items) => items.map((item) => ({
    label: item.querySelector("b").textContent,
    values: item.querySelector("b").nextSibling.textContent.trim(),
  })));
  assert.deepEqual(milestoneText, [
    { label: "Step 1", values: "AGG 34 · ENG 66" },
    { label: "Step 3", values: "AGG 32 · ENG 68" },
    { label: "Step 5", values: "AGG 30 · ENG 70" },
  ], "milestone cards must show their own progression values");

  const viewports = [
    { name: "tablet", width: 768, height: 1024, profile: "phantom" },
    { name: "mobile", width: 390, height: 844, profile: "diplomat" },
  ];
  const responsive = [];
  for (const viewport of viewports) {
    await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
    await page.select("#archetype", viewport.profile);
    const dimensions = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.getBoundingClientRect().width,
      panelCount: document.querySelectorAll(".panel").length,
      profilePanelRight: Math.round(document.querySelector(".layout > .panel").getBoundingClientRect().right),
      profileTotalRight: Math.round(document.querySelector(".total").getBoundingClientRect().right),
      overflowing: [...document.querySelectorAll("body *")].map((el) => {
        const rect = el.getBoundingClientRect();
        return { tag: el.tagName, id: el.id, className: typeof el.className === "string" ? el.className : "", right: Math.round(rect.right), width: Math.round(rect.width) };
      }).filter((item) => item.right > window.innerWidth + 1).slice(0, 12),
    }));
    assert.equal(dimensions.innerWidth, viewport.width);
    assert.ok(dimensions.scrollWidth <= viewport.width, `${viewport.name} horizontal overflow: ${dimensions.scrollWidth}px ${JSON.stringify(dimensions.overflowing)}`);
    assert.ok(dimensions.profileTotalRight <= dimensions.profilePanelRight, `${viewport.name} total budget overlaps the profile panel boundary: ${JSON.stringify(dimensions)}`);
    assert.equal(dimensions.panelCount, 4);
    await page.screenshot({ path: `${shotsPath}genesis-${viewport.name}-${viewport.width}x${viewport.height}.png`, captureBeyondViewport: false });
    await page.screenshot({ path: `${shotsPath}genesis-${viewport.name}-${viewport.width}x${viewport.height}-full.png`, fullPage: true });
    responsive.push({ ...viewport, dimensions });
  }
  assert.deepEqual(networkRequests, [], "prototype must not make network requests");
  console.log(JSON.stringify({ profiles: profileScreens, guardianAlias: "sentinel", controls: "10/50/90 curve; 0/3/5 progression", responsive, screenshots: `${shotsPath}*.png`, networkRequests: networkRequests.length }));
} finally {
  await browser.close();
}
