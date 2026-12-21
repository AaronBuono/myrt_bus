import { sql } from "@/lib/db";
import { createManageToken } from "@/lib/tokens";

type Row = Record<string, unknown>;

export const PHOTO_SLOTS = ["front", "back", "left", "right", "dash", "cabin"] as const;
export type PhotoSlot = (typeof PHOTO_SLOTS)[number];
export type CheckKind = "check_in" | "check_out";
export const CHECK_KINDS: readonly CheckKind[] = ["check_in", "check_out"];

/** Photos are kept this long unless damage was reported on the booking. */
export const PHOTO_RETENTION_DAYS = 90;

// A trip link keeps working for 2 days after the booked return, so a late check-out still lands.
const STAYS_OPEN_AFTER_RETURN = "2 days";
/** The pick-up check opens this long before the booked pick-up. A key collected days early doesn't
 *  open it sooner: the previous hirer may still have the bus (AJ, 21 Dec). */
export const CHECKS_OPEN_BEFORE_PICKUP_MS = 3 * 60 * 60 * 1000;

/** When the hirer can start the pick-up check: 3 hours before the booked pick-up. */
export function checksOpenAt(pickupAt: string | Date): Date {
  return new Date(new Date(pickupAt).getTime() - CHECKS_OPEN_BEFORE_PICKUP_MS);
}

export function isPhotoSlot(v: unknown): v is PhotoSlot {
  return typeof v === "string" && (PHOTO_SLOTS as readonly string[]).includes(v);
}
export function isCheckKind(v: unknown): v is CheckKind {
  return v === "check_in" || v === "check_out";
}

export interface TripCheck {
  kind: CheckKind;
  odometer: number | null;
  fuelFull: boolean | null;
  busCleaned: boolean | null;
  damageReported: boolean;
  damageNotes: string | null;
  source: "hirer" | "staff" | "auto";
  createdAt: string;
}

export interface TripBooking {
  id: string;
  reference: string;
  status: string;
  contactName: string;
  pickupAt: string;
  returnAt: string;
  odometerOut: number | null;
  checks: Partial<Record<CheckKind, TripCheck>>;
  /** Slots with a photo, per check. */
  photos: Record<CheckKind, PhotoSlot[]>;
}

