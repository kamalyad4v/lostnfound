import { NextRequest, NextResponse } from "next/server";
import { writeAuditLog } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import { finalizeHandoverIfBothConfirmed, loadMatchWithItems } from "@/lib/server/matchHelpers";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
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
    const loaded = await loadMatchWithItems(id);
    if (!loaded || (loaded.foundItem?.user_id !== currentUser.id && currentUser.role !== "admin")) {
      throw new ApiHttpError(
        403,
        "FORBIDDEN",
        "Only the item holder or Security Desk can confirm handover."
      );
    }

    const handover = await dbQueryOne<Record<string, unknown>>(
      "SELECT * FROM handovers WHERE match_id = $1",
      [id]
    );
    if (!handover) throw new ApiHttpError(404, "NOT_FOUND", "Handover not initialized.");

    const updatedRes = await dbQuery<Record<string, unknown>>(
      "UPDATE handovers SET holder_confirmed = true WHERE id = $1 RETURNING *",
      [handover.id]
    );
    const updated = updatedRes.rows[0];
    const matchState = await finalizeHandoverIfBothConfirmed(loaded, updated);
    await writeAuditLog({
      entity: "handover",
      entityId: String(updated.id),
      actor: currentUser.id,
      action: "handover.holder_confirmed",
    });

    return withSecurityHeaders(
      NextResponse.json({
        holder_confirmed: Boolean(updated.holder_confirmed),
        owner_confirmed: Boolean(updated.owner_confirmed),
        match_state: matchState,
      }),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
