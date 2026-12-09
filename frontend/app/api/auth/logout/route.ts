import { NextRequest, NextResponse } from "next/server";
import { assertSameOriginIfPresent, clearAuthCookie, handleApiError, withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const res = NextResponse.json({ ok: true });
    clearAuthCookie(res);
    return withSecurityHeaders(res, true);
  } catch (err) {
    return handleApiError(err);
  }
}
