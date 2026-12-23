// Integration tests: the real query code against in-memory Postgres (PGlite),
// with db/schema.sql and db/seed.sql applied. Run with `npm test`.

import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pg, sql } from "@/lib/db";
import {
  createBooking,
  getManageableBooking,
  getUnavailableDates,
  modifyBookingDates,
  cancelBooking,
  getBookingEmailData,
  getPricingSnapshot,
  getCurrentConditions,
  getHireWindows,
  lookupCustomerCode,
} from "@/lib/queries/booking";
import { recordEmailStatus, updateOpeningHour, recordPickup, recordReturn, getDayView, getKeysOut, getCalendarBookings, publishNewConditions, updateZoneRates, getBookingDetail, getBookingsList,
  markPaid, clearPaid, getDashboardStats, undoPickup, undoReturn, markKeysBack,
  createStaffInvite, getOpenStaffInvites, revokeStaffInvite, getUsableInviteByTokenHash, deleteStaffUser } from "@/lib/queries/admin";
import { isAtWaw } from "@/lib/keys";
import { getKeys, getUnnamedKeysOut, getKeyCollections, getKeyHistory, saveKey, setBookingKey } from "@/lib/queries/keys";
import { rateLimit } from "@/lib/rate-limit";
import { createBlockout, updateBlockout, deleteBlockout, getBlockoutsBetween, getBookingsClashingWith, getBusDetails, updateBusDetails } from "@/lib/queries/bus";
import { getUserByAuthId } from "@/lib/auth";
import { createTripLink, getTripByTokenHash, findBookingForQr, saveTripPhoto, submitTripCheck, getTripForStaff, purgeOldTripPhotos, wantsTripLinkEmail, PHOTO_SLOTS } from "@/lib/queries/trip";
import { applyNoSmartphoneTransitions, setNoSmartphone } from "@/lib/queries/no-smartphone";
import { getPendingBooking, mergePendingDetails, completeBookingDetails } from "@/lib/queries/details";
import { hashToken } from "@/lib/tokens";
import { isKeyConflict, isOverlapViolation, isReferenceCollision } from "@/lib/reference";
import { bookingSchema, staffBookingSchema, parseStaffBooking, type BookingData, type StaffSource } from "@/lib/validation/booking";

type PgHandle = { exec: (s: string) => Promise<unknown> };

const staff = { id: "", displayName: "Wendy (WAW)", email: "wendy@example.com", role: "waw_staff" as const };

async function makeBooking(overrides: Partial<Record<string, unknown>> = {}, staffCtx?: { userId: string; label: string; source: StaffSource; noSmartphone?: boolean }) {
  const { zones, additionalDayRate } = await getPricingSnapshot();
  const conditions = await getCurrentConditions();
  const input = {
    startDate: "2031-05-10", endDate: "2031-05-11", pickupTime: "09:00", returnTime: "17:00",
    zoneId: zones[0].id, destination: "Wangaratta",
    organisation: "", contactName: "Test Person", contactMobile: "0412 345 678",
    contactEmail: "test@example.com", contactAddress: "1 Test St, Myrtleford",
    driverName: "Test Driver", driverMobile: "0412 000 111", driverAddress: "1 Test St, Myrtleford",
    licenceNumber: "123456789", licenceState: "VIC", licenceExpiry: "2033-01-01",
    ageConfirmed: true, conditionsAccepted: true, conditionsVersionId: conditions?.id ?? null,
    ...overrides,
  };
  const d = bookingSchema.parse(input) as BookingData;
  const org = d.customerCode ? await lookupCustomerCode(d.customerCode) : null;
  return createBooking(d, { zone: zones[0], additionalDayRate, org, conditionsId: conditions!.id, staff: staffCtx });
}

before(async () => {
  await (pg as PgHandle).exec(readFileSync("db/schema.sql", "utf8"));
  await (pg as PgHandle).exec(readFileSync("db/seed.sql", "utf8"));
  const rows = await sql`INSERT INTO users (display_name, email, role) VALUES ('Wendy (WAW)', 'wendy@example.com', 'waw_staff') RETURNING id`;
  staff.id = rows[0].id as string;
});

/** A clock after every test booking's pick-up, so trip checks are open. */
const LATER = new Date("2100-01-01T00:00:00Z");

test("seed data loads, including a booking across the DST change", async () => {
  const rows = await sql`SELECT reference, status, EXTRACT(EPOCH FROM return_at - pickup_at) / 3600 AS hours FROM bookings WHERE reference LIKE 'ACB-TST%'`;
  assert.ok(rows.length >= 10, `expected seed bookings, got ${rows.length}`);
  const dst = rows.find((r) => r.reference === "ACB-TSTDS");
  assert.ok(dst, "DST booking seeded");
  assert.equal(Number(dst.hours), 47);
});

test("create → manage link → unavailable dates", async () => {
  const b = await makeBooking();
  assert.match(b.reference, /^ACB-[A-Z2-9]{6}$/);
  const { zones } = await getPricingSnapshot();
  assert.equal(b.amountDue, zones[0].rateB * 2, "2 days at the standard (Cat B) rate");
  assert.equal(b.category, "b");

  const managed = await getManageableBooking(hashToken(b.token));
  assert.equal(managed?.reference, b.reference);
  assert.equal(managed?.pickupAt, "2031-05-09T23:00:00.000Z", "stored in UTC (9am AEST)");

  const drivers = await sql`SELECT licence_number, licence_state, mobile FROM booking_drivers WHERE booking_id = ${b.id}`;
  assert.deepEqual(drivers[0], { licence_number: "123456789", licence_state: "VIC", mobile: "+61412000111" });

  const audit = await sql`SELECT action, actor_label FROM audit_log WHERE booking_id = ${b.id}`;
  assert.deepEqual(audit.map((a) => a.action), ["created"]);

  const unavailable = await getUnavailableDates();
  assert.ok(unavailable.includes("2031-05-10") && unavailable.includes("2031-05-11"));
  assert.ok(!(await getUnavailableDates(b.id)).includes("2031-05-10"), "can exclude a booking (for date changes)");
});

test("the database rejects a double booking", async () => {
  await makeBooking({ startDate: "2031-06-01", endDate: "2031-06-02" });
  await assert.rejects(
    makeBooking({ startDate: "2031-06-02", endDate: "2031-06-03", pickupTime: "08:00" }),
    (err) => isOverlapViolation(err),
  );
  // Back-to-back is fine: next pickup at the previous return time.
  await makeBooking({ startDate: "2031-06-02", endDate: "2031-06-02", pickupTime: "17:00", returnTime: "20:00" });
});

test("a duplicate reference is recognised as a retryable collision", async () => {
  const b = await makeBooking({ startDate: "2031-07-01", endDate: "2031-07-01" });
  await assert.rejects(
    sql`UPDATE bookings SET reference = ${b.reference} WHERE reference = 'ACB-TSTA6'`,
    (err) => isReferenceCollision(err),
  );
});

test("changing dates issues a new reference and link, and keeps the old row cancelled", async () => {
  const b = await makeBooking({ startDate: "2031-08-01", endDate: "2031-08-01" });
  // Overlaps its own current dates: must still work.
  const r = await modifyBookingDates(b.id, { startDate: "2031-08-01", endDate: "2031-08-02", pickupTime: "09:00", returnTime: "12:00" }, "customer");
  assert.ok(r.ok);
  assert.notEqual(r.reference, b.reference);

  assert.equal(await getManageableBooking(hashToken(b.token)), null, "old link dead");
  assert.equal((await getManageableBooking(hashToken(r.token)))?.reference, r.reference, "new link works");

  const [oldRow] = await sql`SELECT status, cancellation_reason FROM bookings WHERE id = ${b.id}`;
  assert.equal(oldRow.status, "cancelled");
  assert.match(String(oldRow.cancellation_reason), new RegExp(r.reference));

  const [newRow] = await sql`SELECT replaces_booking_id, amount_due, rate_per_day FROM bookings WHERE id = ${r.bookingId}`;
  assert.equal(newRow.replaces_booking_id, b.id);
  assert.equal(Number(newRow.amount_due), Number(newRow.rate_per_day) * 2, "re-priced for 2 days at the snapshotted rate");

  const drivers = await sql`SELECT full_name FROM booking_drivers WHERE booking_id = ${r.bookingId}`;
  assert.equal(drivers[0]?.full_name, "Test Driver", "driver copied");

  // Can't change a booking that's no longer confirmed
  const again = await modifyBookingDates(b.id, { startDate: "2031-08-05", endDate: "2031-08-05", pickupTime: "09:00", returnTime: "12:00" }, "customer");
  assert.deepEqual(again, { ok: false, reason: "not_modifiable" });
});

test("changing into someone else's dates is rejected and changes nothing", async () => {
  const a = await makeBooking({ startDate: "2031-09-01", endDate: "2031-09-01" });
  const b = await makeBooking({ startDate: "2031-09-03", endDate: "2031-09-03" });
  await assert.rejects(
    modifyBookingDates(b.id, { startDate: "2031-09-01", endDate: "2031-09-01", pickupTime: "10:00", returnTime: "11:00" }, "customer"),
    (err) => isOverlapViolation(err),
  );
  const rows = await sql`SELECT id, status FROM bookings WHERE id IN (${a.id}, ${b.id})`;
  assert.ok(rows.every((r) => r.status === "confirmed"), "both untouched");
  assert.ok(await getManageableBooking(hashToken(b.token)), "link still works");
});

const extraDriver = (name: string, licenceExpiry = "2033-01-01") => ({
  name, mobile: "0412 111 222", address: "2 Other St, Bright",
  licenceNumber: "ab 1234", licenceState: "NSW", licenceExpiry, ageConfirmed: true,
});

test("additional drivers are stored in order, copied on a date change, and named in the email", async () => {
  const b = await makeBooking({
    startDate: "2032-02-01", endDate: "2032-02-01",
    additionalDrivers: [extraDriver("Second Driver"), extraDriver("Third Driver")],
  });
  const rows = await sql`SELECT position, full_name, licence_number, mobile FROM booking_drivers WHERE booking_id = ${b.id} ORDER BY position`;
  assert.deepEqual(rows.map((r) => [r.position, r.full_name]), [[0, "Test Driver"], [1, "Second Driver"], [2, "Third Driver"]]);
  assert.equal(rows[1].licence_number, "AB1234");
  assert.equal(rows[1].mobile, "+61412111222");

  const email = await getBookingEmailData(b.id);
  assert.deepEqual(email?.drivers.map((d) => d.name), ["Test Driver", "Second Driver", "Third Driver"]);
  assert.deepEqual(email?.drivers[1], {
    name: "Second Driver", mobile: "0412 111 222", address: "2 Other St, Bright",
    licence: "NSW licence ending 234", licenceExpiry: "Sat 1 Jan 2033",
  });

  const detail = await getBookingDetail(b.id);
  assert.equal(detail?.driver_name, "Test Driver", "main driver only, no duplicate rows");
  assert.deepEqual((detail?.additional_drivers as { name: string }[]).map((a) => a.name), ["Second Driver", "Third Driver"]);

  const r = await modifyBookingDates(b.id, { startDate: "2032-02-02", endDate: "2032-02-02", pickupTime: "09:00", returnTime: "12:00" }, "customer");
  assert.ok(r.ok);
  const copied = await sql`SELECT position, full_name FROM booking_drivers WHERE booking_id = ${r.bookingId} ORDER BY position`;
  assert.deepEqual(copied.map((c) => c.full_name), ["Test Driver", "Second Driver", "Third Driver"]);
});

test("at most 3 additional drivers, each with a licence valid through the return date", async () => {
  const base = { startDate: "2032-02-10", endDate: "2032-02-11" };
  await assert.rejects(makeBooking({ ...base, additionalDrivers: ["A", "B", "C", "D"].map((n) => extraDriver(n)) }), { name: "ZodError" });
  await assert.rejects(makeBooking({ ...base, additionalDrivers: [extraDriver("Expired", "2032-02-10")] }), { name: "ZodError" });
  const four = await sql`SELECT count(*)::int AS n FROM bookings WHERE start_date = '2032-02-10'`;
  assert.equal(four[0].n, 0);
});

