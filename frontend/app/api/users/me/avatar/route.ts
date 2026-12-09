import { NextRequest, NextResponse } from "next/server";
import { writeAuditLog } from "@/lib/server/audit";
import { type DbUser, requireUser, serializeUserPublic } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import {
  ApiHttpError,
  assertSameOriginIfPresent,
  checkRateLimit,
  handleApiError,
  withSecurityHeaders,
} from "@/lib/server/security";
import { saveValidatedImage } from "@/lib/server/storage";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    assertSameOriginIfPresent(req);
    const currentUser = await requireUser(req);
    await checkRateLimit(`avatar:upload:${currentUser.id}`, 10, 3600);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new ApiHttpError(400, "MISSING_FILE", "Please select an image file.");
    }
    const avatarUrl = await saveValidatedImage(file, "avatars");
    const updated = await dbQuery<DbUser>(
      "UPDATE users SET avatar_url = $2 WHERE id = $1 RETURNING *",
      [currentUser.id, avatarUrl]
    );
    await writeAuditLog({
      entity: "user",
      entityId: currentUser.id,
      actor: currentUser.id,
      action: "user.avatar_updated",
      after: { avatar_url: avatarUrl },
    });
    return withSecurityHeaders(NextResponse.json(serializeUserPublic(updated.rows[0])), true);
  } catch (err) {
    return handleApiError(err);
  }
}
