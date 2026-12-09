import crypto from "node:crypto";
import sharp from "sharp";
import { fuzzTokenSetRatio } from "./engine/fuzzy";
import type { SignalEntry } from "./engine/fusion";
import type {
  CategoryEnum,
  CoordinatorOutput,
  DecisionRationaleOutput,
  IdentifierItem,
  IntakeOutput,
  MatcherOutput,
  VerificationGenerateOutput,
  VerificationGradeItem,
  VerificationGradeOutput,
  VerificationQuestionItem,
  VisionCompareOutput,
  VisionDescribeOutput,
} from "./prompts";

const CATEGORY_SYNONYMS: Record<string, CategoryEnum> = {
  wallet: "wallet", purse: "wallet", bifold: "wallet",
  earbuds: "earphones", earphones: "earphones", airdopes: "earphones", airpods: "earphones", headphones: "earphones",
  calculator: "calculator", calc: "calculator", "fx-991ex": "calculator", scientific: "calculator",
  backpack: "bag", bag: "bag", rucksack: "bag",
  phone: "phone", smartphone: "phone", iphone: "phone",
  charger: "charger", adapter: "charger", magsafe: "charger",
  keys: "keys", key: "keys", fob: "keys",
  id_card: "id_card", "id card": "id_card",
  bottle: "bottle", flask: "bottle", tumbler: "bottle",
  laptop: "laptop", macbook: "laptop", notebook: "book",
  book: "book", hoodie: "clothing", jacket: "clothing", shirt: "clothing",
  specs: "glasses", glasses: "glasses", watch: "watch", umbrella: "umbrella",
};

const COLOR_WORDS = new Set([
  "black", "navy", "dark blue", "blue", "red", "white", "silver", "grey", "gray",
  "brown", "tan", "green", "yellow", "pink", "orange", "purple",
]);

const BRAND_WORDS = new Set([
  "fastrack", "boat", "casio", "hp", "dell", "apple", "samsung", "nike",
  "hyundai", "sony", "jbl", "oneplus", "wildcraft", "puma", "lenovo", "milton",
]);

function normalizeColor(raw?: string | null): string | null {
  if (!raw) return null;
  const val = raw.trim().toLowerCase();
  if (!val) return null;
  if (["dark blue", "navy blue"].includes(val)) return "navy";
  if (["grey", "space grey", "charcoal"].includes(val)) return "grey";
  return val;
}

function detectCategory(text: string, fallback?: string | null): CategoryEnum {
  if (fallback && fallback !== "other") return fallback as CategoryEnum;
  const low = text.toLowerCase();
  for (const [kw, cat] of Object.entries(CATEGORY_SYNONYMS)) {
    if (low.includes(kw)) return cat;
  }
  return (fallback as CategoryEnum) || "other";
}