test("a WAW staff booking records who made it, and the list filters by source", async () => {
  const b = await makeBooking({ startDate: "2032-03-01", endDate: "2032-03-01" }, { userId: staff.id, label: staff.displayName, source: "waw" });
  const [row] = await sql`SELECT source, created_by_user_id, on_behalf FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(row, { source: "waw", created_by_user_id: staff.id, on_behalf: true });
  const [audit] = await sql`SELECT actor_user_id, actor_label FROM audit_log WHERE booking_id = ${b.id}`;
  assert.deepEqual(audit, { actor_user_id: staff.id, actor_label: "Wendy (WAW)" });
  assert.equal((await getBookingDetail(b.id))?.created_by, "Wendy (WAW)");

  const r = await modifyBookingDates(b.id, { startDate: "2032-03-02", endDate: "2032-03-02", pickupTime: "09:00", returnTime: "12:00" }, "customer");
  assert.ok(r.ok);
  const [moved] = await sql`SELECT source, on_behalf FROM bookings WHERE id = ${r.bookingId}`;
  assert.deepEqual(moved, { source: "waw", on_behalf: true }, "kept on a date change");

  const waw = await getBookingsList({ source: "waw" });
  assert.ok(waw.length > 0 && waw.every((x) => x.source === "waw"));
  assert.ok((await getBookingsList({ source: "online" })).every((x) => x.source === "online"));
});

test("admin bookings: paper and admin sources record the admin, list and filter by source", async () => {
  // Migration 004 must apply cleanly to a database that already has bookings (and be re-runnable).
  await (pg as PgHandle).exec(readFileSync("db/migrations/004_booking_sources.sql", "utf8"));

  const [admin] = await sql`INSERT INTO users (display_name, email, role) VALUES ('AJ', 'aj-admin@example.com', 'admin') RETURNING id`;
  const who = { userId: admin.id as string, label: "AJ" };
  const paper = await makeBooking({ startDate: "2032-04-01", endDate: "2032-04-01" }, { ...who, source: "paper" });
  const taken = await makeBooking({ startDate: "2032-04-03", endDate: "2032-04-03" }, { ...who, source: "admin" });

  const rows = await sql`SELECT id, source, created_by_user_id, on_behalf FROM bookings WHERE id IN (${paper.id}, ${taken.id}) ORDER BY start_date`;
  assert.deepEqual(rows.map((r) => [r.source, r.created_by_user_id, r.on_behalf]), [
    ["paper", admin.id, true],
    ["admin", admin.id, true],
  ]);
  const [audit] = await sql`SELECT actor_label, details->>'source' AS source FROM audit_log WHERE booking_id = ${paper.id}`;
  assert.deepEqual(audit, { actor_label: "AJ", source: "paper" });

  const paperList = await getBookingsList({ source: "paper" });
  assert.ok(paperList.length > 0 && paperList.every((x) => x.source === "paper" && x.created_by === "AJ"));
  const adminList = await getBookingsList({ source: "admin" });
  assert.ok(adminList.some((x) => x.id === taken.id) && adminList.every((x) => x.source === "admin"));
  assert.equal((await getBookingsList({ source: "online" })).find((x) => x.id === paper.id), undefined);

  await assert.rejects(sql`UPDATE bookings SET source = 'bogus' WHERE id = ${paper.id}`, /bookings_source_check/);
});

test("booking list filters: what the GET form submits never crashes", async () => {
  // The filter form sends every field, blanks as "".
  const blank = { search: "", status: "", category: "", source: "", dateFrom: "", dateTo: "" };
  const all = await getBookingsList();
  assert.ok(all.length > 0);
  assert.equal((await getBookingsList(blank)).length, all.length, "all-blank form = unfiltered");

  const status = await getBookingsList({ ...blank, status: "confirmed" });
  assert.ok(status.length > 0 && status.every((b) => b.status === "confirmed"));
  const cat = await getBookingsList({ ...blank, category: "c" });
  assert.ok(cat.length > 0 && cat.every((b) => b.category === "c"));
  const online = await getBookingsList({ ...blank, source: "online" });
  assert.ok(online.length > 0 && online.every((b) => b.source === "online"));
  const waw = await getBookingsList({ ...blank, source: "waw" });
  assert.ok(waw.length > 0 && waw.every((b) => b.source === "waw"));
  const search = await getBookingsList({ ...blank, search: " TST " });
  assert.ok(search.length > 0 && search.every((b) => String(b.reference).includes("TST") || /tst/i.test(String(b.booker_name)) || /tst/i.test(String(b.booker_email))));

  const iso = (d: unknown) => new Date(d as string).toISOString().slice(0, 10);
  const starts = all.map((b) => iso(b.start_date)).sort();
  const mid = starts[Math.floor(starts.length / 2)];
  const from = await getBookingsList({ ...blank, dateFrom: mid });
  assert.ok(from.length > 0 && from.every((b) => iso(b.start_date) >= mid));
  const to = await getBookingsList({ ...blank, dateTo: mid });
  assert.ok(to.length > 0 && to.every((b) => iso(b.start_date) <= mid));

  const combo = await getBookingsList({ search: "", status: "confirmed", category: "a", source: "online", dateFrom: starts[0], dateTo: starts.at(-1)! });
  assert.ok(combo.every((b) => b.status === "confirmed" && b.category === "a" && b.source === "online"));

  assert.deepEqual(await getBookingsList({ ...blank, search: "no-such-booking-zzz" }), [], "no match → empty, not an error");
  assert.deepEqual(await getBookingsList({ ...blank, status: "cancelled", source: "waw", dateFrom: "1999-01-01", dateTo: "1999-12-31" }), []);
  // Hand-edited URLs: malformed or impossible dates are ignored rather than crashing the page.
  assert.equal((await getBookingsList({ ...blank, dateFrom: "abc", dateTo: "2026-02-31" })).length, all.length);
});

test("booking list default view: upcoming and active only, soonest pickup first", async () => {
  const all = await getBookingsList();
  assert.ok(all.some((b) => b.status === "returned" || b.status === "cancelled"), "fixture has finished bookings");
  const current = await getBookingsList({ status: "current" });
  assert.ok(current.length > 0);
  assert.ok(current.every((b) => b.status === "confirmed" || b.status === "picked_up"));
  assert.equal(current.length, all.filter((b) => b.status === "confirmed" || b.status === "picked_up").length);
  const starts = current.map((b) => new Date(b.start_date as string).getTime());
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b), "ordered by pickup");
  // Combines with the other filters.
  const onlineCurrent = await getBookingsList({ status: "current", source: "online" });
  assert.ok(onlineCurrent.every((b) => b.source === "online" && (b.status === "confirmed" || b.status === "picked_up")));
});

test("only the staff schema accepts a blank hirer email", async () => {
  const conditions = await getCurrentConditions();
  const { zones } = await getPricingSnapshot();
  const input = {
    startDate: "2032-04-01", endDate: "2032-04-01", pickupTime: "09:00", returnTime: "17:00",
    zoneId: zones[0].id, destination: "Bright", organisation: "", contactName: "No Email",
    contactMobile: "0412 345 678", contactEmail: "", contactAddress: "1 St",
    driverName: "D", driverMobile: "0412 000 111", driverAddress: "1 St",
    licenceNumber: "123456789", licenceState: "VIC", licenceExpiry: "2033-01-01",
    ageConfirmed: true, conditionsAccepted: true, conditionsVersionId: conditions!.id,
  };
  assert.ok(!bookingSchema.safeParse(input).success);
  assert.equal(staffBookingSchema.parse(input).contactEmail, "");
  assert.ok(!staffBookingSchema.safeParse({ ...input, contactEmail: "nope" }).success);
});

test("customer cancellation kills the link and frees the dates", async () => {
  const b = await makeBooking({ startDate: "2031-10-01", endDate: "2031-10-01" });
  assert.equal(await cancelBooking(b.id, "customer", { reason: "test" }), true);
  assert.equal(await cancelBooking(b.id, "customer"), false, "second cancel is a no-op");
  assert.equal(await getManageableBooking(hashToken(b.token)), null);
  assert.ok(!(await getUnavailableDates()).includes("2031-10-01"));
  await makeBooking({ startDate: "2031-10-01", endDate: "2031-10-01" }); // dates reusable
});

test("month calendar lists bookings touching the month, not cancelled ones", async () => {
  const kept = await makeBooking({ startDate: "2032-07-30", endDate: "2032-08-02" });
  const gone = await makeBooking({ startDate: "2032-08-10", endDate: "2032-08-10" });
  assert.equal(await cancelBooking(gone.id, "customer"), true);
  const rows = await getCalendarBookings("2032-08-01", "2032-08-31");
  const mine = rows.find((r) => r.id === kept.id);
  assert.ok(mine, "booking that starts in July still shows in August");
  assert.equal(mine.start_day, "2032-07-30");
  assert.equal(mine.end_day, "2032-08-02");
  assert.ok(!rows.some((r) => r.id === gone.id));
  assert.ok(!(await getCalendarBookings("2032-09-01", "2032-09-30")).some((r) => r.id === kept.id));
});

test("pickup and return at the counter", async () => {
  const b = await makeBooking({ startDate: "2031-11-01", endDate: "2031-11-02" });
  const user = { ...staff };

  const day = await getDayView("2031-11-01");
  assert.ok(day.some((r) => r.id === b.id && r.is_pickup_day === true));

  assert.equal(await recordPickup(b.id, { userId: user.id, userLabel: user.displayName, odometerOut: 1000, licenceSighted: true, keyHandedOver: true, paymentMethod: "card" }), "ok");
  assert.equal(await recordPickup(b.id, { userId: user.id, userLabel: user.displayName, odometerOut: 1000, licenceSighted: true, keyHandedOver: true, paymentMethod: "card" }), "not_confirmed", "can't pick up twice");
  // Out on its pickup day (returns tomorrow, in the future): not a return today, not overdue.
  const out = (await getDayView("2031-11-01")).find((r) => r.id === b.id)!;
  assert.deepEqual([out.is_return_day, out.is_after_return_day, out.return_time_passed], [false, false, false]);
  const later = (await getDayView("2031-11-03")).find((r) => r.id === b.id)!;
  assert.equal(later.is_after_return_day, true, "still out after its return day shows on later days");
  assert.equal(await getManageableBooking(hashToken(b.token)), null, "manage link stops working once picked up");
  assert.equal(await cancelBooking(b.id, "customer"), false, "customer can't cancel once out");

  const base = { userId: user.id, userLabel: user.displayName, fuelFull: true, busCleaned: true, damageNotes: null, damagePhotoUrl: null };
  assert.equal(await recordReturn(b.id, { ...base, odometerIn: 900 }), "odometer");
  assert.equal(await recordReturn(b.id, { ...base, odometerIn: 1250, fuelFull: false, damageNotes: "Scratch" }), "ok");
  assert.equal(await recordReturn(b.id, { ...base, odometerIn: 1300 }), "not_out");

  const [row] = await sql`SELECT status, odometer_out, odometer_in, fuel_full, damage_notes FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(row, { status: "returned", odometer_out: 1000, odometer_in: 1250, fuel_full: false, damage_notes: "Scratch" });

  const audit = await sql`SELECT action, actor_label, details->>'km' AS km FROM audit_log WHERE booking_id = ${b.id} ORDER BY created_at`;
  assert.deepEqual(audit.map((a) => a.action), ["created", "picked_up", "returned"]);
  assert.equal(audit[2].actor_label, "Wendy (WAW)");
  assert.equal(audit[2].km, "250");
});

