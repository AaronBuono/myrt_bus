import { test } from "node:test";
import assert from "node:assert/strict";
import { datesHaveKey, keyFreeAgain, keyIsFree, keyShortage, keyShortages, keySpan, type HirePeriod, type KeySupply } from "@/lib/key-supply";
import type { HireWindows } from "@/lib/hours";

const W: HireWindows = {
  hours: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, isOpen: d < 5, openingTime: d < 5 ? "09:00" : null, closingTime: d < 5 ? "17:00" : null })),
  returnFrom: "06:00", returnTo: "23:00",
};
const hire = (startDate: string, pickupTime: string, endDate: string, returnTime: string): HirePeriod => ({ startDate, pickupTime, endDate, returnTime });
const supply = (keys: number, hires: HirePeriod[]): KeySupply => ({ keys, windows: W, spans: hires.map((h) => keySpan(W, h)) });
const NOW = "2027-01-04T10:00"; // a Monday

// Fri 15 to Mon 18 Jan 2027: no public holidays.
const FRI = hire("2027-01-15", "09:00", "2027-01-15", "21:00");
const SAT = hire("2027-01-16", "09:00", "2027-01-16", "16:00");
const SUN = hire("2027-01-17", "09:00", "2027-01-17", "16:00");
const MON = hire("2027-01-18", "08:00", "2027-01-18", "16:00");

test("a key is free again half an hour after a drop-off in hours, else when WAW next opens", () => {
  assert.equal(keyFreeAgain(W, "2027-01-15T12:00"), "2027-01-15T12:30");
  assert.equal(keyFreeAgain(W, "2027-01-14T07:00"), "2027-01-14T09:00");
  assert.equal(keyFreeAgain(W, "2027-01-15T16:30"), "2027-01-15T17:00");
  assert.equal(keyFreeAgain(W, "2027-01-15T17:00"), "2027-01-18T09:00", "closing time is too late on a Friday");
  assert.equal(keyFreeAgain(W, "2026-12-24T21:00"), "2026-12-29T09:00", "Christmas, the weekend and the Monday holiday");
  assert.equal(keyFreeAgain(W, "2027-03-25T21:00"), "2027-03-30T09:00", "Easter: Good Friday to Easter Monday");
  assert.equal(keyFreeAgain({ ...W, hours: [] }, "2027-01-15T21:00"), "2027-01-15T21:00", "no key holder: not tied to hours");
});

test("AJ's weekend: Friday night, Saturday and Sunday need 3 keys, and Monday before 9 a 4th", () => {
  assert.equal(keyShortage(supply(2, [FRI]), SAT, { now: NOW }), null);
  assert.match(keyShortage(supply(2, [FRI, SAT]), SUN, { now: NOW })!, /All the bus keys will be out/);
  assert.equal(keyShortage(supply(3, [FRI, SAT]), SUN, { now: NOW }), null);
  assert.ok(keyShortage(supply(3, [FRI, SAT, SUN]), MON, { now: NOW }));
  assert.equal(keyShortage(supply(4, [FRI, SAT, SUN]), MON, { now: NOW }), null);
});

test("whoever books last is refused, whichever day they want", () => {
  assert.match(keyShortage(supply(2, [SAT, SUN]), FRI, { now: NOW })!, /./);
  // Monday from 9:30 reuses a weekend key; before opening it can't, and the message says what would work.
  assert.match(keyShortage(supply(3, [FRI, SAT, SUN]), MON, { now: NOW })!, /Picking up at 9:00 am on Monday 18 January would work/);
  assert.equal(keyShortage(supply(3, [FRI, SAT, SUN]), { ...MON, pickupTime: "09:00" }, { now: NOW }), null);
});

test("dropping off while WAW is open frees the key for the weekend", () => {
  const early = { ...FRI, returnTime: "15:00" };
  // The Sunday hirer can collect after the Friday one drops off, but not that morning.
  const s = supply(2, [early, SAT]);
  assert.equal(keyShortage(s, SUN, { now: NOW }), null);
  assert.equal(keyIsFree(s, keySpan(W, SUN, "2027-01-15T10:00")), false);
  assert.equal(keyIsFree(s, keySpan(W, SUN, "2027-01-15T15:30")), true);
  assert.ok(keyShortage(s, SUN, { keyPickup: "2027-01-15T10:00", now: NOW }));
});

test("an earlier drop-off is suggested when it would help", () => {
  const wed = hire("2027-01-13", "09:00", "2027-01-13", "20:00");
  const s: KeySupply = { keys: 1, windows: W, spans: [{ from: "2027-01-13T16:00", to: "2027-01-15T09:00" }] };
  assert.match(keyShortage(s, wed, { now: NOW })!, /Dropping off by 3:30 pm on Wednesday 13 January would work/);
});

test("hires that need one key each in turn never clash", () => {
  const week = ["11", "12", "13", "14"].map((d) => hire(`2027-01-${d}`, "09:00", `2027-01-${d}`, "16:00"));
  assert.equal(keyShortage(supply(1, week.slice(0, 3)), week[3], { now: NOW }), null);
  assert.deepEqual(keyShortages(week.map((h) => keySpan(W, h)), 1), []);
});

test("an existing clash elsewhere doesn't block unrelated dates", () => {
  assert.equal(keyShortage(supply(1, [FRI, SAT, SUN]), hire("2027-01-20", "09:00", "2027-01-20", "16:00"), { now: NOW }), null);
});

test("dates with no possible time are refused before the form is filled in", () => {
  const s = supply(2, [FRI, SAT]);
  assert.equal(datesHaveKey(s, "2027-01-17", "2027-01-17", NOW), false);
  assert.equal(datesHaveKey(s, "2027-01-18", "2027-01-18", NOW), true);
  assert.equal(datesHaveKey(supply(3, [FRI, SAT]), "2027-01-17", "2027-01-17", NOW), true);
});

test("Christmas 2026 as booked: one more hire before WAW reopens on 29 December has no key", () => {
  const s = supply(2, [hire("2026-12-24", "10:30", "2026-12-24", "21:00"), hire("2026-12-25", "09:00", "2026-12-26", "17:00")]);
  const now = "2026-12-23T16:00";
  for (const day of ["2026-12-27", "2026-12-28"]) assert.equal(datesHaveKey(s, day, day, now), false, day);
  assert.equal(datesHaveKey(s, "2026-12-29", "2026-12-29", now), true);
  assert.equal(keyShortage(s, hire("2026-12-29", "09:00", "2026-12-29", "16:00"), { now }), null);
});

test("staff wording, and no keys recorded means no check", () => {
  assert.match(keyShortage(supply(2, [FRI, SAT]), SUN)!, /all 2 keys are needed by other bookings/);
  assert.equal(keyShortage(supply(0, [FRI, SAT]), SUN), null);
  const x = keyShortages([FRI, SAT, SUN].map((h) => keySpan(W, h)), 2);
  assert.deepEqual(x.map((s) => [s.at, s.needing.length]), [["2027-01-15T09:00", 3]]);
});
