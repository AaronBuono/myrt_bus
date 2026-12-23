import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { melbourneToUtc, todayInMelbourne, daysInclusive, fmtDateTime } from "@/lib/time";
import {
  bookingSchema,
  staffBookingSchema,
  paperBookingSchema,
  parseStaffBooking,
  maskLicence,
  periodSchema,
  normaliseAuMobile,
  normaliseLicenceNumber,
  formatAuMobile,
  fieldErrors,
  startsTooFarAhead,
  MAX_HIRE_DAYS,
  type BookingInput,
} from "@/lib/validation/booking";
import { generateReference, REFERENCE_ALPHABET } from "@/lib/reference";
import { summariseHours, hoursLines } from "@/lib/hours";
import { keyDay, holderState } from "@/lib/keys";
import { monthWeeks, monthBounds, shiftMonth, bookingsByDay, isMonth } from "@/lib/month-calendar";

// ── Time ────────────────────────────────────────────────────

test("Melbourne wall time → UTC, standard and daylight time", () => {
  assert.equal(melbourneToUtc("2026-07-01", "09:00").toISOString(), "2026-06-30T23:00:00.000Z"); // AEST +10
  assert.equal(melbourneToUtc("2026-12-01", "09:00").toISOString(), "2026-11-30T22:00:00.000Z"); // AEDT +11
});

test("booking across the October DST change is 47 hours, not 48", () => {
  // Clocks go forward at 2am on Sunday 4 October 2026.
  const pickup = melbourneToUtc("2026-10-03", "10:00");
  const ret = melbourneToUtc("2026-10-05", "10:00");
  assert.equal(pickup.toISOString(), "2026-10-03T00:00:00.000Z");
  assert.equal(ret.toISOString(), "2026-10-04T23:00:00.000Z");
  assert.equal((ret.getTime() - pickup.getTime()) / 3_600_000, 47);
  assert.equal(daysInclusive("2026-10-03", "2026-10-05"), 3);
  assert.match(fmtDateTime(ret), /Mon,? 5 Oct 2026,? 10:00\s?am/i);
});

test("booking across the April DST change is 49 hours", () => {
  // Clocks go back at 3am on Sunday 5 April 2026.
  const pickup = melbourneToUtc("2026-04-04", "10:00");
  const ret = melbourneToUtc("2026-04-06", "10:00");
  assert.equal((ret.getTime() - pickup.getTime()) / 3_600_000, 49);
});

test("a time skipped by DST resolves forward", () => {
  // 2:30am doesn't exist on 4 Oct 2026; it becomes 3:30am AEDT.
  assert.equal(melbourneToUtc("2026-10-04", "02:30").toISOString(), "2026-10-03T16:30:00.000Z");
});

test("today in Melbourne differs from UTC early in the morning", () => {
  assert.equal(todayInMelbourne(new Date("2026-09-24T20:00:00Z")), "2026-09-25");
  assert.equal(todayInMelbourne(new Date("2026-09-24T12:00:00Z")), "2026-09-24");
});

// ── Phones and licences ─────────────────────────────────────

test("AU mobile normalises to E.164", () => {
  assert.equal(normaliseAuMobile("0412 345 678"), "+61412345678");
  assert.equal(normaliseAuMobile("0412-345-678"), "+61412345678");
  assert.equal(normaliseAuMobile("+61 412 345 678"), "+61412345678");
  assert.equal(normaliseAuMobile("61412345678"), "+61412345678");
  assert.equal(normaliseAuMobile("(03) 5752 1234"), null, "landline");
  assert.equal(normaliseAuMobile("041234567"), null, "too short");
  assert.equal(normaliseAuMobile("+64 21 123 4567"), null, "NZ mobile");
  assert.equal(formatAuMobile("+61412345678"), "0412 345 678");
});

test("licence number is trimmed, uppercased and loosely checked", () => {
  assert.equal(normaliseLicenceNumber("  ab 123-456 "), "AB123456");
});

// ── Booking schema ──────────────────────────────────────────

const valid: BookingInput = {
  startDate: "2030-03-01", endDate: "2030-03-02", pickupTime: "09:00", returnTime: "17:00",
  zoneId: "zone-1", destination: "Wangaratta",
  organisation: "", contactName: "Margaret Brown", contactMobile: "0412 345 678",
  contactEmail: " Margaret@Example.com ", contactAddress: "12 Standish St, Myrtleford",
  driverName: "Bill Brown", driverMobile: "0412999000", driverAddress: "12 Standish St, Myrtleford",
  licenceNumber: " vic 12345 ", licenceState: "VIC", licenceExpiry: "2031-01-01",
  ageConfirmed: true, conditionsAccepted: true, conditionsVersionId: "c1",
};

test("paper booking: only who, when and where are required", () => {
  const bare = {
    startDate: "2030-03-01", endDate: "2030-03-02", pickupTime: "09:00", returnTime: "17:00",
    zoneId: "zone-1", destination: "Wangaratta", contactName: "Margaret Brown", contactEmail: "",
    conditionsAccepted: true, conditionsVersionId: "c1",
  };
  const r = paperBookingSchema.safeParse(bare);
  assert.ok(r.success, JSON.stringify(r.error?.issues));
  assert.equal(r.data.contactMobile, "");
  assert.equal(r.data.licenceExpiry, "");
  assert.equal(r.data.licenceState, "");
  assert.equal(r.data.ageConfirmed, false);
  // A landline from the paper form is kept as written; a mobile is normalised.
  const p = paperBookingSchema.safeParse({ ...bare, contactMobile: "(03) 5752 1234", driverMobile: "0412 345 678" });
  assert.equal(p.data?.contactMobile, "(03) 5752 1234");
  assert.equal(p.data?.driverMobile, "+61412345678");
  // What is given is still checked.
  assert.equal(paperBookingSchema.safeParse({ ...bare, licenceExpiry: "2030-02-31" }).success, false);
  assert.equal(paperBookingSchema.safeParse({ ...bare, contactName: "" }).success, false);
  // Other staff bookings still need the details.
  assert.equal(staffBookingSchema.safeParse(bare).success, false);
  assert.equal(maskLicence(""), "not recorded");
});

