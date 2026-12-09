import { dbQuery } from "../../db";
import type { DbUser } from "../../auth";
import type { DbItem } from "../../serializers";

function tokens(text: string): Set<string> {
  const matches = text.toLowerCase().match(/[a-z0-9]+/g) || [];
  return new Set(matches.filter((t) => t.length > 2));
}

/** Deterministic fraud & abuse risk scoring (0-1). Risk > 0.60 forces human review. */
export async function computeRiskScore(params: {
  claimant: DbUser | null;
  foundItem: DbItem | null;
  answersText?: string[];
  elapsedSeconds?: number | null;
}): Promise<{ riskScore: number; flags: string[] }> {
  const { claimant, foundItem, answersText, elapsedSeconds } = params;
  if (!claimant) return { riskScore: 0, flags: [] };

  let risk = 0;
  const flags: string[] = [];

  // 1. Many claims by one account in 1 hour (+0.25)
  const oneHourRes = await dbQuery<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM verifications
     WHERE claimant_id = $1 AND started_at >= NOW() - INTERVAL '1 hour'`,
    [claimant.id]
  );
  if (Number(oneHourRes.rows[0]?.cnt || 0) >= 3) {
    risk += 0.25;
    flags.push("high_claim_velocity");
  }

  // 2. Answers copying public listing wording (+0.25)
  if (answersText && answersText.length > 0 && foundItem) {
    const pub = foundItem.public_profile || {};
    const pubText = `${foundItem.category} ${foundItem.color || ""} ${String(pub.public_description || "")}`;
    const pubToks = tokens(pubText);
    const ansToks = tokens(answersText.join(" "));
    if (ansToks.size >= 4 && pubToks.size > 0) {
      let common = 0;
      for (const t of ansToks) if (pubToks.has(t)) common++;
      if (common / ansToks.size >= 0.7) {
        risk += 0.25;
        flags.push("answers_echo_public_listing");
      }
    }
  }

  // 3. Very fast pasted answers (+0.10)
  if (elapsedSeconds !== undefined && elapsedSeconds !== null && elapsedSeconds < 4 && answersText && answersText.length > 0) {
    risk += 0.1;
    flags.push("very_fast_answers");
  }

  // 4. Account younger than 24h claiming high-value item (+0.20)
  const createdMs = new Date(claimant.created_at).getTime();
  const valueTier = foundItem?.value_tier || "medium";
  if (!Number.isNaN(createdMs) && Date.now() - createdMs < 86_400_000 && valueTier === "high") {
    risk += 0.2;
    flags.push("new_account_high_value");
  }

  // 5. Previous rejected claims (+0.20)
  const priorFailed = await dbQuery<{ id: string }>(
    `SELECT id FROM verifications WHERE claimant_id = $1 AND result IN ('failed', 'escalated') LIMIT 1`,
    [claimant.id]
  );
  if (priorFailed.rows.length > 0) {
    risk += 0.2;
    flags.push("previous_rejected_claims");
  }

  // 6. Registered name mismatching printed/engraved name on item (+0.30)
  if (foundItem && Array.isArray(foundItem.identifiers)) {
    for (const ident of foundItem.identifiers) {
      if (ident && typeof ident === "object" && ident.kind === "name") {
        const idName = String(ident.value || "").trim().toLowerCase();
        const userName = claimant.name.trim().toLowerCase();
        if (idName && userName) {
          const idParts = new Set(idName.split(/\s+/));
          const userParts = userName.split(/\s+/);
          const overlap = userParts.some((p) => idParts.has(p));
          if (!overlap && !userName.includes(idName) && !idName.includes(userName)) {
            risk += 0.3;
            flags.push("id_name_mismatch");
            break;
          }
        }
      }
    }
  }

  return {
    riskScore: Number(Math.min(1, risk).toFixed(3)),
    flags,
  };
}
