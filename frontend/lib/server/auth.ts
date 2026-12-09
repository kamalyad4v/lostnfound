import { NextRequest } from "next/server";
import { dbQueryOne } from "./db";
import { ApiHttpError, COOKIE_NAME, decodeAccessToken } from "./security";

export interface DbUser {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: "user" | "admin";
  reg_no: string | null;
  department: string | null;
  phone: string | null;
  avatar_url: string | null;
  bio: string | null;
  notif_inapp: boolean;
  notif_email: boolean;
  trust_score: number;
  is_deleted: boolean;
  created_at: Date;
}

export function serializeUserPublic(u: DbUser) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    reg_no: u.reg_no,
    department: u.department,
    phone: u.phone,
    avatar_url: u.avatar_url,
    bio: u.bio,
    notif_inapp: Boolean(u.notif_inapp),
    notif_email: Boolean(u.notif_email),
    trust_score: Number(u.trust_score ?? 0.5),
    created_at: u.created_at instanceof Date ? u.created_at.toISOString() : String(u.created_at),
  };
}

function extractToken(req: NextRequest): string | null {
  const cookie = req.cookies.get(COOKIE_NAME)?.value;
  if (cookie) return cookie;
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

export async function getOptionalUser(req: NextRequest): Promise<DbUser | null> {
  const token = extractToken(req);
  if (!token) return null;
  const payload = await decodeAccessToken(token);
  if (!payload) return null;
  const user = await dbQueryOne<DbUser>(
    "SELECT * FROM users WHERE id = $1 AND is_deleted = false",
    [payload.sub]
  );
  return user;
}

export async function requireUser(req: NextRequest): Promise<DbUser> {
  const user = await getOptionalUser(req);
  if (!user) {
    throw new ApiHttpError(401, "UNAUTHORIZED", "Please log in to continue.");
  }
  return user;
}

export async function requireAdmin(req: NextRequest): Promise<DbUser> {
  const user = await requireUser(req);
  if (user.role !== "admin") {
    throw new ApiHttpError(403, "FORBIDDEN", "Admin or Security Desk access required.");
  }
  return user;
}
