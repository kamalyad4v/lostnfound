import { NextRequest, NextResponse } from "next/server";
import { regenerateHandoverTokens } from "@/lib/server/ai/pipeline";
import { writeAuditLog } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { isClaimantOrOwner, loadMatchWithItems, serializeHandover } from "@/lib/server/matchHelpers";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  checkRateLimit,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginIfPresent(req);
    const { id } = await context.params;
    const currentUser = await requireUser(req);
    await checkRateLimit(`handover:regen:${currentUser.id}`, 5, 900);

    const loaded = await loadMatchWithItems(id);
    if (!loaded || !isClaimantOrOwner(loaded, currentUser)) {
      throw new ApiHttpError(403, "FORBIDDEN", "Only the verified owner can regenerate handover credentials.");
    }
    if (!["verified", "handover"].includes(loaded.match.state)) {
      throw new ApiHttpError(400, "INVALID_STATE", "Handover is not active for this match.");
    }

    const rotated = await regenerateHandoverTokens(id);
    if (!rotated) {
      throw new ApiHttpError(409, "HANDOVER_ALREADY_USED", "Handover tokens have already been redeemed.");
    }

    await writeAuditLog({
      entity: "handover",
      entityId: String(rotated.id),
      actor: currentUser.id,
      action: "handover.tokens_regenerated",
    });

    return withSecurityHeaders(
      NextResponse.json(
        serializeHandover(rotated, true, {
          plainOtp: rotated.plain_otp,
          plainQrToken: rotated.plain_qr_token,
        })
      ),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
