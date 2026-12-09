import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { writeAuditLog } from "@/lib/server/audit";
import { type DbUser, requireUser, serializeUserPublic } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  clearAuthCookie,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const UpdateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  reg_no: z.string().max(64).optional().nullable(),
  department: z.string().max(120).optional().nullable(),
  phone: z.string().max(32).optional().nullable(),
  bio: z.string().max(500).optional().nullable(),
  notif_inapp: z.boolean().optional(),
  notif_email: z.boolean().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const currentUser = await requireUser(req);
    const parsed = UpdateUserSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid profile updates.");
    }

    const data = parsed.data;
    const before = {
      name: currentUser.name,
      reg_no: currentUser.reg_no,
      department: currentUser.department,
      phone: currentUser.phone,
      bio: currentUser.bio,
      notif_inapp: currentUser.notif_inapp,
      notif_email: currentUser.notif_email,
    };

    const updated = await dbQuery<DbUser>(
      `UPDATE users
       SET name = COALESCE($2, name),
           reg_no = CASE WHEN $3::boolean THEN $4 ELSE reg_no END,
           department = CASE WHEN $5::boolean THEN $6 ELSE department END,
           phone = CASE WHEN $7::boolean THEN $8 ELSE phone END,
           bio = CASE WHEN $9::boolean THEN $10 ELSE bio END,
           notif_inapp = COALESCE($11, notif_inapp),
           notif_email = COALESCE($12, notif_email)
       WHERE id = $1
       RETURNING *`,
      [
        currentUser.id,
        data.name ?? null,
        data.reg_no !== undefined,
        data.reg_no?.trim() || null,
        data.department !== undefined,
        data.department?.trim() || null,
        data.phone !== undefined,
        data.phone?.trim() || null,
        data.bio !== undefined,
        data.bio?.trim() || null,
        data.notif_inapp ?? null,
        data.notif_email ?? null,
      ]
    );
    const user = updated.rows[0];
    await writeAuditLog({
      entity: "user",
      entityId: user.id,
      actor: user.id,
      action: "user.update",
      before,
      after: data as Record<string, unknown>,
    });
    return withSecurityHeaders(NextResponse.json(serializeUserPublic(user)), true);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const currentUser = await requireUser(req);
    const itemsRes = await dbQuery<{ id: string; hidden_profile: Record<string, unknown> | null }>(
      "SELECT id, hidden_profile FROM items WHERE user_id = $1",
      [currentUser.id]
    );
    for (const item of itemsRes.rows) {
      const hp = item.hidden_profile ? { ...item.hidden_profile, identifiers: [] } : {};
      await dbQuery(
        "UPDATE items SET user_id = NULL, identifiers = '[]'::jsonb, hidden_profile = $2::jsonb WHERE id = $1",
        [item.id, JSON.stringify(hp)]
      );
    }

    await dbQuery(
      `UPDATE users
       SET name = 'Deleted User',
           email = $2,
           reg_no = NULL,
           department = NULL,
           phone = NULL,
           avatar_url = NULL,
           bio = NULL,
           notif_inapp = false,
           notif_email = false,
           is_deleted = true
       WHERE id = $1`,
      [currentUser.id, `deleted-${currentUser.id}@anonymized.local`]
    );

    await writeAuditLog({
      entity: "user",
      entityId: currentUser.id,
      actor: currentUser.id,
      action: "user.deleted_and_anonymized",
      reason: "User requested account deletion",
    });

    const res = NextResponse.json({ ok: true });
    clearAuthCookie(res);
    return withSecurityHeaders(res, true);
  } catch (err) {
    return handleApiError(err);
  }
}