test("valid booking parses and normalises", () => {
  const r = bookingSchema.safeParse(valid);
  assert.ok(r.success, JSON.stringify(!r.success && r.error.issues));
  assert.equal(r.data.contactMobile, "+61412345678");
  assert.equal(r.data.contactEmail, "margaret@example.com");
  assert.equal(r.data.licenceNumber, "VIC12345");
  assert.equal(r.data.organisation, null, "blank organisation → null (individual)");
});

test("booking errors are reported per field", () => {
  const r = bookingSchema.safeParse({
    ...valid,
    contactMobile: "5752 1234",
    contactEmail: "nope",
    licenceNumber: "A!",
    licenceState: "UK",
    ageConfirmed: false,
    conditionsAccepted: false,
  });
  assert.ok(!r.success);
  const errs = fieldErrors(r.error);
  for (const k of ["contactMobile", "contactEmail", "licenceNumber", "licenceState", "ageConfirmed", "conditionsAccepted"]) {
    assert.ok(errs[k], `expected an error for ${k}`);
  }
});

test("licence must be valid until the return date", () => {
  const r = bookingSchema.safeParse({ ...valid, licenceExpiry: "2030-03-01" });
  assert.ok(!r.success);
  assert.ok(fieldErrors(r.error).licenceExpiry);
});

test("a booking needs a conditions version and a destination", () => {
  for (const conditionsVersionId of [null, undefined, ""]) {
    const r = bookingSchema.safeParse({ ...valid, conditionsVersionId });
    assert.ok(!r.success && fieldErrors(r.error).conditionsVersionId, `conditionsVersionId=${conditionsVersionId}`);
  }
  const r = bookingSchema.safeParse({ ...valid, destination: "   " });
  assert.ok(!r.success && fieldErrors(r.error).destination);
});

test("blank dates are reported as errors, not thrown", () => {
  const r = bookingSchema.safeParse({ ...valid, licenceExpiry: "", startDate: "" });
  assert.ok(!r.success);
  const errs = fieldErrors(r.error);
  assert.ok(errs.licenceExpiry && errs.startDate);
});

test("removed fields are ignored, not required", () => {
  const r = bookingSchema.safeParse({ ...valid, purpose: "x", passengerCount: 99 });
  assert.ok(r.success);
  assert.ok(!("purpose" in r.data));
});

test("same-day hire must return after pickup", () => {
  const r = periodSchema.safeParse({ startDate: "2030-03-01", endDate: "2030-03-01", pickupTime: "17:00", returnTime: "09:00" });
  assert.ok(!r.success);
  assert.ok(fieldErrors(r.error).returnTime);
  assert.ok(!periodSchema.safeParse({ startDate: "2030-03-02", endDate: "2030-03-01", pickupTime: "09:00", returnTime: "17:00" }).success);
});

test("impossible dates are rejected, not passed to Postgres", () => {
  const r = bookingSchema.safeParse({ ...valid, licenceExpiry: "2033-02-31" });
  assert.ok(!r.success);
  assert.ok(fieldErrors(r.error).licenceExpiry);
  assert.ok(!periodSchema.safeParse({ startDate: "2030-06-31", endDate: "2030-07-01", pickupTime: "09:00", returnTime: "17:00" }).success);
});

test("hire length and lead time are capped", () => {
  const p = (endDate: string) => periodSchema.safeParse({ startDate: "2030-03-01", endDate, pickupTime: "09:00", returnTime: "17:00" });
  assert.ok(p(`2030-03-${MAX_HIRE_DAYS}`).success);
  const tooLong = p(`2030-03-${MAX_HIRE_DAYS + 1}`);
  assert.ok(!tooLong.success && fieldErrors(tooLong.error).endDate);
  const now = new Date("2026-10-09T00:00:00Z");
  assert.equal(startsTooFarAhead("2027-10-09", now), false);
  assert.equal(startsTooFarAhead("2027-10-11", now), true);
});

// ── References ──────────────────────────────────────────────

test("references use ACB- and an unambiguous alphabet", () => {
  for (const ch of "0O1IL") assert.ok(!REFERENCE_ALPHABET.includes(ch), `alphabet must not contain ${ch}`);
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const ref = generateReference();
    assert.match(ref, /^ACB-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/);
    seen.add(ref);
  }
  assert.ok(seen.size > 1990, "references should be effectively unique");
});

// ── Opening hours ───────────────────────────────────────────

test("opening hours collapse into ranges", () => {
  const hours = [0, 1, 2, 3, 4].map((d) => ({ dayOfWeek: d, isOpen: true, openingTime: "09:00", closingTime: "17:00" }));
  hours.push({ dayOfWeek: 5, isOpen: true, openingTime: "09:00", closingTime: "12:00" });
  hours.push({ dayOfWeek: 6, isOpen: false, openingTime: null as unknown as string, closingTime: null as unknown as string });
  assert.equal(summariseHours(hours), "Mon–Fri 9:00 am – 5:00 pm · Sat 9:00 am – 12:00 pm · Sun closed");
});

