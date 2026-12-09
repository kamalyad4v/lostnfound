import { dbQuery } from "./db";
import type { DbUser } from "./auth";

export interface DbItem {
  id: string;
  type: "lost" | "found";
  user_id: string | null;
  status: string;
  title: string;
  category: string;
  color: string | null;
  brand: string | null;
  description: string;
  location_node: string;
  location_text: string | null;
  time_from: Date | null;
  time_to: Date | null;
  found_at: Date | null;
  value_tier: string;
  public_profile: Record<string, unknown>;
  hidden_profile: Record<string, unknown>;
  identifiers: Array<Record<string, unknown>>;
  photos: string[];
  photo_public: boolean;
  sensitive_photo: boolean;
  item_holder: string | null;
  embedding_text: number[] | null;
  embedding_image: number[] | null;
  created_at: Date;
  updated_at: Date;
}

export interface DbMatch {
  id: string;
  lost_item_id: string | null;
  found_item_id: string;
  claimant_id: string | null;
  final_score: number | null;
  confidence: number | null;
  tier: string;
  state: string;
  signal_vector: Record<string, { score: number | null; reason: string; available: boolean }>;
  explanation: string;
  risk_score: number;
  risk_flags: string[];
  decision_rationale: string;
  config_version: string;
  created_at: Date;
  updated_at: Date;
}

function isoOrNull(dt: Date | string | null | undefined): string | null {
  if (!dt) return null;
  return dt instanceof Date ? dt.toISOString() : String(dt);
}

function isoRequired(dt: Date | string): string {
  return dt instanceof Date ? dt.toISOString() : String(dt);
}

/** Batch-fetch highest non-rejected confidence for a list of item IDs (avoids N+1 queries). */
export async function getBestConfidenceMap(itemIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (itemIds.length === 0) return out;
  const res = await dbQuery<{
    lost_item_id: string | null;
    found_item_id: string;
    confidence: number | null;
  }>(
    `SELECT lost_item_id, found_item_id, confidence
     FROM matches
     WHERE state != 'rejected'
       AND confidence IS NOT NULL
       AND (lost_item_id = ANY($1::varchar[]) OR found_item_id = ANY($1::varchar[]))`,
    [itemIds]
  );
  const idSet = new Set(itemIds);
  for (const row of res.rows) {
    if (row.confidence == null) continue;
    for (const id of [row.lost_item_id, row.found_item_id]) {
      if (id && idSet.has(id)) {
        const prev = out.get(id);
        if (prev === undefined || row.confidence > prev) {
          out.set(id, Number(row.confidence));
        }
      }
    }
  }
  return out;
}

export function serializeItem(
  item: DbItem,
  viewer: DbUser | null,
  bestMatchConfidence: number | null = null
) {
  const isOwner = Boolean(viewer && item.user_id === viewer.id);
  const isAdmin = Boolean(viewer && viewer.role === "admin");
  const privileged = isOwner || isAdmin;
  const pub = { ...(item.public_profile || {}) };
  const photos = Array.isArray(item.photos) ? item.photos : [];

  if (privileged) {
    return {
      id: item.id,
      type: item.type,
      user_id: item.user_id,
      is_owner: isOwner,
      status: item.status,
      title: item.title,
      category: item.category,
      color: item.color,
      brand: item.brand,
      description: item.description,
      location_node: item.location_node,
      location_text: item.location_text,
      time_from: isoOrNull(item.time_from),
      time_to: isoOrNull(item.time_to),
      found_at: isoOrNull(item.found_at),
      value_tier: item.value_tier,
      public_profile: pub,
      hidden_profile: item.hidden_profile || {},
      identifiers: item.identifiers || [],
      photos,
      photo_public: Boolean(item.photo_public),
      sensitive_photo: Boolean(item.sensitive_photo),
      item_holder: item.item_holder,
      best_match_confidence: bestMatchConfidence,
      created_at: isoRequired(item.created_at),
      updated_at: isoRequired(item.updated_at),
    };
  }

  if (item.type === "found") {
    const publicTitle =
      String(pub.public_title || "").trim() ||
      `${(item.color || "").replace(/^\w/, (c) => c.toUpperCase())} ${item.category.replace(/_/g, " ")}`.trim();
    const publicDesc =
      String(pub.public_description || "").trim() ||
      `A ${(item.color || "unclassified").toLowerCase()} ${item.category.replace(/_/g, " ")} found near ${item.location_node}.`;
    const visiblePhotos =
      item.photo_public && !item.sensitive_photo && photos.length > 0 ? [photos[0]] : [];

    return {
      id: item.id,
      type: item.type,
      user_id: null,
      is_owner: false,
      status: item.status,
      title: publicTitle,
      category: item.category,
      color: item.color,
      brand: null,
      description: publicDesc,
      location_node: item.location_node,
      location_text: null,
      time_from: isoOrNull(item.time_from),
      time_to: isoOrNull(item.time_to),
      found_at: isoOrNull(item.found_at),
      value_tier: item.value_tier,
      public_profile: pub,
      hidden_profile: null,
      identifiers: null,
      photos: visiblePhotos,
      photo_public: Boolean(item.photo_public),
      sensitive_photo: Boolean(item.sensitive_photo),
      item_holder: item.item_holder,
      best_match_confidence: null,
      created_at: isoRequired(item.created_at),
      updated_at: isoRequired(item.updated_at),
    };
  }

  return {
    id: item.id,
    type: item.type,
    user_id: null,
    is_owner: false,
    status: item.status,
    title: item.title,
    category: item.category,
    color: item.color,
    brand: item.brand,
    description: String(pub.public_description || "") || item.description,
    location_node: item.location_node,
    location_text: item.location_text,
    time_from: isoOrNull(item.time_from),
    time_to: isoOrNull(item.time_to),
    found_at: isoOrNull(item.found_at),
    value_tier: item.value_tier,
    public_profile: pub,
    hidden_profile: null,
    identifiers: null,
    photos,
    photo_public: Boolean(item.photo_public),
    sensitive_photo: Boolean(item.sensitive_photo),
    item_holder: item.item_holder,
    best_match_confidence: null,
    created_at: isoRequired(item.created_at),
    updated_at: isoRequired(item.updated_at),
  };
}

export function sanitizeMatchForViewer(
  match: DbMatch,
  lostItem: DbItem | null,
  foundItem: DbItem | null,
  viewer: DbUser | null
) {
  return {
    id: match.id,
    lost_item_id: match.lost_item_id,
    found_item_id: match.found_item_id,
    claimant_id: match.claimant_id,
    final_score: match.final_score,
    confidence: match.confidence,
    tier: match.tier,
    state: match.state,
    signal_vector: match.signal_vector || {},
    explanation: match.explanation,
    risk_score: match.risk_score,
    risk_flags: match.risk_flags || [],
    decision_rationale: match.decision_rationale,
    config_version: match.config_version,
    created_at: isoRequired(match.created_at),
    updated_at: isoRequired(match.updated_at),
    lost_item: lostItem ? serializeItem(lostItem, viewer) : null,
    found_item: foundItem ? serializeItem(foundItem, viewer) : null,
  };
}
