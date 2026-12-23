import { sql } from "@/lib/db";
import { isKeyConflict } from "@/lib/reference";
import type { PaymentMethod } from "@/lib/payment";

type Row = Record<string, unknown>;

// ── Dashboard ────────────────────────────────────────────────

export async function getDashboardStats() {
  // Months are Melbourne months, not UTC ones (UTC would count the first ~11 hours
  // of a Melbourne month in the month before).
  const rows = (await sql`
    SELECT
      COUNT(*)                                                                      AS total_bookings,
      COUNT(*) FILTER (
        WHERE DATE_TRUNC('month', created_at AT TIME ZONE 'Australia/Melbourne')
            = DATE_TRUNC('month', NOW() AT TIME ZONE 'Australia/Melbourne')
      )                                                                             AS bookings_this_month,
      COALESCE(SUM(amount_due) FILTER (
        WHERE paid_at IS NOT NULL
          AND DATE_TRUNC('month', paid_at AT TIME ZONE 'Australia/Melbourne')
            = DATE_TRUNC('month', NOW() AT TIME ZONE 'Australia/Melbourne')
      ), 0)                                                                         AS revenue_this_month
    FROM bookings
    WHERE status != 'cancelled'
  `) as Row[];
  const r = rows[0];
  return {
    totalBookings:      Number(r.total_bookings),
    bookingsThisMonth:  Number(r.bookings_this_month),
    revenueThisMonth:   Number(r.revenue_this_month),
  };
}

export async function getRecentBookings(limit = 5) {
  return (await sql`
    SELECT b.id, b.reference, b.booker_name, b.status, b.start_date, b.end_date,
           b.destination, b.amount_due, b.category, b.zone_name, b.details_pending
    FROM bookings b
    ORDER BY b.created_at DESC
    LIMIT ${limit}
  `) as Row[];
}

// ── Bookings ─────────────────────────────────────────────────

export async function getBookingsList(filters: {
  status?: string;
  category?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  source?: string;
} = {}) {
  // A GET filter form submits blank fields as "": treat them (and malformed dates) as "no filter".
  const text = (v?: string) => v?.trim() || null;
  const date = (v?: string) => {
    const d = v?.trim() ?? "";
    const t = new Date(`${d}T00:00:00Z`);
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(t.getTime()) && t.toISOString().startsWith(d) ? d : null;
  };
  // "current" = upcoming and active (not yet returned or cancelled), the list's default view.
  const current = text(filters.status) === "current";
  const status = current ? null : text(filters.status), category = text(filters.category), search = text(filters.search);
  const source = text(filters.source), dateFrom = date(filters.dateFrom), dateTo = date(filters.dateTo);
  return (await sql`
    SELECT
      b.id, b.reference, b.booker_name, b.contact_phone, b.booker_email,
      b.category, b.customer_code, b.is_invoiced_org, b.status, b.zone_name,
      b.start_date, b.end_date, b.pickup_time, b.dropoff_time,
      b.destination, b.amount_due, b.created_at, b.source, b.km_used, b.paid_at, b.details_pending,
      EXISTS (SELECT 1 FROM trip_checks tc WHERE tc.booking_id = b.id AND tc.kind = 'check_in')  AS checked_in,
      EXISTS (SELECT 1 FROM trip_checks tc WHERE tc.booking_id = b.id AND tc.kind = 'check_out') AS checked_out,
      cb.display_name AS created_by,
      d.full_name  AS driver_name,
      d.mobile     AS driver_mobile,
      d.licence_number,
      d.licence_expiry,
      d.home_address
    FROM bookings b
    LEFT JOIN booking_drivers d ON d.booking_id = b.id AND d.position = 0
    LEFT JOIN users cb ON cb.id = b.created_by_user_id
    WHERE TRUE
      AND (${status}::text IS NULL OR b.status::text = ${status}::text)
      AND (NOT ${current}::boolean OR b.status IN ('confirmed', 'picked_up'))
      AND (${category}::text IS NULL OR b.category::text = ${category}::text)
      AND (${source}::text IS NULL OR b.source = ${source}::text)
      AND (${search}::text IS NULL OR (
            b.booker_name ILIKE ${`%${search}%`}
         OR b.reference   ILIKE ${`%${search}%`}
         OR b.booker_email ILIKE ${`%${search}%`}
         OR b.customer_code ILIKE ${`%${search}%`}
      ))
      AND (${dateFrom}::date IS NULL OR b.start_date >= ${dateFrom}::date)
      AND (${dateTo}::date IS NULL OR b.start_date <= ${dateTo}::date)
    ORDER BY
      CASE WHEN ${current}::boolean THEN b.pickup_at END ASC,
      b.created_at DESC
    LIMIT 200
  `) as Row[];
}