test("home page hours: plain rows, no dashes", () => {
  const hours = [0, 1, 2, 3, 4].map((d) => ({ dayOfWeek: d, isOpen: true, openingTime: "09:00", closingTime: "17:00" }));
  hours.push({ dayOfWeek: 6, isOpen: false, openingTime: null as unknown as string, closingTime: null as unknown as string });
  assert.deepEqual(hoursLines(hours), [
    { days: "Mon to Fri", text: "9:00 am to 5:00 pm" },
    { days: "Sun", text: "Closed" },
  ]);
});

// ── Resend (Svix) webhook signatures ────────────────────────

test("Svix signature verification matches the published test vector", async () => {
  const { verifySvixSignature } = await import("@/lib/webhook");
  const base = {
    secret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
    id: "msg_p5jXN8AQM9LWM0D4loKWxJek",
    timestamp: "1614265330",
    body: '{"test": 2432232314}',
    now: 1614265330 * 1000,
  };
  const good = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";
  assert.equal(verifySvixSignature({ ...base, signatureHeader: good }), true);
  assert.equal(verifySvixSignature({ ...base, signatureHeader: `v1,bm90IHRoZSBzaWc= ${good}` }), true, "any matching signature in the list");
  assert.equal(verifySvixSignature({ ...base, signatureHeader: good, body: '{"test": 1}' }), false, "tampered body");
  assert.equal(verifySvixSignature({ ...base, signatureHeader: good, now: (1614265330 + 3600) * 1000 }), false, "replayed an hour later");
});

test("emails reach real people only in production", async () => {
  const { routeEmail } = await import("@/lib/email");
  assert.deepEqual(routeEmail("hirer@x.com", "Hi", { VERCEL_ENV: "production", EMAIL_TEST_TO: "me@x.com" }), { to: "hirer@x.com", subject: "Hi" });
  assert.deepEqual(routeEmail("hirer@x.com", "Hi", { VERCEL_ENV: "preview", EMAIL_TEST_TO: " me@x.com " }), { to: "me@x.com", subject: "[TEST for hirer@x.com] Hi" });
  assert.deepEqual(routeEmail("hirer@x.com", "Hi", { EMAIL_TEST_TO: "me@x.com" }), { to: "me@x.com", subject: "[TEST for hirer@x.com] Hi" }, "local dev");
  assert.equal(routeEmail("hirer@x.com", "Hi", {}), null, "no test inbox → not sent");
  assert.equal(routeEmail("hirer@x.com", "Hi", { VERCEL_ENV: "development", EMAIL_TEST_TO: "" }), null);
});

test("hire windows: pick-up and drop-off any day in the bus window; the key comes from WAW", async () => {
  const { hireWindowError, pickupWindow, closedWeekdays, weekdayOf, keyCollection, keyCollectionText } = await import("@/lib/hours");
  const open = (d: number) => ({ dayOfWeek: d, isOpen: true, openingTime: "09:00", closingTime: "17:00" });
  const shut = (d: number) => ({ dayOfWeek: d, isOpen: false, openingTime: null, closingTime: null });
  const w = { hours: [0, 1, 2, 3, 4].map(open).concat([shut(5), shut(6)]), returnFrom: "06:00", returnTo: "23:00" };
  // 2031-05-12 is a Monday, 2031-05-17 a Saturday.
  assert.equal(weekdayOf("2031-05-12"), 0);
  assert.equal(weekdayOf("2031-05-17"), 5);
  assert.deepEqual(closedWeekdays(w), [], "no day is closed for pick-up now");
  assert.deepEqual(pickupWindow(w, "2031-05-17"), { from: "06:00", to: "23:00" });

  const ok = { startDate: "2031-05-13", pickupTime: "09:00", returnTime: "23:00" };
  assert.equal(hireWindowError(ok, w), null);
  assert.equal(hireWindowError({ ...ok, pickupTime: "06:00", returnTime: "06:00" }, w), null, "edges are allowed");
  assert.equal(hireWindowError({ ...ok, startDate: "2031-05-17" }, w), null, "Saturday: key on Friday");
  assert.equal(hireWindowError({ ...ok, pickupTime: "05:45" }, w)?.field, "pickupTime");
  assert.equal(hireWindowError({ ...ok, pickupTime: "23:15" }, w)?.field, "pickupTime");
  assert.equal(hireWindowError({ ...ok, returnTime: "05:45" }, w)?.field, "returnTime");
  assert.equal(hireWindowError({ ...ok, returnTime: "23:15" }, w)?.field, "returnTime");
  assert.equal(hireWindowError({ ...ok, pickupTime: "03:00" }, { ...w, hours: [] })?.field, "pickupTime", "bus window applies without opening hours too");
  assert.equal(hireWindowError({ ...ok, pickupTime: "07:00" }, { ...w, hours: [0, 1, 2, 3, 4, 5, 6].map(shut) })?.field, "pickupTime", "WAW never open: no key");

  // When the key is collected.
  assert.deepEqual(keyCollection(w, "2031-05-13", "10:00"), { date: "2031-05-13", from: "10:00", to: "10:00", early: false }, "WAW open: at pick-up");
  assert.deepEqual(keyCollection(w, "2031-05-13", "07:00"), { date: "2031-05-12", from: "09:00", to: "17:00", early: true }, "before opening: the day before");
  assert.deepEqual(keyCollection(w, "2031-05-13", "19:00"), { date: "2031-05-13", from: "09:00", to: "17:00", early: true }, "evening: earlier that day");
  assert.deepEqual(keyCollection(w, "2031-05-17", "10:00"), { date: "2031-05-16", from: "09:00", to: "17:00", early: true }, "Saturday: Friday");
  assert.deepEqual(keyCollection(w, "2031-05-12", "07:00")?.date, "2031-05-09", "Monday 7 am: Friday");
  assert.equal(keyCollectionText(keyCollection(w, "2031-05-12", "07:00")!), "Fri 9 May, 9:00 am to 5:00 pm");

  // Online bookings must still be able to get the key.
  const mon7 = { startDate: "2031-05-12", pickupTime: "07:00", returnTime: "18:00" };
  assert.equal(hireWindowError(mon7, w, "2031-05-09T16:29"), null, "Friday before the last key time: fine");
  assert.equal(hireWindowError(mon7, w, "2031-05-09T16:30")?.field, "pickupTime", "no key time left before the pick-up");
  assert.equal(hireWindowError(mon7, w, "2031-05-10T10:00")?.field, "pickupTime");
  assert.equal(hireWindowError({ ...mon7, pickupTime: "10:00" }, w, "2031-05-10T10:00"), null, "in WAW hours on the day: fine");
});

