import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { writeAuditLog } from "@/lib/server/audit";
import { type DbUser, serializeUserPublic } from "@/lib/server/auth";
import { dbQueryOne } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  checkRateLimit,
  clientIp,
  createAccessToken,
  handleApiError,
  setAuthCookie,
  verifyPassword,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    await checkRateLimit(`auth:login:${clientIp(req)}`, 5, 60);

    const parsed = LoginSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", "Please provide a valid email and password.");
    }
    const email = parsed.data.email.toLowerCase();
    const user = await dbQueryOne<DbUser>("SELECT * FROM users WHERE email = $1", [email]);
    if (!user || user.is_deleted || !verifyPassword(parsed.data.password, user.password_hash)) {
      throw new ApiHttpError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    const token = await createAccessToken(user.id, user.role);
    await writeAuditLog({ entity: "user", entityId: user.id, actor: user.id, action: "user.login" });

    const res = NextResponse.json(serializeUserPublic(user));
    setAuthCookie(res, token);
    return withSecurityHeaders(res, true);
  } catch (err) {
    return handleApiError(err);
  }
}