export async function getBookingDetail(id: string) {
  const rows = (await sql`
    SELECT
      b.id, b.reference, b.booker_name, b.organisation_name, b.contact_person, b.contact_phone,
      b.booker_email, b.contact_address, b.category, b.customer_code, b.is_invoiced_org, b.status,
      b.zone_name, b.rate_per_day, b.additional_day_rate,
      b.start_date::text AS start_date, b.end_date::text AS end_date,
      to_char(b.pickup_time, 'HH24:MI') AS pickup_time, to_char(b.dropoff_time, 'HH24:MI') AS dropoff_time,
      b.pickup_at, b.return_at, b.key_pickup_at,
      b.destination, b.purpose, b.passenger_count,
      b.amount_due, b.payment_method::text AS payment_method, b.paid_at, pd.display_name AS paid_recorded_by,
      b.conditions_accepted_at, c.version AS conditions_version,
      b.key_id, bk.name AS key_name,
      b.keys_collected_at, b.licence_sighted, b.key_handed_over, b.odometer_out, pu.display_name AS picked_up_by,
      b.keys_returned_at, b.odometer_in, b.fuel_full, b.bus_cleaned, b.damage_notes, b.damage_photo_url,
      rt.display_name AS returned_by,
      b.cancelled_at, b.cancellation_reason, cu.display_name AS cancelled_by, b.created_at,
      b.replaces_booking_id, prev.reference AS replaces_reference,
      nxt.id AS replaced_by_id, nxt.reference AS replaced_by_reference,
      d.full_name    AS driver_name,
      d.mobile       AS driver_mobile,
      d.licence_number,
      d.licence_state,
      d.licence_expiry,
      d.home_address,
      d.age_confirmed,
      (SELECT json_agg(json_build_object(
                'name', x.full_name, 'mobile', x.mobile, 'licence_number', x.licence_number,
                'licence_state', x.licence_state, 'licence_expiry', x.licence_expiry::text,
                'home_address', x.home_address, 'age_confirmed', x.age_confirmed) ORDER BY x.position)
         FROM booking_drivers x WHERE x.booking_id = b.id AND x.position > 0) AS additional_drivers,
      b.source, b.on_behalf, cb.display_name AS created_by,
      b.no_smartphone, b.auto_picked_up_at, b.auto_returned_at, b.details_pending
    FROM bookings b
    LEFT JOIN booking_drivers d ON d.booking_id = b.id AND d.position = 0
    LEFT JOIN conditions_of_use c ON c.id = b.conditions_version_id
    LEFT JOIN bus_keys bk ON bk.id = b.key_id
    LEFT JOIN users pu ON pu.id = b.picked_up_by_user_id
    LEFT JOIN users pd ON pd.id = b.paid_recorded_by_user_id
    LEFT JOIN users rt ON rt.id = b.returned_by_user_id
    LEFT JOIN users cu ON cu.id = b.cancelled_by_user_id
    LEFT JOIN users cb ON cb.id = b.created_by_user_id
    LEFT JOIN bookings prev ON prev.id = b.replaces_booking_id
    LEFT JOIN bookings nxt ON nxt.replaces_booking_id = b.id
    WHERE b.id = ${id}::uuid
    LIMIT 1
  `) as Row[];
  return rows[0] ?? null;
}

export async function getBookingAudit(bookingId: string) {
  return (await sql`
    SELECT action, actor_label, details, created_at
    FROM audit_log
    WHERE booking_id = ${bookingId}::uuid
    ORDER BY created_at ASC
  `) as Row[];
}

export async function getBookingEmails(bookingId: string) {
  return (await sql`
    SELECT kind, to_address, subject, status, error, created_at, updated_at
    FROM email_log
    WHERE booking_id = ${bookingId}::uuid
    ORDER BY created_at DESC
  `) as Row[];
}

/** Recent emails that bounced, were marked as spam, or failed to send. */
export async function getEmailProblems(limit = 20) {
  return (await sql`
    SELECT e.id, e.kind, e.to_address, e.status, e.error, e.created_at,
           b.id AS booking_id, b.reference, b.status AS booking_status
    FROM email_log e
    LEFT JOIN bookings b ON b.id = e.booking_id
    WHERE e.status IN ('bounced', 'complained', 'failed')
      AND e.created_at > NOW() - INTERVAL '60 days'
    ORDER BY e.created_at DESC
    LIMIT ${limit}
  `) as Row[];
}

// ── Day view (counter) ───────────────────────────────────────

/**
 * Everything happening on a Melbourne calendar date: pickups, returns, and anything
 * picked up earlier that's still out. Cancelled bookings are included so staff can
 * recognise an old confirmation.
 */