test("key pick-up: hirer chooses a time on WAW's last two openings; public holidays are closed", async () => {
  const { keyPickupOptions, checkKeyPickup, keyPickupText, keyCollection, wawWindow } = await import("@/lib/hours");
  const open = (d: number) => ({ dayOfWeek: d, isOpen: true, openingTime: "09:00", closingTime: "17:00" });
  const shut = (d: number) => ({ dayOfWeek: d, isOpen: false, openingTime: null, closingTime: null });
  const w = { hours: [0, 1, 2, 3, 4].map(open).concat([shut(5), shut(6)]), returnFrom: "06:00", returnTo: "23:00" };

  // Monday 12 May 2031, 7 am: Friday then Thursday, 9:00 to 4:30 every half hour.
  const mon = keyPickupOptions(w, "2031-05-12", "07:00");
  assert.deepEqual(mon.map((o) => o.date), ["2031-05-09", "2031-05-08"]);
  assert.equal(mon[0].times[0], "09:00");
  assert.equal(mon[0].times.at(-1), "16:30");
  assert.equal(mon[0].times.length, 16);
  // Weekend, any time: Friday first.
  assert.equal(keyPickupOptions(w, "2031-05-17", "14:00")[0].date, "2031-05-16");
  // Weekday evening: earlier that day (up to 4:30), then the day before.
  assert.deepEqual(keyPickupOptions(w, "2031-05-13", "19:00").map((o) => o.date), ["2031-05-13", "2031-05-12"]);
  // In WAW hours: no choice needed.
  assert.deepEqual(keyPickupOptions(w, "2031-05-13", "10:00"), []);
  // Times already past are dropped.
  assert.equal(keyPickupOptions(w, "2031-05-12", "07:00", "2031-05-09T15:10")[0].times[0], "15:30");

  // Public holidays: Sat 26 Dec 2026 pick-up skips Christmas Day, Thu 24 Dec is the key day.
  assert.equal(wawWindow(w, "2026-12-25"), null);
  assert.equal(keyCollection(w, "2026-12-26", "11:00")?.date, "2026-12-24");
  assert.equal(keyCollection(w, "2026-12-29", "07:00")?.date, "2026-12-24", "Boxing Day substitute Mon 28 Dec is closed too");

  const p = { startDate: "2031-05-12", pickupTime: "07:00" };
  assert.deepEqual(checkKeyPickup(w, p, "", { required: true }), { ok: false, message: "Choose when you'll collect the key from WAW" });
  assert.deepEqual(checkKeyPickup(w, p, "", { required: false }), { ok: true, value: null }, "staff may leave it");
  // Day chosen but no time yet: refused for staff too, so the choice isn't silently dropped.
  for (const required of [true, false]) {
    assert.deepEqual(checkKeyPickup(w, p, "2031-05-09T", { required }), { ok: false, message: "Choose a time to collect the key" });
  }
  assert.deepEqual(checkKeyPickup(w, p, "2031-05-09T14:00", { required: true }), { ok: true, value: "2031-05-09T14:00" });
  assert.equal(checkKeyPickup(w, p, "2031-05-09T17:00", { required: true }).ok, false, "after closing");
  assert.equal(checkKeyPickup(w, p, "2031-05-10T10:00", { required: true }).ok, false, "Saturday");
  assert.deepEqual(checkKeyPickup(w, { startDate: "2031-05-13", pickupTime: "10:00" }, "2031-05-09T14:00", { required: true }), { ok: true, value: null }, "not needed in hours");
  assert.equal(keyPickupText("2031-05-09T14:00"), "Fri 9 May at 2:00 pm");
});

// ── Confirmation email + PDF ────────────────────────────────

