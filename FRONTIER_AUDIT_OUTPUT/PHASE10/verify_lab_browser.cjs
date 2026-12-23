const assert = require("node:assert/strict");
const { mkdirSync, writeFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const { chromium } = require("playwright-core");
const outputDir = resolve(__dirname, "evidence");
const labUrl = pathToFileURL(resolve(__dirname, "../PROTOTYPES/FRONTIER_ECONOMY_LAB.html")).href;
mkdirSync(outputDir, { recursive: true });

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PHASE10_BROWSER_EXECUTABLE || chromium.executablePath(),
  });
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(labUrl);
  await page.waitForFunction(() => window.Phase10Model && document.querySelectorAll("#p10CommanderRows tr").length === 5);
  assert.match(await page.title(), /FRONTIER Economy Lab/);

  await page.locator("#p10Biome").selectOption("mountain");
  await page.locator("#p10Richness").fill("75");
  await page.locator("#p10Stored").fill("25");
  await page.getByRole("button", { name: "COMPARE EXTRACTION" }).click();
  assert.equal(await page.locator("#p10MiningRows tr").count(), 2);
  assert.match(await page.locator("#p10MiningStatus").innerText(), /Deterministic result/);

  await page.locator("#p10Building").selectOption("research_facility");
  await page.locator("#p10Level").selectOption("2");
  await page.getByRole("button", { name: "UPDATE COST AND TIMELINE" }).click();
  assert.match(await page.locator("#p10BuildCost").innerText(), /research: 15/);

  await page.locator("#p10PlotPrice").fill("150");
  await page.locator("#p10TradeVolume").fill("300");
  await page.locator("#p10Royalty").fill("7");
  await page.getByRole("button", { name: "COMPARE SUBPLOT FLOWS" }).click();
  assert.match(await page.locator("#p10SubplotResult").innerText(), /21\.00 ASCEND/);

  await page.locator("#p10TreasuryPlots").fill("20");
  await page.getByRole("button", { name: "PROJECT EMISSION DEMAND" }).click();
  assert.match(await page.locator("#p10TreasuryResult").innerText(), /90,000 ASCEND/);

  const desktopMetrics = await page.evaluate(() => ({
    width: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    commanderRows: document.querySelectorAll("#p10CommanderRows tr").length,
    visibleTab: [...document.querySelectorAll(".view")].find(view => getComputedStyle(view).display !== "none")?.id,
  }));
  await page.screenshot({ path: resolve(outputDir, "economy-lab-desktop.png"), fullPage: true });

  await page.getByRole("button", { name: "Offline Simulation" }).click();
  assert.equal(await page.locator("#viewSim").evaluate(element => getComputedStyle(element).display !== "none"), true);
  await page.getByRole("button", { name: "Parameters" }).click();
  assert.equal(await page.locator("#viewParams").evaluate(element => getComputedStyle(element).display !== "none"), true);
  await page.getByRole("button", { name: "Treasury Health" }).click();
  assert.equal(await page.locator("#viewHealth").evaluate(element => getComputedStyle(element).display !== "none"), true);
  await page.getByRole("button", { name: "Integrity Lab" }).click();
  assert.equal(await page.locator("#viewIntegrity").evaluate(element => getComputedStyle(element).display !== "none"), true);
  await context.close();

  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobilePage = await mobileContext.newPage();
  mobilePage.on("pageerror", error => errors.push(error.message));
  await mobilePage.goto(labUrl);
  await mobilePage.waitForFunction(() => window.Phase10Model && document.querySelectorAll("#p10CommanderRows tr").length === 5);
  const mobileMetrics = await mobilePage.evaluate(() => ({
    width: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    height: window.innerHeight,
    commanderRows: document.querySelectorAll("#p10CommanderRows tr").length,
    boxes: [".shell", "header", ".unified-nav", ".sidebar", ".main", "#viewIntegrity", ".phase10-card", ".phase10-table-wrap"].map(selector => {
      const element = document.querySelector(selector);
      const rect = element.getBoundingClientRect();
      return { selector, left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), cssGrid: getComputedStyle(element).gridTemplateColumns, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
    }),
    overflowElements: [...document.querySelectorAll("body *")].map(element => {
      const rect = element.getBoundingClientRect();
      return { tag: element.tagName, id: element.id, className: typeof element.className === "string" ? element.className : "", left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) };
    }).filter(item => item.right > window.innerWidth + 1).sort((a, b) => b.right - a.right).slice(0, 20),
  }));
  await mobilePage.screenshot({ path: resolve(outputDir, "economy-lab-mobile-390x844.png"), fullPage: true });
  console.log(JSON.stringify({desktopMetrics, mobileMetrics}));
  assert.equal(errors.length, 0, `browser page errors: ${errors.join(" | ")}`);
  assert.equal(desktopMetrics.commanderRows, 5);
  assert.equal(mobileMetrics.commanderRows, 5);
  assert.ok(mobileMetrics.documentWidth <= mobileMetrics.width, `mobile overflow: ${mobileMetrics.documentWidth}px > ${mobileMetrics.width}px`);

  await mobileContext.close();
  await browser.close();
  const result = { result: "pass", labUrl, desktopMetrics, mobileMetrics, pageErrors: errors, screenshots: ["economy-lab-desktop.png", "economy-lab-mobile-390x844.png"], video: "not captured; local ffmpeg binary unavailable" };
  writeFileSync(resolve(outputDir, "browser-verification.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(result));
})().catch(error => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
