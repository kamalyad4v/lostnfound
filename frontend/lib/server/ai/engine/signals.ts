import { fuzzRatio, fuzzTokenSetRatio } from "./fuzzy";
import { getPriorProbability, shortestWalkingDistance } from "./geo";
import type { SignalEntry } from "./fusion";

export interface SignalItemData {
  id: string;
  type: "lost" | "found";
  title: string;
  description: string;
  category: string;
  color: string | null;
  brand: string | null;
  location_node: string;
  location_text?: string | null;
  time_from?: Date | string | null;
  time_to?: Date | string | null;
  found_at?: Date | string | null;
  marks: string[];
  contents: string[];
  identifiers: Array<Record<string, unknown> | string>;
  photos: string[];
  value_tier: string;
  embedding_text: number[] | null;
  embedding_image: number[] | null;
}

export interface SignalFlags {
  colorConflict: boolean;
  brandConflict: boolean;
  identifierMismatch: boolean;
  categoryConflict: boolean;
  impossibleTimeline: boolean;
  exactIdentifierMatch: boolean;
}

const COMPATIBLE_CATEGORIES: Record<string, Set<string>> = {
  wallet: new Set(["wallet", "id_card", "bag", "other"]),
  phone: new Set(["phone", "charger", "other"]),
  earphones: new Set(["earphones", "other"]),
  laptop: new Set(["laptop", "bag", "other"]),
  charger: new Set(["charger", "other"]),
  keys: new Set(["keys", "other"]),
  id_card: new Set(["id_card", "wallet", "other"]),
  bag: new Set(["bag", "laptop", "book", "other"]),
  bottle: new Set(["bottle", "other"]),
  book: new Set(["book", "bag", "stationery", "other"]),
  stationery: new Set(["stationery", "book", "calculator", "other"]),
  calculator: new Set(["calculator", "stationery", "other"]),
  watch: new Set(["watch", "other"]),
  glasses: new Set(["glasses", "other"]),
  clothing: new Set(["clothing", "bag", "other"]),
  umbrella: new Set(["umbrella", "other"]),
  other: new Set([
    "wallet", "phone", "earphones", "laptop", "charger", "keys", "id_card",
    "bag", "bottle", "book", "stationery", "calculator", "watch", "glasses",
    "clothing", "umbrella", "other",
  ]),
};

const COLOR_GROUPS: Array<Set<string>> = [
  new Set(["black", "charcoal", "dark"]),
  new Set(["navy", "blue", "dark blue", "royalblue", "sky blue"]),
  new Set(["red", "maroon", "crimson"]),
  new Set(["white", "silver", "cream", "ivory", "off-white"]),
  new Set(["grey", "gray", "graphite", "space grey"]),
  new Set(["brown", "tan", "khaki", "beige"]),
  new Set(["green", "olive", "teal"]),
];

export function areCategoriesCompatible(catA: string, catB: string): boolean {
  const a = (catA || "other").toLowerCase();
  const b = (catB || "other").toLowerCase();
  if (a === b) return true;
  return Boolean(
    COMPATIBLE_CATEGORIES[a]?.has(b) || COMPATIBLE_CATEGORIES[b]?.has(a)
  );
}

function colorsMatch(c1?: string | null, c2?: string | null): [boolean, boolean] {
  if (!c1 || !c2) return [false, false];
  const a = c1.trim().toLowerCase();
  const b = c2.trim().toLowerCase();
  if (a === b) return [true, false];
  for (const grp of COLOR_GROUPS) {
    if (grp.has(a) && grp.has(b)) return [true, false];
  }
  return [false, true];
}

export function cosineSimilarity(vecA?: number[] | null, vecB?: number[] | null): number | null {
  if (!vecA || !vecB || vecA.length === 0 || vecA.length !== vecB.length) return null;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const na = Math.sqrt(normA);
  const nb = Math.sqrt(normB);
  if (na === 0 || nb === 0) return null;
  return Math.max(0, Math.min(1, dot / (na * nb)));
}

