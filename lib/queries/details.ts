import { sql } from "@/lib/db";
import type { BookingData } from "@/lib/validation/booking";
import type { CustomerCodeOrg } from "@/lib/queries/booking";
import { rateFor, type Category } from "@/lib/category";
import { TO_BE_CONFIRMED } from "@/lib/payment";
import { daysInclusive } from "@/lib/time";

type Row = Record<string, unknown>;

// A WAW booking can be taken with only dates, a name and a mobile (bookings.details_pending,
// migration 013). These load one to fill in the rest, and save it. Until then recordPickup refuses.

export type PendingBooking = NonNullable<Awaited<ReturnType<typeof getPendingBooking>>>;

/**
 * A booking still waiting for its details, with whatever was given so far ("" = not given).
 * Holds the licence number and addresses: don't send those to the browser (see CompleteDetailsSection).
 */
export async function getPendingBooking(bookingId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return null;
  const rows = (await sql`
    SELECT b.id, b.reference, b.contact_person, b.contact_phone, b.booker_email, b.contact_address,
           b.organisation_name, b.customer_code, b.category, b.zone_id, b.rate_per_day, b.destination,
           b.start_date::text AS start_date, b.end_date::text AS end_date,
           to_char(b.pickup_time, 'HH24:MI') AS pickup_time, to_char(b.dropoff_time, 'HH24:MI') AS return_time,
           LOWER(u.email) AS creator_email,
           d.full_name, d.mobile, d.licence_number, d.licence_state, d.licence_expiry::text AS licence_expiry,
           d.home_address, d.age_confirmed,
           (SELECT json_agg(x.full_name ORDER BY x.position) FROM booking_drivers x
             WHERE x.booking_id = b.id AND x.position > 0) AS extra_drivers
    FROM bookings b
    LEFT JOIN booking_drivers d ON d.booking_id = b.id AND d.position = 0
    LEFT JOIN users u ON u.id = b.created_by_user_id
    WHERE b.id = ${bookingId}::uuid AND b.status = 'confirmed' AND b.details_pending
  `) as Row[];
  const r = rows[0];
  if (!r) return null;
  const s = (v: unknown) => (v as string | null) ?? "";
  const email = s(r.booker_email).toLowerCase();
  const extras = typeof r.extra_drivers === "string" ? JSON.parse(r.extra_drivers) : r.extra_drivers;
  return {
    id: r.id as string,
    reference: r.reference as string,
    startDate: r.start_date as string,
    endDate: r.end_date as string,
    pickupTime: r.pickup_time as string,
    returnTime: r.return_time as string,
    zoneId: s(r.zone_id),
    ratePerDay: Number(r.rate_per_day),
    category: r.category as Category,
    destination: r.destination === TO_BE_CONFIRMED ? "" : s(r.destination),
    organisation: s(r.organisation_name),
    customerCode: s(r.customer_code),
    contactName: s(r.contact_person),
    contactMobile: s(r.contact_phone),
    /** "" when the hirer gave none and the confirmation went to the staff member who took the booking. */
    contactEmail: email === r.creator_email ? "" : email,
    creatorEmail: s(r.creator_email),
    contactAddress: s(r.contact_address),
    driverName: s(r.full_name),
    driverMobile: s(r.mobile),
    driverAddress: s(r.home_address),
    licenceNumber: s(r.licence_number),
    licenceState: s(r.licence_state),
    licenceExpiry: s(r.licence_expiry),
    ageConfirmed: r.age_confirmed === true,
    extraDrivers: (extras as string[] | null) ?? [],
  };
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The submitted form on top of what's stored. The dates always come from the booking. The addresses and
 * licence number are never sent to the browser, so a blank means "keep what we have", unless the
 * driver has changed: then the old driver's licence and address must not carry over.
 */
export function mergePendingDetails(p: PendingBooking, body: Record<string, unknown>): Record<string, unknown> {
  const blank = (k: string) => !String(body[k] ?? "").trim();
  const sameDriver = !p.driverName || sameName(String(body.driverName ?? ""), p.driverName);
  return {
    ...body,
    startDate: p.startDate, endDate: p.endDate, pickupTime: p.pickupTime, returnTime: p.returnTime, keyPickup: "",
    contactAddress: blank("contactAddress") ? p.contactAddress : body.contactAddress,
    driverAddress: blank("driverAddress") && sameDriver ? p.driverAddress : body.driverAddress,
    licenceNumber: blank("licenceNumber") && sameDriver ? p.licenceNumber : body.licenceNumber,
  };
}

/**
 * Saves the rest of a pending booking and clears details_pending, in one statement. Works out the
 * price like createBooking; a zone and rate already set on the booking keep the price they had.
 * Additional drivers are added after any already stored. False if it's no longer pending.
 */
export async function completeBookingDetails(
  p: PendingBooking,
  d: BookingData,
  ctx: {
    zone: { id: string; zoneName: string; rateA: number; rateB: number };
    org: CustomerCodeOrg | null;
    conditionsId: string;
    actor: { userId: string; label: string };
  },
): Promise<{ amountDue: number } | null> {
  const category: Category = ctx.org?.category ?? "b";
  const ratePerDay = p.zoneId === ctx.zone.id && p.category === category ? p.ratePerDay : rateFor(category, ctx.zone);
  const amountDue = ratePerDay * daysInclusive(p.startDate, p.endDate);
  const organisationName = ctx.org?.name ?? d.organisation;
  const first = p.extraDrivers.length + 1;
  const additionalDrivers = JSON.stringify(d.additionalDrivers.map((a, i) => ({ ...a, position: first + i })));

  const rows = (await sql`
    WITH b AS (
      UPDATE bookings SET
        details_pending = FALSE, conditions_version_id = ${ctx.conditionsId}::uuid, conditions_accepted_at = NOW(),
        organisation_id = ${ctx.org?.id ?? null}::uuid, organisation_name = ${organisationName}::text,
        booker_name = ${organisationName ?? d.contactName}, contact_person = ${d.contactName},
        contact_phone = ${d.contactMobile}, booker_email = ${d.contactEmail || p.creatorEmail}, contact_address = ${d.contactAddress},
        category = ${category}::booking_category, customer_code = ${ctx.org?.code ?? null}::text,
        is_invoiced_org = ${ctx.org?.isInvoicedOrg ?? false},
        zone_id = ${ctx.zone.id}::uuid, zone_name = ${ctx.zone.zoneName}, destination = ${d.destination},
        rate_per_day = ${ratePerDay}, amount_due = ${amountDue}
      WHERE id = ${p.id}::uuid AND status = 'confirmed' AND details_pending
      RETURNING id
    ), main AS (
      UPDATE booking_drivers x SET
        full_name = ${d.driverName}, mobile = ${d.driverMobile}, licence_number = ${d.licenceNumber},
        licence_state = ${d.licenceState}, licence_expiry = ${d.licenceExpiry}::date,
        home_address = ${d.driverAddress}, age_confirmed = ${d.ageConfirmed}
      FROM b WHERE x.booking_id = b.id AND x.position = 0
    ), extra AS (
      INSERT INTO booking_drivers (booking_id, position, full_name, mobile, licence_number, licence_state, licence_expiry, home_address, age_confirmed)
      SELECT b.id, a.position, a.name, a.mobile, a."licenceNumber", a."licenceState", a."licenceExpiry", a.address, a."ageConfirmed"
      FROM b, jsonb_to_recordset(${additionalDrivers}::jsonb) AS a(
        position smallint, name text, mobile text, "licenceNumber" text, "licenceState" text,
        "licenceExpiry" date, address text, "ageConfirmed" boolean
      )
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'booking', id::text, id, 'details_completed', ${ctx.actor.userId}::uuid, ${ctx.actor.label},
             jsonb_build_object('conditions_version_id', ${ctx.conditionsId}::text, 'amount_due', ${amountDue}::numeric)
      FROM b
    )
    SELECT id FROM b
  `) as Row[];
  return rows[0] ? { amountDue } : null;
}
