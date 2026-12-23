// Is there a bus key for this hire? (AJ, 23 Dec 2026)
//
// A hire needs a key from when the hirer collects it at WAW until WAW can hand it to someone else.
// A key posted through the slot while WAW is closed is stuck there until the next opening, so over a
// weekend or a run of public holidays every hire needs its own key. A booking that would need more
// keys at once than are in use (Assets tab) has no key: online bookings are refused, staff are warned.
// Safe to import from client and server code. Times are Melbourne "YYYY-MM-DDTHH:MM" strings, which
// sort and compare as text.

import { addDaysIso, keyCollection, keyPickupOptions, pickupWindow, wawWindow, keyDayLabel, type HireWindows } from "@/lib/hours";
import { fmtWallTime } from "@/lib/time";

/** A key is out from `from` up to, but not including, `to`. */
export type KeySpan = { from: string; to: string };

/** What the booking forms need. `spans` carries no names or references: it's sent to the public pages. */
export type KeySupply = {
  /** Keys in use. 0 = none recorded, so nothing is checked. */
  keys: number;
  spans: KeySpan[];
  /** WAW's real hours (the paper form is given wide-open ones). */
  windows: HireWindows;
};

export type HirePeriod = { startDate: string; endDate: string; pickupTime: string; returnTime: string };

/** Time for a key to get from the bus, through the slot and back over WAW's counter. */
const KEY_TURNAROUND_MINUTES = 30;
/** Longest closure looked across. WAW never shuts this long, but a loop needs an end. */
const MAX_CLOSED_DAYS = 60;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** When a key dropped off at `at` can go out again. */
export function keyFreeAgain(w: HireWindows, at: string): string {
  if (!w.hours.length) return at;
  const [date, time] = at.split("T");
  const today = wawWindow(w, date);
  if (today) {
    if (time < today.from) return `${date}T${today.from}`;
    const ready = toMin(time) + KEY_TURNAROUND_MINUTES;
    if (ready <= toMin(today.to)) return `${date}T${fromMin(ready)}`;
  }
  for (let i = 1; i <= MAX_CLOSED_DAYS; i++) {
    const day = addDaysIso(date, i);
    const win = wawWindow(w, day);
    if (win) return `${day}T${win.from}`;
  }
  return `${addDaysIso(date, MAX_CLOSED_DAYS)}T00:00`;
}

/** The time a hire needs a key for. With no key pick-up chosen, it could go out any time that opening day. */
export function keySpan(w: HireWindows, p: HirePeriod, keyPickup?: string | null): KeySpan {
  const key = keyCollection(w, p.startDate, p.pickupTime);
  const from = keyPickup || (key?.early ? `${key.date}T${key.from}` : `${p.startDate}T${p.pickupTime}`);
  return { from, to: keyFreeAgain(w, `${p.endDate}T${p.returnTime}`) };
}

/** True when a key is free for the whole of `span`. */
export function keyIsFree(s: KeySupply, span: KeySpan): boolean {
  if (s.keys === 0) return true;
  const others = s.spans.filter((o) => o.from < span.to && o.to > span.from);
  // The number out only goes up when one goes out, so those are the only moments to look at.
  return [span.from, ...others.map((o) => o.from).filter((t) => t > span.from)]
    .every((t) => others.filter((o) => o.from <= t && o.to > t).length < s.keys);
}

/** Whether a hire can have a key. `now` = the hirer still has to collect it; with none chosen yet, any time on offer will do. */
function hireHasKey(s: KeySupply, p: HirePeriod, keyPickup?: string | null, now?: string): boolean {
  if (keyPickup || !now || !keyCollection(s.windows, p.startDate, p.pickupTime)?.early) return keyIsFree(s, keySpan(s.windows, p, keyPickup));
  return keyPickupOptions(s.windows, p.startDate, p.pickupTime, now)
    .some((o) => o.times.some((t) => keyIsFree(s, keySpan(s.windows, p, `${o.date}T${t}`))));
}

function halfHours(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = toMin(from); m <= toMin(to); m += 30) out.push(fromMin(m));
  return out;
}

const lasts = (p: HirePeriod) => `${p.startDate}T${p.pickupTime}` < `${p.endDate}T${p.returnTime}`;

/** Whether any pick-up and drop-off time on these days leaves a key free. For checking dates before times are chosen. */
export function datesHaveKey(s: KeySupply, startDate: string, endDate: string, now: string): boolean {
  const w = s.windows;
  const pick = pickupWindow(w, startDate);
  if (s.keys === 0 || !pick) return true;
  const returns = halfHours(w.returnFrom, w.returnTo);
  return halfHours(pick.from, pick.to).some((pickupTime) =>
    returns.some((returnTime) => {
      const p = { startDate, endDate, pickupTime, returnTime };
      return lasts(p) && `${startDate}T${pickupTime}` > now && hireHasKey(s, p, null, now);
    }));
}

export const NO_KEY_DATES =
  "All the bus keys will be out over those days. A key dropped off while WAW is closed can't go to the next person until WAW opens again. Please choose other dates.";

/**
 * Why a hire can't have a key, or null when it can. Pass `now` (Melbourne) for a hirer booking for
 * themselves: the message is written to them and says what would work.
 */
export function keyShortage(s: KeySupply, p: HirePeriod, opts: { keyPickup?: string | null; now?: string } = {}): string | null {
  if (s.keys === 0 || !p.startDate || !p.endDate || !p.pickupTime || !p.returnTime || !lasts(p)) return null;
  const { keyPickup, now } = opts;
  if (hireHasKey(s, p, keyPickup, now)) return null;

  const w = s.windows;
  // The closest change to what they asked for, on the same days.
  const earlier = halfHours(w.returnFrom, w.returnTo).reverse().find((returnTime) =>
    returnTime < p.returnTime && lasts({ ...p, returnTime }) && hireHasKey(s, { ...p, returnTime }, keyPickup, now));
  const pick = pickupWindow(w, p.startDate);
  const later = earlier || !pick ? undefined : halfHours(pick.from, pick.to).find((pickupTime) =>
    pickupTime > p.pickupTime && lasts({ ...p, pickupTime }) && hireHasKey(s, { ...p, pickupTime }, null, now));
  const fix = earlier
    ? `Dropping off by ${fmtWallTime(earlier)} on ${keyDayLabel(p.endDate)} would work.`
    : later ? `Picking up at ${fmtWallTime(later)} on ${keyDayLabel(p.startDate)} would work.` : null;

  if (!now) {
    return `No key would be free for this booking: ${s.keys === 1 ? "the only key is" : `all ${s.keys} keys are`} needed by other bookings at the same time. ${fix ?? "Other dates may work."}`;
  }
  return `All the bus keys will be out at that time. A key dropped off while WAW is closed can't go to the next person until WAW opens again. ${fix ?? "Please choose other dates."}`;
}

/** Moments when more keys are needed than there are, with everything needing one then. */
export function keyShortages<T extends KeySpan>(items: T[], keys: number): Array<{ at: string; needing: T[] }> {
  if (keys === 0) return [];
  return [...new Set(items.map((i) => i.from))].sort()
    .map((at) => ({ at, needing: items.filter((i) => i.from <= at && i.to > at) }))
    .filter((x) => x.needing.length > keys);
}
