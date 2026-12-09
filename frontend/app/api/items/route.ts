import crypto from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { executePipelineForItem } from "@/lib/server/ai/pipeline";
import { writeAuditLog } from "@/lib/server/audit";
import { getOptionalUser, requireUser } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  checkRateLimit,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";
import { type DbItem, getBestConfidenceMap, serializeItem } from "@/lib/server/serializers";
import { MAX_FILES_PER_ITEM, saveValidatedImage } from "@/lib/server/storage";

export const runtime = "nodejs";
export const maxDuration = 60;

function parseDate(raw: FormDataEntryValue | string | null): Date | null {
  if (!raw || typeof raw !== "string" || !raw.trim()) return null;
  const d = new Date(raw.trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseListField(raw: FormDataEntryValue | null): string[] {
  if (!raw || typeof raw !== "string" || !raw.trim()) return [];
  const txt = raw.trim();
  if (txt.startsWith("[")) {
    try {
      const parsed = JSON.parse(txt);
      if (Array.isArray(parsed)) return parsed.map(String).map((s) => s.trim()).filter(Boolean);
    } catch {
      // Fallback to CSV split
    }
  }
  return txt.split(",").map((s) => s.trim()).filter(Boolean);
}

function parseIdentifiersField(raw: FormDataEntryValue | null): Array<Record<string, unknown>> {
  if (!raw || typeof raw !== "string" || !raw.trim()) return [];
  const txt = raw.trim();
  if (txt.startsWith("[")) {
    try {
      const parsed = JSON.parse(txt);
      if (Array.isArray(parsed)) {
        return parsed
          .map((e) =>
            typeof e === "object" && e && "value" in e
              ? { kind: String((e as Record<string, unknown>).kind || "other"), value: String((e as Record<string, unknown>).value).trim() }
              : { kind: "other", value: String(e).trim() }
          )
          .filter((x) => Boolean(x.value));
      }
    } catch {
      // Fallback
    }
  }
  return txt.split(",").map((s) => s.trim()).filter(Boolean).map((v) => ({ kind: "other", value: v }));
}

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const currentUser = await requireUser(req);
    await checkRateLimit(`item:create:${currentUser.id}`, 10, 3600);

    const form = await req.formData();
    const type = String(form.get("type") || "").trim();
    if (type !== "lost" && type !== "found") {
      throw new ApiHttpError(400, "INVALID_TYPE", "type must be 'lost' or 'found'.");
    }

    const title = String(form.get("title") || "").trim();
    const category = String(form.get("category") || "other").trim().toLowerCase() || "other";
    const color = form.get("color") ? String(form.get("color")).trim().toLowerCase() : null;
    const brand = form.get("brand") ? String(form.get("brand")).trim() : null;
    const description = String(form.get("description") || "").trim();
    const locationNode = String(form.get("location_node") || "").trim();
    const locationText = form.get("location_text") ? String(form.get("location_text")).trim() : null;

    if (!title || !description || !locationNode) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", "Title, description, and location are required.");
    }

    const photoEntries = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
    if (photoEntries.length > MAX_FILES_PER_ITEM) {
      throw new ApiHttpError(400, "TOO_MANY_FILES", `Maximum ${MAX_FILES_PER_ITEM} photos allowed.`);
    }

    const savedPaths = await Promise.all(photoEntries.map((f) => saveValidatedImage(f, "items")));
    const marksList = parseListField(form.get("marks"));
    const contentsList = parseListField(form.get("contents"));
    const identList = parseIdentifiersField(form.get("identifiers"));
    const photoPublicRaw = String(form.get("photo_public") ?? "true").toLowerCase();
    const photoPublic = photoPublicRaw !== "false" && photoPublicRaw !== "0";
    const itemHolder = type === "found" && form.get("item_holder") ? String(form.get("item_holder")) : null;

    const itemId = crypto.randomUUID();
    const pubProfile = {
      category,
      color,
      location_node: locationNode,
      public_title: `${(color || "").replace(/^\w/, (c) => c.toUpperCase())} ${category.replace(/_/g, " ")}`.trim(),
      public_description: `A ${(color || "campus").toLowerCase()} ${category.replace(/_/g, " ")} reported near ${locationNode}.`,
    };
    const hiddenProfile = {
      brand,
      marks: marksList,
      contents: contentsList,
      identifiers: identList,
    };

    await dbQuery(
      `INSERT INTO items (
         id, type, user_id, status, title, category, color, brand, description, location_node, location_text,
         time_from, time_to, found_at, value_tier, public_profile, hidden_profile, identifiers,
         photos, photo_public, sensitive_photo, item_holder, created_at, updated_at
       ) VALUES (
         $1, $2, $3, 'processing', $4, $5, $6, $7, $8, $9, $10,
         $11, $12, $13, 'medium', $14::jsonb, $15::jsonb, $16::jsonb,
         $17::jsonb, $18, $19, $20, NOW(), NOW()
       )`,
      [
        itemId, type, currentUser.id, title, category, color, brand, description, locationNode, locationText,
        parseDate(form.get("time_from")),
        parseDate(form.get("time_to")),
        parseDate(form.get("found_at")),
        JSON.stringify(pubProfile),
        JSON.stringify(hiddenProfile),
        JSON.stringify(identList),
        JSON.stringify(savedPaths),
        photoPublic,
        category === "id_card",
        itemHolder,
      ]
    );

    await writeAuditLog({
      entity: "item",
      entityId: itemId,
      actor: currentUser.id,
      action: "item.created",
      after: { type, category, location_node: locationNode },
    });

    after(async () => {
      try {
        await executePipelineForItem(itemId, { emitTrace: true });
      } catch (err) {
        console.error(`[pipeline] Background run failed for ${itemId}:`, err);
      }
    });

    return withSecurityHeaders(NextResponse.json({ report_id: itemId }), true);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(req: NextRequest) {
  try {
    const viewer = await getOptionalUser(req);
    const sp = req.nextUrl.searchParams;
    const type = sp.get("type");
    const q = sp.get("q")?.trim();
    const category = sp.get("category");
    const location = sp.get("location");
    const statusFilter = sp.get("status");
    const fromDt = parseDate(sp.get("from"));
    const toDt = parseDate(sp.get("to"));
    const page = Math.max(1, Number(sp.get("page") || 1));
    const pageSize = Math.min(50, Math.max(1, Number(sp.get("page_size") || 12)));

    const where: string[] = [];
    const params: unknown[] = [];
    const addParam = (val: unknown) => {
      params.push(val);
      return `$${params.length}`;
    };

    if (type === "lost" || type === "found") {
      where.push(`type = ${addParam(type)}`);
    }
    if (category && category !== "all") {
      where.push(`category = ${addParam(category.toLowerCase())}`);
    }
    if (location && location !== "all") {
      where.push(`location_node = ${addParam(location)}`);
    }
    if (statusFilter && statusFilter !== "all") {
      where.push(`status = ${addParam(statusFilter)}`);
    } else {
      where.push(`status != 'processing'`);
    }
    if (fromDt) where.push(`created_at >= ${addParam(fromDt)}`);
    if (toDt) where.push(`created_at <= ${addParam(toDt)}`);

    if (q) {
      const p = addParam(`%${q}%`);
      if (type === "found" && !(viewer && viewer.role === "admin")) {
        where.push(`(category ILIKE ${p} OR color ILIKE ${p} OR location_node ILIKE ${p})`);
      } else {
        where.push(`(title ILIKE ${p} OR description ILIKE ${p} OR category ILIKE ${p} OR color ILIKE ${p} OR brand ILIKE ${p} OR location_node ILIKE ${p})`);
      }
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const countRes = await dbQuery<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM items ${whereSql}`, params);
    const total = Number(countRes.rows[0]?.cnt || 0);

    const offset = (page - 1) * pageSize;
    const rowsRes = await dbQuery<DbItem>(
      `SELECT * FROM items ${whereSql} ORDER BY created_at DESC LIMIT ${addParam(pageSize)} OFFSET ${addParam(offset)}`,
      params
    );

    const privIds = viewer
      ? rowsRes.rows.filter((it) => viewer.role === "admin" || it.user_id === viewer.id).map((it) => it.id)
      : [];
    const confMap = await getBestConfidenceMap(privIds);

    return withSecurityHeaders(
      NextResponse.json({
        items: rowsRes.rows.map((it) => serializeItem(it, viewer, confMap.get(it.id) ?? null)),
        total,
        page,
        page_size: pageSize,
      }),
      Boolean(viewer),
      viewer ? undefined : "public, s-maxage=30, stale-while-revalidate=60"
    );
  } catch (err) {
    return handleApiError(err);
  }
}
