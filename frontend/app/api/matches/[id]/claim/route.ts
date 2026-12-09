import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { fuseSignals } from "@/lib/server/ai/engine/fusion";
import { areCategoriesCompatible, computeAllSignals } from "@/lib/server/ai/engine/signals";
import { itemToSignalDict } from "@/lib/server/ai/pipeline";
import { createNotification, writeAuditLog } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  checkRateLimit,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";
import type { DbItem } from "@/lib/server/serializers";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginIfPresent(req);
    const { id } = await context.params;
    const currentUser = await requireUser(req);
    await checkRateLimit(`match:claim:${currentUser.id}`, 10, 3600);
    const foundItem = await dbQueryOne<DbItem>("SELECT * FROM items WHERE id = $1", [id]);
    if (!foundItem || foundItem.type !== "found") {
      throw new ApiHttpError(404, "FOUND_ITEM_NOT_FOUND", "Found item not found.");
    }
    if (foundItem.user_id === currentUser.id) {
      throw new ApiHttpError(400, "OWN_ITEM", "You cannot claim an item you reported as found.");
    }

    const existingClaim = await dbQueryOne<{ id: string }>(
      "SELECT id FROM matches WHERE found_item_id = $1 AND claimant_id = $2",
      [foundItem.id, currentUser.id]
    );
    if (existingClaim) {
      return withSecurityHeaders(NextResponse.json({ match_id: existingClaim.id }), true);
    }

    const lostRes = await dbQuery<DbItem>(
      "SELECT * FROM items WHERE user_id = $1 AND type = 'lost' AND status IN ('open', 'matched')",
      [currentUser.id]
    );
    const matchingLost = lostRes.rows.find((li) =>
      areCategoriesCompatible(li.category, foundItem.category)
    );

    if (matchingLost) {
      const existingPair = await dbQueryOne<{ id: string }>(
        "SELECT id FROM matches WHERE lost_item_id = $1 AND found_item_id = $2",
        [matchingLost.id, foundItem.id]
      );
      if (existingPair) {
        await dbQuery("UPDATE matches SET claimant_id = $2, updated_at = NOW() WHERE id = $1", [
          existingPair.id,
          currentUser.id,
        ]);
        return withSecurityHeaders(NextResponse.json({ match_id: existingPair.id }), true);
      }
    }

    const matchId = crypto.randomUUID();
    let tier = "CLAIM";
    let finalScore: number | null = null;
    let confidence: number | null = null;
    let signalVector: Record<string, unknown> = {};
    let explanation = "Manual ownership claim initiated directly from the Found listing. Verification required.";
    let rationale = "Direct claim without prior lost report; verification required.";
    let cfgVersion = "v1.0";

    if (matchingLost) {
      const { signals, flags } = computeAllSignals(
        itemToSignalDict(matchingLost),
        itemToSignalDict(foundItem)
      );
      const fused = fuseSignals(signals, flags);
      tier = fused.tier;
      finalScore = fused.final_score;
      confidence = fused.confidence;
      signalVector = signals;
      explanation = "Manual claim linked to your existing lost report; ready for ownership verification.";
      rationale = "Claimant initiated verification from Found listing.";
      cfgVersion = fused.config_version;
    }

    await dbQuery(
      `INSERT INTO matches (
         id, lost_item_id, found_item_id, claimant_id, final_score, confidence, tier, state,
         signal_vector, explanation, risk_score, risk_flags, decision_rationale, config_version, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'verifying', $8::jsonb, $9, 0.0, '[]'::jsonb, $10, $11, NOW(), NOW())`,
      [
        matchId,
        matchingLost?.id ?? null,
        foundItem.id,
        currentUser.id,
        finalScore,
        confidence,
        tier,
        JSON.stringify(signalVector),
        explanation,
        rationale,
        cfgVersion,
      ]
    );

    await Promise.all([
      writeAuditLog({
        entity: "match",
        entityId: matchId,
        actor: currentUser.id,
        action: "match.manual_claim_created",
        after: { found_item_id: foundItem.id, tier },
      }),
      foundItem.user_id
        ? createNotification({
            userId: foundItem.user_id,
            type: "claim_started",
            title: "Someone is verifying ownership of your found item",
            body: `A claimant opened verification for the ${foundItem.category} found at ${foundItem.location_node}.`,
            link: `/matches/${matchId}`,
          })
        : Promise.resolve(),
    ]);

    return withSecurityHeaders(NextResponse.json({ match_id: matchId }), true);
  } catch (err) {
    return handleApiError(err);
  }
}
