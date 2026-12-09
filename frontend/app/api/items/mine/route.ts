import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import { handleApiError, withSecurityHeaders } from "@/lib/server/security";
import { type DbItem, getBestConfidenceMap, serializeItem } from "@/lib/server/serializers";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const currentUser = await requireUser(req);
    const rowsRes = await dbQuery<DbItem>(
      "SELECT * FROM items WHERE user_id = $1 ORDER BY created_at DESC",
      [currentUser.id]
    );
    const confMap = await getBestConfidenceMap(rowsRes.rows.map((r) => r.id));
    return withSecurityHeaders(
      NextResponse.json(
        rowsRes.rows.map((it) => serializeItem(it, currentUser, confMap.get(it.id) ?? null))
      ),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
