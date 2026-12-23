import { sql } from "@/lib/db";
import { holderState, type BusKey, type KeyHolder } from "@/lib/keys";

type Row = Record<string, unknown>;
type Actor = { userId: string; userLabel: string };

function toHolder(r: Row): KeyHolder {
  return {
    bookingId: r.booking_id as string, reference: r.reference as string,
    contact: (r.contact_person as string | null) ?? null, phone: (r.contact_phone as string | null) || null,
    collectedAt: new Date(r.keys_collected_at as string).toISOString(),
    returnAt: new Date(r.return_at as string).toISOString(),
    state: holderState(r.status as string, new Date(r.return_at as string)),
  };
}

/** Every key with whoever has it now. In-use keys first, then by name ("Key 2" before "Key 10"). */
export async function getKeys(): Promise<BusKey[]> {
  const rows = (await sql`
    SELECT k.id, k.name, k.notes, k.is_active,
           b.id AS booking_id, b.reference, b.contact_person, b.contact_phone, b.status::text AS status,
           b.keys_collected_at, b.return_at
    FROM bus_keys k
    LEFT JOIN bookings b ON b.key_id = k.id AND b.keys_collected_at IS NOT NULL AND b.keys_returned_at IS NULL
    ORDER BY k.is_active DESC, length(k.name), k.name
  `) as Row[];
  return rows.map((r) => ({
    id: r.id as string, name: r.name as string, notes: (r.notes as string | null) ?? null,
    isActive: r.is_active as boolean, holder: r.booking_id ? toHolder(r) : null,
  }));
}

/** Hires holding a key that WAW didn't (or couldn't) name at the handover. */
export async function getUnnamedKeysOut(): Promise<KeyHolder[]> {
  const rows = (await sql`
    SELECT id AS booking_id, reference, contact_person, contact_phone, status::text AS status, keys_collected_at, return_at
    FROM bookings
    WHERE key_id IS NULL AND keys_collected_at IS NOT NULL AND keys_returned_at IS NULL
    ORDER BY return_at
  `) as Row[];
  return rows.map(toHolder);
}

/** The latest handovers, newest first: who had which key, and when. */
export async function getKeyHistory(limit = 30) {
  return (await sql`
    SELECT b.id, b.reference, b.contact_person, b.keys_collected_at, b.keys_returned_at, k.name AS key_name,
           o.display_name AS handed_over_by, i.display_name AS ticked_back_by
    FROM bookings b
    LEFT JOIN bus_keys k ON k.id = b.key_id
    LEFT JOIN users o ON o.id = b.picked_up_by_user_id
    LEFT JOIN users i ON i.id = b.returned_by_user_id
    WHERE b.keys_collected_at IS NOT NULL
    ORDER BY b.keys_collected_at DESC
    LIMIT ${limit}
  `) as Row[];
}

/** Adds a key (no id) or edits one. "duplicate" = another key has that name. */
export async function saveKey(
  data: { id: string | null; name: string; notes: string | null; isActive: boolean }, actor: Actor,
): Promise<"ok" | "duplicate" | "not_found"> {
  try {
    const rows = (data.id
      ? await sql`
          WITH old AS (
            SELECT id, name, notes, is_active FROM bus_keys WHERE id = ${data.id}::uuid FOR UPDATE
          ), u AS (
            UPDATE bus_keys k SET name = ${data.name}, notes = ${data.notes}::text, is_active = ${data.isActive}::boolean
            FROM old WHERE k.id = old.id RETURNING k.id
          ), log AS (
            INSERT INTO audit_log (entity_type, entity_id, action, actor_user_id, actor_label, details)
            SELECT 'key', old.id::text, 'updated', ${actor.userId}::uuid, ${actor.userLabel},
                   jsonb_build_object('name', ${data.name}::text, 'notes', ${data.notes}::text, 'is_active', ${data.isActive}::boolean,
                                      'was', jsonb_build_object('name', old.name, 'notes', old.notes, 'is_active', old.is_active))
            FROM old JOIN u ON u.id = old.id
          )
          SELECT id FROM u`
      : await sql`
          WITH u AS (
            INSERT INTO bus_keys (name, notes, is_active, created_by_user_id)
            VALUES (${data.name}, ${data.notes}::text, ${data.isActive}::boolean, ${actor.userId}::uuid) RETURNING id
          ), log AS (
            INSERT INTO audit_log (entity_type, entity_id, action, actor_user_id, actor_label, details)
            SELECT 'key', id::text, 'created', ${actor.userId}::uuid, ${actor.userLabel}, jsonb_build_object('name', ${data.name}::text)
            FROM u
          )
          SELECT id FROM u`) as Row[];
    return rows.length > 0 ? "ok" : "not_found";
  } catch (err) {
    const e = err as { code?: string; constraint?: string };
    if (e?.code === "23505" && e?.constraint === "bus_keys_name_key") return "duplicate";
    throw err;
  }
}

