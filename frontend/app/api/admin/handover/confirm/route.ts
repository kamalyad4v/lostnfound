import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, writeAuditLog } from "@/lib/server/audit";
import { requireAdmin } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import { loadMatchWithItems } from "@/lib/server/matchHelpers";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  checkRateLimit,
  handleApiError,
  hashSecretToken,
  timingSafeEqualHex,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const MAX_OTP_ATTEMPTS = 5;

const ConfirmSchema = z.object({
  match_id: z.string().optional().nullable(),
  qr_token: z.string().optional().nullable(),
  otp: z.string().optional().nullable(),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const adminUser = await requireAdmin(req);
    await checkRateLimit(`otp:confirm:${adminUser.id}`, 5, 900);

    const parsed = ConfirmSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", "Invalid handover confirmation request.");
    }
    const { match_id, qr_token, otp } = parsed.data;
    const cleanQr = qr_token?.trim() || "";
    const cleanOtp = otp?.trim() || "";

    if (!cleanOtp && !cleanQr) {
      throw new ApiHttpError(400, "MISSING_PROOF", "Provide QR token or 6-digit OTP.");
    }

    let handover: Record<string, unknown> | null = null;
    if (match_id) {
      handover = await dbQueryOne("SELECT * FROM handovers WHERE match_id = $1", [match_id]);
    } else if (cleanQr) {
      const qrHash = hashSecretToken(cleanQr);
      handover = await dbQueryOne(
        "SELECT * FROM handovers WHERE qr_token_hash = $1 AND used_at IS NULL AND completed_at IS NULL",
        [qrHash]
      );
    } else if (cleanOtp) {
      const otpHash = hashSecretToken(cleanOtp);
      handover = await dbQueryOne(
        "SELECT * FROM handovers WHERE otp_hash = $1 AND used_at IS NULL AND completed_at IS NULL",
        [otpHash]
      );
    }

    if (!handover) {
      throw new ApiHttpError(404, "HANDOVER_NOT_FOUND", "No matching active handover record found.");
    }

    if (handover.used_at || handover.completed_at) {
      throw new ApiHttpError(409, "HANDOVER_ALREADY_USED", "This handover token has already been used.");
    }
    if (handover.otp_locked_until && new Date(String(handover.otp_locked_until)).getTime() > Date.now()) {
      throw new ApiHttpError(423, "OTP_LOCKED", "OTP verification locked after 5 failed attempts.");
    }
    if (handover.expires_at && new Date(String(handover.expires_at)).getTime() <= Date.now()) {
      throw new ApiHttpError(410, "HANDOVER_EXPIRED", "Handover OTP/QR code expired. Ask owner to regenerate.");
    }

    let proofOk = false;
    if (cleanOtp && typeof handover.otp_hash === "string") {
      proofOk = timingSafeEqualHex(hashSecretToken(cleanOtp), handover.otp_hash);
    } else if (cleanQr && typeof handover.qr_token_hash === "string") {
      proofOk = timingSafeEqualHex(hashSecretToken(cleanQr), handover.qr_token_hash);
    }

    if (!proofOk) {
      const nextAttempts = Number(handover.otp_attempts || 0) + 1;
      const shouldLock = nextAttempts >= MAX_OTP_ATTEMPTS;
      await dbQuery(
        `UPDATE handovers
         SET otp_attempts = $2,
             otp_locked_until = CASE WHEN $3 THEN NOW() + INTERVAL '24 hours' ELSE otp_locked_until END
         WHERE id = $1`,
        [handover.id, nextAttempts, shouldLock]
      );
      if (shouldLock) {
        throw new ApiHttpError(
          423,
          "OTP_LOCKED",
          "Too many invalid OTP attempts (5 max). Handover locked for 24 hours."
        );
      }
      throw new ApiHttpError(
        400,
        "INVALID_OTP",
        `Verification proof does not match (${MAX_OTP_ATTEMPTS - nextAttempts} attempt(s) remaining).`
      );
    }

    // Atomic single-use redemption guard
    const claimed = await dbQuery<{ id: string }>(
      `UPDATE handovers
       SET used_at = NOW(), holder_confirmed = true, owner_confirmed = true, completed_at = NOW(),
           qr_token = NULL, otp_code = NULL
       WHERE id = $1 AND used_at IS NULL AND completed_at IS NULL
         AND (expires_at IS NULL OR expires_at > NOW())
       RETURNING id`,
      [handover.id]
    );
    if (claimed.rows.length === 0) {
      throw new ApiHttpError(409, "HANDOVER_ALREADY_USED", "Handover token already used or expired.");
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
          body: "Your item recovery case is now closed.",
          link: `/matches/${loaded.match.id}`,
        })
      ),
      writeAuditLog({
        entity: "handover",
        entityId: String(handover.id),
        actor: adminUser.id,
        action: "admin.handover_confirmed",
        after: { match_state: "closed", single_use_redeemed: true },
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
