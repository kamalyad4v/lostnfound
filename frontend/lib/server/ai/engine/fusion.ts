import fusionConfig from "../data/config.json";
import { assignTier } from "./tiers";

export interface SignalEntry {
  score: number | null;
  reason: string;
  available: boolean;
}

export interface FusionResult {
  final_score: number;
  confidence: number;
  raw: number;
  agreement: number;
  coverage: number;
  tier: "A" | "B" | "C";
  rejected: boolean;
  reject_reason: string | null;
  config_version: string;
}

export function loadFusionConfig() {
  return fusionConfig;
}

/** Deterministic weighted signal fusion with agreement boost, conflict penalties, and coverage confidence. */
export function fuseSignals(
  signals: Record<string, SignalEntry>,
  options: {
    colorConflict?: boolean;
    brandConflict?: boolean;
    identifierMismatch?: boolean;
    categoryConflict?: boolean;
    impossibleTimeline?: boolean;
    exactIdentifierMatch?: boolean;
  } = {}
): FusionResult {
  const cfg = fusionConfig;
  const weights = cfg.weights as Record<string, number>;
  const penalties = cfg.penalties;
  const thresholds = cfg.thresholds;
  const version = cfg.config_version || "v1.0";

  if (options.categoryConflict || options.impossibleTimeline) {
    return {
      final_score: 0,
      confidence: 0,
      raw: 0,
      agreement: 0,
      coverage: 0,
      tier: "C",
      rejected: true,
      reject_reason: options.categoryConflict ? "Category conflict" : "Found before lost window",
      config_version: version,
    };
  }

  const available: Record<string, number> = {};
  for (const [name, payload] of Object.entries(signals)) {
    if (name in weights && payload.available && payload.score !== null) {
      available[name] = Number(payload.score);
    }
  }

  const availKeys = Object.keys(available);
  if (availKeys.length === 0) {
    return {
      final_score: 0,
      confidence: 0,
      raw: 0,
      agreement: 0,
      coverage: 0,
      tier: "C",
      rejected: false,
      reject_reason: null,
      config_version: version,
    };
  }

  const availWeightSum = availKeys.reduce((acc, k) => acc + weights[k], 0);
  const totalWeightSum = Object.values(weights).reduce((acc, v) => acc + v, 0);
  const weightedSum = availKeys.reduce((acc, k) => acc + weights[k] * available[k], 0);

  const raw = weightedSum / availWeightSum;
  const agreeingCount = availKeys.filter((k) => available[k] >= thresholds.agreement_cutoff).length;
  const agreement = agreeingCount / availKeys.length;
  let finalScore = raw * (0.85 + 0.15 * agreement);

  if (options.colorConflict) finalScore -= penalties.color_conflict;
  if (options.brandConflict) finalScore -= penalties.brand_conflict;
  if (options.identifierMismatch) finalScore -= penalties.identifier_mismatch;

  finalScore = Math.max(0, Math.min(1, finalScore));
  if (options.exactIdentifierMatch) {
    finalScore = Math.max(finalScore, 0.99);
  }

  const coverage = totalWeightSum > 0 ? availWeightSum / totalWeightSum : 0;
  const confidence = Math.max(0, Math.min(1, finalScore * (0.7 + 0.3 * coverage)));
  const tier = assignTier(finalScore, thresholds.tier_a, thresholds.tier_b);

  return {
    final_score: Number(finalScore.toFixed(4)),
    confidence: Number(confidence.toFixed(4)),
    raw: Number(raw.toFixed(4)),
    agreement: Number(agreement.toFixed(4)),
    coverage: Number(coverage.toFixed(4)),
    tier,
    rejected: false,
    reject_reason: null,
    config_version: version,
  };
}
