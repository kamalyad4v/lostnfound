import crypto from "node:crypto";
import { dbQuery, dbQueryOne } from "./db";

export async function writeAuditLog(params: {
  entity: string;
  entityId: string;
  actor: string;
  action: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
}): Promise<void> {
  await dbQuery(
    `INSERT INTO audit_logs (id, entity, entity_id, actor, action, before, after, reason, ts)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, NOW())`,
    [
      crypto.randomUUID(),
      params.entity,
      params.entityId,
      params.actor,
      params.action,
      params.before ? JSON.stringify(params.before) : null,
      params.after ? JSON.stringify(params.after) : null,
      params.reason ?? null,
    ]
  );
}

export async function createNotification(params: {
  userId: string | null | undefined;
  type: string;
  title: string;
  body: string;
  link?: string | null;
}): Promise<void> {
  if (!params.userId) return;
  const user = await dbQueryOne<{ id: string; notif_inapp: boolean; notif_email: boolean; email: string }>(
    "SELECT id, notif_inapp, notif_email, email FROM users WHERE id = $1 AND is_deleted = false",
    [params.userId]
  );
  if (!user) return;

  if (user.notif_inapp) {
    await dbQuery(
      `INSERT INTO notifications (id, user_id, type, title, body, link, read, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, false, NOW())`,
      [crypto.randomUUID(), user.id, params.type, params.title, params.body, params.link ?? null]
    );
  }
  if (user.notif_email) {
    console.info(`[email-stub] To: ${user.email} | Subject: ${params.title}`);
  }
}