/**
 * Admin correction: which key a booking has (null = not recorded). If the key is out with another
 * booking the two swap, so one physical key is never recorded in two places. Both are audited.
 * False when nothing changed (no key was handed over, or it already has that key).
 */
export async function setBookingKey(bookingId: string, keyId: string | null, actor: Actor): Promise<boolean> {
  const rows = (await sql`
    WITH me AS (
      SELECT id, key_id, keys_returned_at IS NULL AS live FROM bookings
      WHERE id = ${bookingId}::uuid AND keys_collected_at IS NOT NULL AND key_id IS DISTINCT FROM ${keyId}::uuid
      FOR UPDATE
    ), other AS (
      SELECT b.id FROM bookings b
      WHERE EXISTS (SELECT 1 FROM me WHERE me.live AND me.id <> b.id)
        AND b.key_id = ${keyId}::uuid AND b.keys_collected_at IS NOT NULL AND b.keys_returned_at IS NULL
      FOR UPDATE
    ), changes AS (
      SELECT me.id, me.key_id AS from_key, ${keyId}::uuid AS to_key FROM me
      UNION ALL
      SELECT other.id, ${keyId}::uuid, me.key_id FROM other, me
    ), u AS (
      UPDATE bookings b SET key_id = c.to_key FROM changes c WHERE b.id = c.id
      RETURNING b.id, c.from_key, c.to_key
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', u.id::text, u.id, 'key_changed', ${actor.userId}::uuid, ${actor.userLabel},
             jsonb_build_object('from', f.name, 'to', t.name, 'from_id', u.from_key, 'to_id', u.to_key)
      FROM u LEFT JOIN bus_keys f ON f.id = u.from_key LEFT JOIN bus_keys t ON t.id = u.to_key
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

/** Bookings whose key was, or will be, collected around [from, to] (the caller works out the exact day with keyDay). */
export async function getKeyCollections(from: string, to: string) {
  return (await sql`
    SELECT b.id, b.reference, b.booker_name, k.name AS key_name, b.keys_collected_at,
           (b.keys_collected_at AT TIME ZONE 'Australia/Melbourne')::date::text AS collected_day,
           to_char(b.key_pickup_at AT TIME ZONE 'Australia/Melbourne', 'YYYY-MM-DD"T"HH24:MI') AS key_pickup,
           (b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date::text AS start_day,
           to_char(b.pickup_at AT TIME ZONE 'Australia/Melbourne', 'HH24:MI') AS pickup_hm
    FROM bookings b
    LEFT JOIN bus_keys k ON k.id = b.key_id
    WHERE (b.keys_collected_at IS NOT NULL AND b.status <> 'cancelled'
           AND (b.keys_collected_at AT TIME ZONE 'Australia/Melbourne')::date BETWEEN ${from}::date AND ${to}::date)
       -- Not collected yet: the key day is at most KEY_LOOKBACK_DAYS (7) before the pick-up.
       OR (b.keys_collected_at IS NULL AND b.status IN ('confirmed', 'picked_up')
           AND (b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date BETWEEN ${from}::date AND ${to}::date + 7)
    ORDER BY COALESCE(b.keys_collected_at, b.key_pickup_at, b.pickup_at)
  `) as Row[];
}
