import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { executePipelineForItem } from "@/lib/server/ai/pipeline";
import { writeAuditLog } from "@/lib/server/audit";
import { getOptionalUser, requireUser } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";
import { type DbItem, getBestConfidenceMap, serializeItem } from "@/lib/server/serializers";

export const runtime = "nodejs";
export const maxDuration = 60;

const UpdateItemSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().min(2).optional(),
  color: z.string().max(64).optional().nullable(),
  brand: z.string().max(100).optional().nullable(),
  location_node: z.string().max(64).optional(),
  location_text: z.string().max(255).optional().nullable(),
  photo_public: z.boolean().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const viewer = await getOptionalUser(req);
    const item = await dbQueryOne<DbItem>("SELECT * FROM items WHERE id = $1", [id]);
    if (!item) {
      throw new ApiHttpError(404, "ITEM_NOT_FOUND", "Item not found.");
    }
    const isPriv = Boolean(viewer && (viewer.role === "admin" || viewer.id === item.user_id));
    const confMap = isPriv ? await getBestConfidenceMap([item.id]) : new Map<string, number>();
    return withSecurityHeaders(
      NextResponse.json(serializeItem(item, viewer, confMap.get(item.id) ?? null))
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginIfPresent(req);
    const { id } = await context.params;
    const currentUser = await requireUser(req);
    const item = await dbQueryOne<DbItem>("SELECT * FROM items WHERE id = $1", [id]);
    if (!item) throw new ApiHttpError(404, "ITEM_NOT_FOUND", "Item not found.");
    if (item.user_id !== currentUser.id && currentUser.role !== "admin") {
      throw new ApiHttpError(403, "FORBIDDEN", "Not authorized to edit this item.");
    }

    const parsed = UpdateItemSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid item update.");
    }

    const d = parsed.data;
    const res = await dbQuery<DbItem>(
      `UPDATE items
       SET title = COALESCE($2, title),
           description = COALESCE($3, description),
           color = CASE WHEN $4::boolean THEN $5 ELSE color END,
           brand = CASE WHEN $6::boolean THEN $7 ELSE brand END,
           location_node = COALESCE($8, location_node),
           location_text = CASE WHEN $9::boolean THEN $10 ELSE location_text END,
           photo_public = COALESCE($11, photo_public),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        item.id,
        d.title ?? null,
        d.description ?? null,
        d.color !== undefined,
        d.color?.trim() || null,
        d.brand !== undefined,
        d.brand?.trim() || null,
        d.location_node ?? null,
        d.location_text !== undefined,
        d.location_text?.trim() || null,
        d.photo_public ?? null,
      ]
    );
    const updated = res.rows[0];
    await writeAuditLog({
      entity: "item",
      entityId: item.id,
      actor: currentUser.id,
      action: "item.updated",
      after: d as Record<string, unknown>,
    });

    after(async () => {
      await executePipelineForItem(item.id, { emitTrace: false }).catch(() => {});
    });

    const confMap = await getBestConfidenceMap([updated.id]);
    return withSecurityHeaders(
      NextResponse.json(serializeItem(updated, currentUser, confMap.get(updated.id) ?? null)),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
