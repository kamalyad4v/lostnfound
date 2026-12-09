import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { getServerConfig } from "./config";

export const COOKIE_NAME = "reunite_token";

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(plainPassword: string, hashedPassword: string): boolean {
  try {
    return bcrypt.compareSync(plainPassword, hashedPassword);
  } catch {
    return false;
  }
}

function jwtSecretBytes(): Uint8Array {
  return new TextEncoder().encode(getServerConfig().SECRET_KEY);
}

export async function createAccessToken(subject: string, role: string): Promise<string> {
  const cfg = getServerConfig();
  const nowSec = Math.floor(Date.now() / 1000);
  return new SignJWT({ sub: subject, role, jti: crypto.randomUUID().replace(/-/g, "") })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + cfg.ACCESS_TOKEN_EXPIRE_MINUTES * 60)
    .sign(jwtSecretBytes());
}

export async function decodeAccessToken(
  token: string
): Promise<{ sub: string; role: string } | null> {
  try {
    const { payload } = await jwtVerify(token, jwtSecretBytes(), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    return { sub: payload.sub, role: typeof payload.role === "string" ? payload.role : "user" };
  } catch {
    return null;
  }
}

export function setAuthCookie(res: NextResponse, token: string): void {
  const cfg = getServerConfig();
  res.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: cfg.COOKIE_SECURE,
    maxAge: cfg.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    path: "/",
  });
}

export function clearAuthCookie(res: NextResponse): void {
  res.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
}

export class RateLimiter {
  static readonly MAX_TRACKED_KEYS = 4096;
  private hits = new Map<string, number[]>();

  check(key: string, limit: number, windowSeconds: number, force = false): void {
    const cfg = getServerConfig();
    if (cfg.TESTING && !force) return;

    const now = Date.now();
    const cutoff = now - windowSeconds * 1000;
    if (this.hits.size >= RateLimiter.MAX_TRACKED_KEYS && !this.hits.has(key)) {
      for (const [k, stamps] of this.hits.entries()) {
        if (stamps.length === 0 || stamps[stamps.length - 1] < cutoff) {
          this.hits.delete(k);
        }
      }
      if (this.hits.size >= RateLimiter.MAX_TRACKED_KEYS) {
        const firstKey = this.hits.keys().next().value;
        if (firstKey !== undefined) this.hits.delete(firstKey);
      }
    }

    const recent = (this.hits.get(key) || []).filter((t) => t >= cutoff);
    if (recent.length >= limit) {
      throw new ApiHttpError(
        429,
        "RATE_LIMITED",
        "Too many requests. Please wait a moment and try again."
      );
    }
    recent.push(now);
    this.hits.set(key, recent);
  }

  reset(): void {
    this.hits.clear();
  }
}

export const rateLimiter = new RateLimiter();

export function clientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "unknown";
}

export class ApiHttpError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function withSecurityHeaders(res: NextResponse, sensitive = false): NextResponse {
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (sensitive) {
    res.headers.set("Cache-Control", "no-store");
  }
  return res;
}

export function apiError(status: number, code: string, message: string): NextResponse {
  return withSecurityHeaders(
    NextResponse.json({ error: { code, message } }, { status }),
    true
  );
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiHttpError) {
    return apiError(err.status, err.code, err.message);
  }
  console.error("[api] Unhandled error:", err);
  return apiError(500, "INTERNAL_ERROR", "An unexpected server error occurred.");
}

export function assertSameOriginIfPresent(req: NextRequest): void {
  const method = req.method.toUpperCase();
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) return;
  const origin = req.headers.get("origin");
  if (!origin) return;

  const cfg = getServerConfig();
  const host = req.headers.get("host");
  const allowed = new Set<string>([
    cfg.FRONTEND_ORIGIN.replace(/\/$/, ""),
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ]);
  if (host) {
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }
  if (!allowed.has(origin.replace(/\/$/, ""))) {
    throw new ApiHttpError(403, "CSRF_ORIGIN_BLOCKED", "Request origin not permitted.");
  }
}
