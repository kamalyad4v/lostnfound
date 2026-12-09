import { NextRequest, NextResponse } from "next/server";
import { getOptionalUser, serializeUserPublic } from "@/lib/server/auth";
import { handleApiError, withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const user = await getOptionalUser(req);
    return withSecurityHeaders(
      NextResponse.json({ user: user ? serializeUserPublic(user) : null }),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
