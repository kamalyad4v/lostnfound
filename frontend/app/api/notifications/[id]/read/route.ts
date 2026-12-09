import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginIfPresent(req);
    const { id } = await context.params;
    const currentUser = await requireUser(req);
    const res = await dbQuery(
      "UPDATE notifications SET read = true WHERE id = $1 AND user_id = $2 RETURNING *",
      [id, currentUser.id]
    );
    if (res.rows.length === 0) {
      throw new ApiHttpError(404, "NOT_FOUND", "Notification not found.");
    }
    return withSecurityHeaders(NextResponse.json(res.rows[0]), true);
  } catch (err) {
    return handleApiError(err);
  }
}