test("confirmation email says when to get the key if WAW is closed at the pick-up time", async () => {
  const { renderBookingConfirmation } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const plain = renderBookingConfirmation(sampleBooking, "https://example.com/manage/t");
  assert.ok(!plain.text.includes("Get the key"));
  const early = renderBookingConfirmation({ ...sampleBooking, keyText: "Fri 9 May, 9:00 am to 5:00 pm" }, "https://example.com/manage/t");
  assert.match(early.text, /Get the key/);
  assert.match(early.html, /Fri 9 May, 9:00 am to 5:00 pm/);
});

test("confirmation email is short: pickup essentials, manage link, contact form, no driver details", async () => {
  const { renderBookingConfirmation } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const d = { ...sampleBooking, destination: "Bright <b>& back</b>" };
  const { subject, html, text } = renderBookingConfirmation(d, "https://example.com/manage/t");
  assert.equal(subject, "Booking confirmed: ACB-7KQ3MX");
  for (const s of ["ACB-7KQ3MX", "Fri 18 Dec 2026, 9:30 am", "Sat 19 Dec 2026, 4:00 pm", "$176.00", "WAW Credit Union", "attached PDF", "/contact"]) {
    assert.ok(text.includes(s), `text has ${s}`);
    assert.ok(html.includes(s), `html has ${s}`);
  }
  assert.ok(html.includes("https://example.com/manage/t"));
  assert.ok(html.includes("Bright &lt;b&gt;&amp; back&lt;/b&gt;"), "user input escaped");
  for (const s of ["John Rossi", "licence ending", "27 Delany Ave", "Drivers must be 21"]) {
    assert.ok(!text.includes(s) && !html.includes(s), `${s} is only in the PDF`);
  }
  assert.ok(!/reply to this email/i.test(text));
  assert.ok(!/—/.test(html + text), "no em dashes");

  const noPdf = renderBookingConfirmation(d, "https://example.com/manage/t", { hasPdf: false }).text;
  assert.ok(!noPdf.includes("attached PDF"));
  const noHelp = renderBookingConfirmation({ ...d, replyTo: null }, "https://example.com/manage/t").text;
  assert.ok(!noHelp.includes("Questions"));
});

test("confirmation email: change, paper booking, no charge", async () => {
  const { renderBookingConfirmation } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const changed = renderBookingConfirmation({ ...sampleBooking, category: "c", amountDue: 0 }, "u", { isChange: true });
  assert.equal(changed.subject, "Booking changed: ACB-7KQ3MX");
  assert.match(changed.text, /^YOUR NEW DATES ARE BOOKED/);
  assert.match(changed.text, /Cost: No charge/);
  assert.match(changed.text, /No payment required/);
  assert.match(renderBookingConfirmation({ ...sampleBooking, source: "paper" }, "u").text, /moved your paper booking/);
});

test("hirer emails: navy buttons, no amber, no phone numbers", async () => {
  const { renderBookingConfirmation, renderTripLink, renderBookingCancelled } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const conf = renderBookingConfirmation(sampleBooking, "https://example.com/manage/t");
  const trip = renderTripLink(sampleBooking, "https://example.com/trip/t");
  const canc = renderBookingCancelled(sampleBooking, "staff");
  assert.match(canc.text, /Questions\? Send the Alpine Community Bus team a message: /);
  for (const e of [conf, trip, canc]) {
    assert.ok(!/C97B0A/i.test(e.html), "no amber");
    assert.ok(!/\b0\d[\d ]{7,}\b/.test(e.text), "no phone number");
    assert.ok(!/Phone:/.test(e.text));
  }
  assert.match(conf.html, /background:#002868;border-radius:12px;"><a [^>]*>Change or cancel my booking/);
});

/** pdf-lib draws text as hex strings inside Flate-compressed content streams. */
function pdfContent(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf);
  const out: string[] = [];
  let i = 0;
  while ((i = raw.indexOf("stream", i)) !== -1) {
    const start = i + (raw[i + 6] === 0x0d ? 8 : 7);
    const end = raw.indexOf("endstream", start);
    if (end === -1) break;
    try { out.push(inflateSync(raw.subarray(start, end)).toString("latin1")); } catch { /* not Flate */ }
    i = end + 9;
  }
  return out.join("\n");
}
const pdfHasText = (pdf: Uint8Array, s: string) =>
  pdfContent(pdf).includes(`<${Buffer.from(s, "latin1").toString("hex").toUpperCase()}`); // a line starting with s

test("booking PDF holds every form detail and the conditions, with masked licences", async () => {
  const { bookingPdf, bookingPdfFilename } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const pdf = await bookingPdf({ ...sampleBooking, source: "paper" });
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), "%PDF-");
  for (const s of [
    "Booking ACB-7KQ3MX", "Fri 18 Dec 2026, 9:30 am", "2 days", "Shepparton / Mansfield", "$176.00", "$88.00 a day x 2 days",
    "Myrtleford Probus Club", "margaret@example.com", "12 Standish St, Myrtleford VIC 3737",
    "Main driver", "Additional driver 1", "Additional driver 2", "John Rossi", "0438 555 010", "27 Delany Ave, Bright VIC 3741",
    "VIC licence ending 512", "Fri 9 Aug 2030", "Your paper booking, entered by our staff",
    "Conditions of use", "2. Return the bus with a full tank of fuel.",
  ]) {
    assert.ok(pdfHasText(pdf, s), `PDF has ${s}`);
  }
  assert.equal(bookingPdfFilename("ACB-7KQ3MX"), "Alpine-Community-Bus-booking-ACB-7KQ3MX.pdf");
});