test("paid tick: a paying hirer can't get the key unpaid; admin can mark and undo paid; revenue follows it", async () => {
  const pickup = { userId: staff.id, userLabel: "W", odometerOut: 500, licenceSighted: true, keyHandedOver: true };
  const revenue = async () => (await getDashboardStats()).revenueThisMonth;
  const before = await revenue();

  // Normal hirer: refused without payment, then picked up with it.
  const a = await makeBooking({ startDate: "2032-10-01", endDate: "2032-10-01" });
  const [ar] = await sql`SELECT category, is_invoiced_org, amount_due FROM bookings WHERE id = ${a.id}`;
  assert.equal(ar.category, "b");
  assert.ok(Number(ar.amount_due) > 0);
  assert.equal(await recordPickup(a.id, { ...pickup, paymentMethod: null }), "unpaid");
  const [still] = await sql`SELECT status, paid_at FROM bookings WHERE id = ${a.id}`;
  assert.deepEqual(still, { status: "confirmed", paid_at: null });
  assert.equal(await recordPickup(a.id, { ...pickup, paymentMethod: "eft" }), "ok");
  const [paidRow] = await sql`SELECT status, payment_method::text AS m, paid_recorded_by_user_id AS by, paid_at IS NOT NULL AS paid FROM bookings WHERE id = ${a.id}`;
  assert.deepEqual(paidRow, { status: "picked_up", m: "eft", by: staff.id, paid: true });
  assert.equal(await revenue(), before + Number(ar.amount_due), "revenue counts it this month");

  // Paid in advance by admin: pickup needs no payment, and keeps the original payment.
  const b = await makeBooking({ startDate: "2032-10-03", endDate: "2032-10-03" });
  assert.equal(await markPaid(b.id, { userId: staff.id, userLabel: "Admin", method: "eft" }), true);
  assert.equal(await markPaid(b.id, { userId: staff.id, userLabel: "Admin", method: "cash" }), false, "already paid");
  assert.equal(await recordPickup(b.id, { ...pickup, paymentMethod: null }), "ok");
  const [br] = await sql`SELECT payment_method::text AS m FROM bookings WHERE id = ${b.id}`;
  assert.equal(br.m, "eft");

  // Undo a mistaken tick: revenue drops, history records both.
  assert.equal(await clearPaid(b.id, { userId: staff.id, userLabel: "Admin" }), true);
  assert.equal(await clearPaid(b.id, { userId: staff.id, userLabel: "Admin" }), false);
  const [bc] = await sql`SELECT paid_at, payment_method FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(bc, { paid_at: null, payment_method: null });
  const actions = (await sql`SELECT action FROM audit_log WHERE booking_id = ${b.id} ORDER BY created_at, id`).map((r) => r.action);
  assert.ok(actions.includes("paid") && actions.includes("payment_cleared"));
  assert.equal(await revenue(), before + Number(ar.amount_due));

  // Cat C (no charge) and invoiced organisations get the key without payment.
  const c = await makeBooking({ startDate: "2032-10-05", endDate: "2032-10-05" });
  await sql`UPDATE bookings SET category = 'c', amount_due = 0 WHERE id = ${c.id}`;
  assert.equal(await recordPickup(c.id, { ...pickup, paymentMethod: null }), "ok");
  const inv = await makeBooking({ startDate: "2032-10-07", endDate: "2032-10-07" });
  await sql`UPDATE bookings SET is_invoiced_org = TRUE WHERE id = ${inv.id}`;
  assert.equal(await recordPickup(inv.id, { ...pickup, paymentMethod: null }), "ok");
  const [invRow] = await sql`SELECT paid_at FROM bookings WHERE id = ${inv.id}`;
  assert.equal(invRow.paid_at, null, "invoice still outstanding");

  // A cancelled booking can't be marked paid.
  const x = await makeBooking({ startDate: "2032-10-09", endDate: "2032-10-09" });
  assert.equal(await cancelBooking(x.id, "customer"), true);
  assert.equal(await markPaid(x.id, { userId: staff.id, userLabel: "Admin", method: "cash" }), false);
});

test("admin can undo a pickup or return recorded by mistake; payment stays", async () => {
  const b = await makeBooking({ startDate: "2032-12-01", endDate: "2032-12-02" });
  const actor = { userId: staff.id, userLabel: "Admin" };
  assert.equal(await undoPickup(b.id, actor), false, "not picked up yet");
  assert.equal(await recordPickup(b.id, { userId: staff.id, userLabel: "W", odometerOut: 100, licenceSighted: true, keyHandedOver: true, paymentMethod: "card" }), "ok");
  assert.equal(await undoPickup(b.id, actor), true);
  const [r1] = await sql`SELECT status, keys_collected_at, key_handed_over, paid_at IS NOT NULL AS paid FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(r1, { status: "confirmed", keys_collected_at: null, key_handed_over: null, paid: true });

  // Picked up again without paying again, then returned and that undone.
  assert.equal(await recordPickup(b.id, { userId: staff.id, userLabel: "W", odometerOut: 100, licenceSighted: true, keyHandedOver: true, paymentMethod: null }), "ok");
  const base = { userId: staff.id, userLabel: "W", fuelFull: true, busCleaned: true, damageNotes: "Scuff", damagePhotoUrl: null };
  assert.equal(await recordReturn(b.id, { ...base, odometerIn: 150 }), "ok");
  assert.equal(await undoReturn(b.id, actor), true);
  assert.equal(await undoReturn(b.id, actor), false);
  const [r2] = await sql`SELECT status, keys_returned_at, odometer_in, fuel_full, damage_notes FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(r2, { status: "picked_up", keys_returned_at: null, odometer_in: null, fuel_full: null, damage_notes: "Scuff" });
  const actions = (await sql`SELECT action FROM audit_log WHERE booking_id = ${b.id}`).map((r) => r.action);
  assert.ok(actions.includes("pickup_undone") && actions.includes("return_undone"));
});

test("email data has Melbourne times, pickup hours and the accepted conditions", async () => {
  const b = await makeBooking({ startDate: "2031-12-01", endDate: "2031-12-01", pickupTime: "09:30", returnTime: "16:00" });
  const d = await getBookingEmailData(b.id);
  assert.ok(d);
  assert.match(d.pickupText, /1 Dec 2031,? 9:30\s?am/i);
  assert.equal(d.contactMobile, "0412 345 678");
  assert.match(d.pickupLocation?.hoursText ?? "", /^Mon to Fri, 9:00 am to 5:00 pm/);
  assert.equal(d.conditions?.version, 1);
  assert.match(d.conditions?.acceptedText ?? "", /\d{4}/);
  assert.equal(d.contactAddress, "1 Test St, Myrtleford");
  assert.equal(d.hireDays, 1);
  assert.equal(d.amountDue, d.ratePerDay, "one day at the zone rate");
  assert.equal(d.source, "online");
  assert.equal(d.drivers[0].licence, "VIC licence ending 789", "licence number masked");
});

test("a staff booking emailed to the staff member leaves out home addresses", async () => {
  const b = await makeBooking({ startDate: "2031-12-08", endDate: "2031-12-09", contactEmail: "wendy@example.com" }, { userId: staff.id, label: "Wendy (WAW)", source: "waw" });
  const d = await getBookingEmailData(b.id);
  assert.ok(d);
  assert.equal(d.source, "waw");
  assert.equal(d.hireDays, 2);
  assert.equal(d.contactAddress, null);
  assert.equal(d.drivers[0].address, null);

  const c = await makeBooking({ startDate: "2031-12-15", endDate: "2031-12-15", contactEmail: "hirer@example.com" }, { userId: staff.id, label: "Wendy (WAW)", source: "waw" });
  const e = await getBookingEmailData(c.id);
  assert.equal(e?.contactAddress, "1 Test St, Myrtleford", "hirer's own email: addresses shown");

  // An admin may see addresses, so a paper booking emailed to the admin keeps them.
  const [admin] = await sql`INSERT INTO users (display_name, email, role) VALUES ('Email Admin', 'email-admin@example.com', 'admin') RETURNING id`;
  const p = await makeBooking({ startDate: "2031-12-22", endDate: "2031-12-22", contactEmail: "email-admin@example.com" }, { userId: admin.id as string, label: "Email Admin", source: "paper" });
  const f = await getBookingEmailData(p.id);
  assert.equal(f?.source, "paper");
  assert.equal(f?.contactAddress, "1 Test St, Myrtleford");
  assert.equal(f?.drivers[0].address, "1 Test St, Myrtleford");
});

test("rate limiter counts within a window", async () => {
  const key = `test:${Math.random()}`;
  const results = [];
  for (let i = 0; i < 4; i++) results.push(await rateLimit(key, 3, 600));
  assert.deepEqual(results, [true, true, true, false]);
});

test("publishing conditions and changing a rate are atomic single statements", async () => {
  const v = await publishNewConditions("New conditions", staff.id);
  assert.equal(v, 2);
  const current = await sql`SELECT version FROM conditions_of_use WHERE is_current`;
  assert.deepEqual(current, [{ version: 2 }]);

  const [z] = await sql`SELECT id, rate_a, rate_b FROM pricing_zones ORDER BY display_order LIMIT 1`;
  await updateZoneRates(z.id as string, { a: Number(z.rate_a), b: 99 }, staff.id);
  const h = await sql`SELECT category, old_rate, new_rate FROM pricing_history WHERE zone_id = ${z.id}`;
  assert.deepEqual(h, [{ category: "b", old_rate: z.rate_b, new_rate: "99.00" }], "only the changed rate is logged");
  const [after] = await sql`SELECT rate_a, rate_b FROM pricing_zones WHERE id = ${z.id}`;
  assert.deepEqual(after, { rate_a: z.rate_a, rate_b: "99.00" });
});

test("staff login links only by verified email, and never for inactive staff", async () => {
  await sql`INSERT INTO users (display_name, email, role) VALUES ('Ann Admin', 'ann@example.com', 'admin'),
                                                                 ('Old Staff', 'old@example.com', 'lions_staff')`;
  await sql`UPDATE users SET is_active = FALSE WHERE email = 'old@example.com'`;

  // No verified email (getUser passes none when unverified): no link.
  assert.equal(await getUserByAuthId("auth-attacker"), null);
  const [ann] = await sql`SELECT neon_auth_user_id FROM users WHERE email = 'ann@example.com'`;
  assert.equal(ann.neon_auth_user_id, null);

  // Verified, case-insensitive match: links once and is found by ID afterwards.
  const linked = await getUserByAuthId("auth-ann", "ANN@example.com");
  assert.equal(linked?.role, "admin");
  assert.equal((await getUserByAuthId("auth-ann"))?.email, "ann@example.com");
  // A second account with the same email can't take the record over.
  assert.equal(await getUserByAuthId("auth-other", "ann@example.com"), null);

  assert.equal(await getUserByAuthId("auth-old", "old@example.com"), null);
});

test("an invite gives a verified sign-up its role once; nothing else gets access", async () => {
  const [admin] = await sql`SELECT id FROM users WHERE email = 'ann@example.com'`;
  const invite = (email: string, role = "waw_staff") =>
    createStaffInvite({ email, displayName: "Invited Person", role, tokenHash: hashToken(email + Math.random()), invitedByUserId: admin.id as string });

  const id = await invite("New.WAW@example.com");
  assert.equal((await getOpenStaffInvites()).filter((i) => i.id === id).length, 1);

  // Unverified email (none passed): no access, invite still open.
  assert.equal(await getUserByAuthId("auth-new"), null);
  // Verified, case-insensitive: claims the role and uses the invite.
  const u = await getUserByAuthId("auth-new", "new.waw@EXAMPLE.com");
  assert.deepEqual([u?.role, u?.email, u?.displayName], ["waw_staff", "new.waw@example.com", "Invited Person"]);
  const [used] = await sql`SELECT used_at FROM staff_invites WHERE id = ${id}`;
  assert.ok(used.used_at, "invite marked used");
  const [audit] = await sql`SELECT action FROM audit_log WHERE entity_type = 'user' AND entity_id = ${u!.id}`;
  assert.equal(audit.action, "invite_accepted");
  // Found by auth ID afterwards; a second account with the same email gets nothing.
  assert.equal((await getUserByAuthId("auth-new"))?.id, u?.id);
  assert.equal(await getUserByAuthId("auth-new-2", "new.waw@example.com"), null);

  // No invite: no access.
  assert.equal(await getUserByAuthId("auth-stranger", "stranger@example.com"), null);

  // Two requests claiming at once (layout + page): both get the user, one staff record.
  await invite("race@example.com");
  const [a, b] = await Promise.all([getUserByAuthId("auth-race", "race@example.com"), getUserByAuthId("auth-race", "race@example.com")]);
  assert.ok(a && b && a.id === b.id, "both requests see the claimed user");

  // Expired invite: no access.
  const expired = await invite("late@example.com");
  await sql`UPDATE staff_invites SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = ${expired}`;
  assert.equal(await getUserByAuthId("auth-late", "late@example.com"), null);

  // Revoked invite: no access. Re-inviting replaces the open invite rather than failing.
  const revoked = await invite("gone@example.com");
  await revokeStaffInvite(revoked);
  assert.equal(await getUserByAuthId("auth-gone", "gone@example.com"), null);
  const first = await invite("twice@example.com", "lions_staff");
  const second = await invite("twice@example.com", "bus_coordinator");
  const [firstRow] = await sql`SELECT revoked_at FROM staff_invites WHERE id = ${first}`;
  assert.ok(firstRow.revoked_at, "older invite revoked");
  assert.equal((await getUserByAuthId("auth-twice", "twice@example.com"))?.role, "bus_coordinator");
  assert.ok(second);

  // A link token finds only a usable invite.
  const tokenHash = hashToken("token-for-linky");
  await createStaffInvite({ email: "linky@example.com", displayName: "Linky", role: "admin", tokenHash, invitedByUserId: admin.id as string });
  assert.equal((await getUsableInviteByTokenHash(tokenHash))?.email, "linky@example.com");
  await sql`UPDATE staff_invites SET expires_at = NOW() - INTERVAL '1 minute' WHERE token_hash = ${tokenHash}`;
  assert.equal(await getUsableInviteByTokenHash(tokenHash), null);
});

test("a staff record with no history can be deleted; one with history can't", async () => {
  const [admin] = await sql`SELECT id FROM users WHERE email = 'ann@example.com'`;
  await createStaffInvite({ email: "temp@example.com", displayName: "Temp", role: "waw_staff", tokenHash: hashToken("temp"), invitedByUserId: admin.id as string });
  const temp = await getUserByAuthId("auth-temp", "temp@example.com");
  assert.equal(await deleteStaffUser(temp!.id), "temp@example.com", "a fresh invitee who never did anything");

  // Wendy made a WAW booking earlier, so bookings and the audit log refer to her.
  await assert.rejects(deleteStaffUser(staff.id), (err: { code?: string }) => err.code === "23503");
  assert.equal((await sql`SELECT count(*)::int AS n FROM users WHERE id = ${staff.id}`)[0].n, 1);
});

test("hire windows come from the opening hours and the return window setting", async () => {
  const w = await getHireWindows();
  assert.equal(w.returnFrom, "06:00");
  assert.equal(w.returnTo, "23:00");
  assert.deepEqual(w.hours.find((h) => h.dayOfWeek === 0), { dayOfWeek: 0, isOpen: true, openingTime: "09:00", closingTime: "17:00" });
  assert.equal(w.hours.find((h) => h.dayOfWeek === 6)?.isOpen, false);

  // Saving a day creates its row if missing (a key holder with no hours yet) or updates it.
  const [bank] = await sql`SELECT id FROM bank_records WHERE is_active`;
  await sql`DELETE FROM opening_hours WHERE bank_record_id = ${bank.id} AND day_of_week = 6`;
  await updateOpeningHour(bank.id as string, 6, true, "10:00", "14:00");
  await updateOpeningHour(bank.id as string, 6, false, null, null);
  await updateOpeningHour(bank.id as string, 6, true, "10:00", "14:00");
  const sun = (await getHireWindows()).hours.filter((h) => h.dayOfWeek === 6);
  assert.deepEqual(sun, [{ dayOfWeek: 6, isOpen: true, openingTime: "10:00", closingTime: "14:00" }]);
});

test("email delivery status: never goes backwards, reports the change once", async () => {
  const b = await makeBooking({ startDate: "2032-06-01", endDate: "2032-06-01" });
  await sql`INSERT INTO email_log (booking_id, kind, to_address, subject, resend_email_id, status)
            VALUES (${b.id}::uuid, 'booking_confirmation', 'x@example.com', 'Booking confirmed', 're_bounce_1', 'sent')`;
  assert.deepEqual(await recordEmailStatus("re_unknown", "delivered", null), { known: false, updated: null });

  const bounced = await recordEmailStatus("re_bounce_1", "bounced", "Mailbox does not exist");
  assert.equal(bounced.known, true);
  assert.deepEqual(bounced.updated, { booking_id: b.id, kind: "booking_confirmation", to_address: "x@example.com", old_status: "sent" });

  const late = await recordEmailStatus("re_bounce_1", "delivered", null);
  assert.deepEqual(late, { known: true, updated: null }, "a late 'delivered' doesn't overwrite 'bounced'");
  const [row] = await sql`SELECT status, error FROM email_log WHERE resend_email_id = 're_bounce_1'`;
  assert.deepEqual(row, { status: "bounced", error: "Mailbox does not exist" });

  const again = await recordEmailStatus("re_bounce_1", "bounced", null);
  assert.equal(again.updated?.old_status, "bounced", "a repeat bounce is visible as already bounced (no second notice)");
});

test("a date change's email data names the booking it replaced", async () => {
  const b = await makeBooking({ startDate: "2032-06-10", endDate: "2032-06-10" });
  const r = await modifyBookingDates(b.id, { startDate: "2032-06-11", endDate: "2032-06-11", pickupTime: "09:00", returnTime: "12:00" }, "customer");
  assert.ok(r.ok);
  const d = await getBookingEmailData(r.bookingId);
  assert.equal(d?.replacesReference, b.reference);
  assert.equal((await getBookingEmailData(b.id))?.replacesReference, null);
});

test("a bus block-out stops every kind of booking on those days, and shows as unavailable", async () => {
  const bo = await createBlockout({ startDate: "2032-03-10", endDate: "2032-03-12", reason: "maintenance", notes: "Service" }, staff.id);

  const unavailable = await getUnavailableDates();
  for (const d of ["2032-03-10", "2032-03-11", "2032-03-12"]) assert.ok(unavailable.includes(d), `${d} greyed out`);
  assert.ok(!unavailable.includes("2032-03-13"));

  // Any overlap is refused, with the same error as a double booking.
  await assert.rejects(makeBooking({ startDate: "2032-03-12", endDate: "2032-03-12" }), (err) => isOverlapViolation(err));
  await assert.rejects(makeBooking({ startDate: "2032-03-09", endDate: "2032-03-13" }), (err) => isOverlapViolation(err));
  await assert.rejects(
    makeBooking({ startDate: "2032-03-11", endDate: "2032-03-11" }, { userId: staff.id, label: staff.displayName, source: "paper" }),
    (err) => isOverlapViolation(err),
    "paper bookings too",
  );
  // The days either side are fine: return late the night before, pick up early the morning after.
  await makeBooking({ startDate: "2032-03-09", endDate: "2032-03-09", pickupTime: "09:00", returnTime: "23:30" });
  const after = await makeBooking({ startDate: "2032-03-13", endDate: "2032-03-13", pickupTime: "06:00", returnTime: "10:00" });

  // A date change into the block-out is refused and changes nothing.
  await assert.rejects(
    modifyBookingDates(after.id, { startDate: "2032-03-12", endDate: "2032-03-13", pickupTime: "09:00", returnTime: "10:00" }, "customer"),
    (err) => isOverlapViolation(err),
  );
  assert.ok(await getManageableBooking(hashToken(after.token)), "booking untouched");

  // Pickup and return at the counter still work for a booking next to a block-out.
  assert.equal(await recordPickup(after.id, { userId: staff.id, userLabel: "W", odometerOut: 100, licenceSighted: true, keyHandedOver: true, paymentMethod: "cash" }), "ok");

  const between = await getBlockoutsBetween("2032-03-01", "2032-03-31");
  assert.deepEqual(between.map((b) => [b.id, b.reason]), [[bo, "maintenance"]]);

  // Removing it frees the days.
  assert.ok(await deleteBlockout(bo));
  await makeBooking({ startDate: "2032-03-11", endDate: "2032-03-11" });
});

test("a block-out can't cover an active booking, but can cover a cancelled one", async () => {
  const live = await makeBooking({ startDate: "2032-04-05", endDate: "2032-04-06" });
  const gone = await makeBooking({ startDate: "2032-04-20", endDate: "2032-04-20" });
  assert.equal(await cancelBooking(gone.id, "customer"), true);

  await assert.rejects(
    createBlockout({ startDate: "2032-04-06", endDate: "2032-04-08", reason: "tyres", notes: null }, staff.id),
    (err) => isOverlapViolation(err),
  );
  const clashes = await getBookingsClashingWith("2032-04-06", "2032-04-08");
  assert.deepEqual(clashes.map((c) => c.reference), [live.reference], "names the booking in the way");

  await createBlockout({ startDate: "2032-04-20", endDate: "2032-04-20", reason: "other", notes: null }, staff.id);

  // Extending an existing block-out over a booking is refused too.
  const bo = await createBlockout({ startDate: "2032-04-08", endDate: "2032-04-09", reason: "repair", notes: "Hail" }, staff.id);
  await assert.rejects(
    updateBlockout(bo, { startDate: "2032-04-06", endDate: "2032-04-09", reason: "repair", notes: "Hail" }),
    (err) => isOverlapViolation(err),
  );
  assert.equal(await updateBlockout(bo, { startDate: "2032-04-08", endDate: "2032-04-15", reason: "repair", notes: "Panel shop" }), true);
  const [row] = await getBlockoutsBetween("2032-04-15", "2032-04-15");
  assert.equal(row.notes, "Panel shop");
});

test("bus details: one row, saved and read back", async () => {
  const empty = await getBusDetails();
  assert.equal(empty.make, null);
  await updateBusDetails({
    make: "Toyota", model: "HiAce Commuter", year: 2019, rego: "ABC123", fleetNumber: null, notes: null,
    lastServiceDate: "2026-11-02", lastServiceNotes: "60,000 km", lastTyreDate: null, lastTyreNotes: null,
  }, staff.id);
  const bus = await getBusDetails();
  assert.equal(bus.model, "HiAce Commuter");
  assert.equal(bus.year, 2019);
  assert.equal(bus.lastServiceDate, "2026-11-02");
  assert.equal(bus.updatedBy, staff.displayName);
  const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM bus_details`;
  assert.equal(n, 1);
});