export async function getDayView(date: string) {
  return (await sql`
    SELECT
      b.id, b.reference, b.status, b.booker_name, b.organisation_name, b.contact_person, b.contact_phone,
      b.booker_email, b.contact_address, b.destination, b.zone_name, b.amount_due, b.category, b.is_invoiced_org,
      b.pickup_at, b.return_at, b.cancelled_at, b.cancellation_reason,
      b.key_id, bk.name AS key_name, b.keys_collected_at, b.odometer_out, b.keys_returned_at, b.odometer_in,
      b.fuel_full, b.bus_cleaned, b.damage_notes, b.damage_photo_url,
      b.paid_at, b.payment_method::text AS payment_method,
      b.no_smartphone, b.auto_picked_up_at, b.auto_returned_at, b.details_pending,
      nxt.reference AS replaced_by_reference,
      prev.id AS prev_keys_id, prev.reference AS prev_keys_reference, prev.contact_person AS prev_keys_contact,
      -- Still on the road (or the key was collected early): WAW must not tick it back from this pop-up.
      (prev.status = 'picked_up' AND prev.return_at > NOW()) AS prev_keys_still_out, prev.return_at AS prev_keys_return_at,
      prev.key_id AS prev_keys_key_id, prev.key_name AS prev_keys_key_name,
      kb.display_name AS keys_back_by,
      d.full_name AS driver_name, d.mobile AS driver_mobile,
      d.licence_number, d.licence_state, d.licence_expiry::text AS licence_expiry, d.home_address,
      (b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date = ${date}::date AS is_pickup_day,
      -- Starts in the next week and the hirer may come in for the key early (DaySection decides when).
      (b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date > ${date}::date AS is_key_ahead,
      (b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date::text AS start_day,
      to_char(b.pickup_at AT TIME ZONE 'Australia/Melbourne', 'HH24:MI') AS pickup_hm,
      to_char(b.key_pickup_at AT TIME ZONE 'Australia/Melbourne', 'YYYY-MM-DD"T"HH24:MI') AS key_pickup,
      (b.return_at AT TIME ZONE 'Australia/Melbourne')::date = ${date}::date AS is_return_day,
      (b.return_at AT TIME ZONE 'Australia/Melbourne')::date < ${date}::date AS is_after_return_day,
      b.return_at < NOW() AS return_time_passed
    FROM bookings b
    LEFT JOIN booking_drivers d ON d.booking_id = b.id AND d.position = 0
    LEFT JOIN bookings nxt ON nxt.replaces_booking_id = b.id
    LEFT JOIN users kb ON kb.id = b.returned_by_user_id
    LEFT JOIN bus_keys bk ON bk.id = b.key_id
    -- The hire before this one, if its keys were never ticked back (warned about at the next handover).
    LEFT JOIN LATERAL (
      SELECT p.id, p.reference, p.contact_person, p.keys_returned_at, p.status, p.return_at, p.key_id, pk.name AS key_name
      FROM bookings p
      LEFT JOIN bus_keys pk ON pk.id = p.key_id
      WHERE p.id <> b.id AND p.status IN ('picked_up', 'returned') AND p.pickup_at < b.pickup_at
      ORDER BY p.pickup_at DESC
      LIMIT 1
    ) prev ON prev.keys_returned_at IS NULL
    WHERE (b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date = ${date}::date
       OR (b.return_at AT TIME ZONE 'Australia/Melbourne')::date = ${date}::date
       OR (b.status = 'picked_up' AND (b.return_at AT TIME ZONE 'Australia/Melbourne')::date < ${date}::date)
       -- Early key collection: a hire starting in the next week, not handed over yet (or handed over today).
       OR ((b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date BETWEEN ${date}::date + 1 AND ${date}::date + 7
           AND (b.status = 'confirmed'
                OR (b.status = 'picked_up' AND (b.keys_collected_at AT TIME ZONE 'Australia/Melbourne')::date = ${date}::date)))
       -- Dropped off in the last week but keys not ticked back yet: keep it on the list.
       OR (b.status = 'returned' AND b.keys_returned_at IS NULL
           AND (b.return_at AT TIME ZONE 'Australia/Melbourne')::date BETWEEN ${date}::date - 7 AND ${date}::date)
    ORDER BY b.pickup_at ASC
  `) as Row[];
}

/** Hires holding a key right now (handed over, not ticked back, not dropped off), whether or not the key was named. */
export async function getKeysOut(): Promise<Array<{ id: string; reference: string; contact: string | null; returnAt: string }>> {
  const rows = (await sql`
    SELECT id, reference, contact_person, return_at FROM bookings
    WHERE status = 'picked_up' AND keys_collected_at IS NOT NULL AND keys_returned_at IS NULL
    ORDER BY return_at
  `) as Row[];
  return rows.map((r) => ({
    id: r.id as string, reference: r.reference as string,
    contact: (r.contact_person as string | null) ?? null, returnAt: new Date(r.return_at as string).toISOString(),
  }));
}

/** Active and completed bookings whose Melbourne pick-up..return dates touch [from, to] (month calendar). */
export async function getCalendarBookings(from: string, to: string) {
  return (await sql`
    SELECT b.id, b.reference, b.status, b.booker_name, b.pickup_at, b.return_at,
           (b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date::text AS start_day,
           (b.return_at AT TIME ZONE 'Australia/Melbourne')::date::text AS end_day
    FROM bookings b
    WHERE b.status IN ('confirmed', 'picked_up', 'returned')
      AND (b.pickup_at AT TIME ZONE 'Australia/Melbourne')::date <= ${to}::date
      AND ((b.return_at AT TIME ZONE 'Australia/Melbourne')::date >= ${from}::date OR b.status = 'picked_up')
    ORDER BY b.pickup_at ASC
  `) as Row[];
}

/**
 * Returns "ok", "not_confirmed" (cancelled or already out), "details_pending" (a WAW booking whose
 * driver, licence and conditions haven't been filled in), "unpaid" (the hirer pays at pickup and no
 * payment was recorded, before or with this pickup) or "key_out" (that key is recorded as being with
 * another booking).
 */