test("booking PDF copes with long conditions and characters the PDF font can't draw", async () => {
  const { bookingPdf } = await import("@/lib/email");
  const { pdfSafe } = await import("@/lib/booking-pdf");
  const { sampleBooking } = await import("./email-fixture.ts");
  assert.equal(pdfSafe("Zoë – “Nguyễn” 🚌"), "Zoë – “Nguy?n” ?");
  const long = Array.from({ length: 120 }, (_, i) => `${i + 1}. A condition with quite a lot of words in it so that it wraps over more than one line.`).join("\n");
  const pdf = await bookingPdf({ ...sampleBooking, contactName: "Nguyễn 🚌", conditions: { ...sampleBooking.conditions!, content: long } });
  const { PDFDocument } = await import("pdf-lib");
  const pages = (await PDFDocument.load(pdf)).getPageCount();
  assert.ok(pages >= 3, `long conditions run over pages (${pages})`);
  assert.ok(pdfHasText(pdf, "120. A condition with"), "last condition drawn");
});

test("staff notices carry the booking PDF; a cancellation's PDF is marked cancelled", async () => {
  const { renderStaffNotice, staffNoticeAttachments } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const url = "https://alpinecommunitybus.com.au/admin?section=bookings&bookingId=x";

  const [newPdf] = await staffNoticeAttachments(sampleBooking, { type: "new" });
  assert.equal(newPdf.filename, "Alpine-Community-Bus-booking-ACB-7KQ3MX.pdf");
  assert.ok(pdfHasText(newPdf.content, "Booking ACB-7KQ3MX") && !pdfHasText(newPdf.content, "Booking ACB-7KQ3MX: CANCELLED"));
  assert.ok(pdfHasText(newPdf.content, "Conditions of use"));

  const [changedPdf] = await staffNoticeAttachments(sampleBooking, { type: "changed", by: "customer" });
  assert.ok(!pdfHasText(changedPdf.content, "Booking ACB-7KQ3MX: CANCELLED"));

  const [cancelledPdf] = await staffNoticeAttachments(sampleBooking, { type: "cancelled", by: "customer" });
  assert.ok(pdfHasText(cancelledPdf.content, "Booking ACB-7KQ3MX: CANCELLED"));
  assert.ok(pdfHasText(cancelledPdf.content, "This booking has been cancelled."));
  assert.ok(!pdfHasText(cancelledPdf.content, "Amount due at pickup") && pdfHasText(newPdf.content, "Amount due at pickup"));

  const withPdf = renderStaffNotice(sampleBooking, { type: "new" }, url, { hasPdf: true });
  assert.match(withPdf.text, /in the attached PDF\.$/);
  assert.match(withPdf.html, /in the attached PDF/);
  assert.ok(!renderStaffNotice(sampleBooking, { type: "new" }, url).text.includes("attached PDF"), "no PDF line when it failed");
});

test("help address: Settings first, then HELP_EMAIL", async () => {
  const { helpAddress } = await import("@/lib/email");
  assert.equal(helpAddress(" help@x.au ", { HELP_EMAIL: "env@x.au" }), "help@x.au");
  assert.equal(helpAddress(null, { HELP_EMAIL: " env@x.au " }), "env@x.au");
  assert.equal(helpAddress("", {}), "alpinecommunitybus@gmail.com");
});

test("staff notices: short, say what happened and how it was booked, link to admin", async () => {
  const { renderStaffNotice } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const url = "https://alpinecommunitybus.com.au/admin?section=bookings&bookingId=x";

  const n = renderStaffNotice(sampleBooking, { type: "new" }, url);
  assert.equal(n.subject, "New booking ACB-7KQ3MX: Fri 18 Dec 2026, 9:30 am");
  for (const s of ["Myrtleford Probus Club (Margaret Smith)", "0412 345 678", "Fri 18 Dec 2026, 9:30 am to Sat 19 Dec 2026, 4:00 pm", "$176.00", "Online (public)", url]) {
    assert.ok(n.text.includes(s), `notice has ${s}`);
  }
  assert.ok(!n.text.includes("12 Standish") && !n.text.includes("licence"), "no addresses or licences");

  const paper = renderStaffNotice({ ...sampleBooking, source: "paper" }, { type: "new" }, url);
  assert.match(paper.text, /Booked via: Paper booking/);
  const changed = renderStaffNotice({ ...sampleBooking, replacesReference: "ACB-OLD123" }, { type: "changed", by: "customer" }, url);
  assert.match(changed.subject, /^Dates changed ACB-7KQ3MX/);
  assert.match(changed.text, /replaces ACB-OLD123/);
  assert.match(renderStaffNotice(sampleBooking, { type: "cancelled", by: "customer" }, url).subject, /^Cancelled by hirer/);
  assert.match(renderStaffNotice(sampleBooking, { type: "cancelled", by: "staff" }, url).subject, /^Cancelled by staff/);
  const bounced = renderStaffNotice(sampleBooking, { type: "bounced", to: "m@x.com", error: "Mailbox full" }, url);
  assert.equal(bounced.subject, "Confirmation not delivered ACB-7KQ3MX");
  assert.match(bounced.text, /to m@x\.com bounced \(Mailbox full\)\. Please phone the hirer/);
  assert.ok(!/—/.test(n.html + changed.html + bounced.html));
});

