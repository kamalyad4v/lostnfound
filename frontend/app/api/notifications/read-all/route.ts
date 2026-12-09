import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import { assertSameOriginIfPresent, handleApiError, withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const currentUser = await requireUser(req);
    await dbQuery("UPDATE notifications SET read = true WHERE user_id = $1 AND read = false", [
      currentUser.id,
    ]);
    return withSecurityHeaders(NextResponse.json({ ok: true }), true);
  } catch (err) {
    return handleApiError(err);
  }
}
