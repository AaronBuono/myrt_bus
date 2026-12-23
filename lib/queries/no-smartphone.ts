import { sql } from "@/lib/db";

type Row = Record<string, unknown>;

export const AUTO_ACTOR_LABEL = "Automatic (no smartphone)";

/**
 * "No smartphone" bookings (migration 006) can't do the pick-up and drop-off photos,
 * so the portal moves them along at the booked times:
 *   confirmed  -> picked_up  once pickup_at has passed (auto_picked_up_at = pickup_at)
 *   picked_up  -> returned   once return_at has passed (auto_returned_at = return_at)
 *
 * A booking whose details WAW hasn't filled in (details_pending) can't have the key, so it stays put.
 *
 * Runs whenever a staff page loads, rather than from a cron: every screen that shows a
 * status calls it first, so staff never see a stale one, and there's no schedule or
 * secret to set up on Vercel. Idempotent and safe to run concurrently (each UPDATE
 * re-checks the status under the row lock, so a booking moves and is audited once).
 *
 * Both steps run in one statement, so a booking whose whole hire has passed unseen goes
 * straight from confirmed to returned, with both audit entries.
 * The key-handover fields (keys_collected_at, keys_returned_at, who) stay empty: they
 * record what WAW actually did, and WAW can still record the handover afterwards.
 */
export async function applyNoSmartphoneTransitions(now: Date = new Date()): Promise<{ pickedUp: number; returned: number; pickedUpIds: string[]; returnedIds: string[] }> {
  const at = now.toISOString();
  const rows = (await sql`
    WITH due AS (
      SELECT id, pickup_at, return_at, status
      FROM bookings
      WHERE no_smartphone AND NOT details_pending
        AND status IN ('confirmed', 'picked_up')
        AND pickup_at <= ${at}::timestamptz
      FOR UPDATE
    ), u AS (
      UPDATE bookings b SET
        status = CASE WHEN b.return_at <= ${at}::timestamptz THEN 'returned'::booking_status ELSE 'picked_up'::booking_status END,
        auto_picked_up_at = CASE WHEN due.status = 'confirmed' THEN b.pickup_at ELSE b.auto_picked_up_at END,
        auto_returned_at  = CASE WHEN b.return_at <= ${at}::timestamptz THEN b.return_at ELSE b.auto_returned_at END,
        manage_token_hash = NULL
      FROM due
      WHERE b.id = due.id
        AND (due.status = 'confirmed' OR b.return_at <= ${at}::timestamptz)
      RETURNING b.id, due.status AS was, b.status AS now_status, b.pickup_at, b.return_at
    ), log AS (
      -- Dated at the booked time, so the history reads in the order things happened.
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details, created_at)
      SELECT 'booking', x.id::text, x.id, x.action, NULL, ${AUTO_ACTOR_LABEL}, jsonb_build_object('automatic', true), x.at
      FROM (
        SELECT id, 'picked_up' AS action, pickup_at AS at FROM u WHERE was = 'confirmed'
        UNION ALL
        SELECT id, 'returned', return_at FROM u WHERE now_status = 'returned'
      ) x
    )
    SELECT id, was, now_status FROM u
  `) as Row[];
  const pickedUpIds = rows.filter((r) => r.was === "confirmed").map((r) => r.id as string);
  const returnedIds = rows.filter((r) => r.now_status === "returned").map((r) => r.id as string);
  return { pickedUp: pickedUpIds.length, returned: returnedIds.length, pickedUpIds, returnedIds };
}

/** Same as above, but never breaks the page that called it. */
export async function applyNoSmartphoneTransitionsSafely(
  /** Told which bookings moved, e.g. to email the booking-notices address. Errors are logged, never thrown. */
  onMoved?: (moved: { pickedUpIds: string[]; returnedIds: string[] }) => void,
): Promise<void> {
  try {
    const r = await applyNoSmartphoneTransitions();
    if (onMoved && (r.pickedUpIds.length || r.returnedIds.length)) onMoved(r);
  } catch (err) {
    console.error("No-smartphone automatic pick-up/drop-off failed:", err);
  }
}

/** Staff can change the flag until the bus has gone out (or been auto-moved). */
export async function setNoSmartphone(bookingId: string, value: boolean, actor: { userId: string; label: string }): Promise<boolean> {
  const rows = (await sql`
    WITH u AS (
      UPDATE bookings SET no_smartphone = ${value}::boolean
      WHERE id = ${bookingId}::uuid AND status = 'confirmed' AND no_smartphone <> ${value}::boolean
      RETURNING id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', id::text, id, 'updated', ${actor.userId}::uuid, ${actor.label},
             jsonb_build_object('no_smartphone', ${value}::boolean)
      FROM u
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}