test("month calendar grid starts on Monday and covers the whole month", () => {
  const weeks = monthWeeks("2026-12"); // 1 Dec 2026 is a Tuesday
  assert.deepEqual(weeks[0].slice(0, 2), [null, "2026-12-01"]);
  assert.ok(weeks.every((w) => w.length === 7));
  assert.equal(weeks.flat().filter(Boolean).length, 31);
  assert.deepEqual(monthBounds("2028-02"), { first: "2028-02-01", last: "2028-02-29" });
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.ok(isMonth("2026-12") && !isMonth("2026-13") && !isMonth(undefined));
});

test("month calendar marks every day a booking has the bus out", () => {
  const b = (id: string, start_day: string, end_day: string, status = "confirmed") =>
    ({ id, reference: id, status, booker_name: "x", pickup_at: null, return_at: null, start_day, end_day });
  const map = bookingsByDay([
    b("span", "2026-11-29", "2026-12-02"),
    b("same", "2026-12-02", "2026-12-02"),
    b("late", "2026-12-05", "2026-12-06", "picked_up"),
  ], "2026-12-01", "2026-12-31", "2026-12-08");
  assert.deepEqual(map.get("2026-12-01")?.map((x) => x.id), ["span"]);
  assert.deepEqual(map.get("2026-12-02")?.map((x) => x.id), ["span", "same"]);
  assert.equal(map.get("2026-12-03"), undefined);
  assert.deepEqual(map.get("2026-12-08")?.map((x) => x.id), ["late"], "overdue stays out until today");
  assert.equal(map.get("2026-12-09"), undefined);
});

test("trip link email: one link, the reference for the QR, help by contact form, no phone number", async () => {
  const { renderTripLink } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const url = "https://example.test/trip/abc";
  const e = renderTripLink({ ...sampleBooking, replyTo: "help@example.test" }, url);
  assert.match(e.subject, new RegExp(sampleBooking.reference));
  assert.ok(e.html.includes(url) && e.text.includes(url));
  assert.ok(e.text.includes(sampleBooking.reference), "reference given for the QR sticker");
  assert.ok(e.text.includes("Problem with the pick-up? Send the Alpine Community Bus team a message: "));
  assert.ok(!/phone number|call us|\b0[2-9]\d{2} ?\d{3} ?\d{3}\b/i.test(e.text), "email only, no phone number");
  assert.ok(!/check.?(in|out)/i.test(e.text + e.subject), "says pick up and drop off, not check in / check out");
  assert.ok(e.text.includes("6 photos") && e.text.includes("inside the bus"));
  assert.ok(e.text.includes("Can't open this email at the bus?"));
});

test("drop-off link email: link, reference and drop-off time", async () => {
  const { renderDropOffLink } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const url = "https://example.test/trip/def";
  const e = renderDropOffLink({ ...sampleBooking, replyTo: "help@example.test" }, url);
  assert.match(e.subject, /^Drop-off link/);
  assert.ok(e.html.includes(url) && e.text.includes(url));
  assert.ok(e.text.includes(sampleBooking.reference) && e.text.includes(sampleBooking.returnText));
  assert.ok(!/check.?(in|out)/i.test(e.text));
});

test("pick-up and drop-off notices: short, no PDF, readings when known", async () => {
  const { renderStaffNotice, staffNoticeAttachments } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const up = renderStaffNotice(sampleBooking, { type: "picked_up", by: "Sam" }, "https://x/admin");
  assert.match(up.subject, /^Keys handed over /);
  assert.ok(up.text.includes("WAW (Sam) gave the hirer the key"));
  const hirer = renderStaffNotice(sampleBooking, { type: "hirer_picked_up", odometer: 12000, damageReported: false }, "https://x/admin");
  assert.match(hirer.subject, /^Picked up /);
  assert.ok(hirer.text.includes("12,000 km"));
  assert.match(renderStaffNotice(sampleBooking, { type: "picked_up", by: null, auto: true }, "https://x/admin").subject, /^Picked up \(automatic\)/);
  const down = renderStaffNotice(sampleBooking, { type: "dropped_off", how: "hirer", by: null, odometerIn: 12345, kmUsed: 180, fuelFull: false, busCleaned: true }, "https://x/admin");
  assert.match(down.subject, /^Dropped off /);
  assert.ok(down.text.includes("12,345 km") && down.text.includes("180 km driven") && down.text.includes("fuel NOT full"));
  assert.ok(down.text.includes("tick the keys back"));
  assert.deepEqual(await staffNoticeAttachments(sampleBooking, { type: "picked_up", by: null }), []);
});

test("damage notice names when it was reported and that photos are attached", async () => {
  const { renderStaffNotice } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const n = renderStaffNotice(sampleBooking, { type: "damage", at: "check_in", notes: "Dent <rear>", odometer: 1234, photoCount: 5 }, "https://x/admin");
  assert.match(n.subject, /Damage reported .* at pick-up/);
  assert.ok(n.text.includes("Dent <rear>") && n.html.includes("Dent &lt;rear&gt;"), "escaped in HTML");
  assert.ok(n.text.includes("5 photos are attached"));
  assert.ok(n.text.includes("previous hire"));
});