test("trip link: photos, check-in, check-out closes the booking and stores km", async () => {
  const b = await makeBooking({ startDate: "2032-11-01", endDate: "2032-11-02" });
  assert.equal(await recordPickup(b.id, { userId: staff.id, userLabel: staff.displayName, licenceSighted: true, keyHandedOver: true, paymentMethod: "cash" }), "ok");
  assert.equal((await sql`SELECT odometer_out FROM bookings WHERE id = ${b.id}`)[0].odometer_out, null, "WAW no longer types the odometer");
  assert.equal(await wantsTripLinkEmail(b.id), true);

  const token = await createTripLink(b.id, "email");
  assert.ok(token);
  const trip = await getTripByTokenHash(hashToken(token!));
  assert.equal(trip?.reference, b.reference);
  assert.equal(await getTripByTokenHash(hashToken("x".repeat(43))), null);

  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  // Check-in refuses until all six photos are in.
  for (const slot of PHOTO_SLOTS.slice(0, 5)) assert.equal(await saveTripPhoto(b.id, "check_in", slot, "image/jpeg", jpeg), true);
  // A key collected days early doesn't open the pick-up check: only 3 hours before the booked pick-up.
  const early = await submitTripCheck(b.id, { kind: "check_in", odometer: 1000, damageReported: false, damageNotes: null, now: new Date("2020-01-01T00:00:00Z") });
  assert.equal(early.ok === false && early.error, "too_early");
  const missing = await submitTripCheck(b.id, { kind: "check_in", odometer: 1000, damageReported: false, damageNotes: null, now: LATER });
  assert.deepEqual(missing, { ok: false, error: "missing_photos", missing: ["cabin"] });
  assert.equal(await saveTripPhoto(b.id, "check_in", "cabin", "image/jpeg", jpeg), true);
  assert.equal(await saveTripPhoto(b.id, "check_in", "cabin", "image/jpeg", jpeg), true, "a retake replaces the photo");

  const cin = await submitTripCheck(b.id, { kind: "check_in", odometer: 1000, damageReported: true, damageNotes: "Dent on rear bumper", now: LATER });
  assert.deepEqual(cin, { ok: true, closed: false, kmUsed: null });
  assert.deepEqual(await submitTripCheck(b.id, { kind: "check_in", odometer: 1000, damageReported: false, damageNotes: null, now: LATER }), { ok: false, error: "already_done" });
  assert.equal(await saveTripPhoto(b.id, "check_in", "front", "image/jpeg", jpeg), false, "photos lock once the check is sent");

  for (const slot of PHOTO_SLOTS) await saveTripPhoto(b.id, "check_out", slot, "image/jpeg", jpeg);
  assert.deepEqual(await submitTripCheck(b.id, { kind: "check_out", odometer: 999, damageReported: false, damageNotes: null, fuelFull: true, busCleaned: true, now: LATER }),
    { ok: false, error: "odometer_lower", odometerOut: 1000 });
  const cout = await submitTripCheck(b.id, { kind: "check_out", odometer: 1180, damageReported: false, damageNotes: null, fuelFull: false, busCleaned: true, now: LATER });
  assert.deepEqual(cout, { ok: true, closed: true, kmUsed: 180 });

  const [row] = await sql`SELECT status, odometer_out, odometer_in, km_used, fuel_full, bus_cleaned, damage_notes FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(row, { status: "returned", odometer_out: 1000, odometer_in: 1180, km_used: 180, fuel_full: false, bus_cleaned: true, damage_notes: "Pick-up: Dent on rear bumper" });
  const audit = await sql`SELECT action FROM audit_log WHERE booking_id = ${b.id} ORDER BY created_at, action`;
  assert.deepEqual(audit.map((a) => a.action).sort(), ["created", "hirer_check_in", "hirer_check_out", "picked_up", "returned"]);

  const view = await getTripForStaff(b.id);
  assert.equal(view.photos.length, 12);
  assert.equal(view.kmUsed, 180);
  assert.equal(view.checks.check_in?.damageReported, true);

  // 90-day clean-up keeps photos on a booking with damage reported, deletes the rest.
  await sql`UPDATE bookings SET pickup_at = NOW() - INTERVAL '400 days', return_at = NOW() - INTERVAL '91 days' WHERE id = ${b.id}`;
  assert.equal(await purgeOldTripPhotos(), 0, "damage reported: kept");
  await sql`UPDATE trip_checks SET damage_reported = FALSE WHERE booking_id = ${b.id}`;
  await sql`UPDATE bookings SET damage_notes = NULL WHERE id = ${b.id}`;
  assert.equal(await purgeOldTripPhotos() >= 12, true);
  assert.equal((await getTripForStaff(b.id)).photosExpired, true);
});

test("trip link: check-out on a booking WAW never picked up records it but doesn't close it", async () => {
  const b = await makeBooking({ startDate: "2032-11-05", endDate: "2032-11-05", returnTime: "16:00" });
  const jpeg = Buffer.from([0xff, 0xd8]);
  for (const slot of PHOTO_SLOTS) await saveTripPhoto(b.id, "check_out", slot, "image/jpeg", jpeg);
  const r = await submitTripCheck(b.id, { kind: "check_out", odometer: 2000, damageReported: false, damageNotes: null, fuelFull: true, busCleaned: true, now: LATER });
  assert.deepEqual(r, { ok: true, closed: false, kmUsed: null });
  const [row] = await sql`SELECT status, odometer_in FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(row, { status: "confirmed", odometer_in: 2000 });
});

