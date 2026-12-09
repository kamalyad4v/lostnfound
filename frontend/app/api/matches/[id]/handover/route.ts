import { NextRequest, NextResponse } from "next/server";
import { runCoordinatorAgent } from "@/lib/server/ai/agents/coordinator";
import { createOrGetHandover } from "@/lib/server/ai/pipeline";
import { requireUser } from "@/lib/server/auth";
import { dbQueryOne } from "@/lib/server/db";
import {
  canViewMatch,
  isClaimantOrOwner,
  loadMatchWithItems,
  serializeHandover,
} from "@/lib/server/matchHelpers";
import { ApiHttpError, handleApiError, withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const currentUser = await requireUser(req);
    const loaded = await loadMatchWithItems(id);
    if (!loaded || !canViewMatch(loaded, currentUser)) {
      throw new ApiHttpError(404, "NOT_FOUND", "Match not found or forbidden.");
    }
    if (!["verified", "handover", "closed"].includes(loaded.match.state)) {
      throw new ApiHttpError(400, "NOT_VERIFIED", "Handover unlocks only after verification is approved.");
    }

    let handover: (Record<string, unknown> & { plain_otp?: string; plain_qr_token?: string }) | null =
      await dbQueryOne<Record<string, unknown>>(
        "SELECT * FROM handovers WHERE match_id = $1",
        [id]
      );
    if (!handover) {
      const coord = await runCoordinatorAgent({
        state: loaded.match.state,
        itemTitle: loaded.foundItem?.title || "Found item",
        location: loaded.foundItem?.location_node || "LIBRARY",
        valueTier: loaded.foundItem?.value_tier || "medium",
      });
      handover = await createOrGetHandover({
        matchId: id,
        foundItem: loaded.foundItem,
        instructions: coord.handover_instructions,
        slots: coord.suggested_slots,
      });
    }

    return withSecurityHeaders(
      NextResponse.json(
        serializeHandover(handover, isClaimantOrOwner(loaded, currentUser), {
          plainOtp: handover.plain_otp,
          plainQrToken: handover.plain_qr_token,
        })
      ),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
