import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runCoordinatorAgent } from "@/lib/server/ai/agents/coordinator";
import { createOrGetHandover } from "@/lib/server/ai/pipeline";
import { createNotification, writeAuditLog } from "@/lib/server/audit";
import { requireAdmin } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import { loadMatchWithItems } from "@/lib/server/matchHelpers";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const DecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  reason: z.string().trim().min(2).max(500),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginIfPresent(req);
    const { id } = await context.params;
    const adminUser = await requireAdmin(req);
    const loaded = await loadMatchWithItems(id);
    if (!loaded) throw new ApiHttpError(404, "NOT_FOUND", "Match not found.");

    const parsed = DecisionSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid decision payload.");
    }

    const prev = loaded.match.state;
    const nextState = parsed.data.decision === "approve" ? "verified" : "rejected";

    if (nextState === "verified") {
      const coord = await runCoordinatorAgent({
        state: "verified",
        itemTitle: loaded.foundItem?.title || "Found item",
        location: loaded.foundItem?.location_node || "LIBRARY",
        valueTier: loaded.foundItem?.value_tier || "medium",
      });
      await createOrGetHandover({
        matchId: id,
        foundItem: loaded.foundItem,
        instructions: coord.handover_instructions,
        slots: coord.suggested_slots,
      });
    }

    const recipients = [
      ...new Set(
        [loaded.match.claimant_id, loaded.lostItem?.user_id].filter((x): x is string => Boolean(x))
      ),
    ];

    await Promise.all([
      dbQuery(
        "UPDATE matches SET state = $2, decision_rationale = $3, updated_at = NOW() WHERE id = $1",
        [id, nextState, `Admin (${adminUser.email}): ${parsed.data.reason}`]
      ),
      writeAuditLog({
        entity: "match",
        entityId: id,
        actor: adminUser.id,
        action: `admin.${parsed.data.decision}`,
        before: { state: prev },
        after: { state: nextState },
        reason: parsed.data.reason,
      }),
      ...recipients.map((uid) =>
        createNotification({
          userId: uid,
          type: nextState === "verified" ? "admin_approved" : "admin_rejected",
          title: nextState === "verified" ? "Security Desk approved your claim" : "Claim rejected by Security Desk",
          body:
            nextState === "verified"
              ? `Reason: ${parsed.data.reason}. Pick your handover slot now.`
              : `Reason: ${parsed.data.reason}.`,
          link: `/matches/${id}`,
        })
      ),
    ]);

    return withSecurityHeaders(NextResponse.json({ id, state: nextState }), true);
  } catch (err) {
    return handleApiError(err);
  }
}
