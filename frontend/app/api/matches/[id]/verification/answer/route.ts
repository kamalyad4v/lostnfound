import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runCoordinatorAgent } from "@/lib/server/ai/agents/coordinator";
import { decideRoute } from "@/lib/server/ai/agents/decision";
import { runVerificationGrade } from "@/lib/server/ai/agents/verification";
import { computeRiskScore } from "@/lib/server/ai/engine/risk";
import { createNotification, writeAuditLog } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import { createOrGetHandover } from "@/lib/server/ai/pipeline";
import { isClaimantOrOwner, loadMatchWithItems, serializeHandover } from "@/lib/server/matchHelpers";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  checkRateLimit,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

const AnswerSchema = z.object({
  answers: z.array(z.object({ id: z.string(), answer: z.string() })),
  elapsed_seconds: z.number().optional().nullable(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginIfPresent(req);
    const { id } = await context.params;
    const currentUser = await requireUser(req);
    await checkRateLimit(`verif:answer:${currentUser.id}:${id}`, 10, 3600);

    const parsed = AnswerSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", "Invalid verification answers payload.");
    }

    const loaded = await loadMatchWithItems(id);
    if (!loaded) throw new ApiHttpError(404, "NOT_FOUND", "Match not found.");
    if (!isClaimantOrOwner(loaded, currentUser)) {
      throw new ApiHttpError(403, "FORBIDDEN", "Only the owner/claimant can verify this match.");
    }

    const verif = await dbQueryOne<{
      id: string;
      questions_json: Array<{ id: string; type: string; question: string; expected_answer?: string; is_decoy?: boolean }>;
      grades_json: Array<Record<string, unknown>>;
      trust_score: number | null;
      attempts: number;
      clarifying_used: boolean;
      locked_until: Date | null;
      result: string;
      started_at: Date;
    }>("SELECT * FROM verifications WHERE match_id = $1", [id]);

    if (!verif) throw new ApiHttpError(400, "NOT_STARTED", "Start verification first.");
    if (verif.locked_until && new Date(verif.locked_until).getTime() > Date.now()) {
      throw new ApiHttpError(423, "VERIFICATION_LOCKED", "Verification is locked for 24 hours.");
    }

    if (verif.result === "passed") {
      return withSecurityHeaders(
        NextResponse.json({
          trust_score: verif.trust_score ?? 1.0,
          result: "passed",
          attempts_left: verif.attempts,
          locked_until: null,
          next: "handover",
          grades: verif.grades_json || [],
          match_state: loaded.match.state,
        }),
        true
      );
    }

    const answerMap: Record<string, string> = {};
    for (const a of parsed.data.answers) answerMap[a.id] = a.answer;
    const questions = verif.questions_json || [];

    const elapsed =
      parsed.data.elapsed_seconds ??
      (verif.started_at ? (Date.now() - new Date(verif.started_at).getTime()) / 1000 : null);

    const { riskScore, flags: riskFlags } = await computeRiskScore({
      claimant: currentUser,
      foundItem: loaded.foundItem,
      answersText: Object.values(answerMap),
      elapsedSeconds: elapsed,
    });

    const gradeOut = await runVerificationGrade(questions, answerMap);
    const gradeById = new Map(gradeOut.grades.map((g) => [g.id, g]));

    let decoyPassed = true;
    const nonDecoyScores: number[] = [];
    const gradesDump: Array<Record<string, unknown>> = [];

    for (const q of questions) {
      const g = gradeById.get(q.id);
      const sc = g ? Number(g.score) : 0;
      const note = g ? g.note : "Not graded";
      if (q.is_decoy) {
        if (sc < 1) decoyPassed = false;
      } else {
        nonDecoyScores.push(sc);
      }
      gradesDump.push({ id: q.id, score: sc, note, is_decoy: Boolean(q.is_decoy) });
    }

    const trustScore = Number(
      (nonDecoyScores.reduce((a, b) => a + b, 0) / Math.max(1, nonDecoyScores.length)).toFixed(3)
    );

    let nextAction = "retry";
    let clarifyingQuestion: { id: string; type: string; question: string } | null = null;
    let result = verif.result;
    let attempts = verif.attempts;
    let lockedUntil: Date | null = verif.locked_until;
    let clarifyingUsed = Boolean(verif.clarifying_used);
    let updatedQuestions = questions;
    let matchState = loaded.match.state;
    let initialHandover: ReturnType<typeof serializeHandover> | null = null;

    if (decoyPassed && trustScore >= 0.75) {
      result = "passed";
      matchState = decideRoute({
        tier: loaded.match.tier,
        finalScore: loaded.match.final_score,
        verificationResult: "passed",
        trustScore,
        riskScore,
        valueTier: loaded.foundItem?.value_tier || "medium",
      });

      if (matchState === "verified") {
        const coord = await runCoordinatorAgent({
          state: matchState,
          itemTitle: loaded.foundItem?.title || "Found item",
          location: loaded.foundItem?.location_node || "LIBRARY",
          valueTier: loaded.foundItem?.value_tier || "medium",
        });
        const createdHandover = await createOrGetHandover({
          matchId: loaded.match.id,
          foundItem: loaded.foundItem,
          instructions: coord.handover_instructions,
          slots: coord.suggested_slots,
        });
        initialHandover = serializeHandover(createdHandover, true, {
          plainOtp: createdHandover.plain_otp,
          plainQrToken: createdHandover.plain_qr_token,
        });
        nextAction = "handover";
        await Promise.all([
          createNotification({
            userId: currentUser.id,
            type: "verification_passed",
            title: "Ownership verified!",
            body: "Choose your pickup slot to receive your handover QR code & OTP.",
            link: `/matches/${loaded.match.id}`,
          }),
          loaded.foundItem?.user_id
            ? createNotification({
                userId: loaded.foundItem.user_id,
                type: "owner_verified",
                title: "Owner verified for your found item",
                body: "The claimant passed verification. Handover coordination is ready.",
                link: `/matches/${loaded.match.id}`,
              })
            : Promise.resolve(),
        ]);
      } else {
        nextAction = "human_review";
        await createNotification({
          userId: currentUser.id,
          type: "needs_review",
          title: "Verification passed – Security Desk review queued",
          body: "Because this is a high-value/flagged item, Security Desk will confirm handover shortly.",
          link: `/matches/${loaded.match.id}`,
        });
      }
    } else if (decoyPassed && trustScore >= 0.5 && trustScore < 0.75 && !clarifyingUsed) {
      clarifyingUsed = true;
      result = "borderline";
      const hp = loaded.foundItem?.hidden_profile || {};
      const expectedParts = [
        String(hp.brand || ""),
        ...((Array.isArray(hp.marks) ? hp.marks : []).map(String)),
        ...((Array.isArray(hp.contents) ? hp.contents : []).map(String)),
      ].filter(Boolean);
      const extra = {
        id: "q_clarify",
        type: "appearance",
        question:
          "Your answers were close! Please share one more specific detail (brand, exact pocket item, or mark location).",
        expected_answer: expectedParts.join(", "),
        is_decoy: false,
      };
      updatedQuestions = [...questions, extra];
      clarifyingQuestion = { id: extra.id, type: extra.type, question: extra.question };
      matchState = "verifying";
      nextAction = "clarify";
    } else {
      attempts = Math.max(0, attempts - 1);
      if (attempts === 0) {
        lockedUntil = new Date(Date.now() + 24 * 3_600_000);
        result = "escalated";
        matchState = "needs_review";
        nextAction = "locked";
        await createNotification({
          userId: currentUser.id,
          type: "verification_failed",
          title: "Verification locked (24h)",
          body: "Maximum attempts reached. This case has been escalated to the Security Desk.",
          link: `/matches/${loaded.match.id}`,
        });
      } else {
        result = "failed";
        matchState = "verifying";
        nextAction = "retry";
      }
    }

    await Promise.all([
      dbQuery(
        `UPDATE verifications
         SET answers_json = $2::jsonb, grades_json = $3::jsonb, trust_score = $4,
             attempts = $5, clarifying_used = $6, locked_until = $7, result = $8,
             questions_json = $9::jsonb, updated_at = NOW()
         WHERE id = $1`,
        [
          verif.id,
          JSON.stringify(Object.entries(answerMap).map(([k, v]) => ({ id: k, answer: v }))),
          JSON.stringify(gradesDump),
          trustScore,
          attempts,
          clarifyingUsed,
          lockedUntil,
          result,
          JSON.stringify(updatedQuestions),
        ]
      ),
      dbQuery(
        "UPDATE matches SET risk_score = $2, risk_flags = $3::jsonb, state = $4, updated_at = NOW() WHERE id = $1",
        [loaded.match.id, riskScore, JSON.stringify(riskFlags), matchState]
      ),
      writeAuditLog({
        entity: "verification",
        entityId: verif.id,
        actor: currentUser.id,
        action: "verification.answered",
        after: {
          trust_score: trustScore,
          decoy_passed: decoyPassed,
          result,
          attempts_left: attempts,
          match_state: matchState,
        },
      }),
    ]);

    return withSecurityHeaders(
      NextResponse.json({
        trust_score: trustScore,
        result,
        attempts_left: attempts,
        locked_until: lockedUntil ? lockedUntil.toISOString() : null,
        next: nextAction,
        grades: gradesDump,
        clarifying_question: clarifyingQuestion,
        match_state: matchState,
        handover: initialHandover,
      }),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
