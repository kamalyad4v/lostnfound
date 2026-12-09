import { NextRequest, NextResponse } from "next/server";
import { geminiClient } from "@/lib/server/ai/geminiClient";
import { traceBus } from "@/lib/server/ai/trace";
import { requireUser } from "@/lib/server/auth";
import { dbQuery, dbQueryOne } from "@/lib/server/db";
import { ApiHttpError, handleApiError, withSecurityHeaders } from "@/lib/server/security";
import {
  type DbItem,
  type DbMatch,
  getBestConfidenceMap,
  sanitizeMatchForViewer,
  serializeItem,
} from "@/lib/server/serializers";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const viewer = await requireUser(req);
    const item = await dbQueryOne<DbItem>("SELECT * FROM items WHERE id = $1", [id]);
    if (!item) throw new ApiHttpError(404, "REPORT_NOT_FOUND", "Report not found.");

    const isPrivileged = viewer.id === item.user_id || viewer.role === "admin";
    if (!isPrivileged) {
      throw new ApiHttpError(403, "FORBIDDEN", "Not authorized to access this report.");
    }

    const matchesRes = await dbQuery<DbMatch>(
      "SELECT * FROM matches WHERE lost_item_id = $1 OR found_item_id = $1 ORDER BY final_score DESC",
      [item.id]
    );
    const visibleMatchesRaw = matchesRes.rows;

    const otherIds = [...new Set(visibleMatchesRaw.flatMap((m) => [m.lost_item_id, m.found_item_id]).filter((x): x is string => Boolean(x) && x !== item.id))];
    const relatedItemsMap = new Map<string, DbItem>([[item.id, item]]);
    if (otherIds.length > 0) {
      const relRes = await dbQuery<DbItem>("SELECT * FROM items WHERE id = ANY($1::varchar[])", [otherIds]);
      for (const r of relRes.rows) relatedItemsMap.set(r.id, r);
    }

    const visibleMatches = visibleMatchesRaw.map((m) =>
      sanitizeMatchForViewer(
        m,
        m.lost_item_id ? relatedItemsMap.get(m.lost_item_id) || null : null,
        relatedItemsMap.get(m.found_item_id) || null,
        viewer
      )
    );
    const confMap = isPrivileged ? await getBestConfidenceMap([item.id]) : new Map<string, number>();

    return withSecurityHeaders(
      NextResponse.json({
        item: serializeItem(item, viewer, confMap.get(item.id) ?? null),
        matches: visibleMatches,
        trace: traceBus.getHistory(id),
        completed: item.status !== "processing" || traceBus.isCompleted(id),
        mock_mode: geminiClient.lastUsedMock,
      }),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
