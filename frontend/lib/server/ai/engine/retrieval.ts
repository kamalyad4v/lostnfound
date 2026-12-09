import { getServerConfig } from "../../config";
import { dbQuery } from "../../db";
import type { DbItem } from "../../serializers";
import { areCategoriesCompatible, cosineSimilarity } from "./signals";

/** Stage-1 Retrieval: hard filters + embedding similarity -> Top-K opposite-type candidates. */
export async function retrieveTopCandidates(sourceItem: DbItem, limit = 20): Promise<DbItem[]> {
  const cfg = getServerConfig();
  const oppositeType = sourceItem.type === "lost" ? "found" : "lost";
  const res = await dbQuery<DbItem>(
    `SELECT * FROM items WHERE type = $1 AND status IN ('open', 'matched')`,
    [oppositeType]
  );

  const ranked: Array<{ score: number; item: DbItem }> = [];
  for (const cand of res.rows) {
    if (cand.id === sourceItem.id) continue;
    // Prevent matching a user's own lost/found submissions in production to avoid self-verification bypass
    if (!cfg.DEMO_MODE && sourceItem.user_id && cand.user_id === sourceItem.user_id) {
      continue;
    }
    if (!areCategoriesCompatible(sourceItem.category, cand.category)) continue;

    // Temporal hard filter: found item cannot precede lost window start
    const lost = sourceItem.type === "lost" ? sourceItem : cand;
    const found = sourceItem.type === "found" ? sourceItem : cand;
    if (lost.time_from && found.found_at) {
      const tFrom = new Date(lost.time_from).getTime();
      const fAt = new Date(found.found_at).getTime();
      if (!Number.isNaN(tFrom) && !Number.isNaN(fAt) && fAt < tFrom) {
        continue;
      }
    }

    const textSim = cosineSimilarity(sourceItem.embedding_text, cand.embedding_text) ?? 0.35;
    const imgSim = cosineSimilarity(sourceItem.embedding_image, cand.embedding_image);
    const rankScore = imgSim !== null ? 0.7 * textSim + 0.3 * imgSim : textSim;
    ranked.push({ score: rankScore, item: cand });
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, limit).map((r) => r.item);
}