export async function recordPickup(bookingId: string, data: {
  userId: string; userLabel: string; licenceSighted: boolean; keyHandedOver: boolean;
  paymentMethod: PaymentMethod | null;
  /** The driver now types the reading at check-in; WAW no longer does. Kept for admin corrections and tests. */
  odometerOut?: number | null;
  /** Which key (bus_keys.id). Null = WAW couldn't tell. */
  keyId?: string | null;
}): Promise<"ok" | "not_confirmed" | "details_pending" | "unpaid" | "key_out"> {
  const keyId = data.keyId ?? null;
  let rows: Row[];
  try {
    rows = (await sql`
    WITH u AS (
      UPDATE bookings SET
        status = 'picked_up', keys_collected_at = NOW(), picked_up_by_user_id = ${data.userId}::uuid,
        odometer_out = COALESCE(${data.odometerOut ?? null}::int, odometer_out), licence_sighted = ${data.licenceSighted}, key_handed_over = ${data.keyHandedOver},
        manage_token_hash = NULL, key_id = ${keyId}::uuid,
        paid_at = CASE WHEN paid_at IS NULL AND ${data.paymentMethod}::text IS NOT NULL THEN NOW() ELSE paid_at END,
        payment_method = CASE WHEN paid_at IS NULL AND ${data.paymentMethod}::text IS NOT NULL
                              THEN ${data.paymentMethod}::text::payment_method ELSE payment_method END,
        paid_recorded_by_user_id = CASE WHEN paid_at IS NULL AND ${data.paymentMethod}::text IS NOT NULL
                                        THEN ${data.userId}::uuid ELSE paid_recorded_by_user_id END
      -- A no-smartphone booking the portal already moved to picked_up can still have its handover recorded.
      WHERE id = ${bookingId}::uuid AND NOT details_pending
        AND (status = 'confirmed' OR (status = 'picked_up' AND auto_picked_up_at IS NOT NULL AND keys_collected_at IS NULL))
        AND (paid_at IS NOT NULL OR ${data.paymentMethod}::text IS NOT NULL
             OR category = 'c' OR is_invoiced_org OR amount_due <= 0)
      RETURNING id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', id::text, id, 'picked_up', ${data.userId}::uuid, ${data.userLabel},
             jsonb_build_object('odometer_out', ${data.odometerOut ?? null}::int, 'licence_sighted', ${data.licenceSighted}::boolean,
                                'key_handed_over', ${data.keyHandedOver}::boolean, 'payment_method', ${data.paymentMethod}::text,
                                'key', (SELECT name FROM bus_keys WHERE id = ${keyId}::uuid), 'key_id', ${keyId}::uuid)
      FROM u
    )
    SELECT id FROM u
  `) as Row[];
  } catch (err) {
    if (isKeyConflict(err)) return "key_out";
    throw err;
  }
  if (rows.length > 0) return "ok";
  const cur = (await sql`
    SELECT status = 'confirmed' OR (status = 'picked_up' AND auto_picked_up_at IS NOT NULL AND keys_collected_at IS NULL) AS open, details_pending
    FROM bookings WHERE id = ${bookingId}::uuid
  `) as Row[];
  if (cur[0]?.open !== true) return "not_confirmed";
  return cur[0].details_pending === true ? "details_pending" : "unpaid";
}

