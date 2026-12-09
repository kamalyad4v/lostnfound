import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, writeAuditLog } from "@/lib/server/audit";
import { requireAdmin } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import { loadMatchWithItems } from "@/lib/server/matchHelpers";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const ConfirmSchema = z.object({
  match_id: z.string().optional().nullable(),
  qr_token: z.string().optional().nullable(),
  otp: z.string().optional().nullable(),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const adminUser = await requireAdmin(req);
    const parsed = ConfirmSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", "Invalid handover confirmation request.");
    }
    const { match_id, qr_token, otp } = parsed.data;

    let handover: Record<string, unknown> | null = null;
    if (match_id) {
      handover = await dbQueryOne("SELECT * FROM handovers WHERE match_id = $1", [match_id]);
    } else if (qr_token?.trim()) {
      handover = await dbQueryOne("SELECT * FROM handovers WHERE qr_token = $1", [qr_token.trim()]);
    } else if (otp?.trim()) {
      const otpHash = crypto.createHash("sha256").update(otp.trim()).digest("hex");
      handover = await dbQueryOne(
        "SELECT * FROM handovers WHERE otp_hash = $1 AND completed_at IS NULL",
        [otpHash]
      );
    }

    if (!handover) {
      throw new ApiHttpError(404, "HANDOVER_NOT_FOUND", "No matching handover record found.");
    }

    if (otp?.trim()) {
      const otpHash = crypto.createHash("sha256").update(otp.trim()).digest("hex");
      if (otpHash !== handover.otp_hash) {
        throw new ApiHttpError(400, "INVALID_OTP", "6-digit OTP does not match.");
      }
    } else if (!qr_token?.trim()) {
      throw new ApiHttpError(400, "MISSING_PROOF", "Provide QR token or 6-digit OTP.");
    }

    const loaded = await loadMatchWithItems(String(handover.match_id));
    if (!loaded) throw new ApiHttpError(404, "MATCH_NOT_FOUND", "Match not found.");

    const recipients = [
      ...new Set(
        [loaded.match.claimant_id, loaded.lostItem?.user_id, loaded.foundItem?.user_id].filter(
          (x): x is string => Boolean(x)
        )
      ),
    ];

    await Promise.all([
      dbQuery(
        "UPDATE handovers SET holder_confirmed = true, owner_confirmed = true, completed_at = NOW() WHERE id = $1",
        [handover.id]
      ),
      dbQuery("UPDATE matches SET state = 'closed', updated_at = NOW() WHERE id = $1", [loaded.match.id]),
      loaded.lostItem
        ? dbQuery("UPDATE items SET status = 'closed', updated_at = NOW() WHERE id = $1", [loaded.lostItem.id])
        : Promise.resolve(),
      loaded.foundItem
        ? dbQuery("UPDATE items SET status = 'closed', updated_at = NOW() WHERE id = $1", [loaded.foundItem.id])
        : Promise.resolve(),
      ...recipients.map((uid) =>
        createNotification({
          userId: uid,
          type: "handover_completed",
          title: "Handover confirmed at Security Desk!",
          body: `Your item recovery case is now closed (${String(handover.qr_token)}).`,
          link: `/matches/${loaded.match.id}`,
        })
      ),
      writeAuditLog({
        entity: "handover",
        entityId: String(handover.id),
        actor: adminUser.id,
        action: "admin.handover_confirmed",
        after: { match_state: "closed", qr_token: handover.qr_token },
      }),
    ]);

    return withSecurityHeaders(
      NextResponse.json({ ok: true, match_id: loaded.match.id, match_state: "closed" }),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