function extractIdentifiers(text: string): IdentifierItem[] {
  const found: IdentifierItem[] = [];
  const seen = new Set<string>();
  const add = (kind: IdentifierItem["kind"], val: string) => {
    const clean = val.trim().toUpperCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      found.push({ kind, value: clean });
    }
  };
  for (const m of text.match(/\b(?:[0-9]{2,4}[A-Za-z]{1,3}[0-9A-Za-z\-]{2,8}|AU[0-9]{4,8})\b/g) || []) {
    add("id_no", m);
  }
  for (const m of text.matchAll(/(?:engraved|printed|initials?|name)\s*(?:is|:)?\s*["']?([A-Za-z][A-Za-z\s.]{1,24})["']?/gi)) {
    const val = (m[1] || "").trim().replace(/^["']|["']$/g, "");
    if (val && !["on", "the", "back", "side", "inside"].includes(val.toLowerCase())) {
      add("name", val);
    }
  }
  for (const m of text.matchAll(/["']([A-Z0-9\-.]{3,20})["']/g)) {
    add("name", m[1]);
  }
  for (const m of text.matchAll(/(?:serial|imei|s\/n)\s*(?:no\.?|#|:)?\s*([A-Za-z0-9\-]{4,20})/gi)) {
    add("serial", m[1]);
  }
  return found;
}

export function mockIntake(reportText: string, formFields: Record<string, unknown>): IntakeOutput {
  const combined = [
    formFields.title, formFields.description, formFields.marks_text,
    formFields.contents_text, formFields.identifiers_text, reportText,
  ].filter(Boolean).join(" ");
  const low = combined.toLowerCase();

  const cat = detectCategory(combined, (formFields.category as string) || null);
  let color = normalizeColor((formFields.color as string) || null);
  if (!color) {
    for (const cw of [...COLOR_WORDS].sort((a, b) => b.length - a.length)) {
      if (new RegExp(`\\b${cw}\\b`, "i").test(low)) {
        color = normalizeColor(cw);
        break;
      }
    }
  }

  let brand = (formFields.brand as string) || null;
  if (!brand) {
    for (const bw of BRAND_WORDS) {
      if (new RegExp(`\\b${bw}\\b`, "i").test(low)) {
        brand = bw === "boat" ? "boAt" : (["hp", "jbl"].includes(bw) ? bw.toUpperCase() : bw.replace(/^\w/, (c) => c.toUpperCase()));
        break;
      }
    }
  }

  const material = ["leather", "metal", "steel", "plastic", "fabric", "cotton", "silicone"].find((m) => low.includes(m)) || null;
  const marks: string[] = Array.isArray(formFields.marks) ? [...(formFields.marks as string[])] : [];
  for (const phrase of ["scratch near zip", "scratches near zip", "blue sticker", "red zipper pull", "initials scratched on back", "cracked corner", "small dent"]) {
    if (low.includes(phrase) && !marks.some((m) => m.toLowerCase() === phrase)) {
      marks.push(phrase);
    }
  }

  const contents: string[] = Array.isArray(formFields.contents) ? [...(formFields.contents as string[])] : [];
  for (const kw of ["college id", "metro card", "debit card", "charger", "usb", "cash", "pen", "notebook"]) {
    if (low.includes(kw) && !contents.some((c) => c.toLowerCase() === kw)) {
      contents.push(kw);
    }
  }

  const identifiers = extractIdentifiers(combined);
  const valueTier: "low" | "medium" | "high" =
    ["laptop", "phone", "id_card", "keys"].includes(cat) ? "high" :
    ["bottle", "book", "stationery", "umbrella"].includes(cat) ? "low" : "medium";

  const cleanDesc = [color, brand, cat.replace(/_/g, " "), formFields.description].filter(Boolean).join(" ").slice(0, 320);

  return {
    category: cat,
    subcategory: null,
    brand,
    color,
    material,
    size: null,
    marks,
    contents,
    identifiers,
    clean_description: cleanDesc || reportText.slice(0, 240),
    value_tier: valueTier,
    confidence: {
      category: cat !== "other" ? 0.92 : 0.6,
      color: color ? 0.9 : 0.4,
      brand: brand ? 0.9 : 0.4,
      overall: 0.85,
    },
  };
}

export function mockEmbedText(text: string, dims = 64): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = (text.toLowerCase().match(/[a-z0-9]{2,}/g) || []);
  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    const h = crypto.createHash("sha256").update(tok).digest();
    const bucket = ((h[0] << 8) | h[1]) % dims;
    const sign = h[2] % 2 === 0 ? 1 : -1;
    vec[bucket] += sign;
    if (idx + 1 < tokens.length) {
      const bh = crypto.createHash("sha256").update(`${tok}_${tokens[idx + 1]}`).digest();
      vec[((bh[0] << 8) | bh[1]) % dims] += (bh[2] % 2 === 0 ? 1 : -1) * 0.65;
    }
  }
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (norm > 0) {
    return vec.map((v) => Number((v / norm).toFixed(6)));
  }
  return vec;
}

export async function mockEmbedImage(photoPaths: string[], contextHint = "", dims = 64): Promise<number[] | null> {
  if (!photoPaths || photoPaths.length === 0) return null;
  const vec = new Array<number>(dims).fill(0);

  for (const src of photoPaths.slice(0, 2)) {
    try {
      let buf: Buffer | null = null;
      if (src.startsWith("http://") || src.startsWith("https://")) {
        const resp = await fetch(src, { signal: AbortSignal.timeout(8000) });
        if (resp.ok) buf = Buffer.from(await resp.arrayBuffer());
      } else if (src.startsWith("data:image/")) {
        const b64 = src.split(",")[1];
        if (b64) buf = Buffer.from(b64, "base64");
      }
      if (buf) {
        const { data } = await sharp(buf).resize(16, 16, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        for (let i = 0; i < Math.min(38, data.length); i++) {
          vec[i] += data[i] / 255;
        }
      }
    } catch {
      // Ignore transient image fetch error in heuristic embedding
    }
  }

  if (contextHint) {
    const hintVec = mockEmbedText(contextHint, 26);
    for (let i = 0; i < 26 && 38 + i < dims; i++) {
      vec[38 + i] += hintVec[i] * 0.8;
    }
  }

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (norm > 0) {
    return vec.map((v) => Number((v / norm).toFixed(6)));
  }
  return vec;
}

export function mockVisionDescribe(photoPaths: string[], hintText = ""): VisionDescribeOutput {
  const low = `${photoPaths.join(" ")} ${hintText}`.toLowerCase();
  const cat = detectCategory(low);
  let color: string | null = null;
  for (const cw of [...COLOR_WORDS].sort((a, b) => b.length - a.length)) {
    if (low.includes(cw)) {
      color = normalizeColor(cw);
      break;
    }
  }
  let brand: string | null = null;
  for (const bw of BRAND_WORDS) {
    if (low.includes(bw)) {
      brand = bw === "boat" ? "boAt" : (["hp", "jbl"].includes(bw) ? bw.toUpperCase() : bw.replace(/^\w/, (c) => c.toUpperCase()));
      break;
    }
  }
  const sensitive = ["id card", "id_card", "bank card", "aadhaar", "passport", "license", "face"].some((k) => low.includes(k));
  const identifiers = extractIdentifiers(hintText);
  const marks: string[] = [];
  if (low.includes("scratch")) marks.push("visible scratch mark");
  if (low.includes("sticker")) marks.push("decorative sticker");
  if (low.includes("zipper")) marks.push("distinctive zipper pull");

  return {
    category: cat,
    brand,
    color,
    material: cat === "wallet" ? "leather" : null,
    marks,
    contents_visible: [],
    ocr_text: identifiers.map((i) => i.value),
    identifiers,
    visual_description: `Clear photo showing a ${color || ""} ${brand || ""} ${cat.replace(/_/g, " ")}.`.replace(/\s+/g, " ").trim(),
    sensitive,
    photo_quality: "good",
    quality_issues: [],
  };
}

export async function mockVisionCompare(
  photosA: string[],
  photosB: string[],
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>
): Promise<VisionCompareOutput> {
  const catA = String(profileA.category || "").toLowerCase();
  const catB = String(profileB.category || "").toLowerCase();
  const colA = normalizeColor(String(profileA.color || ""));
  const colB = normalizeColor(String(profileB.color || ""));
  const brandA = String(profileA.brand || "").toLowerCase();
  const brandB = String(profileB.brand || "").toLowerCase();

  const matching: string[] = [];
  const conflicting: string[] = [];
  let score = 0.45;

  if (catA && catB) {
    if (catA === catB) {
      score += 0.25;
      matching.push(`Same item silhouette (${catA})`);
    } else {
      score -= 0.3;
      conflicting.push(`Different item type (${catA} vs ${catB})`);
    }
  }
  if (colA && colB) {
    if (colA === colB || ([colA, colB].every((c) => ["navy", "blue"].includes(c)))) {
      score += 0.16;
      matching.push(`Matching ${colA} color tone`);
    } else {
      score -= 0.25;
      conflicting.push(`Color mismatch (${colA} vs ${colB})`);
    }
  }
  if (brandA && brandB) {
    if (brandA === brandB) {
      score += 0.1;
      matching.push(`Matching ${brandA} branding`);
    } else {
      score -= 0.15;
      conflicting.push(`Brand mismatch (${brandA} vs ${brandB})`);
    }
  }

  const va = await mockEmbedImage(photosA, `${catA} ${colA || ""}`);
  const vb = await mockEmbedImage(photosB, `${catB} ${colB || ""}`);
  if (va && vb) {
    let dot = 0;
    for (let i = 0; i < va.length; i++) dot += va[i] * vb[i];
    const sim = Math.max(0, Math.min(1, dot < 0 ? (dot + 1) / 2 : dot));
    score = 0.72 * score + 0.28 * sim;
    if (sim >= 0.96 && (!catA || !catB || catA === catB)) {
      score = Math.max(score, 0.92);
      matching.push("Near-identical image appearance");
    }
  }

  return {
    same_item_likelihood: Number(Math.max(0.05, Math.min(0.96, score)).toFixed(3)),
    matching_features: matching.length > 0 ? matching : ["Comparable overall geometry"],
    conflicting_features: conflicting,
  };
}

export function mockMatcherExplain(
  lostProfile: Record<string, unknown>,
  signals: Record<string, SignalEntry>,
  finalScore: number
): MatcherOutput {
  const strengths: string[] = [];
  const conflicts: string[] = [];
  for (const [sigName, payload] of Object.entries(signals)) {
    if (!payload.available || payload.score === null) continue;
    if (payload.score >= 0.7) strengths.push(`${sigName.toUpperCase()}: ${payload.reason}`);
    else if (payload.score < 0.45) conflicts.push(`${sigName.toUpperCase()}: ${payload.reason}`);
  }
  const cat = String(lostProfile.category || "item").replace(/_/g, " ");
  const pct = Math.round(finalScore * 100);
  let summary = strengths.length > 0
    ? `Strong ${pct}% candidate match for this ${cat} based on ${strengths.slice(0, 2).join("; ").toLowerCase()}.`
    : `Candidate ${pct}% match for this ${cat} across available campus signals.`;
  if (summary.length > 220) summary = `${summary.slice(0, 217)}...`;

  return {
    summary,
    strengths: strengths.slice(0, 4),
    conflicts: conflicts.slice(0, 3),
    follow_up_suggestion: "Complete ownership verification questions to unlock Security Desk handover.",
  };
}

export function mockVerificationGenerate(
  hiddenProfile: Record<string, unknown>,
  publicProfile: Record<string, unknown>
): VerificationGenerateOutput {
  const questions: VerificationQuestionItem[] = [];
  const contents = ((hiddenProfile.contents as unknown[]) || []).map(String).filter(Boolean);
  const marks = ((hiddenProfile.marks as unknown[]) || []).map(String).filter(Boolean);
  const identifiers = (hiddenProfile.identifiers as Array<Record<string, unknown> | string>) || [];
  const brand = hiddenProfile.brand ? String(hiddenProfile.brand) : null;

  if (contents.length > 0) {
    questions.push({
      id: "q_content",
      type: "content",
      question: "What specific item(s) or cards are stored inside or carried along with it?",
      expected_answer: contents.join(", "),
      is_decoy: false,
    });
  }
  if (marks.length > 0) {
    questions.push({
      id: "q_appearance",
      type: "appearance",
      question: "Describe any distinguishing mark, scratch, sticker, or zipper detail on the item.",
      expected_answer: marks.join(", "),
      is_decoy: false,
    });
  }
  if (identifiers.length > 0) {
    const idVals = identifiers.map((i) => (typeof i === "string" ? i : String(i.value || "")));
    questions.push({
      id: "q_identifier",
      type: "identifier",
      question: "What name, initials, roll number, or serial text is printed or engraved on the item?",
      expected_answer: idVals.join(", "),
      is_decoy: false,
    });
  }
  if (brand && questions.length < 3) {
    questions.push({
      id: "q_brand",
      type: "appearance",
      question: "What is the exact brand or model printed on the item?",
      expected_answer: brand,
      is_decoy: false,
    });
  }
  if (questions.length < 2) {
    const color = String(publicProfile.color || "dark");
    questions.push({
      id: "q_detail",
      type: "appearance",
      question: "Mention any unique wear, inner pocket detail, or accessory attached to your item.",
      expected_answer: `${brand || ""} ${color} standard wear`.trim(),
      is_decoy: false,
    });
  }

  const allHidden = [...contents, ...marks, brand || ""].join(" ").toLowerCase();
  const decoys: Array<[string, string]> = [
    ["Does it have a neon green reflective keychain clipped to the side?", "no neon green keychain"],
    ["Is there a bright yellow smiley-face patch sewn onto the front?", "no yellow smiley patch"],
    ["Does it contain a metallic silver USB thumb drive taped inside?", "no silver USB drive"],
  ];
  const chosen = decoys.find(([, exp]) => !allHidden.includes(exp.split(" ")[1])) || decoys[0];
  questions.push({
    id: "q_decoy",
    type: "decoy",
    question: chosen[0],
    expected_answer: chosen[1],
    is_decoy: true,
  });

  return { questions: questions.slice(0, 4) };
}

export function mockVerificationGrade(
  questions: Array<{ id: string; expected_answer?: string; is_decoy?: boolean }>,
  answers: Record<string, string>
): VerificationGradeOutput {
  const grades: VerificationGradeItem[] = [];
  const negWords = new Set(["no", "none", "nope", "nothing", "not", "never", "neither", "doesn't", "doesnt", "dont", "don't"]);
  const affirmWords = new Set(["yes", "yeah", "yep", "yup", "sure", "definitely"]);

  for (const q of questions) {
    const ans = (answers[q.id] || "").trim();
    const low = ans.toLowerCase();
    const expected = String(q.expected_answer || "").toLowerCase();

    if (q.is_decoy) {
      const toks = new Set(low.match(/[a-z0-9']+/g) || []);
      const hasNeg = [...toks].some((t) => negWords.has(t));
      const hasYes = ["yes", "yeah", "yep"].some((y) => toks.has(y));
      const hasAffirm = [...toks].some((t) => affirmWords.has(t));
      if (!ans) grades.push({ id: q.id, score: 0, note: "No answer provided for decoy check." });
      else if (hasNeg && !hasYes) grades.push({ id: q.id, score: 1, note: "Correctly rejected non-existent detail." });
      else if (hasAffirm) grades.push({ id: q.id, score: 0, note: "Falsely affirmed decoy detail." });
      else grades.push({ id: q.id, score: 0, note: "Did not reject decoy detail." });
      continue;
    }

    if (!ans) {
      grades.push({ id: q.id, score: 0, note: "No answer provided." });
      continue;
    }

    const expToks = (expected.match(/[a-z0-9]{2,}/g) || []);
    const ansToks = new Set(low.match(/[a-z0-9]+/g) || []);
    const fuzzy = fuzzTokenSetRatio(expected, low);
    const overlap = expToks.filter((t) => ansToks.has(t)).length / Math.max(1, expToks.length);

    if (fuzzy >= 72 || overlap >= 0.55) {
      grades.push({ id: q.id, score: 1, note: "Matches hidden profile detail." });
    } else if (fuzzy >= 45 || overlap >= 0.25) {
      grades.push({ id: q.id, score: 0.5, note: "Partially matches hidden profile detail." });
    } else {
      grades.push({ id: q.id, score: 0, note: "Does not match hidden profile detail." });
    }
  }
  return { grades };
}

export function mockDecisionRationale(
  state: string,
  tier: string,
  finalScore: number | null,
  riskScore: number,
  valueTier: string
): DecisionRationaleOutput {
  const scoreStr = finalScore !== null ? finalScore.toFixed(2) : "manual claim";
  return {
    rationale: `Routed to ${state} (Tier ${tier}, score=${scoreStr}, risk=${riskScore.toFixed(2)}, value=${valueTier}).`,
  };
}

export function mockCoordinator(state: string, itemTitle: string, location: string): CoordinatorOutput {
  return {
    owner_message: `Update on your report (${itemTitle}): current match status is '${state}'. Open the match page to continue.`,
    finder_message: `Someone may be the verified owner of the ${itemTitle} you reported near ${location}. No personal contact info has been shared.`,
    handover_instructions: "Bring your student/staff ID card to the Security Desk during your chosen pickup slot and present your QR code + 6-digit OTP.",
    suggested_slots: [
      "Today, 4:00 PM – 5:00 PM",
      "Tomorrow, 10:30 AM – 11:30 AM",
      "Tomorrow, 2:00 PM – 3:00 PM",
    ],
  };
}
