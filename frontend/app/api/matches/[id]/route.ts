import { NextRequest, NextResponse } from "next/server";
import { getOptionalUser } from "@/lib/server/auth";
import { dbQueryOne } from "@/lib/server/db";
import {
  canViewMatch,
  isClaimantOrOwner,
  loadMatchWithItems,
  serializeHandover,
} from "@/lib/server/matchHelpers";
import { ApiHttpError, handleApiError, withSecurityHeaders } from "@/lib/server/security";
import { sanitizeMatchForViewer } from "@/lib/server/serializers";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const viewer = await getOptionalUser(req);
    const loaded = await loadMatchWithItems(id);
    if (!loaded) throw new ApiHttpError(404, "MATCH_NOT_FOUND", "Match not found.");
    if (!canViewMatch(loaded, viewer)) {
      throw new ApiHttpError(403, "FORBIDDEN", "Please log in as an involved party to view this match.");
    }

    const data: Record<string, unknown> = sanitizeMatchForViewer(
      loaded.match,
      loaded.lostItem,
      loaded.foundItem,
      viewer
    );

    const [verif, handover] = await Promise.all([
      dbQueryOne<{
        id: string;
        result: string;
        trust_score: number | null;
        attempts: number;
        locked_until: Date | null;
      }>("SELECT id, result, trust_score, attempts, locked_until FROM verifications WHERE match_id = $1", [id]),
      dbQueryOne<Record<string, unknown>>("SELECT * FROM handovers WHERE match_id = $1", [id]),
    ]);

    if (verif) {
      data.verification = {
        id: verif.id,
        result: verif.result,
        trust_score: verif.trust_score,
        attempts_left: verif.attempts,
        locked_until: verif.locked_until ? new Date(verif.locked_until).toISOString() : null,
      };
    }

    const showOtp = viewer !== null && isClaimantOrOwner(loaded, viewer);
    if (handover) {
      data.handover = serializeHandover(handover, showOtp);
    }

    const isClaimant = Boolean(
      viewer &&
        (loaded.match.claimant_id === viewer.id ||
          loaded.lostItem?.user_id === viewer.id)
    );
    data.viewer_role_in_match =
      viewer?.role === "admin" ? "admin" : isClaimant ? "claimant" : "finder";

    return withSecurityHeaders(NextResponse.json(data), true);
  } catch (err) {
    return handleApiError(err);
  }
}