test("trip photos: only real JPEG/PNG/WebP bytes are accepted", async () => {
  const { sniffImageType } = await import("@/lib/trip-photo");
  assert.equal(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(sniffImageType(Buffer.from("RIFF0000WEBPVP8 ")), "image/webp");
  assert.equal(sniffImageType(Buffer.from("<svg onload=alert(1)>")), null);
});

test("QR messages point to the contact form and say a finished trip is dropped off", async () => {
  const { qrMessage } = await import("@/lib/trip-messages");
  const m = qrMessage("checked_out");
  assert.match(m, /^The bus has already been dropped off/);
  assert.match(m, /Any queries, please send the Alpine Community Bus team a message: \S+\/contact$/);
  assert.match(qrMessage("replaced"), /reference in your latest email/);
});

test("contact form: validation, and the team email escapes the message and names the sender", async () => {
  const { contactSchema } = await import("@/lib/validation/contact");
  const bad = contactSchema.safeParse({ name: " ", email: "nope", message: "" });
  assert.equal(bad.success, false);
  const fields = new Set(bad.error!.issues.map((i) => i.path[0]));
  assert.deepEqual([...fields].sort(), ["email", "message", "name"]);

  const ok = contactSchema.parse({ name: "Margaret Brown", email: " Marg@Example.com ", reference: "acb-abc123", message: "Hi <b>there</b>\nSecond line" });
  assert.equal(ok.email, "marg@example.com");
  assert.equal(ok.reference, "ACB-ABC123");
  assert.equal(ok.phone, "");

  const { renderContactMessage } = await import("@/lib/email");
  const m = renderContactMessage(ok);
  assert.equal(m.subject, "Website message from Margaret Brown (ACB-ABC123)");
  assert.ok(m.html.includes("Hi &lt;b&gt;there&lt;/b&gt;"), "message is escaped");
  assert.ok(!m.html.includes("<b>there</b>"));
  assert.ok(m.text.includes("Email: marg@example.com"));
  assert.ok(!m.text.includes("Phone:"), "blank phone left out");
});

test("hirer emails point to the contact form, not the help address", async () => {
  const { sampleBooking } = await import("./email-fixture.ts");
  const { renderBookingConfirmation, renderBookingCancelled } = await import("@/lib/email");
  const conf = renderBookingConfirmation(sampleBooking, "https://example.test/manage/x");
  assert.match(conf.text, /Send the Alpine Community Bus team a message: \S+\/contact/);
  assert.ok(conf.html.includes("/contact\""));
  assert.ok(!conf.html.includes(`mailto:${sampleBooking.replyTo}`));
  assert.match(renderBookingCancelled(sampleBooking, "staff").text, /\/contact/);
});

test("key day: handed over, else the chosen time, else WAW's last opening before the pick-up", () => {
  const w = {
    hours: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, isOpen: d < 5, openingTime: "09:00", closingTime: "17:00" })),
    returnFrom: "06:00", returnTo: "23:00",
  } as Parameters<typeof keyDay>[0];
  const base = { collectedDay: null, keyPickup: null, startDay: "2027-06-21", pickupTime: "10:00" }; // a Monday
  assert.equal(keyDay(w, base), "2027-06-21", "WAW open at the pick-up");
  assert.equal(keyDay(w, { ...base, pickupTime: "07:00" }), "2027-06-18", "Friday before");
  assert.equal(keyDay(w, { ...base, pickupTime: "07:00", keyPickup: "2027-06-17T14:00" }), "2027-06-17");
  assert.equal(keyDay(w, { ...base, collectedDay: "2027-06-16", keyPickup: "2027-06-17T14:00" }), "2027-06-16");
});

test("a key's holder state follows the booking", () => {
  const now = new Date("2027-01-02T00:00:00Z");
  const past = new Date("2027-01-01T00:00:00Z"), future = new Date("2027-01-03T00:00:00Z");
  assert.equal(holderState("picked_up", future, now), "on_hire");
  assert.equal(holderState("picked_up", past, now), "overdue");
  assert.equal(holderState("returned", future, now), "dropped_off");
  assert.equal(holderState("cancelled", past, now), "cancelled");
});

test("WAW can hold the bus with dates, a name and a mobile; other bookings can't", () => {
  const bare = {
    startDate: valid.startDate, endDate: valid.endDate, pickupTime: valid.pickupTime, returnTime: valid.returnTime,
    contactName: "Phone Caller", contactMobile: "0412 345 678", contactEmail: "", conditionsAccepted: false, conditionsVersionId: "v1",
  };
  const r = parseStaffBooking("waw", bare);
  assert.ok(r.success && r.pending);
  assert.equal(parseStaffBooking("admin", bare).success, false);
  assert.equal(bookingSchema.safeParse(bare).success, false);
  assert.equal(parseStaffBooking("waw", { ...bare, contactName: "" }).success, false);
  assert.equal(parseStaffBooking("waw", { ...bare, contactMobile: "" }).success, false);
  assert.equal(parseStaffBooking("waw", { ...bare, driverMobile: "12" }).success, false, "what is given is still checked");
  // Everything filled in is an ordinary booking.
  const full = parseStaffBooking("waw", valid);
  assert.ok(full.success && !full.pending);
});

test("a held booking's emails say what's still needed, never $0 or agreed conditions", async () => {
  const { renderBookingConfirmation, renderStaffNotice } = await import("@/lib/email");
  const { sampleBooking } = await import("./email-fixture.ts");
  const d = { ...sampleBooking, source: "waw" as const, detailsPending: true, amountUnknown: true, amountDue: 0, ratePerDay: 0, drivers: [], conditions: null, destination: "To be confirmed", zoneName: "To be confirmed" };
  const hirer = renderBookingConfirmation(d, "https://x/manage/t");
  assert.match(hirer.text, /few details before you can have the key/);
  for (const t of [hirer.text, renderStaffNotice(d, { type: "new" }, "https://x").text]) assert.doesNotMatch(t, /\$0|agreed/);
});
