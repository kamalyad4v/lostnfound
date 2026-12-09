import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import { handleApiError, withSecurityHeaders } from "@/lib/server/security";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const currentUser = await requireUser(req);
    const rows = await dbQuery<{
      id: string;
      user_id: string;
      type: string;
      title: string;
      body: string;
      link: string | null;
      read: boolean;
      created_at: Date;
    }>(
      "SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50",
      [currentUser.id]
    );
    return withSecurityHeaders(
      NextResponse.json(
        rows.rows.map((r) => ({
          ...r,
          created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        }))
      ),
      true
    );
  } catch (err) {
    return handleApiError(err);
  }
}
