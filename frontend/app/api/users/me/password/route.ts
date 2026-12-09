import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { writeAuditLog } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  handleApiError,
  hashPassword,
  verifyPassword,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const PasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(6).max(128),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const currentUser = await requireUser(req);
    const parsed = PasswordSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid password format.");
    }
    if (!verifyPassword(parsed.data.current_password, currentUser.password_hash)) {
      throw new ApiHttpError(400, "WRONG_PASSWORD", "Current password is incorrect.");
    }
    await dbQuery("UPDATE users SET password_hash = $2 WHERE id = $1", [
      currentUser.id,
      hashPassword(parsed.data.new_password),
    ]);
    await writeAuditLog({
      entity: "user",
      entityId: currentUser.id,
      actor: currentUser.id,
      action: "user.password_changed",
    });
    return withSecurityHeaders(NextResponse.json({ ok: true }), true);
  } catch (err) {
    return handleApiError(err);
  }
}
