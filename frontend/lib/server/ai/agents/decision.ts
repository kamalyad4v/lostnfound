import { geminiClient } from "../geminiClient";
import { mockDecisionRationale } from "../mockClient";
import {
  DECISION_SCHEMA,
  DECISION_SYSTEM_PROMPT,
  type DecisionRationaleOutput,
} from "../prompts";

export function decideRoute(params: {
  tier: string;
  finalScore: number | null;
  verificationResult: string | null;
  trustScore: number | null;
  riskScore: number;
  valueTier: string;
  riskEscalateThreshold?: number;
  verificationPass?: number;
  verificationBorderline?: number;
}): string {
  const {
    tier,
    verificationResult,
    trustScore,
    riskScore,
    valueTier,
    riskEscalateThreshold = 0.6,
    verificationPass = 0.75,
    verificationBorderline = 0.5,
  } = params;

  if (tier === "C") return "candidate";
  if (verificationResult === "failed") return "rejected";
  if (verificationResult === "escalated") return "needs_review";

  if (!verificationResult || verificationResult === "pending") {
    return riskScore > riskEscalateThreshold ? "needs_review" : "verifying";
  }
  if (verificationResult === "borderline") return "needs_review";

  if (verificationResult === "passed") {
    if (riskScore > riskEscalateThreshold) return "needs_review";
    if (valueTier === "high") return "needs_review";
    if (trustScore !== null && trustScore < verificationPass) {
      return trustScore >= verificationBorderline ? "needs_review" : "rejected";
    }
    return "verified";
  }
  return "needs_review";
}

export async function runDecisionAgent(params: {
  tier: string;
  finalScore: number | null;
  verificationResult: string | null;
  trustScore: number | null;
  riskScore: number;
  valueTier: string;
}): Promise<{ state: string; rationale: string }> {
  const state = decideRoute(params);
  const out = await geminiClient.generateStructured<DecisionRationaleOutput>({
    namespace: "decision",
    modelTier: "fast",
    systemPrompt: DECISION_SYSTEM_PROMPT,
    userPrompt: `<decision>${JSON.stringify({ ...params, decided_state: state })}</decision>`,
    schema: DECISION_SCHEMA,
    fallbackFn: () =>
      mockDecisionRationale(state, params.tier, params.finalScore, params.riskScore, params.valueTier),
  });
  return { state, rationale: out.rationale };
}
