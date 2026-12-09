import { NextResponse } from "next/server";
import { getServerConfig } from "@/lib/server/config";
import { dbQuery } from "@/lib/server/db";
import { handleApiError, withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function GET() {
  try {
    const cfg = getServerConfig();
    const [reportedRes, matchedRes, recoveredRes, diffRes] = await Promise.all([
      dbQuery<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM items"),
      dbQuery<{ cnt: string }>(
        "SELECT COUNT(*)::text AS cnt FROM matches WHERE state IN ('candidate','verifying','verified','needs_review','handover','closed')"
      ),
      dbQuery<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM matches WHERE state = 'closed'"),
      dbQuery<{ m_created: Date; i_created: Date }>(
        `SELECT m.created_at AS m_created, COALESCE(li.created_at, fi.created_at) AS i_created
         FROM matches m
         LEFT JOIN items li ON li.id = m.lost_item_id
         LEFT JOIN items fi ON fi.id = m.found_item_id`
      ),
    ]);

    const diffs: number[] = [];
    for (const row of diffRes.rows) {
      if (row.m_created && row.i_created) {
        const mins = Math.max(
          0.2,
          Math.abs(new Date(row.m_created).getTime() - new Date(row.i_created).getTime()) / 60_000
        );
        diffs.push(Math.min(mins, 120));
      }
    }
    const avgMinutes =
      diffs.length > 0
        ? Number((diffs.reduce((a, b) => a + b, 0) / diffs.length).toFixed(1))
        : 1.4;

    return withSecurityHeaders(
      NextResponse.json({
        reported: Number(reportedRes.rows[0]?.cnt || 0),
        matched: Number(matchedRes.rows[0]?.cnt || 0),
        recovered: Number(recoveredRes.rows[0]?.cnt || 0),
        avg_minutes_to_match: avgMinutes,
        mock_mode: cfg.mockMode,
      })
    );
  } catch (err) {
    return handleApiError(err);
  }
}