/** Ticks a booking as paid. False if it was already paid, is cancelled, or its details (so its price) aren't final. */
export async function markPaid(bookingId: string, data: { userId: string; userLabel: string; method: PaymentMethod }): Promise<boolean> {
  const rows = (await sql`
    WITH u AS (
      UPDATE bookings SET paid_at = NOW(), payment_method = ${data.method}::text::payment_method,
                          paid_recorded_by_user_id = ${data.userId}::uuid
      WHERE id = ${bookingId}::uuid AND paid_at IS NULL AND status <> 'cancelled' AND NOT details_pending
      RETURNING id, amount_due
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', id::text, id, 'paid', ${data.userId}::uuid, ${data.userLabel},
             jsonb_build_object('payment_method', ${data.method}::text, 'amount', amount_due)
      FROM u
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

/** Admin undo of a paid tick made by mistake. */
export async function clearPaid(bookingId: string, data: { userId: string; userLabel: string }): Promise<boolean> {
  const rows = (await sql`
    WITH old AS (
      SELECT id, payment_method::text AS method, paid_at FROM bookings WHERE id = ${bookingId}::uuid AND paid_at IS NOT NULL
    ), u AS (
      UPDATE bookings b SET paid_at = NULL, payment_method = NULL, paid_recorded_by_user_id = NULL
      FROM old WHERE b.id = old.id
      RETURNING b.id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', old.id::text, old.id, 'payment_cleared', ${data.userId}::uuid, ${data.userLabel},
             jsonb_build_object('payment_method', old.method, 'paid_at', old.paid_at)
      FROM old JOIN u ON u.id = old.id
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

/**
 * Admin fallback for a pickup recorded by mistake: back to confirmed, handover fields cleared.
 * Also turns off "No smartphone", so an automatic pickup that's undone stays undone.
 * Payment is left alone (undo it separately). The old manage link was cleared at pickup, so
 * the hirer needs "Resend confirmation" for a new one. Old values are kept in the audit log.
 */
export async function undoPickup(bookingId: string, data: { userId: string; userLabel: string }): Promise<boolean> {
  const rows = (await sql`
    WITH old AS (
      SELECT id, keys_collected_at, picked_up_by_user_id, licence_sighted, key_handed_over, no_smartphone, auto_picked_up_at, key_id
      FROM bookings WHERE id = ${bookingId}::uuid AND status = 'picked_up'
      FOR UPDATE
    ), u AS (
      UPDATE bookings b SET status = 'confirmed', keys_collected_at = NULL, picked_up_by_user_id = NULL,
                            licence_sighted = NULL, key_handed_over = NULL, key_id = NULL,
                            -- Otherwise the no-smartphone sweep would move it straight back out.
                            no_smartphone = FALSE, auto_picked_up_at = NULL
      FROM old WHERE b.id = old.id
      RETURNING b.id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', old.id::text, old.id, 'pickup_undone', ${data.userId}::uuid, ${data.userLabel},
             jsonb_build_object('keys_collected_at', old.keys_collected_at, 'picked_up_by_user_id', old.picked_up_by_user_id,
                                'licence_sighted', old.licence_sighted, 'key_handed_over', old.key_handed_over,
                                'no_smartphone', old.no_smartphone, 'auto_picked_up_at', old.auto_picked_up_at, 'key_id', old.key_id)
      FROM old JOIN u ON u.id = old.id
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

/**
 * Admin fallback for a return recorded by mistake: back to picked_up, return readings cleared.
 * Also turns off "No smartphone", so an automatic return that's undone stays undone
 * (damage notes and photos are kept). Throws an overlap violation (23P01) if another booking
 * now holds those dates, or a key conflict if its key has since gone out with someone else.
 */
export async function undoReturn(bookingId: string, data: { userId: string; userLabel: string }): Promise<boolean> {
  const rows = (await sql`
    WITH old AS (
      SELECT id, keys_returned_at, returned_by_user_id, odometer_in, fuel_full, bus_cleaned, no_smartphone, auto_returned_at
      FROM bookings WHERE id = ${bookingId}::uuid AND status = 'returned'
      FOR UPDATE
    ), u AS (
      UPDATE bookings b SET status = 'picked_up', keys_returned_at = NULL, returned_by_user_id = NULL,
                            odometer_in = NULL, fuel_full = NULL, bus_cleaned = NULL,
                            -- Otherwise the no-smartphone sweep would mark it back again.
                            no_smartphone = FALSE, auto_returned_at = NULL
      FROM old WHERE b.id = old.id
      RETURNING b.id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', old.id::text, old.id, 'return_undone', ${data.userId}::uuid, ${data.userLabel},
             jsonb_build_object('keys_returned_at', old.keys_returned_at, 'returned_by_user_id', old.returned_by_user_id,
                                'odometer_in', old.odometer_in, 'fuel_full', old.fuel_full, 'bus_cleaned', old.bus_cleaned,
                                'no_smartphone', old.no_smartphone, 'auto_returned_at', old.auto_returned_at)
      FROM old JOIN u ON u.id = old.id
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

/** Returns "ok", "not_out" (booking isn't picked up) or "odometer" (reading below odometer out). */
export async function recordReturn(bookingId: string, data: {
  userId: string; userLabel: string; odometerIn: number; fuelFull: boolean; busCleaned: boolean;
  damageNotes: string | null; damagePhotoUrl: string | null;
}): Promise<"ok" | "not_out" | "odometer"> {
  const current = (await sql`SELECT status, odometer_out FROM bookings WHERE id = ${bookingId}::uuid`) as Row[];
  if (current[0]?.status !== "picked_up") return "not_out";
  if (current[0].odometer_out !== null && data.odometerIn < Number(current[0].odometer_out)) return "odometer";

  const rows = (await sql`
    WITH u AS (
      UPDATE bookings SET
        status = 'returned', keys_returned_at = NOW(), returned_by_user_id = ${data.userId}::uuid,
        odometer_in = ${data.odometerIn}, fuel_full = ${data.fuelFull}, bus_cleaned = ${data.busCleaned},
        damage_notes = ${data.damageNotes}::text, damage_photo_url = ${data.damagePhotoUrl}::text
      WHERE id = ${bookingId}::uuid AND status = 'picked_up'
      RETURNING id, odometer_out
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', id::text, id, 'returned', ${data.userId}::uuid, ${data.userLabel},
             jsonb_build_object('odometer_in', ${data.odometerIn}::int, 'km', ${data.odometerIn}::int - odometer_out,
                                'fuel_full', ${data.fuelFull}::boolean, 'bus_cleaned', ${data.busCleaned}::boolean,
                                'damage_notes', ${data.damageNotes}::text, 'damage_photo_url', ${data.damagePhotoUrl}::text)
      FROM u
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0 ? "ok" : "not_out";
}

/**
 * WAW (or an admin) ticks that the keys are back through the key slot. Sets keys_returned_at and who.
 * A booking still out (the hirer didn't record a drop-off) moves to returned, so the bus is free.
 * A booking cancelled after its key went out stays cancelled; only the key is ticked.
 * Returns "returned" when it moved the booking, "ok" when only the key was ticked, or
 * "not_out" (never picked up, or the keys were already ticked back).
 */
export async function markKeysBack(
  bookingId: string,
  data: { userId: string; userLabel: string; /** Refuse a hire whose return time hasn't come (the handover pop-up). */ onlyIfEnded?: boolean },
): Promise<"ok" | "returned" | "not_out"> {
  const rows = (await sql`
    WITH old AS (
      SELECT id, status FROM bookings
      WHERE id = ${bookingId}::uuid AND keys_returned_at IS NULL
        AND (status IN ('picked_up', 'returned') OR (status = 'cancelled' AND keys_collected_at IS NOT NULL))
        AND (NOT ${data.onlyIfEnded ?? false}::boolean OR status <> 'picked_up' OR return_at <= NOW())
      FOR UPDATE
    ), u AS (
      UPDATE bookings b SET keys_returned_at = NOW(), returned_by_user_id = ${data.userId}::uuid,
        status = CASE WHEN old.status = 'cancelled' THEN old.status ELSE 'returned'::booking_status END
      FROM old WHERE b.id = old.id
      RETURNING b.id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', old.id::text, old.id, x.action, ${data.userId}::uuid, ${data.userLabel}, x.details
      FROM old JOIN u ON u.id = old.id
      CROSS JOIN LATERAL (
        SELECT 'keys_back' AS action, jsonb_build_object('status_before', old.status::text) AS details
        UNION ALL
        SELECT 'returned', jsonb_build_object('via', 'keys_back') WHERE old.status = 'picked_up'
      ) x
    )
    SELECT old.status::text AS was FROM old JOIN u ON u.id = old.id
  `) as Row[];
  if (!rows[0]) return "not_out";
  return rows[0].was === "picked_up" ? "returned" : "ok";
}

// ── Pricing ──────────────────────────────────────────────────

export async function getPricingZones() {
  return (await sql`
    SELECT id, zone_name, examples, rate_a, rate_b, display_order
    FROM pricing_zones
    WHERE is_active
    ORDER BY display_order
  `) as Row[];
}

// Single statement rather than BEGIN/COMMIT: Neon's HTTP driver runs each query in its own
// transaction, so separate statements would not be atomic. One history row per rate that changed.
export async function updateZoneRates(zoneId: string, rates: { a: number; b: number }, userId: string) {
  await sql`
    WITH z AS (
      SELECT id, rate_a, rate_b FROM pricing_zones WHERE id = ${zoneId}::uuid
    ), h AS (
      INSERT INTO pricing_history (zone_id, category, old_rate, new_rate, changed_by_user_id)
      SELECT id, 'a', rate_a, ${rates.a}::numeric, ${userId}::uuid FROM z WHERE rate_a <> ${rates.a}::numeric
      UNION ALL
      SELECT id, 'b', rate_b, ${rates.b}::numeric, ${userId}::uuid FROM z WHERE rate_b <> ${rates.b}::numeric
    )
    UPDATE pricing_zones
    SET rate_a = ${rates.a}::numeric, rate_b = ${rates.b}::numeric, updated_at = NOW(), updated_by_user_id = ${userId}::uuid
    WHERE id = ${zoneId}::uuid
  `;
}

// ── Conditions of Use ────────────────────────────────────────

export async function getConditionsHistory() {
  return (await sql`
    SELECT id, version, content, is_current, created_at
    FROM conditions_of_use
    ORDER BY version DESC
  `) as Row[];
}

export async function publishNewConditions(content: string, userId: string): Promise<number> {
  const rows = (await sql`
    WITH off AS (
      UPDATE conditions_of_use SET is_current = FALSE WHERE is_current = TRUE RETURNING version
    )
    INSERT INTO conditions_of_use (version, content, is_current, created_by_user_id)
    SELECT GREATEST(
             COALESCE((SELECT MAX(version) FROM conditions_of_use), 0),
             COALESCE((SELECT MAX(version) FROM off), 0)
           ) + 1,
           ${content}, TRUE, ${userId}::uuid
    RETURNING version
  `) as Row[];
  return Number(rows[0].version);
}

// ── Settings ─────────────────────────────────────────────────

export async function getSystemSettings() {
  const rows = (await sql`SELECT * FROM system_settings LIMIT 1`) as Row[];
  return rows[0] ?? null;
}

export async function updateSystemSettings(data: {
  registeredName?: string;
  registrationNumber?: string;
  abn?: string;
  postalAddress?: string;
  treasurerName?: string;
  treasurerMobile?: string;
  emailReplyTo?: string;
  selfCancelCutoffHours?: number;
  adminNotifyEmail?: string;
  returnEarliest?: string;
  returnLatest?: string;
}) {
  await sql`
    UPDATE system_settings SET
      return_earliest = COALESCE(${data.returnEarliest ?? null}::time, return_earliest),
      return_latest   = COALESCE(${data.returnLatest ?? null}::time, return_latest),
      self_cancel_cutoff_hours = COALESCE(${data.selfCancelCutoffHours ?? null}::int, self_cancel_cutoff_hours),
      admin_notify_email  = ${data.adminNotifyEmail ?? null}::text,
      registered_name     = COALESCE(${data.registeredName ?? null}, registered_name),
      registration_number = COALESCE(${data.registrationNumber ?? null}, registration_number),
      abn                 = COALESCE(${data.abn ?? null}, abn),
      postal_address      = COALESCE(${data.postalAddress ?? null}, postal_address),
      treasurer_name      = COALESCE(${data.treasurerName ?? null}, treasurer_name),
      treasurer_mobile    = COALESCE(${data.treasurerMobile ?? null}, treasurer_mobile),
      email_reply_to      = ${data.emailReplyTo ?? null},
      updated_at          = NOW()
  `;
}

export async function getActiveBankWithHours() {
  const banks = (await sql`
    SELECT id, bank_name, street_address, phone, bsb, account_number
    FROM bank_records WHERE is_active = TRUE LIMIT 1
  `) as Row[];
  if (!banks[0]) return null;
  const bank = banks[0];
  const hours = (await sql`
    SELECT day_of_week, is_open, opening_time, closing_time
    FROM opening_hours WHERE bank_record_id = ${bank.id as string}
    ORDER BY day_of_week
  `) as Row[];
  return { bank, hours };
}

export async function updateBankRecord(bankId: string, data: {
  bankName?: string; streetAddress?: string; phone?: string; bsb?: string; accountNumber?: string;
}) {
  await sql`
    UPDATE bank_records SET
      bank_name      = COALESCE(${data.bankName ?? null}, bank_name),
      street_address = COALESCE(${data.streetAddress ?? null}, street_address),
      phone          = COALESCE(${data.phone ?? null}, phone),
      bsb            = COALESCE(${data.bsb ?? null}, bsb),
      account_number = COALESCE(${data.accountNumber ?? null}, account_number)
    WHERE id = ${bankId}
  `;
}

export async function updateOpeningHour(bankId: string, dayOfWeek: number, isOpen: boolean, openTime: string | null, closeTime: string | null) {
  await sql`
    INSERT INTO opening_hours (bank_record_id, day_of_week, is_open, opening_time, closing_time)
    VALUES (${bankId}, ${dayOfWeek}, ${isOpen}, ${openTime}::time, ${closeTime}::time)
    ON CONFLICT (bank_record_id, day_of_week)
    DO UPDATE SET is_open = EXCLUDED.is_open, opening_time = EXCLUDED.opening_time, closing_time = EXCLUDED.closing_time
  `;
}

// ── Address Book ─────────────────────────────────────────────

export async function getOrganisations() {
  return (await sql`
    SELECT id, name, category, customer_code, authorised_contact, contact_phone, contact_email,
           invoicing_frequency, has_public_liability, insurer_name, policy_number,
           policy_expiry_date::text AS policy_expiry_date, notes, created_at
    FROM organisations
    ORDER BY name
  `) as Row[];
}

export async function upsertOrganisation(data: {
  id?: string;
  name: string;
  category: string;
  customerCode: string | null;
  authorisedContact: string;
  contactPhone: string;
  contactEmail: string;
  invoicingFrequency?: string | null;
  hasPublicLiability: boolean;
  insurerName?: string | null;
  policyNumber?: string | null;
  policyExpiryDate?: string | null;
  notes?: string | null;
}) {
  if (data.id) {
    await sql`
      UPDATE organisations SET
        name                = ${data.name},
        category            = ${data.category}::booking_category,
        customer_code       = ${data.customerCode}::text,
        authorised_contact  = ${data.authorisedContact},
        contact_phone       = ${data.contactPhone},
        contact_email       = ${data.contactEmail},
        invoicing_frequency = ${data.invoicingFrequency ?? null}::invoicing_frequency,
        has_public_liability = ${data.hasPublicLiability},
        insurer_name        = ${data.insurerName ?? null},
        policy_number       = ${data.policyNumber ?? null},
        policy_expiry_date  = ${data.policyExpiryDate ?? null},
        notes               = ${data.notes ?? null},
        updated_at          = NOW()
      WHERE id = ${data.id}
    `;
  } else {
    await sql`
      INSERT INTO organisations (
        name, category, customer_code, authorised_contact, contact_phone, contact_email,
        invoicing_frequency, has_public_liability, insurer_name, policy_number,
        policy_expiry_date, notes
      ) VALUES (
        ${data.name}, ${data.category}::booking_category, ${data.customerCode}::text, ${data.authorisedContact},
        ${data.contactPhone}, ${data.contactEmail},
        ${data.invoicingFrequency ?? null}::invoicing_frequency,
        ${data.hasPublicLiability},
        ${data.insurerName ?? null}, ${data.policyNumber ?? null},
        ${data.policyExpiryDate ?? null}, ${data.notes ?? null}
      )
    `;
  }
}

export async function deleteOrganisation(id: string) {
  await sql`DELETE FROM organisations WHERE id = ${id}`;
}

// ── Login Management ─────────────────────────────────────────

export async function getStaffUsers() {
  return (await sql`
    SELECT id, neon_auth_user_id, display_name, email, role, is_active, last_login_at, created_at
    FROM users
    ORDER BY role, display_name
  `) as Row[];
}

export async function getStaffUserById(userId: string) {
  const rows = (await sql`
    SELECT id, neon_auth_user_id, display_name, email, role
    FROM users
    WHERE id = ${userId}
    LIMIT 1
  `) as Row[];
  return rows[0] ?? null;
}

/**
 * Deletes a staff record. Postgres refuses (foreign_key_violation, 23503) if anything refers to it:
 * bookings they handled, audit entries they made, conditions they published, invites they sent.
 */
export async function deleteStaffUser(userId: string) {
  const rows = (await sql`DELETE FROM users WHERE id = ${userId}::uuid RETURNING email`) as Row[];
  return (rows[0]?.email as string | undefined) ?? null;
}

export async function setUserActive(userId: string, isActive: boolean) {
  await sql`UPDATE users SET is_active = ${isActive} WHERE id = ${userId}`;
}

export async function updateStaffUser(userId: string, data: {
  displayName?: string;
  email?: string;
  role?: string;
}) {
  await sql`
    UPDATE users SET
      display_name = COALESCE(${data.displayName ?? null}, display_name),
      email        = COALESCE(${data.email ?? null}, email),
      role         = COALESCE(${data.role ?? null}::user_role, role)
    WHERE id = ${userId}
  `;
}

// ── Staff invites ────────────────────────────────────────────

/** True if a staff record already uses this email (invite them by editing or reactivating instead). */
export async function staffEmailExists(email: string) {
  const rows = (await sql`SELECT 1 FROM users WHERE LOWER(email) = LOWER(${email}) LIMIT 1`) as Row[];
  return rows.length > 0;
}

/** Creates an invite, revoking any open invite for the same email, in one statement. */
export async function createStaffInvite(data: {
  email: string; displayName: string; role: string; tokenHash: string; invitedByUserId: string;
}) {
  const rows = (await sql`
    WITH old AS (
      UPDATE staff_invites SET revoked_at = NOW()
      WHERE LOWER(email) = LOWER(${data.email}) AND used_at IS NULL AND revoked_at IS NULL
      RETURNING id
    )
    INSERT INTO staff_invites (email, display_name, role, token_hash, invited_by_user_id)
    SELECT LOWER(${data.email}), ${data.displayName}, ${data.role}::user_role, ${data.tokenHash}, ${data.invitedByUserId}::uuid
    FROM (SELECT COUNT(*) FROM old) _
    RETURNING id
  `) as Row[];
  return rows[0].id as string;
}

/** Open (unused, unrevoked) invites, newest first; expired ones are shown so they can be resent. */
export async function getOpenStaffInvites() {
  return (await sql`
    SELECT i.id, i.email, i.display_name, i.role, i.expires_at, i.created_at, i.expires_at < NOW() AS expired,
           u.display_name AS invited_by
    FROM staff_invites i LEFT JOIN users u ON u.id = i.invited_by_user_id
    WHERE i.used_at IS NULL AND i.revoked_at IS NULL
    ORDER BY i.created_at DESC
  `) as Row[];
}

/** New token and a fresh 48 hours for an open invite. Returns the invite, or null if it's no longer open. */
export async function renewStaffInvite(id: string, tokenHash: string) {
  const rows = (await sql`
    UPDATE staff_invites SET token_hash = ${tokenHash}, expires_at = NOW() + INTERVAL '48 hours'
    WHERE id = ${id}::uuid AND used_at IS NULL AND revoked_at IS NULL
    RETURNING email, display_name, role
  `) as Row[];
  return rows[0] ?? null;
}

export async function revokeStaffInvite(id: string) {
  await sql`UPDATE staff_invites SET revoked_at = NOW() WHERE id = ${id}::uuid AND used_at IS NULL`;
}

/** The invite a sign-up link points at, if it can still be used. */
export async function getUsableInviteByTokenHash(tokenHash: string) {
  const rows = (await sql`
    SELECT email, display_name, role FROM staff_invites
    WHERE token_hash = ${tokenHash} AND used_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()
    LIMIT 1
  `) as Row[];
  return rows[0] ?? null;
}

// ── Email delivery status (Resend webhook) ──────────────────

/**
 * Applies a delivery event to email_log. Events can arrive out of order, so the status never
 * goes backwards (e.g. a late "delivered" over "bounced"). `updated` is the row it changed,
 * with its status before the change; null if the event was stale.
 */
export async function recordEmailStatus(resendEmailId: string, status: string, error: string | null) {
  const rows = (await sql`
    WITH old AS (
      SELECT id, status AS old_status FROM email_log WHERE resend_email_id = ${resendEmailId}
    ), u AS (
      UPDATE email_log e
      SET status = ${status}, error = COALESCE(${error}::text, e.error), updated_at = NOW()
      FROM old
      WHERE e.id = old.id
        AND (CASE ${status}::text WHEN 'sent' THEN 0 WHEN 'delivery_delayed' THEN 1 WHEN 'delivered' THEN 2 ELSE 3 END)
         >= (CASE e.status      WHEN 'sent' THEN 0 WHEN 'delivery_delayed' THEN 1 WHEN 'delivered' THEN 2 ELSE 3 END)
      RETURNING e.booking_id, e.kind, e.to_address, old.old_status
    )
    SELECT EXISTS (SELECT 1 FROM old) AS known, (SELECT row_to_json(u) FROM u LIMIT 1) AS updated
  `) as Row[];
  const r = rows[0];
  const u = (typeof r?.updated === "string" ? JSON.parse(r.updated) : r?.updated) as
    | { booking_id: string | null; kind: string; to_address: string; old_status: string }
    | null;
  return { known: Boolean(r?.known), updated: u ?? null };
}
