import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

if (fs.existsSync(path.join(process.cwd(), ".env"))) {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
}

const SCREENSHOT_DIR =
  process.env.SCREENSHOT_DIR ||
  path.join(process.cwd(), "playwright-screenshots");
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const CHROME_PATH =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

async function run() {
  const browser = await chromium.launch({
    executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });

  try {
    console.log("1. Checking Home page (1280x800)...");
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForSelector("h1");
    const h1 = await page.textContent("h1");
    assert.ok(h1?.includes("Lost it. Found it."), `Unexpected H1: ${h1}`);
    assert.ok(await page.isVisible("text=Lost Section"));
    assert.ok(await page.isVisible("text=Found Section"));
    assert.ok(await page.isVisible("text=Add Your Lost Item"));
    assert.ok(await page.isVisible("text=Report Found Item"));
    assert.ok(await page.isVisible("text=8-Signal AI"));
    assert.ok(await page.isVisible("text=Verify &"));
    await page.waitForSelector("#bee");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01_home.png"), fullPage: false });

    console.log("2. Checking Mobile responsiveness (375x812)...");
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    assert.equal(overflow, false, "Horizontal overflow detected on mobile 375px!");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02_home_mobile.png"), fullPage: false });
    await page.setViewportSize({ width: 1280, height: 800 });

    console.log("3. Checking returnTo redirect when logged out...");
    await page.click("nav a:has-text('Add Your Lost Item')");
    await page.waitForURL("**/login?returnTo=%2Flost%2Fnew");
    assert.ok(await page.isVisible("text=Please log in to continue."));

    console.log("4. Signing up new student with returnTo=/lost/new...");
    const uniqEmail = `ananya.${Date.now()}@aurora.edu`;
    await page.goto(`${BASE_URL}/signup?returnTo=%2Flost%2Fnew`, { waitUntil: "networkidle" });
    await page.fill("#signup-name", "Ananya Verma");
    await page.fill("#signup-email", uniqEmail);
    await page.fill("#signup-reg", "252U1R1204");
    await page.fill("#signup-dept", "Computer Science");
    await page.fill("#signup-password", "Campus@2026");
    await page.click("button[type='submit']:has-text('Create Account')");
    await page.waitForURL("**/lost/new");

    console.log("5. Completing 4-step Lost Wallet wizard...");
    await page.fill("#item-title", "Black Fastrack wallet");
    await page.fill("#item-brand", "Fastrack");
    await page.fill(
      "#item-desc",
      "Black leather Fastrack bifold wallet lost in the library with scratch near zip"
    );
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02b_lost_new_wizard.png"), fullPage: false });
    await page.click("button:has-text('Continue')");

    const chipInputs = page.locator("input[placeholder*='press Enter']");
    await chipInputs.nth(0).fill("metro card");
    await chipInputs.nth(0).press("Enter");
    await chipInputs.nth(0).fill("college ID card");
    await chipInputs.nth(0).press("Enter");
    await chipInputs.nth(1).fill("scratch near zip");
    await chipInputs.nth(1).press("Enter");
    await page.fill("#item-ident", "AARAV SHARMA");
    await page.click("button:has-text('Continue')");

    await page.selectOption("#loc-node", "LIBRARY");
    await page.click("button:has-text('Continue')");

    await page.click("button:has-text('Submit & Run AI Matching')");
    await page.waitForURL("**/reports/**");

    console.log("6. Waiting for Live SSE Agent Trace completion...");
    await page.waitForSelector("text=Multi-agent pipeline completed", { timeout: 45000 });
    await page.waitForSelector("text=View match & verify", { timeout: 15000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03_report_trace.png"), fullPage: true });

    console.log("7. Opening Match Detail + Verification...");
    await page.click("a:has-text('View match & verify')");
    await page.waitForURL("**/matches/**");
    await page.waitForSelector("text=Side-by-Side Comparison");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "04_match_detail.png"), fullPage: true });

    await page.click("button:has-text('Start Ownership Verification')");
    await page.waitForSelector("input[placeholder='Type your answer...']");

    const qBlocks = page.locator("form .rounded-2xl");
    const qCount = await qBlocks.count();
    assert.ok(qCount >= 3, `Expected >=3 questions, got ${qCount}`);
    for (let i = 0; i < qCount; i++) {
      const block = qBlocks.nth(i);
      const qText = (await block.textContent())?.toLowerCase() || "";
      const input = block.locator("input");
      if (
        qText.includes("pin") ||
        qText.includes("emergency") ||
        qText.includes("keychain") ||
        qText.includes("smiley") ||
        qText.includes("thumb drive") ||
        qText.includes("attached") ||
        qText.includes("metallic") ||
        qText.includes("sticker") ||
        qText.includes("coin") ||
        qText.includes("ribbon") ||
        qText.includes("charm")
      ) {
        await input.fill("No, it does not have that.");
      } else if (qText.includes("name") || qText.includes("printed") || qText.includes("engraved") || qText.includes("initials") || qText.includes("roll")) {
        await input.fill("AARAV SHARMA");
      } else if (qText.includes("scratch") || qText.includes("mark") || qText.includes("damage") || qText.includes("zip")) {
        await input.fill("scratch near zip");
      } else if (qText.includes("brand") || qText.includes("model")) {
        await input.fill("Fastrack");
      } else if (qText.includes("inside") || qText.includes("cards") || qText.includes("transportation") || qText.includes("transport") || qText.includes("pass") || qText.includes("kept")) {
        await input.fill("metro card and college ID card");
      } else {
        await input.fill("No, it does not have that.");
      }
    }

    await page.click("button[type='submit']:has-text('Submit Answers')");
    await page.waitForSelector("text=6-Digit Owner OTP", { timeout: 30000 });
    const otpText = (await page.locator("p.tracking-\\[0\\.25em\\]").textContent())?.trim() || "";
    assert.match(otpText, /^\d{6}$/, `Invalid OTP format: ${otpText}`);
    console.log(`   Verified! Handover OTP: ${otpText}`);

    await page.locator("[data-testid='handover-slot-btn']").first().click();
    await page.waitForSelector("text=Handover Scheduled", { timeout: 25000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "05_handover_qr_otp.png"), fullPage: true });

    console.log("8. Checking Lost & Found 3D Silk Gallery + List public redaction...");
    await page.goto(`${BASE_URL}/lost`, { waitUntil: "networkidle" });
    await page.waitForSelector("#gallery canvas");
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06a_lost_3d_gallery.png"), fullPage: false });

    await page.goto(`${BASE_URL}/found`, { waitUntil: "networkidle" });
    await page.waitForSelector("#gallery canvas");
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06b_found_3d_gallery.png"), fullPage: false });

    await page.click("button:has-text('LIST')");
    await page.waitForSelector("text=Found Items on Campus", { timeout: 10000 });
    const foundBody = await page.textContent("main");
    assert.ok(!foundBody?.includes("metro card"), "Hidden content leaked on /found!");
    assert.ok(!foundBody?.includes("scratch near zip"), "Hidden mark leaked on /found!");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06_found_section.png"), fullPage: false });

    console.log("9. Checking Profile My Items...");
    await page.goto(`${BASE_URL}/profile?tab=items`, { waitUntil: "networkidle" });
    await page.waitForSelector("text=Black Fastrack wallet");

    console.log("10. Logging out & completing Admin Handover Close...");
    await page.click("button[aria-label='My Profile menu']");
    await page.click("text=Log out");
    await page.waitForURL(`${BASE_URL}/`);

    await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    assert.ok(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD, "Set ADMIN_EMAIL and ADMIN_PASSWORD in .env for Admin E2E step.");
    await page.fill("#login-email", process.env.ADMIN_EMAIL);
    await page.fill("#login-password", process.env.ADMIN_PASSWORD);
    await page.click("button[type='submit']:has-text('Log in')");
    await page.waitForURL(`${BASE_URL}/`);

    await page.goto(`${BASE_URL}/admin`, { waitUntil: "networkidle" });
    await page.waitForSelector("text=Human Review & Handover Queue");
    await page.fill("input[placeholder*='6-digit OTP']", otpText);
    await page.click("button:has-text('Confirm Handover')");
    await page.waitForSelector("text=Handover confirmed & case closed", { timeout: 10000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "07_admin_console.png"), fullPage: false });

    console.log("10b. Checking /found/new wizard UI...");
    await page.goto(`${BASE_URL}/found/new`, { waitUntil: "networkidle" });
    await page.waitForSelector("#item-title");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06c_found_new_wizard.png"), fullPage: false });

    console.log("11. Checking unmatched watch-list flow...");
    await page.goto(`${BASE_URL}/lost/new`, { waitUntil: "networkidle" });
    await page.fill("#item-title", "Purple Ceramic Mug");
    await page.fill("#item-desc", "Purple ceramic coffee mug left near Main Gate bench");
    await page.click("button:has-text('Continue')");
    await page.click("button:has-text('Continue')");
    await page.selectOption("#loc-node", "MAIN-GATE");
    await page.click("button:has-text('Continue')");
    await page.click("button:has-text('Submit & Run AI Matching')");
    await page.waitForURL("**/reports/**");
    await page.waitForSelector("text=Added to Campus Watch-List", { timeout: 45000 });

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join(" | ")}`);
    console.log(`Console errors count: ${consoleErrors.length}`);
    if (consoleErrors.length > 0) {
      console.log("Console errors:", consoleErrors);
    }
    console.log("ALL E2E PLAYWRIGHT FLOWS PASSED!");
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
