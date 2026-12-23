import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = new URL("./", import.meta.url);
const htmlPath = fileURLToPath(new URL("DNA_PROFILE_PROTOTYPE_V2.html", root));
const shotsPath = fileURLToPath(new URL("screenshots-v2/", root));
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  userDataDir: join(tmpdir(), `frontier-genesis-v2-${process.pid}-${Date.now()}`),
  headless: true,
  args: ["--no-sandbox"],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  const pageErrors = [];
  const externalRequests = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => {
    if (!request.url().startsWith("file:")) externalRequests.push(request.url());
  });
  await page.goto(new URL(`file:///${htmlPath.replaceAll("\\", "/")}`).href, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#heroPortrait")?.complete && document.querySelector("#heroPortrait")?.naturalWidth > 0);
  await mkdir(shotsPath, { recursive: true });

  const expected = {
    sentinel: { name: "Mara Vance", call: "Aegis", role: "Sentinel · Defensive specialist", dna: [50,62,42,58,46,50,54,42,58,38] },
    phantom: { name: "Eli Ren", call: "Sable", role: "Phantom · Intelligence & infiltration", dna: [60,45,55,40,60,45,45,40,65,45] },
    reaper: { name: "Nia Osei", call: "Redline", role: "Reaper · Offensive warfare", dna: [45,50,65,40,55,45,45,40,60,55] },
    architect: { name: "Anika Rao", call: "Groundline", role: "Architect · Construction & terraforming", dna: [60,45,35,55,50,65,65,45,45,35] },
    diplomat: { name: "David Okoro", call: "Meridian", role: "Diplomat · Trade & faction influence", dna: [58,60,40,60,50,42,45,65,40,40] },
  };
  assert.equal(await page.$eval(".archetype-card", (el) => el.parentElement.children.length), 5, "five distinctive selection cards");
  await page.evaluate(() => document.querySelector("#archetypeCards").scrollIntoView());
  await page.waitForFunction(() => [...document.querySelectorAll(".card-portrait")].every((image) => image.complete && image.naturalWidth > 0));
  const imageWidths = await page.$$eval(".card-portrait", (images) => images.map((image) => image.naturalWidth));
  const cardImageSources = await page.$$eval(".card-portrait", (images) => images.map((image) => ({ current: image.currentSrc, set: image.srcset })));
  assert.equal(imageWidths.length, 5);
  assert.ok(imageWidths.every((width) => width > 0), "all five local portraits must load");
  assert.ok(cardImageSources.every(({ current, set }) => current.includes("/assets/responsive/commander-") && current.endsWith(".webp")), "cards use optimized local WebP sources");
  assert.ok(cardImageSources.every(({ set }) => /384w/.test(set) && /768w/.test(set) && /1080w/.test(set)), "cards advertise all responsive widths");

  const corridorQuotes = [];
  for (const [id, profile] of Object.entries(expected)) {
    await page.click(`[data-archetype="${id}"]`);
    await page.waitForFunction(() => document.querySelector("#heroPortrait")?.complete && document.querySelector("#heroPortrait")?.naturalWidth > 0);
    const actual = await page.evaluate(() => ({
      name: document.querySelector("#commanderName").textContent,
      call: document.querySelector("#callsign").textContent,
      role: document.querySelector("#archetypePill").textContent,
      total: Number(document.querySelector("#budgetTotal").textContent),
      values: [...document.querySelectorAll(".trait-value")].map((node) => Number(node.textContent)),
      pressed: [...document.querySelectorAll(".archetype-card")].filter((node) => node.getAttribute("aria-pressed") === "true").map((node) => node.dataset.archetype),
      portraitLoaded: document.querySelector("#heroPortrait").complete && document.querySelector("#heroPortrait").naturalWidth > 0,
      portraitSource: document.querySelector("#heroPortrait").currentSrc,
      comparisonRows: document.querySelectorAll(".compare-row").length,
      selfDistance: [...document.querySelectorAll(".compare-row")].some((row) => row.querySelector(".compare-distance").textContent.trim() === "0 Δ"),
    }));
    assert.equal(actual.name, profile.name, `${id} name`);
    assert.equal(actual.call, profile.call, `${id} callsign`);
    assert.equal(actual.role, profile.role, `${id} role`);
    assert.equal(actual.total, 500, `${id} budget`);
    assert.deepEqual(actual.values, profile.dna, `${id} exact v1 profile`);
    assert.deepEqual(actual.pressed, [id], `${id} selected-card state`);
    assert.equal(actual.portraitLoaded, true, `${id} portrait loaded`);
    assert.match(actual.portraitSource, new RegExp(`/assets/responsive/commander-${id}-(384|768|1080)\\.webp$`), `${id} uses its optimized responsive portrait`);
    assert.equal(actual.comparisonRows, 5, `${id} comparison rows`);
    assert.equal(actual.selfDistance, true, `${id} comparison includes a zero-distance self row`);

    await page.click('[data-scenario="corridor"]');
    corridorQuotes.push(await page.$eval("#voiceQuote", (el) => el.textContent));
    await page.click('[data-trait="INT"]');
    assert.match(await page.$eval("#traitInsight", (el) => el.textContent), /Intelligence/, `${id} trait explanation`);
    assert.equal(await page.$$eval("#budgetStack .budget-segment", (items) => items.length), 10);
  }
  assert.equal(new Set(corridorQuotes).size, 5, "same situation should preview five distinct Commander replies");

  for (const scenario of ["corridor", "signal", "treaty"]) {
    await page.click(`[data-scenario="${scenario}"]`);
    assert.ok((await page.$eval("#voiceQuote", (el) => el.textContent)).length > 24, `${scenario} dialogue`);
  }
  for (const node of ["specialization", "mastery", "prestige", "legacy"]) {
    await page.click(`[data-node="${node}"]`);
    assert.ok((await page.$eval("#treeDetail", (el) => el.textContent)).length > 60, `${node} tree detail`);
    assert.equal(await page.$eval(`[data-node="${node}"]`, (el) => el.getAttribute("aria-pressed")), "true");
  }
  await page.click(".tree-root button");
  assert.match(await page.$eval("#treeDetail", (el) => el.textContent), /Current development/);
  assert.equal(await page.$eval("details.dev-details", (el) => el.open), false, "developer details start collapsed");
  await page.click("details.dev-details summary");
  assert.equal(await page.$eval("details.dev-details", (el) => el.open), true, "developer details can be expanded");
  await page.click("details.dev-details summary");

  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  const reducedMotionAnimation = await page.$eval(".radar-sweep", (el) => getComputedStyle(el).animationName);
  assert.equal(reducedMotionAnimation, "none", "reduced-motion preference stops radar animation");
  await page.emulateMediaFeatures([]);

  const viewports = [
    { name: "desktop", width: 1440, height: 1000, archetype: "architect" },
    { name: "tablet", width: 768, height: 1024, archetype: "phantom" },
    { name: "mobile", width: 390, height: 844, archetype: "diplomat" },
    { name: "mobile-compact", width: 360, height: 800, archetype: "reaper" },
  ];
  const responsive = [];
  for (const viewport of viewports) {
    await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll(".archetype-card").length === 5 && document.querySelector("#heroPortrait")?.naturalWidth > 0);
    await page.click(`[data-archetype="${viewport.archetype}"]`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.scrollY === 0);
    const bounds = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      heroImage: Math.round(document.querySelector("#heroPortrait").getBoundingClientRect().width),
      heroSource: document.querySelector("#heroPortrait").currentSrc,
      cards: document.querySelectorAll(".archetype-card").length,
      commanderName: document.querySelector("#commanderName").textContent,
    }));
    assert.equal(bounds.viewport, viewport.width);
    assert.ok(bounds.document <= viewport.width, `${viewport.name} has horizontal overflow: ${bounds.document}px`);
    assert.ok(bounds.heroImage > 0, `${viewport.name} portrait is visible`);
    assert.match(bounds.heroSource, /\/assets\/responsive\/commander-[a-z]+-(384|768|1080)\.webp$/, `${viewport.name} uses a responsive WebP portrait`);
    const expectedWidth = viewport.width <= 390 ? 384 : 768;
    assert.match(bounds.heroSource, new RegExp(`commander-${viewport.archetype}-${expectedWidth}\\.webp$`), `${viewport.name} cold-loads the ${expectedWidth}px portrait variant`);
    assert.equal(bounds.cards, 5);
    const path = `${shotsPath}genesis-v2-${viewport.name}-${viewport.width}x${viewport.height}.png`;
    await page.screenshot({ path, captureBeyondViewport: false });
    const fullPath = `${shotsPath}genesis-v2-${viewport.name}-${viewport.width}x${viewport.height}-full.png`;
    await page.screenshot({ path: fullPath, fullPage: true });
    responsive.push({ ...viewport, bounds, screenshot: path, fullPage: fullPath });
  }
  assert.deepEqual(pageErrors, [], "browser console/runtime errors");
  assert.deepEqual(externalRequests, [], "V2 prototype must remain offline");
  console.log(JSON.stringify({ profiles: Object.keys(expected), portraitsLoaded: imageWidths.length, dialogueVariants: new Set(corridorQuotes).size, controls: "5 cards, 10 trait explanations, 3 scenarios, 5 evolution nodes, developer details", reducedMotion: reducedMotionAnimation, responsive, externalRequests: externalRequests.length, pageErrors }));
} finally {
  await browser.close();
}
