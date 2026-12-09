import crypto from "node:crypto";
import sharp from "sharp";
import { getServerConfig } from "../lib/server/config";
import { dbQuery, dbQueryOne } from "../lib/server/db";
import { hashPassword } from "../lib/server/security";
import { cloudinaryConfigured, uploadBytesToCloudinary } from "../lib/server/storage";
import { executePipelineForItem } from "../lib/server/ai/pipeline";

async function generateSeedImage(title: string, badge: string, bgHex: string, accentHex: string): Promise<string> {
  const safeTitle = title.replace(/[<>&"]/g, "").slice(0, 28);
  const safeBadge = badge.replace(/[<>&"]/g, "").slice(0, 24);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520" viewBox="0 0 800 520">
    <rect width="800" height="520" rx="28" fill="${bgHex}"/>
    <rect x="36" y="36" width="728" height="448" rx="20" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>
    <rect x="64" y="64" width="240" height="44" rx="22" fill="${accentHex}"/>
    <text x="184" y="92" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#ffffff" text-anchor="middle">${safeBadge}</text>
    <text x="64" y="295" font-family="Arial, sans-serif" font-size="38" font-weight="bold" fill="#ffffff">${safeTitle}</text>
    <text x="64" y="345" font-family="Arial, sans-serif" font-size="18" fill="rgba(255,255,255,0.75)">Reunite AI Campus Verification Card</text>
  </svg>`;

  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  if (cloudinaryConfigured()) {
    try {
      return await uploadBytesToCloudinary(
        png,
        `${crypto.randomBytes(6).toString("hex")}.png`,
        "image/png",
        "seed"
      );
    } catch {
      // Fallback to inline PNG data URI
    }
  }
  return `data:image/png;base64,${png.toString("base64")}`;
}

async function main() {
  const reset = process.argv.includes("--reset");
  const cfg = getServerConfig();
  if (!cfg.DATABASE_URL && !cfg.DATABASE_URL_UNPOOLED) {
    throw new Error("DATABASE_URL must be configured before seeding.");
  }

  if (reset) {
    await dbQuery(
      "TRUNCATE TABLE audit_logs, notifications, handovers, verifications, matches, items, users RESTART IDENTITY CASCADE"
    );
  }

  const adminEmail = cfg.ADMIN_EMAIL;
  const adminPassword = cfg.ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword || adminPassword.length < 10) {
    throw new Error(
      "ADMIN_EMAIL and a strong ADMIN_PASSWORD (>= 10 chars) must be set in environment variables before seeding."
    );
  }

  const existingAdmin = await dbQueryOne<{ id: string }>(
    "SELECT id FROM users WHERE email = $1 OR role = 'admin'",
    [adminEmail]
  );
  if (existingAdmin && !reset) {
    console.log("Database already seeded.");
    process.exit(0);
  }

  const demoUsers = cfg.DEMO_MODE
    ? [
        { name: "Aarav Sharma", email: "aarav@aurora.edu", pw: process.env.DEMO_STUDENT_PASSWORD || crypto.randomBytes(12).toString("base64url"), role: "user", reg: "252U1R1042", dept: "Computer Science", bio: "3rd year CSE student, AI & Robotics Club." },
        { name: "Diya Nair", email: "diya@aurora.edu", pw: process.env.DEMO_STUDENT_PASSWORD || crypto.randomBytes(12).toString("base64url"), role: "user", reg: "252U1R1088", dept: "Electronics", bio: "ECE student & Library volunteer." },
        { name: "Ravi Teja", email: "ravi@aurora.edu", pw: process.env.DEMO_STUDENT_PASSWORD || crypto.randomBytes(12).toString("base64url"), role: "user", reg: "252U1R1120", dept: "Mechanical", bio: "Mechanical Engineering, Block C." },
      ]
    : [];

  const usersSpec = [
    ...demoUsers,
    { name: "Campus Security Desk", email: adminEmail, pw: adminPassword, role: "admin", reg: "SEC-001", dept: "Campus Security", bio: "Aurora University Central Security Desk." },
  ];

  const userIds: Record<string, string> = {};
  for (const u of usersSpec) {
    const id = crypto.randomUUID();
    await dbQuery(
      `INSERT INTO users (id, name, email, password_hash, role, reg_no, department, bio, notif_inapp, notif_email, trust_score, is_deleted, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, true, 0.5, false, NOW() - INTERVAL '30 days')`,
      [id, u.name, u.email, hashPassword(u.pw), u.role, u.reg, u.dept, u.bio]
    );
    userIds[u.email] = id;
  }

  const now = Date.now();
  const hrsAgo = (h: number) => new Date(now - h * 3_600_000);

  const itemsSpec = cfg.DEMO_MODE ? [
    { type: "lost", email: "aarav@aurora.edu", title: "Black Fastrack Wallet", cat: "wallet", color: "black", brand: "Fastrack", desc: "Black leather Fastrack bifold wallet with a small scratch near the zip. Contains college ID card and metro card.", node: "LIBRARY", locText: "1st Floor Reading Room", from: hrsAgo(6), to: hrsAgo(5), foundAt: null, tier: "medium", marks: ["scratch near zip"], contents: ["college ID card", "metro card"], ids: [{ kind: "name", value: "AARAV SHARMA" }], holder: null, img: await generateSeedImage("Black Fastrack Wallet", "WALLET • BLACK", "#1F2937", "#F2A541") },
    { type: "found", email: "diya@aurora.edu", title: "Black Leather Bifold Wallet", cat: "wallet", color: "black", brand: "Fastrack", desc: "Found a black leather bifold wallet on Library 2F table with a metro card inside and a scratch near the zip.", node: "LIBRARY", locText: "Library 2nd Floor", from: null, to: null, foundAt: hrsAgo(4.5), tier: "medium", marks: ["scratch near zip"], contents: ["metro card", "college ID card"], ids: [{ kind: "name", value: "AARAV SHARMA" }], holder: "security_desk", img: await generateSeedImage("Black Leather Wallet", "FOUND • LIBRARY 2F", "#111827", "#0E7C86") },
    { type: "lost", email: "ravi@aurora.edu", title: "White boAt Earphone Case", cat: "earphones", color: "white", brand: "boAt", desc: "White boAt wireless earphone charging case with a small blue sticker on the lid.", node: "CANTEEN", locText: "Near beverage counter", from: hrsAgo(10), to: hrsAgo(9), foundAt: null, tier: "medium", marks: ["small blue sticker"], contents: ["both earbuds inside"], ids: [], holder: null, img: await generateSeedImage("White boAt Earphone Case", "EARPHONES • WHITE", "#1E293B", "#2563EB") },
    { type: "found", email: "diya@aurora.edu", title: "White Earbuds Case", cat: "earphones", color: "white", brand: "boAt", desc: "White boAt earbuds charging case found by the Canteen main block tables with a small blue sticker.", node: "CANTEEN", locText: "Main block bench", from: null, to: null, foundAt: hrsAgo(8), tier: "medium", marks: ["small blue sticker"], contents: ["left and right earbuds"], ids: [], holder: "finder", img: await generateSeedImage("White Earbuds Case", "FOUND • CANTEEN", "#0F172A", "#0E7C86") },
    { type: "lost", email: "ravi@aurora.edu", title: "Casio fx-991EX Calculator", cat: "calculator", color: "black", brand: "Casio", desc: "Black Casio fx-991EX scientific calculator with RAVI engraved on the back cover.", node: "BLK-C", locText: "Room C-204", from: hrsAgo(16), to: hrsAgo(14), foundAt: null, tier: "high", marks: ["initials scratched on back"], contents: ["slide-on cover"], ids: [{ kind: "name", value: "RAVI" }], holder: null, img: await generateSeedImage("Casio fx-991EX", "CALCULATOR • RAVI", "#334155", "#F2A541") },
    { type: "found", email: "aarav@aurora.edu", title: "Scientific Calculator", cat: "calculator", color: "black", brand: "Casio", desc: "Found a Casio fx-991EX scientific calculator in Block C corridor with initials RAVI scratched on the back.", node: "BLK-C", locText: "2nd floor bench", from: null, to: null, foundAt: hrsAgo(13), tier: "high", marks: ["initials scratched on back"], contents: ["plastic cover"], ids: [{ kind: "name", value: "RAVI" }], holder: "security_desk", img: await generateSeedImage("Scientific Calculator", "FOUND • BLOCK C", "#1E293B", "#0E7C86") },
    { type: "lost", email: "diya@aurora.edu", title: "Navy HP Backpack", cat: "bag", color: "navy", brand: "HP", desc: "Navy blue HP laptop backpack with a bright red zipper pull and a laptop charger inside.", node: "LAB-BLK", locText: "AI Lab 3", from: hrsAgo(18), to: hrsAgo(17), foundAt: null, tier: "medium", marks: ["red zipper pull"], contents: ["laptop charger", "spiral notebook"], ids: [], holder: null, img: await generateSeedImage("Navy HP Backpack", "BACKPACK • NAVY", "#1E3A8A", "#DC2626") },
    { type: "found", email: "aarav@aurora.edu", title: "Dark Blue Backpack", cat: "bag", color: "navy", brand: "HP", desc: "Dark blue HP backpack left outside Lab Block with a red zipper pull and a charger inside.", node: "LAB-BLK", locText: "Lab Block lobby", from: null, to: null, foundAt: hrsAgo(16), tier: "medium", marks: ["red zipper pull"], contents: ["charger inside", "notebook"], ids: [], holder: "security_desk", img: await generateSeedImage("Dark Blue Backpack", "FOUND • LAB BLOCK", "#172554", "#DC2626") },
    { type: "lost", email: "aarav@aurora.edu", title: "Red Steel Water Bottle", cat: "bottle", color: "red", brand: "Milton", desc: "Insulated red stainless steel water bottle lost near Sports Ground.", node: "SPORTS", locText: "Pavilion steps", from: hrsAgo(12), to: hrsAgo(11), foundAt: null, tier: "low", marks: ["small dent at base"], contents: [], ids: [], holder: null, img: await generateSeedImage("Red Steel Bottle", "BOTTLE • RED", "#991B1B", "#F2A541") },
    { type: "lost", email: "diya@aurora.edu", title: "Grey Pullover Hoodie", cat: "clothing", color: "grey", brand: "Nike", desc: "Heather grey cotton hoodie left in Hostel common room.", node: "HOSTEL", locText: "Block 2 lounge", from: hrsAgo(20), to: hrsAgo(19), foundAt: null, tier: "low", marks: ["missing drawstring tip"], contents: [], ids: [], holder: null, img: await generateSeedImage("Grey Hoodie", "HOODIE • GREY", "#475569", "#14213D") },
    { type: "found", email: "ravi@aurora.edu", title: "Car Keys with Hyundai Fob", cat: "keys", color: "black", brand: "Hyundai", desc: "Found car keys with a black Hyundai key fob and brass house key near Parking.", node: "PARKING", locText: "Two-wheeler bay", from: null, to: null, foundAt: hrsAgo(7), tier: "high", marks: ["brass house key attached"], contents: [], ids: [], holder: "security_desk", img: await generateSeedImage("Hyundai Car Keys", "FOUND • PARKING", "#334155", "#0E7C86") },
    { type: "found", email: "aarav@aurora.edu", title: "Silver Laptop Charger", cat: "charger", color: "silver", brand: "Dell", desc: "Silver 65W USB-C laptop power adapter found in Block A.", node: "BLK-A", locText: "Hall A-101", from: null, to: null, foundAt: hrsAgo(5), tier: "medium", marks: ["velcro cable wrap"], contents: [], ids: [], holder: "finder", img: await generateSeedImage("Silver Laptop Charger", "FOUND • BLOCK A", "#64748B", "#0E7C86") },
  ] : [];

  const createdIds: string[] = [];
  for (const it of itemsSpec) {
    const id = crypto.randomUUID();
    await dbQuery(
      `INSERT INTO items (
         id, type, user_id, status, title, category, color, brand, description, location_node, location_text,
         time_from, time_to, found_at, value_tier, public_profile, hidden_profile, identifiers,
         photos, photo_public, sensitive_photo, item_holder, created_at, updated_at
       ) VALUES (
         $1, $2, $3, 'open', $4, $5, $6, $7, $8, $9, $10,
         $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17::jsonb,
         $18::jsonb, true, false, $19, NOW(), NOW()
       )`,
      [
        id, it.type, userIds[it.email], it.title, it.cat, it.color, it.brand, it.desc, it.node, it.locText,
        it.from, it.to, it.foundAt, it.tier,
        JSON.stringify({ category: it.cat, color: it.color, location_node: it.node, public_title: `${it.color} ${it.cat}`, public_description: it.desc }),
        JSON.stringify({ brand: it.brand, marks: it.marks, contents: it.contents, identifiers: it.ids }),
        JSON.stringify(it.ids),
        JSON.stringify([it.img]),
        it.holder,
      ]
    );
    createdIds.push(id);
  }

  for (const id of createdIds) {
    await executePipelineForItem(id, { emitTrace: false });
  }
  console.log(`Seeded ${usersSpec.length} users and ${itemsSpec.length} items cleanly.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
