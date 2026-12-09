import { NextRequest, NextResponse } from "next/server";
import { executePipelineForItem } from "@/lib/server/ai/pipeline";
import { writeAuditLog } from "@/lib/server/audit";
import { requireAdmin } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import { assertSameOriginIfPresent, handleApiError, withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const adminUser = await requireAdmin(req);
    const res = await dbQuery<{ id: string }>(
      "SELECT id FROM items WHERE type = 'lost' AND status IN ('open', 'matched')"
    );
    const lostIds = res.rows.map((r) => r.id);
    let totalMatches = 0;
    for (const lid of lostIds) {
      const matches = await executePipelineForItem(lid, { emitTrace: false });
      totalMatches += matches.length;
    }

    await writeAuditLog({
      entity: "system",
      entityId: "rematch",
      actor: adminUser.id,
      action: "admin.rematch",
      after: { items_rescanned: lostIds.length, matches_touched: totalMatches },
    });

    return withSecurityHeaders(
      NextResponse.json({ items_rescanned: lostIds.length, matches_touched: totalMatches }),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
