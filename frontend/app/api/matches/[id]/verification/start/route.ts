import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { runVerificationGenerate } from "@/lib/server/ai/agents/verification";
import { computeRiskScore } from "@/lib/server/ai/engine/risk";
import { writeAuditLog } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import { isClaimantOrOwner, loadMatchWithItems } from "@/lib/server/matchHelpers";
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
    await checkRateLimit(`verif:start:${currentUser.id}`, 10, 3600);
    const loaded = await loadMatchWithItems(id);
    if (!loaded) throw new ApiHttpError(404, "NOT_FOUND", "Match not found.");
    if (!isClaimantOrOwner(loaded, currentUser)) {
      throw new ApiHttpError(403, "FORBIDDEN", "Only the owner/claimant can verify this match.");
    }

    let verif = await dbQueryOne<{
      id: string;
      questions_json: Array<{ id: string; type: string; question: string; expected_answer?: string; is_decoy?: boolean }>;
      attempts: number;
      locked_until: Date | null;
      result: string;
    }>("SELECT * FROM verifications WHERE match_id = $1", [id]);

    if (verif?.locked_until && new Date(verif.locked_until).getTime() > Date.now()) {
      throw new ApiHttpError(
        423,
        "VERIFICATION_LOCKED",
        "Too many failed verification attempts. Locked for 24 hours and escalated to Security Desk."
      );
    }

    if (!verif) {
      const { riskScore, flags } = await computeRiskScore({
        claimant: currentUser,
        foundItem: loaded.foundItem,
      });

      const hiddenProfile: Record<string, unknown> = { ...(loaded.foundItem?.hidden_profile || {}) };
      if (!hiddenProfile.identifiers) hiddenProfile.identifiers = loaded.foundItem?.identifiers || [];
      const gen = await runVerificationGenerate(hiddenProfile, loaded.foundItem?.public_profile || {});

      const verifId = crypto.randomUUID();
      const inserted = await dbQuery<typeof verif & { id: string }>(
        `INSERT INTO verifications (
           id, match_id, claimant_id, questions_json, answers_json, grades_json,
           attempts, clarifying_used, result, started_at, updated_at
         )
         VALUES ($1, $2, $3, $4::jsonb, '[]'::jsonb, '[]'::jsonb, 3, false, 'pending', NOW(), NOW())
         RETURNING *`,
        [verifId, id, currentUser.id, JSON.stringify(gen.questions)]
      );
      verif = inserted.rows[0];

      await Promise.all([
        dbQuery(
          `UPDATE matches
           SET risk_score = $2, risk_flags = $3::jsonb,
               state = CASE WHEN state = 'candidate' THEN 'verifying' ELSE state END,
               updated_at = NOW()
           WHERE id = $1`,
          [id, riskScore, JSON.stringify(flags)]
        ),
        writeAuditLog({
          entity: "verification",
          entityId: id,
          actor: "verification_agent",
          action: "verification.started",
          after: { question_count: gen.questions.length, risk_score: riskScore },
        }),
      ]);
    }

    const publicQuestions = (verif!.questions_json || []).map((q) => ({
      id: q.id,
      type: q.type,
      question: q.question,
    }));

    return withSecurityHeaders(
      NextResponse.json({
        verification_id: verif!.id,
        match_id: id,
        attempts_left: verif!.attempts,
        locked_until: verif!.locked_until ? new Date(verif!.locked_until).toISOString() : null,
        result: verif!.result,
        questions: publicQuestions,
      }),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