test("QR page: the booking's state decides first, then the clock", async () => {
  const b = await makeBooking({ startDate: "2032-11-08", endDate: "2032-11-08", returnTime: "16:00" });
  const pickupAt = new Date((await sql`SELECT pickup_at FROM bookings WHERE id = ${b.id}`)[0].pickup_at as string).getTime();
  const during = new Date(pickupAt + 3600_000);
  const after3Days = new Date(pickupAt + 4 * 86400_000);
  assert.deepEqual(await findBookingForQr("ACB-ZZZZZZ"), { ok: false, reason: "not_found" });
  assert.deepEqual(await findBookingForQr(b.reference, during), { ok: false, reason: "not_picked_up" }, "WAW hasn't handed over the keys");

  // WAW records the pickup early (days before the booked time): the hirer can check in straight away.
  await sql`UPDATE bookings SET status = 'picked_up' WHERE id = ${b.id}`;
  assert.deepEqual(await findBookingForQr(b.reference), { ok: true, bookingId: b.id }, "early pickup opens it now");
  assert.deepEqual(await findBookingForQr(" " + b.reference.slice(4).toLowerCase() + " ", during), { ok: true, bookingId: b.id }, "typed without ACB- and in lower case");
  assert.deepEqual(await findBookingForQr(b.reference, after3Days), { ok: false, reason: "too_late" });

  // Checked out (closed), even before the pick-up time: says so, not "too early".
  await sql`UPDATE bookings SET status = 'returned' WHERE id = ${b.id}`;
  assert.deepEqual(await findBookingForQr(b.reference), { ok: false, reason: "checked_out" });
  assert.deepEqual(await findBookingForQr(b.reference, after3Days), { ok: false, reason: "checked_out" });

  // An admin undoes the pickup after the hirer checked out: still "checked out".
  await sql`INSERT INTO trip_checks (booking_id, kind, odometer) VALUES (${b.id}, 'check_out', 100)`;
  await sql`UPDATE bookings SET status = 'confirmed' WHERE id = ${b.id}`;
  assert.deepEqual(await findBookingForQr(b.reference), { ok: false, reason: "checked_out" });

  await sql`UPDATE bookings SET status = 'cancelled' WHERE id = ${b.id}`;
  assert.deepEqual(await findBookingForQr(b.reference, during), { ok: false, reason: "cancelled" });

  // An old reference after a date change points the hirer at their latest email.
  const old = await makeBooking({ startDate: "2032-11-12", endDate: "2032-11-12", returnTime: "16:00" });
  const moved = await modifyBookingDates(old.id, { startDate: "2032-11-14", endDate: "2032-11-14", pickupTime: "09:00", returnTime: "16:00" }, "customer");
  assert.ok(moved);
  assert.deepEqual(await findBookingForQr(old.reference), { ok: false, reason: "replaced" });
});

test("no smartphone: the portal marks the bus out and back at the booked times", async () => {
  const waw = { userId: staff.id, label: staff.displayName, source: "waw" as const };
  const b = await makeBooking({ startDate: "2033-02-01", endDate: "2033-02-02", licenceExpiry: "2035-01-01" }, { ...waw, noSmartphone: true });
  const other = await makeBooking({ startDate: "2033-02-05", endDate: "2033-02-05", licenceExpiry: "2035-01-01" }, waw);
  const flagged = async (id: string) => (await sql`SELECT no_smartphone FROM bookings WHERE id = ${id}`)[0].no_smartphone;
  assert.equal(await flagged(b.id), true);
  assert.equal(await flagged(other.id), false);

  // Kept on a date change.
  const moved = await modifyBookingDates(b.id, { startDate: "2033-02-02", endDate: "2033-02-03", pickupTime: "09:00", returnTime: "17:00" }, "customer");
  assert.ok(moved.ok);
  const id = moved.bookingId;
  assert.equal(await flagged(id), true, "kept on a date change");

  const state = async () => (await sql`SELECT status, auto_picked_up_at, auto_returned_at, keys_collected_at, manage_token_hash FROM bookings WHERE id = ${id}`)[0];
  const pickupAt = new Date((await sql`SELECT pickup_at FROM bookings WHERE id = ${id}`)[0].pickup_at as string);

  // Before pick-up time: nothing happens.
  await applyNoSmartphoneTransitions(new Date(pickupAt.getTime() - 60_000));
  assert.equal((await state()).status, "confirmed");

  // At pick-up time: out, manage link gone. Running twice changes nothing more.
  const first = await applyNoSmartphoneTransitions(new Date(pickupAt.getTime() + 60_000));
  assert.ok(first.pickedUp >= 1);
  assert.equal(first.pickedUpIds.length, first.pickedUp, "ids come back for the pick-up email");
  await applyNoSmartphoneTransitions(new Date(pickupAt.getTime() + 120_000));
  let s = await state();
  assert.equal(s.status, "picked_up");
  assert.equal(new Date(s.auto_picked_up_at as string).getTime(), pickupAt.getTime());
  assert.equal(s.keys_collected_at, null);
  assert.equal(s.manage_token_hash, null);
  assert.equal(await setNoSmartphone(id, false, { userId: staff.id, label: staff.displayName }), false, "can't change once out");

  // WAW can still record the key handover afterwards, once.
  const pickup = { userId: staff.id, userLabel: staff.displayName, odometerOut: 5000, licenceSighted: true, keyHandedOver: true, paymentMethod: null };
  assert.equal(await recordPickup(id, pickup), "unpaid", "still has to be paid first");
  assert.equal(await recordPickup(id, { ...pickup, paymentMethod: "cash" as const }), "ok");
  assert.equal(await recordPickup(id, { ...pickup, paymentMethod: "cash" as const }), "not_confirmed");

  // After the return time: back.
  await applyNoSmartphoneTransitions(new Date("2033-02-04T00:00:00Z"));
  s = await state();
  assert.equal(s.status, "returned");
  assert.ok(s.auto_returned_at);
  assert.equal((await sql`SELECT status FROM bookings WHERE id = ${other.id}`)[0].status, "confirmed", "unflagged bookings are left alone");

  const audit = await sql`SELECT action, actor_label FROM audit_log WHERE booking_id = ${id} ORDER BY created_at, action`;
  assert.deepEqual(audit.filter((a) => a.actor_label === "Automatic (no smartphone)").map((a) => a.action), ["picked_up", "returned"]);
  assert.equal(audit.filter((a) => a.action === "picked_up").length, 2, "auto + WAW handover");
});

test("no smartphone: a hire that passed unseen goes straight to returned; the flag can be toggled while confirmed", async () => {
  const b = await makeBooking({ startDate: "2033-03-01", endDate: "2033-03-01", returnTime: "12:00", licenceExpiry: "2035-01-01" }, { userId: staff.id, label: staff.displayName, source: "admin" });
  assert.equal(await setNoSmartphone(b.id, true, { userId: staff.id, label: staff.displayName }), true);
  assert.equal(await setNoSmartphone(b.id, true, { userId: staff.id, label: staff.displayName }), false, "no-op when unchanged");
  const r = await applyNoSmartphoneTransitions(new Date("2033-03-02T00:00:00Z"));
  assert.ok(r.pickedUp >= 1 && r.returned >= 1);
  const [row] = await sql`SELECT status, auto_picked_up_at IS NOT NULL AS out, auto_returned_at IS NOT NULL AS back FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(row, { status: "returned", out: true, back: true });
  const audit = await sql`SELECT action FROM audit_log WHERE booking_id = ${b.id} AND actor_label = 'Automatic (no smartphone)' ORDER BY created_at`;
  assert.deepEqual(audit.map((a) => a.action), ["picked_up", "returned"]);
});

test("no smartphone: a booking cancelled before its pick-up time is never moved", async () => {
  const b = await makeBooking({ startDate: "2033-04-01", endDate: "2033-04-01", returnTime: "12:00", licenceExpiry: "2035-01-01" },
    { userId: staff.id, label: staff.displayName, source: "waw", noSmartphone: true });
  assert.equal(await cancelBooking(b.id, "customer"), true);
  await applyNoSmartphoneTransitions(new Date("2033-04-02T00:00:00Z"));
  const [row] = await sql`SELECT status, auto_picked_up_at, auto_returned_at FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(row, { status: "cancelled", auto_picked_up_at: null, auto_returned_at: null });
});

