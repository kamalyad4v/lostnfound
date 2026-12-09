import { NextRequest, NextResponse } from "next/server";
import { requireUser, serializeUserPublic } from "@/lib/server/auth";
import { handleApiError, withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req);
    return withSecurityHeaders(NextResponse.json(serializeUserPublic(user)), true);
  } catch (err) {
    return handleApiError(err);
  }
}
