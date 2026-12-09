import { createNotification } from "./audit";
import type { DbUser } from "./auth";
import { dbQuery, dbQueryOne } from "./db";
import type { DbItem, DbMatch } from "./serializers";

export interface LoadedMatch {
  match: DbMatch;
  lostItem: DbItem | null;
  foundItem: DbItem | null;
}

export async function loadMatchWithItems(matchId: string): Promise<LoadedMatch | null> {
  const match = await dbQueryOne<DbMatch>("SELECT * FROM matches WHERE id = $1", [matchId]);
  if (!match) return null;
  const [lostItem, foundItem] = await Promise.all([
    match.lost_item_id ? dbQueryOne<DbItem>("SELECT * FROM items WHERE id = $1", [match.lost_item_id]) : Promise.resolve(null),
    dbQueryOne<DbItem>("SELECT * FROM items WHERE id = $1", [match.found_item_id]),
  ]);
  return { match, lostItem, foundItem };
}

export function canViewMatch(loaded: LoadedMatch, viewer: DbUser | null): boolean {
  if (!viewer) return false;
  if (viewer.role === "admin") return true;
  if (loaded.match.claimant_id === viewer.id) return true;
  if (loaded.lostItem?.user_id === viewer.id) return true;
  if (loaded.foundItem?.user_id === viewer.id) return true;
  return false;
}

export function isClaimantOrOwner(loaded: LoadedMatch, viewer: DbUser): boolean {
  if (viewer.role === "admin") return true;
  if (loaded.match.claimant_id === viewer.id) return true;
  if (loaded.lostItem?.user_id === viewer.id) return true;
  return false;
}

export function serializeHandover(
  h: Record<string, unknown>,
  showOtp: boolean,
  ephemeral?: { plainOtp?: string; plainQrToken?: string }
) {
  const plainQr = ephemeral?.plainQrToken ?? (typeof h.plain_qr_token === "string" ? h.plain_qr_token : null);
  const plainOtp = ephemeral?.plainOtp ?? (typeof h.plain_otp === "string" ? h.plain_otp : null);
  return {
    id: h.id,
    match_id: h.match_id,
    location: h.location,
    slot_options: h.slot_options || [],
    chosen_slot: h.chosen_slot ?? null,
    qr_token: showOtp ? plainQr : null,
    otp_code: showOtp ? plainOtp : null,
    has_active_tokens: Boolean(h.qr_token_hash && h.otp_hash && !h.used_at && !h.completed_at),
    otp_attempts: Number(h.otp_attempts || 0),
    expires_at:
      h.expires_at instanceof Date ? h.expires_at.toISOString() : (h.expires_at ?? null),
    used_at: h.used_at instanceof Date ? h.used_at.toISOString() : (h.used_at ?? null),
    instructions: h.instructions,
    holder_confirmed: Boolean(h.holder_confirmed),
    owner_confirmed: Boolean(h.owner_confirmed),
    completed_at:
      h.completed_at instanceof Date ? h.completed_at.toISOString() : (h.completed_at ?? null),
  };
}

export async function finalizeHandoverIfBothConfirmed(
  loaded: LoadedMatch,
  handover: Record<string, unknown>
): Promise<string> {
  if (handover.holder_confirmed && handover.owner_confirmed) {
    await Promise.all([
      dbQuery("UPDATE handovers SET completed_at = NOW() WHERE id = $1", [handover.id]),
      dbQuery("UPDATE matches SET state = 'closed', updated_at = NOW() WHERE id = $1", [loaded.match.id]),
      loaded.lostItem
        ? dbQuery("UPDATE items SET status = 'closed', updated_at = NOW() WHERE id = $1", [loaded.lostItem.id])
        : Promise.resolve(),
      loaded.foundItem
        ? dbQuery("UPDATE items SET status = 'closed', updated_at = NOW() WHERE id = $1", [loaded.foundItem.id])
        : Promise.resolve(),
    ]);

    const recipientIds = [...new Set([loaded.match.claimant_id, loaded.lostItem?.user_id, loaded.foundItem?.user_id].filter((x): x is string => Boolean(x)))];
    await Promise.all(
      recipientIds.map((uid) =>
        createNotification({
          userId: uid,
          type: "handover_completed",
          title: "Item reunited & case closed!",
          body: `Handover completed at ${String(handover.location)}. Thank you for using Reunite AI.`,
          link: `/matches/${loaded.match.id}`,
        })
      )
    );
    return "closed";
  }
  return loaded.match.state;
}