test("no smartphone: undoing an automatic pickup or return turns the flag off so it stays undone", async () => {
  const actor = { userId: staff.id, userLabel: staff.displayName };
  const a = await makeBooking({ startDate: "2033-05-01", endDate: "2033-05-01", returnTime: "12:00", licenceExpiry: "2035-01-01" },
    { userId: staff.id, label: staff.displayName, source: "waw", noSmartphone: true });
  await applyNoSmartphoneTransitions(new Date("2033-05-01T00:30:00Z")); // 10:30 Melbourne: out, not back
  assert.equal(await undoPickup(a.id, actor), true);
  await applyNoSmartphoneTransitions(new Date("2033-05-01T00:40:00Z"));
  const [ra] = await sql`SELECT status, no_smartphone, auto_picked_up_at FROM bookings WHERE id = ${a.id}`;
  assert.deepEqual(ra, { status: "confirmed", no_smartphone: false, auto_picked_up_at: null });

  const b = await makeBooking({ startDate: "2033-05-03", endDate: "2033-05-03", returnTime: "12:00", licenceExpiry: "2035-01-01" },
    { userId: staff.id, label: staff.displayName, source: "waw", noSmartphone: true });
  await applyNoSmartphoneTransitions(new Date("2033-05-04T00:00:00Z"));
  assert.equal(await undoReturn(b.id, actor), true);
  await applyNoSmartphoneTransitions(new Date("2033-05-04T01:00:00Z"));
  const [rb] = await sql`SELECT status, no_smartphone, auto_returned_at FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(rb, { status: "picked_up", no_smartphone: false, auto_returned_at: null });
});

test("migration 006 applies to an existing database and can run twice", async () => {
  const m = readFileSync("db/migrations/006_no_smartphone.sql", "utf8");
  await (pg as PgHandle).exec(m);
  await (pg as PgHandle).exec(m);
});

test("keys back: frees a bus still out, ticks one already dropped off, and the next handover is warned", async () => {
  const pay = { userId: staff.id, userLabel: staff.displayName, licenceSighted: true, keyHandedOver: true, paymentMethod: "cash" as const };
  const actor = { userId: staff.id, userLabel: staff.displayName };
  const a = await makeBooking({ startDate: "2034-03-06", endDate: "2034-03-06", licenceExpiry: "2036-01-01" });
  const b = await makeBooking({ startDate: "2034-03-08", endDate: "2034-03-08", licenceExpiry: "2036-01-01" });
  assert.equal(await recordPickup(a.id, pay), "ok");

  // The next booking's handover knows the keys for A aren't back.
  const next = (await getDayView("2034-03-08")).find((r) => r.id === b.id)!;
  assert.equal(next.prev_keys_id, a.id);
  assert.equal(next.prev_keys_reference, a.reference);

  // A is still out (no drop-off recorded): ticking keys back drops it off.
  assert.equal(await markKeysBack(a.id, actor), "returned");
  const [ra] = await sql`SELECT status, returned_by_user_id FROM bookings WHERE id = ${a.id}`;
  assert.deepEqual(ra, { status: "returned", returned_by_user_id: staff.id });
  const audit = (await sql`SELECT action FROM audit_log WHERE booking_id = ${a.id}`).map((r) => r.action).sort();
  assert.ok(audit.includes("keys_back") && audit.includes("returned"));
  assert.equal(await markKeysBack(a.id, actor), "not_out", "only once");
  assert.equal((await getDayView("2034-03-08")).find((r) => r.id === b.id)!.prev_keys_id, null, "no warning once ticked");

  // Already dropped off by the hirer: the tick only records the keys.
  assert.equal(await recordPickup(b.id, pay), "ok");
  await sql`UPDATE bookings SET status = 'returned' WHERE id = ${b.id}`;
  assert.ok((await getDayView("2034-03-10")).some((r) => r.id === b.id), "stays on the list until the keys are ticked");
  assert.equal(await markKeysBack(b.id, actor), "ok");
  assert.ok(!(await getDayView("2034-03-10")).some((r) => r.id === b.id));

  const c = await makeBooking({ startDate: "2034-03-13", endDate: "2034-03-13", licenceExpiry: "2036-01-01" });
  assert.equal(await markKeysBack(c.id, actor), "not_out", "never picked up");
});

test("early key collection: the handover pop-up can't end a hire that's still out", async () => {
  const pay = { userId: staff.id, userLabel: staff.displayName, licenceSighted: true, keyHandedOver: true, paymentMethod: "cash" as const };
  const actor = { userId: staff.id, userLabel: staff.displayName };
  // Far-future hires: A's key collected, B collects the other key days before its own day.
  const a = await makeBooking({ startDate: "2035-06-04", endDate: "2035-06-05", licenceExpiry: "2037-01-01" });
  const b = await makeBooking({ startDate: "2035-06-06", endDate: "2035-06-06", licenceExpiry: "2037-01-01" });
  assert.equal(await recordPickup(a.id, pay), "ok");

  const row = (await getDayView("2035-06-06")).find((r) => r.id === b.id)!;
  assert.equal(row.prev_keys_id, a.id);
  assert.equal(row.prev_keys_still_out, true, "A's return time hasn't come");

  assert.equal(await markKeysBack(a.id, { ...actor, onlyIfEnded: true }), "not_out", "pop-up tick refused");
  const [ra] = await sql`SELECT status, keys_returned_at FROM bookings WHERE id = ${a.id}`;
  assert.deepEqual(ra, { status: "picked_up", keys_returned_at: null }, "A still holds the bus and its dates");

  // Once A's return time has passed, the pop-up tick works again.
  await sql`UPDATE bookings SET pickup_at = pickup_at - interval '20 years', return_at = return_at - interval '20 years' WHERE id = ${a.id}`;
  assert.equal(await markKeysBack(a.id, { ...actor, onlyIfEnded: true }), "returned");
});

test("early key collection: Today lists hires starting in the next week, and counts keys out", async () => {
  const pay = { userId: staff.id, userLabel: staff.displayName, licenceSighted: true, keyHandedOver: true, paymentMethod: "cash" as const };
  const b = await makeBooking({ startDate: "2036-02-12", endDate: "2036-02-12", licenceExpiry: "2038-01-01" });
  const row = (await getDayView("2036-02-11")).find((r) => r.id === b.id)!;
  assert.equal(row.is_key_ahead, true);
  assert.equal(row.start_day, "2036-02-12");
  assert.ok(!(await getDayView("2036-02-01")).some((r) => r.id === b.id), "more than a week ahead: not listed");

  const before = (await getKeysOut()).length;
  assert.equal(await recordPickup(b.id, pay), "ok", "handover days early is allowed");
  assert.equal((await getKeysOut()).length, before + 1);
  assert.ok((await getKeysOut()).some((k) => k.reference === b.reference));
});

test("migration 011: a chosen key pick-up is stored and shown in the email", async () => {
  const m = readFileSync("db/migrations/011_key_pickup.sql", "utf8");
  await (pg as PgHandle).exec(m);
  await (pg as PgHandle).exec(m);
  const b = await makeBooking({ startDate: "2036-03-10", endDate: "2036-03-10", licenceExpiry: "2038-01-01" });
  // Monday 10 Mar 2036 moved to a 7 am pick-up; key on Friday 7 Mar at 2 pm.
  const r = await modifyBookingDates(b.id, { startDate: "2036-03-10", endDate: "2036-03-10", pickupTime: "07:00", returnTime: "18:00", keyPickup: "2036-03-07T14:00" }, "customer");
  assert.ok(r.ok);
  const [row] = await sql`SELECT key_pickup_at FROM bookings WHERE id = ${r.ok ? r.bookingId : ""}`;
  assert.equal(new Date(row.key_pickup_at as string).toISOString(), "2036-03-07T03:00:00.000Z", "2 pm Melbourne (AEDT)");
  const d = await getBookingEmailData(r.ok ? r.bookingId : "");
  assert.equal(d?.keyText, "Fri 7 Mar at 2:00 pm");
  const plain = await getBookingEmailData(b.id);
  assert.equal(plain?.keyText, null, "10 am pick-up (fixture default) needs no early key");
});

test("migration 009 allows the inside-the-bus photo and can run twice", async () => {
  const m = readFileSync("db/migrations/009_cabin_photo_paper_licence.sql", "utf8");
  await (pg as PgHandle).exec(m);
  await (pg as PgHandle).exec(m);
  const b = await makeBooking({ startDate: "2034-04-03", endDate: "2034-04-03", licenceExpiry: "2036-01-01" });
  assert.equal(await saveTripPhoto(b.id, "check_in", "cabin", "image/jpeg", Buffer.from([0xff, 0xd8, 0xff])), true);
  await assert.rejects(sql`INSERT INTO trip_photos (booking_id, kind, slot, content_type, data, bytes) VALUES (${b.id}, 'check_in', 'roof', 'image/jpeg', '\\x00', 1)`);
});

test("paper booking with no phone, address, licence or email details is stored", async () => {
  const { paperBookingSchema } = await import("@/lib/validation/booking");
  const { zones, additionalDayRate } = await getPricingSnapshot();
  const conditions = await getCurrentConditions();
  const d = paperBookingSchema.parse({
    startDate: "2034-05-02", endDate: "2034-05-02", pickupTime: "09:00", returnTime: "17:00",
    zoneId: zones[0].id, destination: "Bright", contactName: "Old Paper", contactEmail: "staff@example.com",
    conditionsAccepted: true, conditionsVersionId: conditions!.id,
  });
  const b = await createBooking(d as unknown as BookingData, { zone: zones[0], additionalDayRate, org: null, conditionsId: conditions!.id, staff: { userId: staff.id, label: "AJ", source: "paper" } });
  const [row] = await sql`SELECT b.contact_phone, b.contact_address, d.full_name, d.mobile, d.licence_number, d.licence_state, d.licence_expiry, d.home_address
    FROM bookings b JOIN booking_drivers d ON d.booking_id = b.id AND d.position = 0 WHERE b.id = ${b.id}`;
  assert.deepEqual(row, { contact_phone: "", contact_address: null, full_name: "Old Paper", mobile: "", licence_number: "", licence_state: null, licence_expiry: null, home_address: "" });
  // The day view, booking detail and emails cope with the gaps.
  assert.ok((await getDayView("2034-05-02")).some((r) => r.id === b.id));
  assert.ok(await getBookingDetail(b.id));
  const email = await getBookingEmailData(b.id);
  assert.equal(email?.drivers[0].licenceExpiry, "Not recorded");
  assert.match(email!.drivers[0].licence, /not recorded/);
  const { bookingPdf, renderBookingConfirmation } = await import("@/lib/email");
  assert.ok((await bookingPdf(email!)).length > 1000, "PDF renders");
  assert.ok(renderBookingConfirmation(email!, "https://x/manage/t").html.length > 0);
});

test("trip photos can be skipped only when the caller says so (test site)", async () => {
  const b = await makeBooking({ startDate: "2034-06-05", endDate: "2034-06-05", licenceExpiry: "2036-01-01" });
  assert.equal(await recordPickup(b.id, { userId: staff.id, userLabel: staff.displayName, licenceSighted: true, keyHandedOver: true, paymentMethod: "cash" }), "ok");
  const noPhotos = { now: LATER, kind: "check_in" as const, odometer: 500, damageReported: false, damageNotes: null };
  const refused = await submitTripCheck(b.id, noPhotos);
  assert.equal(refused.ok, false, "photos required by default");
  assert.deepEqual(await submitTripCheck(b.id, { ...noPhotos, requirePhotos: false }), { ok: true, closed: false, kmUsed: null });
});

test("customer codes: Cat A only with a valid code, org name from the code, Cat C free, no code = Cat B", async () => {
  const { zones } = await getPricingSnapshot();
  const z = zones[0];

  // Lookup is case-insensitive and ignores spaces.
  const msc = await lookupCustomerCode(" msc1 ");
  assert.equal(msc?.name, "Myrtleford Senior Citizens");
  assert.equal(msc?.category, "a");
  assert.equal(await lookupCustomerCode("NOPE99"), null);

  // Cat A: the community rate, the org's own spelling, the code stored for invoicing.
  const a = await makeBooking({ startDate: "2032-05-01", endDate: "2032-05-02", organisation: "senior citizens myrtleford", customerCode: "msc1" });
  assert.equal(a.category, "a");
  assert.equal(a.amountDue, z.rateA * 2);
  const [ar] = await sql`SELECT category, customer_code, organisation_name, organisation_id IS NOT NULL AS linked, rate_per_day FROM bookings WHERE id = ${a.id}`;
  assert.deepEqual(ar, { category: "a", customer_code: "MSC1", organisation_name: "Myrtleford Senior Citizens", linked: true, rate_per_day: z.rateA.toFixed(2) });

  // Typing a Cat C org's name without its code is just Cat B now.
  const named = await makeBooking({ startDate: "2032-05-04", endDate: "2032-05-04", organisation: "Myrtleford RSL" });
  assert.equal(named.category, "b");
  assert.equal(named.amountDue, z.rateB);

  // Cat C by code: no charge, and pickup needs no payment.
  const c = await makeBooking({ startDate: "2032-05-06", endDate: "2032-05-06", customerCode: "RSL1" });
  assert.equal(c.category, "c");
  assert.equal(c.amountDue, 0);
  const pickup = { userId: staff.id, userLabel: "W", odometerOut: 500, licenceSighted: true, keyHandedOver: true, paymentMethod: null };
  assert.equal(await recordPickup(c.id, pickup), "ok");

  // Cat B pays at pickup like Cat A always did.
  assert.equal(await recordPickup(named.id, pickup), "unpaid");

  // A date change keeps the category, code and rate.
  const r = await modifyBookingDates(a.id, { startDate: "2032-05-10", endDate: "2032-05-12", pickupTime: "09:00", returnTime: "17:00" }, "customer");
  assert.ok(r.ok);
  if (r.ok) {
    const [nr] = await sql`SELECT category, customer_code, amount_due FROM bookings WHERE id = ${r.bookingId}`;
    assert.deepEqual(nr, { category: "a", customer_code: "MSC1", amount_due: (z.rateA * 3).toFixed(2) });
  }

  // Codes are unique regardless of case.
  await assert.rejects(sql`UPDATE organisations SET customer_code = 'msc1' WHERE name = 'Alpine Men''s Shed'`, (e: { code?: string }) => e.code === "23505");

  // The bookings list finds a booking by its code.
  const found = await getBookingsList({ search: "MSC1", status: "", category: "", source: "", dateFrom: "", dateTo: "" });
  assert.ok(found.some((b) => b.customer_code === "MSC1"));
});

test("customer code validation: blank is fine, junk is refused", () => {
  const base = { organisation: "" };
  const ok = (code: unknown) => (bookingSchema as unknown as { safeParse: (v: unknown) => { success: boolean; error?: { issues: { path: unknown[] }[] } } })
    .safeParse({ ...base, customerCode: code }).error?.issues.some((i) => i.path[0] === "customerCode") !== true;
  assert.ok(ok(""));
  assert.ok(ok(undefined));
  assert.ok(ok("ah 01"));
  assert.ok(!ok("A"));
  assert.ok(!ok("bad code!"));
});

test("pricing: four zones, the last is Melbourne and beyond at $150 / $175, and retired zones are hidden", async () => {
  const { zones } = await getPricingSnapshot();
  assert.deepEqual(zones.map((z) => z.zoneName), ["Local Area", "Shepparton / Mansfield", "Bendigo / Echuca", "Melbourne and beyond"]);
  const far = zones[3];
  assert.equal(far.rateA, 150);
  assert.equal(far.rateB, 175);

  const [old] = await sql`
    INSERT INTO pricing_zones (zone_name, rate_a, rate_b, display_order, is_active)
    VALUES ('Retired zone', 1, 1, 9, FALSE) RETURNING id`;
  const after = await getPricingSnapshot();
  assert.ok(!after.zones.some((z) => z.id === old.id), "a retired zone can't be chosen for a new booking");
  await sql`DELETE FROM pricing_zones WHERE id = ${old.id}`;
});

// ── Bus keys (migration 012) ─────────────────────────────────

const keyPay = () => ({ userId: staff.id, userLabel: staff.displayName, licenceSighted: true, keyHandedOver: true, paymentMethod: "cash" as const });
const keyActor = () => ({ userId: staff.id, userLabel: staff.displayName });
const keyNamed = async (name: string) => (await getKeys()).find((k) => k.name === name)!;
const keyOf = async (id: string) => (await sql`SELECT k.name FROM bookings b LEFT JOIN bus_keys k ON k.id = b.key_id WHERE b.id = ${id}`)[0].name;

test("bus keys: a handover names the key, and it can't go out twice until it's back", async () => {
  const k1 = await keyNamed("Key 1");
  assert.equal(k1.holder, null);
  const a = await makeBooking({ startDate: "2037-03-02", endDate: "2037-03-02", licenceExpiry: "2039-01-01" });
  const b = await makeBooking({ startDate: "2037-03-04", endDate: "2037-03-04", licenceExpiry: "2039-01-01" });
  assert.equal(await recordPickup(a.id, { ...keyPay(), keyId: k1.id }), "ok");
  const held = (await keyNamed("Key 1")).holder!;
  assert.equal(held.reference, a.reference);
  assert.equal(held.state, "on_hire");
  assert.equal((await getDayView("2037-03-02")).find((r) => r.id === a.id)!.key_name, "Key 1");

  assert.equal(await recordPickup(b.id, { ...keyPay(), keyId: k1.id }), "key_out");
  const [rb] = await sql`SELECT status, paid_at FROM bookings WHERE id = ${b.id}`;
  assert.deepEqual(rb, { status: "confirmed", paid_at: null }, "a refused handover saves nothing");

  // The hirer records the drop-off: the bus is back, the key still needs its tick.
  await sql`UPDATE bookings SET status = 'returned' WHERE id = ${a.id}`;
  assert.equal((await keyNamed("Key 1")).holder!.state, "dropped_off");
  assert.equal(await markKeysBack(a.id, keyActor()), "ok");
  assert.equal((await keyNamed("Key 1")).holder, null);
  assert.equal(await recordPickup(b.id, { ...keyPay(), keyId: k1.id }), "ok");
  assert.ok((await getKeyHistory(100)).some((h) => h.id === a.id && h.key_name === "Key 1" && h.keys_returned_at));

  // Undoing A's return would put Key 1 in two places. It isn't reported as a date clash.
  await assert.rejects(undoReturn(a.id, keyActor()), (err) => isKeyConflict(err) && !isOverlapViolation(err));
  assert.equal(await undoPickup(b.id, keyActor()), true);
  assert.equal(await keyOf(b.id), null, "undoing the pick-up gives the key back");
  assert.equal(await undoReturn(a.id, keyActor()), true);
  assert.equal(await markKeysBack(a.id, keyActor()), "returned");
});

test("bus keys: an admin can correct a booking's key, and two hires out swap", async () => {
  const [k1, k2] = [await keyNamed("Key 1"), await keyNamed("Key 2")];
  const a = await makeBooking({ startDate: "2037-04-01", endDate: "2037-04-01", licenceExpiry: "2039-01-01" });
  const b = await makeBooking({ startDate: "2037-04-03", endDate: "2037-04-03", licenceExpiry: "2039-01-01" });
  assert.equal(await setBookingKey(a.id, k1.id, keyActor()), false, "no key handed over yet");
  await recordPickup(a.id, { ...keyPay(), keyId: k1.id });
  await recordPickup(b.id, { ...keyPay(), keyId: k2.id });

  assert.equal(await setBookingKey(a.id, k2.id, keyActor()), true);
  assert.deepEqual([await keyOf(a.id), await keyOf(b.id)], ["Key 2", "Key 1"]);
  for (const [id, from, to] of [[a.id, "Key 1", "Key 2"], [b.id, "Key 2", "Key 1"]]) {
    const [log] = await sql`SELECT details->>'from' AS f, details->>'to' AS t FROM audit_log WHERE booking_id = ${id} AND action = 'key_changed'`;
    assert.deepEqual(log, { f: from, t: to });
  }
  assert.equal(await setBookingKey(a.id, k2.id, keyActor()), false, "already has it");

  // Not recorded, then named again; taking B's key leaves B with none recorded.
  assert.equal(await setBookingKey(a.id, null, keyActor()), true);
  assert.ok((await getUnnamedKeysOut()).some((h) => h.bookingId === a.id));
  assert.equal(await setBookingKey(a.id, k1.id, keyActor()), true);
  assert.deepEqual([await keyOf(a.id), await keyOf(b.id)], ["Key 1", null]);

  // A finished hire can be corrected without touching whoever has that key now.
  await markKeysBack(b.id, keyActor());
  assert.equal(await setBookingKey(b.id, k1.id, keyActor()), true);
  assert.deepEqual([await keyOf(a.id), await keyOf(b.id)], ["Key 1", "Key 1"]);
  await markKeysBack(a.id, keyActor());
});

test("bus keys: a booking cancelled after its key went out still shows the key, and can be ticked", async () => {
  const k2 = await keyNamed("Key 2");
  const a = await makeBooking({ startDate: "2037-05-01", endDate: "2037-05-01", licenceExpiry: "2039-01-01" });
  await recordPickup(a.id, { ...keyPay(), keyId: k2.id });
  assert.equal(await cancelBooking(a.id, "system", { allowPickedUp: true }), true);
  assert.equal((await keyNamed("Key 2")).holder!.state, "cancelled");
  assert.equal(await markKeysBack(a.id, keyActor()), "ok");
  const [r] = await sql`SELECT status FROM bookings WHERE id = ${a.id}`;
  assert.equal(r.status, "cancelled");
  assert.equal((await keyNamed("Key 2")).holder, null);
});

test("bus keys: add, rename and retire; names are unique", async () => {
  const add = (name: string) => saveKey({ id: null, name, notes: null, isActive: true, keptWith: null }, keyActor());
  assert.equal(await add("Key 3"), "ok");
  assert.equal(await add("key 3"), "duplicate");
  const k3 = await keyNamed("Key 3");
  assert.equal(await saveKey({ id: k3.id, name: "Key 1", notes: null, isActive: true, keptWith: null }, keyActor()), "duplicate");
  assert.equal(await saveKey({ id: k3.id, name: "Red spare", notes: "Red tag", isActive: false, keptWith: null }, keyActor()), "ok");
  const red = await keyNamed("Red spare");
  assert.deepEqual([red.notes, red.isActive], ["Red tag", false]);
});

test("bus keys: one kept away from WAW can't be handed out and doesn't raise the booking limit", async () => {
  const { getKeySupply } = await import("@/lib/queries/keys");
  const before = (await getKeySupply()).keys;
  const save = (id: string | null, keptWith: string | null) => saveKey({ id, name: "Lions key", notes: null, isActive: true, keptWith }, keyActor());
  assert.equal(await save(null, "Lions Club"), "ok");
  const k = await keyNamed("Lions key");
  assert.deepEqual([k.keptWith, isAtWaw(k)], ["Lions Club", false]);
  assert.equal((await getKeySupply()).keys, before);

  assert.equal(await save(k.id, null), "ok");
  assert.equal(isAtWaw(await keyNamed("Lions key")), true);
  assert.equal((await getKeySupply()).keys, before + 1);
  const [log] = await sql`SELECT details FROM audit_log WHERE entity_type = 'key' AND entity_id = ${k.id} AND action = 'updated'`;
  assert.equal((log.details as { was: { kept_with: string } }).was.kept_with, "Lions Club");
  await sql`DELETE FROM bus_keys WHERE id = ${k.id}::uuid`;
});

test("bus keys: collections for the calendar cover handed-over, chosen and upcoming keys", async () => {
  const b = await makeBooking({ startDate: "2037-07-06", endDate: "2037-07-06", licenceExpiry: "2039-01-01" });
  await sql`UPDATE bookings SET key_pickup_at = '2037-07-03T04:00:00Z' WHERE id = ${b.id}`;
  const row = (await getKeyCollections("2037-07-01", "2037-07-05")).find((r) => r.id === b.id)!;
  assert.deepEqual([row.key_pickup, row.start_day, row.collected_day], ["2037-07-03T14:00", "2037-07-06", null]);
  await sql`UPDATE bookings SET keys_collected_at = '2037-07-02T04:00:00Z', status = 'picked_up' WHERE id = ${b.id}`;
  assert.equal((await getKeyCollections("2037-07-02", "2037-07-02")).find((r) => r.id === b.id)!.collected_day, "2037-07-02");
  await cancelBooking(b.id, "system", { allowPickedUp: true });
  assert.ok(!(await getKeyCollections("2037-07-01", "2037-07-10")).some((r) => r.id === b.id));
});

test("migration 012 matches the schema and can run twice without bringing back a renamed key", async () => {
  const m = readFileSync("db/migrations/012_bus_keys.sql", "utf8");
  const k = await keyNamed("Key 2");
  await saveKey({ id: k.id, name: "Blue", notes: null, isActive: true, keptWith: null }, keyActor());
  await (pg as PgHandle).exec(m);
  await (pg as PgHandle).exec(m);
  assert.ok(!(await getKeys()).some((x) => x.name === "Key 2"));
  await saveKey({ id: k.id, name: "Key 2", notes: null, isActive: true, keptWith: null }, keyActor());
  // An existing database: drop what 012 adds, then run it.
  await sql`ALTER TABLE bookings DROP COLUMN key_id`;
  await sql`DROP TABLE bus_keys`;
  await (pg as PgHandle).exec(m);
  const m14 = readFileSync("db/migrations/014_key_kept_with.sql", "utf8");
  await (pg as PgHandle).exec(m14);
  await (pg as PgHandle).exec(m14);
  assert.deepEqual((await getKeys()).map((x) => x.name), ["Key 1", "Key 2"]);
  const [c] = await sql`SELECT COUNT(*)::int AS n FROM pg_constraint WHERE conname = 'bookings_key_out_once' AND condeferrable`;
  assert.equal(c.n, 1);
});

test("key supply: counts promised and unreturned keys, leaves out the booking being changed, and follows the keys in use", async () => {
  const { getKeyNeeds, getKeySupply } = await import("@/lib/queries/keys");
  const day = (iso: string) => ({ startDate: iso, endDate: iso });
  // Fri 5 and Sun 7 June 2037. The seed has WAW open Saturday mornings.
  const fri = await makeBooking({ licenceExpiry: "2040-01-01", ...day("2037-06-05"), pickupTime: "09:00", returnTime: "21:00" });
  const sun = await makeBooking({ licenceExpiry: "2040-01-01", ...day("2037-06-07"), pickupTime: "09:00", returnTime: "16:00" });
  const mine = async (now?: string) => (await getKeyNeeds(null, now)).needs.filter((n) => n.id === fri.id || n.id === sun.id).map((n) => [n.from, n.to]);
  assert.deepEqual(await mine(), [["2037-06-05T09:00", "2037-06-06T09:00"], ["2037-06-06T09:00", "2037-06-08T09:00"]]);

  const all = await getKeySupply();
  assert.equal((await getKeySupply(sun.id)).spans.length, all.spans.length - 1);
  assert.deepEqual(Object.keys(all.spans[0]).sort(), ["from", "to"], "nothing that identifies a booking");

  const added = await sql`INSERT INTO bus_keys (name) VALUES ('Supply test key') RETURNING id`;
  assert.equal((await getKeySupply()).keys, all.keys + 1);
  // Out with a key that's then retired: neither the key nor the hire counts.
  await sql`UPDATE bookings SET status = 'picked_up', keys_collected_at = ${"2037-06-04T00:00:00Z"}::timestamptz, key_id = ${added[0].id}::uuid WHERE id = ${fri.id}::uuid`;
  assert.equal((await mine())[0][0], "2037-06-04T10:00", "runs from the real handover");
  await sql`UPDATE bus_keys SET is_active = FALSE WHERE id = ${added[0].id}::uuid`;
  assert.equal((await mine()).length, 1);
  await sql`UPDATE bus_keys SET is_active = TRUE WHERE id = ${added[0].id}::uuid`;

  // Overdue on Tuesday: back at the earliest when WAW can next take it. Ticked back: gone.
  assert.equal((await mine("2037-06-09T18:00"))[0][1], "2037-06-10T09:00");
  assert.equal((await mine("2037-06-09T18:00")).length, 1, "a confirmed booking nobody came for stops counting");
  await sql`UPDATE bookings SET status = 'returned', keys_returned_at = NOW() WHERE id = ${fri.id}::uuid`;
  assert.equal((await mine()).length, 1);
  await cancelBooking(sun.id, "customer");
  assert.equal((await mine()).length, 0);
  await sql`UPDATE bookings SET key_id = NULL WHERE key_id = ${added[0].id}::uuid`;
  await sql`DELETE FROM bus_keys WHERE id = ${added[0].id}::uuid`;
});

/** WAW holding the bus: only dates, a name and a mobile, unless `extra` says more. */
async function holdBooking(startDate: string, extra: Record<string, unknown> = {}, opts: { noSmartphone?: boolean } = {}) {
  const { zones, additionalDayRate } = await getPricingSnapshot();
  const conditions = (await getCurrentConditions())!;
  const parsed = parseStaffBooking("waw", {
    startDate, endDate: startDate, pickupTime: "09:00", returnTime: "17:00", zoneId: "", destination: "",
    contactName: "Phone Caller", contactMobile: "0412 345 678", contactEmail: "", conditionsAccepted: false,
    conditionsVersionId: conditions.id, ...extra,
  });
  assert.ok(parsed.success, JSON.stringify(!parsed.success && parsed.error.issues));
  const d = { ...parsed.data, contactEmail: parsed.data.contactEmail || staff.email };
  return createBooking(d, {
    zone: zones.find((z) => z.id === d.zoneId) ?? null, additionalDayRate, org: null, conditionsId: conditions.id,
    staff: { userId: staff.id, label: staff.displayName, source: "waw", pending: parsed.pending, ...opts },
  });
}

const REST = {
  contactName: "Phone Caller", contactMobile: "0412 345 678", contactEmail: "caller@example.com", contactAddress: "5 High St, Bright",
  driverName: "Dan Driver", driverMobile: "0412 000 111", driverAddress: "5 High St, Bright", licenceNumber: "987654321",
  licenceState: "VIC", licenceExpiry: "2040-01-01", ageConfirmed: true, destination: "Bright", conditionsAccepted: true,
};
const PICKUP = () => ({ userId: staff.id, userLabel: staff.displayName, licenceSighted: true, keyHandedOver: true, paymentMethod: "cash" as const });

test("WAW hold: name and mobile hold the bus, and the key is refused until the rest is filled in", async () => {
  const b = await holdBooking("2034-08-01");
  assert.ok((await getUnavailableDates()).includes("2034-08-01"), "the dates are held");
  const row = (await getBookingDetail(b.id))!;
  assert.equal(row.details_pending, true);
  assert.equal(row.conditions_accepted_at, null, "nobody has agreed to the conditions yet");
  assert.equal(row.zone_name, "To be confirmed");
  assert.equal(row.driver_name, "", "the caller isn't assumed to be the driver");

  const email = (await getBookingEmailData(b.id))!;
  assert.equal(email.detailsPending, true);
  assert.equal(email.amountUnknown, true);
  assert.equal(email.conditions, null);
  assert.deepEqual(email.drivers, []);

  assert.equal(await recordPickup(b.id, PICKUP()), "details_pending");
  assert.equal(await markPaid(b.id, { userId: staff.id, userLabel: "x", method: "cash" }), false, "no price yet, so nothing to pay");
  await assert.rejects(sql`UPDATE bookings SET status = 'picked_up' WHERE id = ${b.id}::uuid`, /bookings_details_complete/);

  const pending = (await getPendingBooking(b.id))!;
  assert.equal(pending.contactEmail, "", "the staff fallback address isn't the hirer's");
  const { zones } = await getPricingSnapshot();
  const conditions = (await getCurrentConditions())!;
  const d = staffBookingSchema.parse(mergePendingDetails(pending, { ...REST, zoneId: zones[1].id, conditionsVersionId: conditions.id })) as BookingData;
  const ctx = { zone: zones[1], org: null, conditionsId: conditions.id, actor: { userId: staff.id, label: staff.displayName } };
  assert.deepEqual(await completeBookingDetails(pending, d, ctx), { amountDue: zones[1].rateB });
  assert.equal(await completeBookingDetails(pending, d, ctx), null, "only once");

  const done = (await getBookingDetail(b.id))!;
  assert.equal(done.details_pending, false);
  assert.ok(done.conditions_accepted_at);
  assert.equal(done.reference, b.reference, "same reference");
  assert.equal(done.licence_number, "987654321");
  assert.equal(done.booker_email, "caller@example.com");
  assert.equal(await recordPickup(b.id, { ...PICKUP(), paymentMethod: null }), "unpaid");
  assert.equal(await recordPickup(b.id, PICKUP()), "ok");
});

test("WAW hold: what was given is kept, private fields by leaving them blank, but not for a different driver", async () => {
  const { zones } = await getPricingSnapshot();
  const conditions = (await getCurrentConditions())!;
  const b = await holdBooking("2034-08-05", { zoneId: zones[0].id, driverName: "Dan Driver", licenceNumber: "111222333", driverAddress: "9 Old Rd" });
  // The rate it was booked at stays, even if the zone's rate has changed since.
  await sql`UPDATE bookings SET rate_per_day = 12 WHERE id = ${b.id}::uuid`;
  const pending = (await getPendingBooking(b.id))!;
  const form = { ...REST, zoneId: zones[0].id, conditionsVersionId: conditions.id, licenceNumber: "", driverAddress: "" };
  const same = staffBookingSchema.safeParse(mergePendingDetails(pending, form));
  assert.ok(same.success);
  assert.equal(same.data.licenceNumber, "111222333");
  assert.equal(same.data.driverAddress, "9 Old Rd");
  assert.equal(staffBookingSchema.safeParse(mergePendingDetails(pending, { ...form, driverName: "Someone Else" })).success, false);
  // The dates come from the booking, whatever the browser sends.
  assert.equal(mergePendingDetails(pending, { ...form, startDate: "2030-01-01" }).startDate, "2034-08-05");
  const saved = await completeBookingDetails(pending, same.data as BookingData, {
    zone: zones[0], org: null, conditionsId: conditions.id, actor: { userId: staff.id, label: "x" },
  });
  assert.deepEqual(saved, { amountDue: 12 });
});

test("WAW hold: a date change stays pending, and a no-smartphone hold never goes out by itself", async () => {
  const b = await holdBooking("2034-08-10");
  const moved = await modifyBookingDates(b.id, { startDate: "2034-08-11", endDate: "2034-08-12", pickupTime: "09:00", returnTime: "17:00" }, "customer");
  assert.ok(moved.ok);
  assert.ok(await getPendingBooking(moved.bookingId));
  const c = await holdBooking("2034-08-15", {}, { noSmartphone: true });
  const swept = await applyNoSmartphoneTransitions(new Date("2034-08-15T03:00:00Z"));
  assert.ok(!swept.pickedUpIds.includes(c.id));
});

test("migration 013 applies to an existing database and can run twice", async () => {
  const m = readFileSync("db/migrations/013_details_pending.sql", "utf8");
  await (pg as PgHandle).exec(m);
  await (pg as PgHandle).exec(m);
});
