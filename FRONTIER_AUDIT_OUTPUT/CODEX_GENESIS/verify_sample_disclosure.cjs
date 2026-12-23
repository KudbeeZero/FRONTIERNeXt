const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const root = __dirname;
const html = path.join(root, "DNA_PROFILE_PROTOTYPE_V2.html");
const evidenceDir = path.join(root, "screenshots-v2");
const expectedDisclosure = /fictional sample profile\s*·\s*not player data/i;
const expectedSimulation = /simulation only\s*·\s*modifiers dormant/i;
const profiles = ["sentinel", "phantom", "reaper", "architect", "diplomat"];
const viewports = [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 390, height: 844 },
  { name: "compact-mobile", width: 360, height: 800 },
];

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.PHASE10_BROWSER_EXECUTABLE || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
    args: ["--no-sandbox"],
  });
  const results = [];
  const pageErrors = [];
  const externalRequests = [];

  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("request", (request) => {
      if (!request.url().startsWith("file:")) externalRequests.push(request.url());
    });
    await fs.mkdir(evidenceDir, { recursive: true });

    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(pathToFileURL(html).href, { waitUntil: "load" });
      await page.waitForFunction(() => {
        const portrait = document.querySelector("#heroPortrait");
        return portrait?.complete && portrait.naturalWidth > 0;
      });

      const labels = await page.evaluate(() => ({
        sample: document.querySelector(".sample-disclosure")?.textContent.trim() || "",
        simulation: document.querySelector(".sim-banner")?.textContent.trim() || "",
      }));
      assert.match(labels.sample, expectedDisclosure, `${viewport.name} fictional-data disclosure`);
      assert.match(labels.simulation, expectedSimulation, `${viewport.name} dormant-modifier disclosure`);

      for (const archetype of profiles) {
        await page.click(`[data-archetype="${archetype}"]`);
        const state = await page.evaluate(() => ({
          total: Number(document.querySelector("#budgetTotal").textContent),
          traits: [...document.querySelectorAll(".trait-value")].map((node) => Number(node.textContent)),
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        }));
        assert.equal(state.total, 500, `${archetype} budget`);
        assert.equal(state.traits.length, 10, `${archetype} trait count`);
        assert.ok(state.traits.every((value) => value >= 10 && value <= 90), `${archetype} trait bounds`);
        assert.equal(state.overflow, false, `${archetype} ${viewport.name} horizontal overflow`);
      }

      await page.click('[data-archetype="sentinel"]');
      await page.evaluate(() => window.scrollTo(0, 0));
      const disclosureVisible = await page.$eval(".sample-disclosure", (node) => {
        const rect = node.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= window.innerHeight;
      });
      assert.equal(disclosureVisible, true, `${viewport.name} screenshot includes the sample disclosure`);
      const screenshot = path.join(evidenceDir, `genesis-v2-disclosure-${viewport.name}-${viewport.width}x${viewport.height}.png`);
      await page.screenshot({ path: screenshot, fullPage: false });
      results.push({ ...viewport, screenshot, disclosure: labels.sample, simulation: labels.simulation });
    }

    assert.deepEqual(pageErrors, [], "browser page errors");
    assert.deepEqual(externalRequests, [], "external requests");
    const report = { result: "pass", profiles: profiles.length, viewports: results, pageErrors, externalRequests };
    await fs.writeFile(path.join(evidenceDir, "disclosure-browser-verification.json"), `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ result: report.result, profiles: report.profiles, viewportCount: results.length, pageErrors: pageErrors.length, externalRequests: externalRequests.length })}\n`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  process.stderr.write(`${error.name}: ${error.message}\n`);
  process.exitCode = 1;
});
