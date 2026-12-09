import { NextResponse } from "next/server";
import { geminiClient } from "@/lib/server/ai/geminiClient";
import { getServerConfig } from "@/lib/server/config";
import { checkDbHealth } from "@/lib/server/db";
import { withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function GET() {
  const cfg = getServerConfig();
  const [database, aiGateway] = await Promise.all([
    checkDbHealth(),
    geminiClient.checkNeonGatewayStatus(),
  ]);
  return withSecurityHeaders(
    NextResponse.json({
      status: database.connected ? "ok" : "degraded",
      brand: cfg.BRAND_NAME,
      mock_mode: cfg.mockMode,
      database,
      ai_gateway: aiGateway,
    })
  );
}
