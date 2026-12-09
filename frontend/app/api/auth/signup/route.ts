import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { writeAuditLog } from "@/lib/server/audit";
import { type DbUser, serializeUserPublic } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  checkRateLimit,
  clientIp,
  createAccessToken,
  handleApiError,
  hashPassword,
  setAuthCookie,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const SignupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  reg_no: z.string().max(64).optional().nullable(),
  department: z.string().max(120).optional().nullable(),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    await checkRateLimit(`auth:signup:${clientIp(req)}`, 5, 60);

    const parsed = SignupSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid signup details.");
    }
    const email = parsed.data.email.toLowerCase();
    const existing = await dbQueryOne<{ id: string }>("SELECT id FROM users WHERE email = $1", [email]);
    if (existing) {
      throw new ApiHttpError(409, "EMAIL_EXISTS", "An account with this email already exists.");
    }

    const userId = crypto.randomUUID();
    const inserted = await dbQuery<DbUser>(
      `INSERT INTO users (id, name, email, password_hash, role, reg_no, department, notif_inapp, notif_email, trust_score, is_deleted, created_at)
       VALUES ($1, $2, $3, $4, 'user', $5, $6, true, true, 0.5, false, NOW())
       RETURNING *`,
      [
        userId,
        parsed.data.name,
        email,
        hashPassword(parsed.data.password),
        parsed.data.reg_no?.trim() || null,
        parsed.data.department?.trim() || null,
      ]
    );
    const user = inserted.rows[0];
    await writeAuditLog({
      entity: "user",
      entityId: user.id,
      actor: user.id,
      action: "user.signup",
      after: { email: user.email, role: user.role },
    });

    const token = await createAccessToken(user.id, user.role);
    const res = NextResponse.json(serializeUserPublic(user), { status: 201 });
    setAuthCookie(res, token);
    return withSecurityHeaders(res, true);
  } catch (err) {
    return handleApiError(err);
  }
}