function parseDateOrNull(val?: Date | string | null): Date | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Compute the 8 deterministic matching signals + conflict/fast-path flags. */
export function computeAllSignals(
  lost: SignalItemData,
  found: SignalItemData,
  options: { visionCompareScore?: number | null; visionCompareReason?: string | null } = {}
): { signals: Record<string, SignalEntry>; flags: SignalFlags } {
  const flags: SignalFlags = {
    categoryConflict: false,
    colorConflict: false,
    brandConflict: false,
    identifierMismatch: false,
    exactIdentifierMatch: false,
    impossibleTimeline: false,
  };

  const catL = (lost.category || "other").toLowerCase();
  const catF = (found.category || "other").toLowerCase();
  if (!areCategoriesCompatible(catL, catF)) {
    flags.categoryConflict = true;
  }

  // 1. Visual signal
  let visualSig: SignalEntry;
  if (lost.photos.length > 0 && found.photos.length > 0) {
    if (options.visionCompareScore !== undefined && options.visionCompareScore !== null) {
      const score = Number(Math.max(0, Math.min(1, options.visionCompareScore)).toFixed(3));
      visualSig = {
        score,
        reason: options.visionCompareReason || "Vision comparison across uploaded photos",
        available: true,
      };
    } else {
      const imgCos = cosineSimilarity(lost.embedding_image, found.embedding_image);
      visualSig = {
        score: Number((imgCos ?? 0.55).toFixed(3)),
        reason: "Image embedding similarity",
        available: true,
      };
    }
  } else {
    visualSig = { score: null, reason: "Photo missing on one or both reports", available: false };
  }

  // 2. Text / semantic signal
  const embCos = cosineSimilarity(lost.embedding_text, found.embedding_text);
  const normEmb = embCos ?? 0.45;
  const attrScores: number[] = [];
  const attrReasons: string[] = [];

  if (catL === catF) {
    attrScores.push(1.0);
    attrReasons.push(`same category (${catL})`);
  } else if (areCategoriesCompatible(catL, catF)) {
    attrScores.push(0.6);
    attrReasons.push(`compatible categories (${catL}/${catF})`);
  } else {
    attrScores.push(0.0);
    attrReasons.push(`category mismatch (${catL} vs ${catF})`);
  }

  const [cMatch, cConflict] = colorsMatch(lost.color, found.color);
  if (cMatch) {
    attrScores.push(1.0);
    attrReasons.push("matching color");
  } else if (cConflict) {
    flags.colorConflict = true;
    attrScores.push(0.1);
    attrReasons.push(`color conflict (${lost.color} vs ${found.color})`);
  }

  const bL = (lost.brand || "").trim().toLowerCase();
  const bF = (found.brand || "").trim().toLowerCase();
  if (bL && bF) {
    if (bL === bF || fuzzRatio(bL, bF) >= 85) {
      attrScores.push(1.0);
      attrReasons.push(`matching brand (${lost.brand})`);
    } else {
      flags.brandConflict = true;
      attrScores.push(0.15);
      attrReasons.push(`brand conflict (${lost.brand} vs ${found.brand})`);
    }
  }

  const marksL = [...(lost.marks || []), ...(lost.contents || [])].join(" ").trim().toLowerCase();
  const marksF = [...(found.marks || []), ...(found.contents || [])].join(" ").trim().toLowerCase();
  if (marksL && marksF) {
    const mRatio = fuzzTokenSetRatio(marksL, marksF) / 100;
    attrScores.push(mRatio);
    if (mRatio >= 0.65) attrReasons.push("marks/contents align");
  }

  const descL = `${lost.title} ${lost.description}`.toLowerCase();
  const descF = `${found.title} ${found.description}`.toLowerCase();
  attrScores.push(fuzzTokenSetRatio(descL, descF) / 100);

  const attrAvg = attrScores.reduce((a, b) => a + b, 0) / Math.max(1, attrScores.length);
  const textScore = Number(Math.max(0, Math.min(1, 0.5 * normEmb + 0.5 * attrAvg)).toFixed(3));
  const textSig: SignalEntry = {
    score: textScore,
    reason: attrReasons.slice(0, 3).join(", ") || "Semantic text & attribute similarity",
    available: true,
  };

  // 3. OCR / identifier signal
  const extractVals = (arr: Array<Record<string, unknown> | string>) =>
    arr
      .map((i) => (typeof i === "string" ? i : String(i?.value || "")).trim().toUpperCase())
      .filter(Boolean);
  const idsL = extractVals(lost.identifiers || []);
  const idsF = extractVals(found.identifiers || []);

  let ocrSig: SignalEntry;
  if (idsL.length > 0 && idsF.length > 0) {
    let bestRatio = 0;
    let exact = false;
    for (const il of idsL) {
      for (const ifd of idsF) {
        if (il === ifd) {
          exact = true;
          bestRatio = 1.0;
          break;
        }
        const r = fuzzRatio(il, ifd) / 100;
        if (r > bestRatio) bestRatio = r;
      }
      if (exact) break;
    }
    if (exact) {
      flags.exactIdentifierMatch = true;
      ocrSig = { score: 1.0, reason: `Exact identifier match (${idsL[0]})`, available: true };
    } else if (bestRatio >= 0.85) {
      ocrSig = { score: Number(bestRatio.toFixed(3)), reason: "Close identifier/OCR match", available: true };
    } else {
      flags.identifierMismatch = true;
      ocrSig = { score: 0.0, reason: `Identifier mismatch (${idsL[0]} vs ${idsF[0]})`, available: true };
    }
  } else {
    const oneSide = idsL.length > 0 ? idsL : idsF;
    const otherText = idsL.length > 0 ? `${descF} ${marksF}` : `${descL} ${marksL}`;
    const matchedInText = oneSide.some((val) => otherText.includes(val.toLowerCase()));
    if (oneSide.length > 0 && matchedInText) {
      flags.exactIdentifierMatch = true;
      ocrSig = { score: 0.96, reason: `Identifier (${oneSide[0]}) confirmed in item text`, available: true };
    } else {
      ocrSig = { score: null, reason: "No comparable identifiers on both reports", available: false };
    }
  }

  // 4. Geo signal (Dijkstra walking distance on campus.json)
  const distM = shortestWalkingDistance(lost.location_node, found.location_node);
  const geoSig: SignalEntry =
    distM !== null
      ? {
          score: distM === 0 ? 1.0 : Number(Math.exp(-distM / 150).toFixed(3)),
          reason:
            distM === 0
              ? `Same location (${lost.location_node})`
              : `~${Math.round(distM)}m walk (${lost.location_node} to ${found.location_node})`,
          available: true,
        }
      : { score: null, reason: "Unknown campus node", available: false };

  // 5. Temporal signal
  const tFrom = parseDateOrNull(lost.time_from);
  const tTo = parseDateOrNull(lost.time_to) || tFrom;
  const fAt = parseDateOrNull(found.found_at);
  let tempSig: SignalEntry;
  if (tFrom && fAt) {
    if (fAt.getTime() < tFrom.getTime()) {
      flags.impossibleTimeline = true;
      tempSig = { score: 0.0, reason: "Found timestamp precedes lost window start", available: true };
    } else {
      const refTo = tTo || tFrom;
      const gapHours = Math.max(0, (fAt.getTime() - refTo.getTime()) / 3_600_000);
      tempSig = {
        score: Number(Math.exp(-gapHours / 12).toFixed(3)),
        reason: gapHours === 0 ? "Found within lost window" : `Found ${gapHours.toFixed(1)}h after last-seen window`,
        available: true,
      };
    }
  } else {
    tempSig = { score: null, reason: "Missing timeline window", available: false };
  }

  // 6 & 7. Reserved MVP slots
  const registrySig: SignalEntry = {
    score: null,
    reason: "Device/tag registry not connected in MVP",
    available: false,
  };
  const evidenceSig: SignalEntry = {
    score: null,
    reason: "Gate/CCTV presence logs not connected in MVP",
    available: false,
  };

  // 8. Prior signal
  const priorVal = Number(getPriorProbability(catL, found.location_node || lost.location_node).toFixed(3));
  const priorSig: SignalEntry = {
    score: priorVal,
    reason: `Historical hotspot rate for ${catL} at ${found.location_node || lost.location_node}`,
    available: true,
  };

  return {
    signals: {
      visual: visualSig,
      text: textSig,
      ocr: ocrSig,
      geo: geoSig,
      temporal: tempSig,
      registry: registrySig,
      evidence: evidenceSig,
      prior: priorSig,
    },
    flags,
  };
}
