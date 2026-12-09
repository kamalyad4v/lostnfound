import fs from "node:fs";
import path from "node:path";

/**
 * Load root `.env` defaults locally when running inside `frontend/` without
 * overriding platform-injected env vars (e.g. Vercel environment variables).
 */
function hydrateRootEnv(): void {
  const globalKey = "__reuniteRootEnvLoaded";
  if ((globalThis as Record<string, unknown>)[globalKey]) return;
  (globalThis as Record<string, unknown>)[globalKey] = true;
  if (process.env.VERCEL) return;

  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "..", ".env"),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(/*turbopackIgnore: true*/ filePath)) continue;
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ filePath, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

hydrateRootEnv();

export interface ServerConfig {
  BRAND_NAME: string;
  SECRET_KEY: string;
  DATABASE_URL: string;
  DATABASE_URL_UNPOOLED: string;
  NEON_BRANCH: string;
  NEON_BRANCH_ID: string;
  NEON_AI_GATEWAY_BASE_URL: string;
  NEON_AI_GATEWAY_TOKEN: string;
  CLOUDINARY_CLOUD_NAME: string;
  CLOUDINARY_API_KEY: string;
  CLOUDINARY_API_SECRET: string;
  CLOUDINARY_UPLOAD_PRESET: string;
  CLOUDINARY_FOLDER: string;
  FRONTEND_ORIGIN: string;
  COOKIE_SECURE: boolean;
  GEMINI_API_KEY: string;
  GEMINI_MODEL_FAST: string;
  GEMINI_MODEL_PRO: string;
  GEMINI_EMBED_MODEL: string;
  LOST_AND_FOUND_MOCK: boolean;
  DEMO_MODE: boolean;
  ADMIN_EMAIL: string;
  ADMIN_PASSWORD: string;
  ACCESS_TOKEN_EXPIRE_MINUTES: number;
  TESTING: boolean;
  mockMode: boolean;
}

export function getServerConfig(): ServerConfig {
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  const mockFlag = (process.env.LOST_AND_FOUND_MOCK || "true").toLowerCase() === "true";
  const gatewayUrl = (process.env.NEON_AI_GATEWAY_BASE_URL || "").trim();
  const gatewayTok = (process.env.NEON_AI_GATEWAY_TOKEN || "").trim();
  const isTest =
    process.env.NODE_ENV === "test" || (process.env.REUNITE_TESTING || "").toLowerCase() === "true";
  const demoFlag = (process.env.DEMO_MODE || "false").toLowerCase() === "true";

  return {
    BRAND_NAME: process.env.BRAND_NAME || "Reunite AI",
    SECRET_KEY:
      process.env.SECRET_KEY || "reunite-ai-dev-secret-change-me-in-production",
    DATABASE_URL: process.env.DATABASE_URL || "",
    DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED || "",
    NEON_BRANCH: process.env.NEON_BRANCH || "",
    NEON_BRANCH_ID: process.env.NEON_BRANCH_ID || "",
    NEON_AI_GATEWAY_BASE_URL: gatewayUrl,
    NEON_AI_GATEWAY_TOKEN: gatewayTok,
    CLOUDINARY_CLOUD_NAME: (process.env.CLOUDINARY_CLOUD_NAME || "").trim(),
    CLOUDINARY_API_KEY: (process.env.CLOUDINARY_API_KEY || "").trim(),
    CLOUDINARY_API_SECRET: (process.env.CLOUDINARY_API_SECRET || "").trim(),
    CLOUDINARY_UPLOAD_PRESET: (process.env.CLOUDINARY_UPLOAD_PRESET || "").trim(),
    CLOUDINARY_FOLDER: (process.env.CLOUDINARY_FOLDER || "reunite-ai").trim(),
    FRONTEND_ORIGIN: (
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.FRONTEND_ORIGIN ||
      "http://localhost:3000"
    ).trim(),
    COOKIE_SECURE: (process.env.COOKIE_SECURE || "false").toLowerCase() === "true",
    GEMINI_API_KEY: geminiKey,
    GEMINI_MODEL_FAST: process.env.GEMINI_MODEL_FAST || "gemini-2.5-flash",
    GEMINI_MODEL_PRO: process.env.GEMINI_MODEL_PRO || "gemini-3.8-flash",
    GEMINI_EMBED_MODEL: process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001",
    LOST_AND_FOUND_MOCK: mockFlag,
    DEMO_MODE: demoFlag || isTest,
    ADMIN_EMAIL: (process.env.ADMIN_EMAIL || "").trim().toLowerCase(),
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || "",
    ACCESS_TOKEN_EXPIRE_MINUTES: 60 * 24 * 7,
    TESTING: isTest,
    mockMode: mockFlag || (!geminiKey && !(gatewayUrl && gatewayTok)),
  };
}
