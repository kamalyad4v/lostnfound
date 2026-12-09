import type { SignalEntry } from "../engine/fusion";
import { geminiClient } from "../geminiClient";
import { mockMatcherExplain } from "../mockClient";
import {
  MATCHER_SCHEMA,
  MATCHER_SYSTEM_PROMPT,
  type MatcherOutput,
  sanitizeUntrustedText,
} from "../prompts";

export async function runMatcherAgent(
  lostProfile: Record<string, unknown>,
  foundProfile: Record<string, unknown>,
  signals: Record<string, SignalEntry>,
  finalScore: number
): Promise<MatcherOutput> {
  const safeProfiles = sanitizeUntrustedText(
    JSON.stringify({ lost: lostProfile, found: foundProfile })
  );
  const userPrompt =
    `<profiles>${safeProfiles}</profiles>\n` +
    `<signals>${JSON.stringify({ signals, final_score: finalScore })}</signals>`;
  return geminiClient.generateStructured<MatcherOutput>({
    namespace: "matcher",
    modelTier: "pro",
    systemPrompt: MATCHER_SYSTEM_PROMPT,
    userPrompt,
    schema: MATCHER_SCHEMA,
    fallbackFn: () => mockMatcherExplain(lostProfile, signals, finalScore),
  });
}
