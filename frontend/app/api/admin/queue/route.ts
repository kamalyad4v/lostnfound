import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import { handleApiError, withSecurityHeaders } from "@/lib/server/security";
import { type DbItem, type DbMatch, sanitizeMatchForViewer } from "@/lib/server/serializers";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const adminUser = await requireAdmin(req);
    const [matchesRes, logsRes] = await Promise.all([
      dbQuery<DbMatch>(
        "SELECT * FROM matches WHERE state IN ('needs_review', 'verified', 'handover', 'verifying') ORDER BY updated_at DESC"
      ),
      dbQuery<{
        id: string;
        entity: string;
        entity_id: string;
        actor: string;
        action: string;
        before: Record<string, unknown> | null;
        after: Record<string, unknown> | null;
        reason: string | null;
        ts: Date;
      }>("SELECT * FROM audit_logs ORDER BY ts DESC LIMIT 40"),
    ]);

    const itemIds = [
      ...new Set(
        matchesRes.rows
          .flatMap((m) => [m.lost_item_id, m.found_item_id])
          .filter((x): x is string => Boolean(x))
      ),
    ];
    const itemsMap = new Map<string, DbItem>();
    if (itemIds.length > 0) {
      const itemsRes = await dbQuery<DbItem>("SELECT * FROM items WHERE id = ANY($1::varchar[])", [itemIds]);
      for (const it of itemsRes.rows) itemsMap.set(it.id, it);
    }

    return withSecurityHeaders(
      NextResponse.json({
        matches: matchesRes.rows.map((m) =>
          sanitizeMatchForViewer(
            m,
            m.lost_item_id ? itemsMap.get(m.lost_item_id) || null : null,
            itemsMap.get(m.found_item_id) || null,
            adminUser
          )
        ),
        audit_logs: logsRes.rows.map((l) => ({
          ...l,
          ts: l.ts instanceof Date ? l.ts.toISOString() : String(l.ts),
        })),
      }),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
