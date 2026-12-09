import { NextRequest, NextResponse } from "next/server";
import { writeAuditLog } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";
import { type DbItem, getBestConfidenceMap, serializeItem } from "@/lib/server/serializers";

export const runtime = "nodejs";

export async function POST(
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
      throw new ApiHttpError(403, "FORBIDDEN", "Not authorized to close this item.");
    }

    const prev = item.status;
    const updated = await dbQuery<DbItem>(
      "UPDATE items SET status = 'closed', updated_at = NOW() WHERE id = $1 RETURNING *",
      [item.id]
    );
    await writeAuditLog({
      entity: "item",
      entityId: item.id,
      actor: currentUser.id,
      action: "item.closed",
      before: { status: prev },
      after: { status: "closed" },
      reason: "Marked as recovered",
    });

    const confMap = await getBestConfidenceMap([item.id]);
    return withSecurityHeaders(
      NextResponse.json(serializeItem(updated.rows[0], currentUser, confMap.get(item.id) ?? null)),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
