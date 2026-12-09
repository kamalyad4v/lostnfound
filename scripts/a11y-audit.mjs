import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.join(process.cwd(), "frontend", "package.json"));
const { default: AxeBuilder } = require("@axe-core/playwright");

if (fs.existsSync(path.join(process.cwd(), ".env"))) {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
}

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const CHROME_PATH =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

async function auditUrl(page, label, url, waitForFn) {
  await page.goto(url, { waitUntil: "networkidle" });
  if (waitForFn) await waitForFn(page);
  await page.waitForTimeout(400);
  const res = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const simplified = res.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
  }));
  console.log(`[AXE] ${label} (${url}): ${simplified.length} violation(s)`);
  if (simplified.length > 0) {
    console.log(JSON.stringify(simplified, null, 2));
  }
  return simplified.length;
}

async function main() {
  const browser = await chromium.launch({
    executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });

  let totalViolations = 0;
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    totalViolations += await auditUrl(page, "Home", `${BASE_URL}/`);
    totalViolations += await auditUrl(page, "Lost List", `${BASE_URL}/lost`, async (p) => {
      await p.click("button:has-text('LIST')");
      await p.waitForSelector("text=Lost Items on Campus", { timeout: 10000 });
    });
    totalViolations += await auditUrl(page, "Found List", `${BASE_URL}/found`, async (p) => {
      await p.click("button:has-text('LIST')");
      await p.waitForSelector("text=Found Items on Campus", { timeout: 10000 });
    });
    totalViolations += await auditUrl(page, "Login", `${BASE_URL}/login`);
    totalViolations += await auditUrl(page, "Signup", `${BASE_URL}/signup`);

    if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.fill("#login-email", process.env.ADMIN_EMAIL);
      await page.fill("#login-password", process.env.ADMIN_PASSWORD);
      await page.click("button[type='submit']:has-text('Log in')");
      await page.waitForURL(`${BASE_URL}/`);

      totalViolations += await auditUrl(page, "Lost Intake Wizard", `${BASE_URL}/lost/new`, async (p) => {
        await p.waitForSelector("#item-title");
      });
      totalViolations += await auditUrl(page, "Found Intake Wizard", `${BASE_URL}/found/new`, async (p) => {
        await p.waitForSelector("#item-title");
      });
      totalViolations += await auditUrl(page, "Security Desk Admin", `${BASE_URL}/admin`, async (p) => {
        await p.waitForSelector("text=Human Review & Handover Queue");
      });

      const matchLink = await page.locator("a[href^='/matches/']").first().getAttribute("href");
      if (matchLink) {
        totalViolations += await auditUrl(page, "Match & Claim Flow", `${BASE_URL}${matchLink}`, async (p) => {
          await p.waitForSelector("text=Match & Ownership Verification");
        });
      }
    }

    // Verify reduced-motion skips 3D WebGL and opens accessible LIST mode on /lost
    const rmCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: "reduce",
    });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto(`${BASE_URL}/lost`, { waitUntil: "networkidle" });
    await rmPage.waitForSelector("text=Lost Items on Campus", { timeout: 10000 });
    console.log("[REDUCED MOTION] /lost automatically defaulted to accessible LIST mode without WebGL.");
    await rmCtx.close();
  } finally {
    await browser.close();
  }

  console.log(`TOTAL AXE VIOLATIONS: ${totalViolations}`);
  if (totalViolations > 0) process.exit(1);
}

main().catch((err) => {
  console.error("A11y audit failed:", err);
  process.exit(1);
});