function toCheck(r: Row): TripCheck {
  return {
    kind: r.kind as CheckKind,
    odometer: r.odometer === null ? null : Number(r.odometer),
    fuelFull: r.fuel_full as boolean | null,
    busCleaned: r.bus_cleaned as boolean | null,
    damageReported: Boolean(r.damage_reported),
    damageNotes: (r.damage_notes as string | null) ?? null,
    source: r.source as TripCheck["source"],
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

async function loadTrip(bookingId: string): Promise<TripBooking | null> {
  const [b, checks, photos] = await Promise.all([
    sql`SELECT id, reference, status, contact_person, pickup_at, return_at, odometer_out FROM bookings WHERE id = ${bookingId}::uuid` as Promise<Row[]>,
    sql`SELECT * FROM trip_checks WHERE booking_id = ${bookingId}::uuid` as Promise<Row[]>,
    sql`SELECT kind, slot FROM trip_photos WHERE booking_id = ${bookingId}::uuid AND kind <> 'staff_return'` as Promise<Row[]>,
  ]);
  const r = b[0];
  if (!r) return null;
  const out: TripBooking = {
    id: r.id as string,
    reference: r.reference as string,
    status: r.status as string,
    contactName: r.contact_person as string,
    pickupAt: new Date(r.pickup_at as string).toISOString(),
    returnAt: new Date(r.return_at as string).toISOString(),
    odometerOut: r.odometer_out === null ? null : Number(r.odometer_out),
    checks: {},
    photos: { check_in: [], check_out: [] },
  };
  for (const c of checks) out.checks[c.kind as CheckKind] = toCheck(c);
  for (const p of photos) out.photos[p.kind as CheckKind].push(p.slot as PhotoSlot);
  return out;
}

/** The booking behind a live trip link, or null if the link is unknown, expired, or the booking was cancelled. */
export async function getTripByTokenHash(tokenHash: string): Promise<TripBooking | null> {
  const rows = (await sql`
    SELECT b.id FROM trip_links l JOIN bookings b ON b.id = l.booking_id
    WHERE l.token_hash = ${tokenHash} AND l.expires_at > NOW() AND b.status <> 'cancelled'
  `) as Row[];
  return rows[0] ? loadTrip(rows[0].id as string) : null;
}

/**
 * Issues a new trip link for a booking. Several can be live at once (the emailed one,
 * and one each time someone enters the reference at the QR page).
 */
export async function createTripLink(bookingId: string, via: "email" | "qr"): Promise<string | null> {
  const { token, hash } = createManageToken();
  const rows = (await sql`
    INSERT INTO trip_links (token_hash, booking_id, via, expires_at)
    SELECT ${hash}, id, ${via}, return_at + ${STAYS_OPEN_AFTER_RETURN}::interval
    FROM bookings WHERE id = ${bookingId}::uuid AND status <> 'cancelled'
    RETURNING booking_id
  `) as Row[];
  return rows.length ? token : null;
}

export type QrLookup =
  | { ok: true; bookingId: string }
  | { ok: false; reason: "not_found" | "replaced" | "cancelled" | "checked_out" | "not_picked_up" | "too_late" };

/**
 * QR sticker entry. The booking's state decides first, then the clock:
 *   cancelled (or replaced by a date change) → refused;
 *   returned, or already checked out         → "this trip has been checked out";
 *   not yet picked up (incl. an undone pickup) → "collect the keys first";
 *   picked up                                → opens, from the moment WAW records the handover
 *                                              (even early) until 2 days after the booked return.
 * References are printed in emails and PDFs, so the state gate plus rate limiting is the protection.
 */
export async function findBookingForQr(reference: string, now: Date = new Date()): Promise<QrLookup> {
  const ref = reference.trim().toUpperCase().replace(/\s+/g, "");
  const withPrefix = ref.startsWith("ACB-") || ref.startsWith("BK-") ? ref : `ACB-${ref.replace(/^ACB/, "")}`;
  const rows = (await sql`
    SELECT id, status,
           EXISTS (SELECT 1 FROM bookings n WHERE n.replaces_booking_id = bookings.id) AS replaced,
           EXISTS (SELECT 1 FROM trip_checks c WHERE c.booking_id = bookings.id AND c.kind = 'check_out') AS checked_out,
           ${now.toISOString()}::timestamptz > return_at + ${STAYS_OPEN_AFTER_RETURN}::interval AS too_late
    FROM bookings WHERE UPPER(reference) = ${withPrefix}
  `) as Row[];
  const r = rows[0];
  if (!r) return { ok: false, reason: "not_found" };
  if (r.status === "cancelled") return { ok: false, reason: r.replaced ? "replaced" : "cancelled" };
  if (r.status === "returned" || r.checked_out) return { ok: false, reason: "checked_out" };
  // WAW records the key handover first (or the portal does it itself for no-smartphone bookings).
  if (r.status !== "picked_up") return { ok: false, reason: "not_picked_up" };
  if (r.too_late) return { ok: false, reason: "too_late" };
  return { ok: true, bookingId: r.id as string };
}

/** Saves (or replaces) one photo. Refused once that check has been submitted. */
export async function saveTripPhoto(bookingId: string, kind: CheckKind, slot: PhotoSlot, contentType: string, data: Buffer): Promise<boolean> {
  const rows = (await sql`
    INSERT INTO trip_photos (booking_id, kind, slot, content_type, data, bytes)
    SELECT ${bookingId}::uuid, ${kind}, ${slot}, ${contentType}, decode(${data.toString("base64")}, 'base64'), ${data.length}
    WHERE NOT EXISTS (SELECT 1 FROM trip_checks WHERE booking_id = ${bookingId}::uuid AND kind = ${kind})
    ON CONFLICT (booking_id, kind, slot) DO UPDATE
      SET content_type = EXCLUDED.content_type, data = EXCLUDED.data, bytes = EXCLUDED.bytes, uploaded_at = NOW()
    RETURNING id
  `) as Row[];
  return rows.length > 0;
}

export type SubmitCheckResult =
  | { ok: true; closed: boolean; kmUsed: number | null }
  | { ok: false; error: "already_done" | "missing_photos" | "odometer_lower" | "cancelled" | "not_found" | "too_early"; missing?: PhotoSlot[]; odometerOut?: number; opensAt?: string };

/**
 * Records a check-in or check-out in one statement. Check-in writes the driver's reading to
 * bookings.odometer_out; check-out writes odometer_in, fuel, cleaning and damage, and moves a
 * picked-up booking to returned (km_used then follows). A booking WAW never marked as picked up
 * stays as it is, so staff can see the check-out and sort it out.
 */
export async function submitTripCheck(bookingId: string, data: {
  kind: CheckKind;
  odometer: number;
  damageReported: boolean;
  damageNotes: string | null;
  fuelFull?: boolean | null;
  busCleaned?: boolean | null;
  /** False only on the test site (staging, local), so AJ can test without photos. Always true in production. */
  requirePhotos?: boolean;
  now?: Date;
}): Promise<SubmitCheckResult> {
  const trip = await loadTrip(bookingId);
  if (!trip) return { ok: false, error: "not_found" };
  if (trip.status === "cancelled") return { ok: false, error: "cancelled" };
  if (trip.checks[data.kind]) return { ok: false, error: "already_done" };
  const opensAt = checksOpenAt(trip.pickupAt);
  if ((data.now ?? new Date()) < opensAt) return { ok: false, error: "too_early", opensAt: opensAt.toISOString() };
  const missing = PHOTO_SLOTS.filter((s) => !trip.photos[data.kind].includes(s));
  if (missing.length && data.requirePhotos !== false) return { ok: false, error: "missing_photos", missing };

  const isOut = data.kind === "check_out";
  const fuelFull = isOut ? data.fuelFull ?? null : null;
  const busCleaned = isOut ? data.busCleaned ?? null : null;
  // The check-in reading wins over anything typed at the counter; check-out must not be lower.
  const outReading = trip.checks.check_in?.odometer ?? trip.odometerOut;
  if (isOut && outReading !== null && data.odometer < outReading) {
    return { ok: false, error: "odometer_lower", odometerOut: outReading };
  }

  const audit = {
    kind: data.kind,
    odometer: data.odometer,
    damage_reported: data.damageReported,
    ...(isOut ? { fuel_full: fuelFull, bus_cleaned: busCleaned } : {}),
  };

  const rows = (await sql`
    WITH c AS (
      INSERT INTO trip_checks (booking_id, kind, odometer, fuel_full, bus_cleaned, damage_reported, damage_notes, source)
      VALUES (${bookingId}::uuid, ${data.kind}, ${data.odometer}::int, ${fuelFull}::boolean, ${busCleaned}::boolean,
              ${data.damageReported}::boolean, ${data.damageNotes}::text, 'hirer')
      ON CONFLICT (booking_id, kind) DO NOTHING
      RETURNING id
    ), u AS (
      UPDATE bookings b SET
        odometer_out = CASE WHEN ${isOut}::boolean THEN b.odometer_out ELSE ${data.odometer}::int END,
        odometer_in  = CASE WHEN ${isOut}::boolean THEN ${data.odometer}::int ELSE b.odometer_in END,
        fuel_full    = CASE WHEN ${isOut}::boolean THEN ${fuelFull}::boolean ELSE b.fuel_full END,
        bus_cleaned  = CASE WHEN ${isOut}::boolean THEN ${busCleaned}::boolean ELSE b.bus_cleaned END,
        damage_notes = CASE WHEN ${data.damageReported}::boolean AND ${data.damageNotes}::text IS NOT NULL
                            THEN concat_ws(E'\n', b.damage_notes,
                                   CASE WHEN ${isOut}::boolean THEN 'Drop-off: ' ELSE 'Pick-up: ' END || ${data.damageNotes}::text)
                            ELSE b.damage_notes END,
        status       = CASE WHEN ${isOut}::boolean AND b.status = 'picked_up' THEN 'returned'::booking_status ELSE b.status END
      FROM c
      WHERE b.id = ${bookingId}::uuid
        -- odometer_in can't fall below odometer_out (table CHECK); a check-in after a check-out leaves odometer_out alone
        AND (${isOut}::boolean OR b.odometer_in IS NULL OR b.odometer_in >= ${data.odometer}::int)
      RETURNING b.status, b.km_used
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', ${bookingId}::text, ${bookingId}::uuid,
             CASE WHEN ${isOut}::boolean THEN 'hirer_check_out' ELSE 'hirer_check_in' END,
             NULL::uuid, 'Hirer (trip link)', ${JSON.stringify(audit)}::jsonb
      FROM c
      UNION ALL
      SELECT 'booking', ${bookingId}::text, ${bookingId}::uuid, 'returned', NULL::uuid, 'Hirer drop-off',
             jsonb_build_object('odometer_in', ${data.odometer}::int)
      FROM u WHERE ${isOut}::boolean AND u.status = 'returned' AND ${trip.status} = 'picked_up'
    )
    SELECT (SELECT COUNT(*) FROM c) AS inserted, u.status, u.km_used
    FROM (SELECT 1) one LEFT JOIN u ON TRUE
  `) as Row[];

  if (Number(rows[0]?.inserted ?? 0) === 0) return { ok: false, error: "already_done" };
  const status = (rows[0]?.status as string | null) ?? trip.status;
  const km = rows[0]?.km_used;
  return { ok: true, closed: isOut && status === "returned" && trip.status === "picked_up", kmUsed: km === null || km === undefined ? null : Number(km) };
}

/** One photo's bytes, for the staff-only photo route. */
export async function getTripPhoto(id: string): Promise<{ contentType: string; data: Buffer } | null> {
  const rows = (await sql`SELECT content_type, encode(data, 'base64') AS b64 FROM trip_photos WHERE id = ${id}::uuid`) as Row[];
  if (!rows[0]) return null;
  return { contentType: rows[0].content_type as string, data: Buffer.from(rows[0].b64 as string, "base64") };
}

/** Photos for an email attachment (damage alert), oldest slot order. */
export async function getTripPhotosForCheck(bookingId: string, kind: CheckKind): Promise<Array<{ slot: PhotoSlot; contentType: string; data: Buffer }>> {
  const rows = (await sql`
    SELECT slot, content_type, encode(data, 'base64') AS b64 FROM trip_photos
    WHERE booking_id = ${bookingId}::uuid AND kind = ${kind}
  `) as Row[];
  return rows
    .map((r) => ({ slot: r.slot as PhotoSlot, contentType: r.content_type as string, data: Buffer.from(r.b64 as string, "base64") }))
    .sort((a, b) => PHOTO_SLOTS.indexOf(a.slot) - PHOTO_SLOTS.indexOf(b.slot));
}

export interface StaffTripView {
  checks: Partial<Record<CheckKind, TripCheck>>;
  photos: Array<{ id: string; kind: CheckKind; slot: PhotoSlot; uploadedAt: string }>;
  kmUsed: number | null;
  /** True once photos for this booking have been deleted by the 90-day clean-up. */
  photosExpired: boolean;
}

/** What booking detail shows: both checks and photo ids (bytes come from the photo route). */
export async function getTripForStaff(bookingId: string): Promise<StaffTripView> {
  const [checks, photos, b] = await Promise.all([
    sql`SELECT * FROM trip_checks WHERE booking_id = ${bookingId}::uuid` as Promise<Row[]>,
    sql`SELECT id, kind, slot, uploaded_at FROM trip_photos WHERE booking_id = ${bookingId}::uuid AND kind <> 'staff_return'` as Promise<Row[]>,
    sql`SELECT km_used, return_at FROM bookings WHERE id = ${bookingId}::uuid` as Promise<Row[]>,
  ]);
  const view: StaffTripView = {
    checks: {},
    photos: photos
      .map((p) => ({ id: p.id as string, kind: p.kind as CheckKind, slot: p.slot as PhotoSlot, uploadedAt: new Date(p.uploaded_at as string).toISOString() }))
      .sort((a, c) => (a.kind === c.kind ? PHOTO_SLOTS.indexOf(a.slot) - PHOTO_SLOTS.indexOf(c.slot) : a.kind === "check_in" ? -1 : 1)),
    kmUsed: b[0]?.km_used === null || b[0]?.km_used === undefined ? null : Number(b[0].km_used),
    photosExpired: false,
  };
  for (const c of checks) view.checks[c.kind as CheckKind] = toCheck(c);
  view.photosExpired = photos.length === 0 && checks.length > 0;
  return view;
}

/**
 * Deletes hirer check-in/out photos 90 days after the booking's return, unless damage was
 * reported at check-in, check-out or on the staff return form. Staff damage photos are kept.
 * Cheap; run opportunistically (on each submitted check and on booking detail).
 */
export async function purgeOldTripPhotos(): Promise<number> {
  const rows = (await sql`
    DELETE FROM trip_photos p
    USING bookings b
    WHERE b.id = p.booking_id
      AND p.kind IN ('check_in', 'check_out')
      AND b.return_at < NOW() - make_interval(days => ${PHOTO_RETENTION_DAYS}::int)
      AND b.damage_notes IS NULL
      AND NOT EXISTS (SELECT 1 FROM trip_checks c WHERE c.booking_id = p.booking_id AND c.damage_reported)
    RETURNING p.id
  `) as Row[];
  // Expired links are useless; clear them at the same time.
  await sql`DELETE FROM trip_links WHERE expires_at < NOW() - INTERVAL '30 days'`;
  return rows.length;
}

/** Staff return form's damage photo, stored with the trip photos (staff-only). Returns its id. */
export async function saveStaffDamagePhoto(bookingId: string, contentType: string, data: Buffer): Promise<string> {
  const rows = (await sql`
    INSERT INTO trip_photos (booking_id, kind, slot, content_type, data, bytes)
    VALUES (${bookingId}::uuid, 'staff_return', 'damage', ${contentType}, decode(${data.toString("base64")}, 'base64'), ${data.length})
    ON CONFLICT (booking_id, kind, slot) DO UPDATE
      SET content_type = EXCLUDED.content_type, data = EXCLUDED.data, bytes = EXCLUDED.bytes, uploaded_at = NOW()
    RETURNING id
  `) as Row[];
  return rows[0].id as string;
}

/**
 * Whether the hirer should get a trip-link email at pickup. Not for bookings flagged as
 * having no smartphone (migration 006's bookings.no_smartphone; read through to_jsonb so
 * this still runs on a database without that column).
 */
export async function wantsTripLinkEmail(bookingId: string): Promise<boolean> {
  const rows = (await sql`
    SELECT COALESCE((to_jsonb(b) ->> 'no_smartphone')::boolean, FALSE) AS no_phone, booker_email
    FROM bookings b WHERE id = ${bookingId}::uuid
  `) as Row[];
  return Boolean(rows[0]) && !rows[0].no_phone && Boolean(rows[0].booker_email);
}

/** Drop-off readings for the staff "Bus dropped off" notice. */
export async function getDropOffReadings(bookingId: string): Promise<{ odometerIn: number | null; kmUsed: number | null; fuelFull: boolean | null; busCleaned: boolean | null }> {
  const rows = (await sql`SELECT odometer_in, km_used, fuel_full, bus_cleaned FROM bookings WHERE id = ${bookingId}::uuid`) as Row[];
  const r = rows[0] ?? {};
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    odometerIn: num(r.odometer_in),
    kmUsed: num(r.km_used),
    fuelFull: (r.fuel_full as boolean | null | undefined) ?? null,
    busCleaned: (r.bus_cleaned as boolean | null | undefined) ?? null,
  };
}
