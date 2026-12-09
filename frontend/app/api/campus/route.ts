import { NextResponse } from "next/server";
import { getCampusData } from "@/lib/server/ai/engine/geo";
import { withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function GET() {
  const res = NextResponse.json(getCampusData());
  res.headers.set("Cache-Control", "public, max-age=3600");
  return withSecurityHeaders(res);
}
