import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createOrGetHandover } from "@/lib/server/ai/pipeline";
import { createNotification, writeAuditLog } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import {
  isClaimantOrOwner,
  loadMatchWithItems,
  serializeHandover,
} from "@/lib/server/matchHelpers";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const ChooseSlotSchema = z.object({ slot: z.string().trim().min(1) });

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginIfPresent(req);
    const { id } = await context.params;
    const currentUser = await requireUser(req);
    const loaded = await loadMatchWithItems(id);
    if (!loaded || !isClaimantOrOwner(loaded, currentUser)) {
      throw new ApiHttpError(403, "FORBIDDEN", "Only the verified owner can choose a pickup slot.");
    }

    const parsed = ChooseSlotSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", "Please select a valid handover slot.");
    }

    const ensured = await createOrGetHandover({ matchId: id, foundItem: loaded.foundItem });
    const updatedRes = await dbQuery<Record<string, unknown>>(
      "UPDATE handovers SET chosen_slot = $2 WHERE id = $1 RETURNING *",
      [ensured.id, parsed.data.slot]
    );
    const handover = updatedRes.rows[0];

    await Promise.all([
      dbQuery("UPDATE matches SET state = 'handover', updated_at = NOW() WHERE id = $1", [id]),
      loaded.lostItem
        ? dbQuery("UPDATE items SET status = 'handover', updated_at = NOW() WHERE id = $1", [loaded.lostItem.id])
        : Promise.resolve(),
      loaded.foundItem
        ? dbQuery("UPDATE items SET status = 'handover', updated_at = NOW() WHERE id = $1", [loaded.foundItem.id])
        : Promise.resolve(),
      writeAuditLog({
        entity: "handover",
        entityId: String(handover.id),
        actor: currentUser.id,
        action: "handover.slot_chosen",
        after: { chosen_slot: parsed.data.slot },
      }),
      loaded.foundItem?.user_id
        ? createNotification({
            userId: loaded.foundItem.user_id,
            type: "handover_scheduled",
            title: "Handover slot scheduled",
            body: `The verified owner selected pickup slot: ${parsed.data.slot} at ${String(handover.location)}.`,
            link: `/matches/${id}`,
          })
        : Promise.resolve(),
    ]);

    return withSecurityHeaders(NextResponse.json(serializeHandover(handover, true)), true);
  } catch (err) {
    return handleApiError(err);
  }
}
