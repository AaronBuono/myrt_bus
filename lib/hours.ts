// Opening-hours helpers. day_of_week: 0 = Monday … 6 = Sunday (see db/schema.sql).
// Safe to import from client and server code.

import { fmtWallTime } from "@/lib/time";
import { isPublicHoliday } from "@/lib/holidays";

export const DAY_NAMES_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface HoursRow {
  dayOfWeek: number;
  isOpen: boolean;
  openingTime: string | null;
  closingTime: string | null;
}

/** "Mon–Fri 9:00 am – 5:00 pm · Sat 9:00 am – 12:00 pm · Sun closed" */
export function summariseHours(hours: HoursRow[]): string {
  const sorted = [...hours].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const label = (h: HoursRow) =>
    h.isOpen && h.openingTime && h.closingTime ? `${fmtWallTime(h.openingTime)} – ${fmtWallTime(h.closingTime)}` : "closed";

  const groups: Array<{ from: number; to: number; text: string }> = [];
  for (const h of sorted) {
    const text = label(h);
    const last = groups[groups.length - 1];
    if (last && last.text === text && last.to === h.dayOfWeek - 1) last.to = h.dayOfWeek;
    else groups.push({ from: h.dayOfWeek, to: h.dayOfWeek, text });
  }
  return groups
    .map((g) => {
      const days = g.from === g.to ? DAY_NAMES_SHORT[g.from] : `${DAY_NAMES_SHORT[g.from]}–${DAY_NAMES_SHORT[g.to]}`;
      return `${days} ${g.text}`;
    })
    .join(" · ");
}

/** Opening hours as plain rows for the public site: [{ days: "Mon to Fri", text: "9:00 am to 5:00 pm" }]. No dashes. */
export function hoursLines(hours: HoursRow[]): Array<{ days: string; text: string }> {
  const sorted = [...hours].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const groups: Array<{ from: number; to: number; text: string }> = [];
  for (const h of sorted) {
    const text = h.isOpen && h.openingTime && h.closingTime
      ? `${fmtWallTime(h.openingTime)} to ${fmtWallTime(h.closingTime)}`
      : "Closed";
    const last = groups[groups.length - 1];
    if (last && last.text === text && last.to === h.dayOfWeek - 1) last.to = h.dayOfWeek;
    else groups.push({ from: h.dayOfWeek, to: h.dayOfWeek, text });
  }
  return groups.map((g) => ({
    days: g.from === g.to ? DAY_NAMES_SHORT[g.from] : `${DAY_NAMES_SHORT[g.from]} to ${DAY_NAMES_SHORT[g.to]}`,
    text: g.text,
  }));
}

// ── Hire time windows ───────────────────────────────────────
// The bus can be picked up and dropped off any day, at any time in the bus window
// (Settings: earliest/latest drop-off, the key goes through the key slot). Hirers get the key
// from WAW during opening hours: at the pick-up time when WAW is open then, otherwise on the
// last WAW opening before it (AJ, 21 Dec: early-morning hires get the key the day before).

export interface HireWindows {
  hours: HoursRow[];   // empty = no key holder set up: the key isn't tied to opening hours
  returnFrom: string;  // "HH:MM": the bus window, for pick-up and drop-off
  returnTo: string;
}

/** How far back we look for a WAW opening before the pick-up. Longer than any normal closure. */
export const KEY_LOOKBACK_DAYS = 7;

/** 0 = Monday … 6 = Sunday for a plain "YYYY-MM-DD" date. */
export function weekdayOf(iso: string): number {
  return (new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** "YYYY-MM-DD" plus n days. */
export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** WAW's opening hours on a date, or null when closed that day (weekly hours, or a public holiday). */
export function wawWindow(w: HireWindows, iso: string): { from: string; to: string } | null {
  if (isPublicHoliday(iso)) return null;
  const h = w.hours.find((x) => x.dayOfWeek === weekdayOf(iso));
  if (!h || !h.isOpen || !h.openingTime || !h.closingTime) return null;
  return { from: h.openingTime.slice(0, 5), to: h.closingTime.slice(0, 5) };
}

/** Kept for callers that grey out days: pick-up is now possible every day. */
export function closedWeekdays(_w: HireWindows): number[] {
  return [];
}

/** Pick-up times allowed on a date: the bus window, every day. */
export function pickupWindow(w: HireWindows, _iso: string): { from: string; to: string } | null {
  return { from: w.returnFrom, to: w.returnTo };
}

/**
 * When the hirer gets the key. `early` = an earlier WAW opening than the pick-up time itself
 * (the pick-up is before opening, after closing, or on a closed day). null = no WAW opening in
 * the week before, so the key can't be collected. No opening hours set up = at pick-up.
 */
export type KeyCollection = { date: string; from: string; to: string; early: boolean };

export function keyCollection(w: HireWindows, startDate: string, pickupTime: string): KeyCollection | null {
  if (!w.hours.length) return { date: startDate, from: pickupTime, to: pickupTime, early: false };
  const today = wawWindow(w, startDate);
  if (today && pickupTime >= today.from && pickupTime <= today.to) {
    return { date: startDate, from: pickupTime, to: pickupTime, early: false };
  }
  // Open earlier the same day (an evening pick-up): collect any time that day before closing.
  if (today && pickupTime > today.to) return { date: startDate, ...today, early: true };
  for (let i = 1; i <= KEY_LOOKBACK_DAYS; i++) {
    const day = addDaysIso(startDate, -i);
    const win = wawWindow(w, day);
    if (win) return { date: day, ...win, early: true };
  }
  return null;
}

/** The first rule a hire period breaks, as a field error, or null when it fits.
 *  `now` = Melbourne wall clock "YYYY-MM-DDTHH:MM": refuses a pick-up whose key can no longer be collected. */
export function hireWindowError(
  p: { startDate: string; pickupTime: string; returnTime: string },
  w: HireWindows,
  now?: string,
): { field: "startDate" | "pickupTime" | "returnTime"; message: string } | null {
  if (p.pickupTime < w.returnFrom || p.pickupTime > w.returnTo) {
    return { field: "pickupTime", message: `Pick-up must be between ${fmtWallTime(w.returnFrom)} and ${fmtWallTime(w.returnTo)}` };
  }
  if (p.returnTime < w.returnFrom || p.returnTime > w.returnTo) {
    return { field: "returnTime", message: `Drop-off must be between ${fmtWallTime(w.returnFrom)} and ${fmtWallTime(w.returnTo)}` };
  }
  const key = keyCollection(w, p.startDate, p.pickupTime);
  if (!key) {
    return { field: "pickupTime", message: "WAW isn't open in the week before this pick-up, so there's nowhere to get the key. Please choose another day." };
  }
  if (now && key.early && keyPickupOptions(w, p.startDate, p.pickupTime, now).length === 0) {
    return {
      field: "pickupTime",
      message: "WAW won't be open again before this pick-up, so you couldn't get the key in time. Please choose a time when WAW is open, or a later day.",
    };
  }
  return null;
}

/** "Fri 25 Dec, 9:00 am to 5:00 pm" for an early key collection. */
export function keyCollectionText(k: KeyCollection): string {
  const [, m, d] = k.date.split("-").map(Number);
  return `${DAY_NAMES_SHORT[weekdayOf(k.date)]} ${d} ${MONTHS_SHORT[m - 1]}, ${fmtWallTime(k.from)} to ${fmtWallTime(k.to)}`;
}

// ── Key pick-up time (out-of-hours hires) ───────────────────
// AJ 21 Dec: when WAW is closed at the pick-up time, the hirer chooses when they'll come in for
// the key, from times on WAW's last openings before it (bookings.key_pickup_at).

/** How many WAW opening days before the pick-up the hirer can choose from. */
export const KEY_PICKUP_DAYS = 2;
const KEY_SLOT_MINUTES = 30;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * The days and times the hirer can collect the key, latest day first, or [] when the key comes at
 * the pick-up itself. Times run every 30 minutes from opening to half an hour before closing (and
 * before the pick-up on the same day). `now` (Melbourne "YYYY-MM-DDTHH:MM") drops times already past.
 */
export function keyPickupOptions(
  w: HireWindows, startDate: string, pickupTime: string, now?: string,
): Array<{ date: string; times: string[] }> {
  const key = keyCollection(w, startDate, pickupTime);
  if (!key || !key.early) return [];
  const out: Array<{ date: string; times: string[] }> = [];
  for (let i = 0; i <= KEY_LOOKBACK_DAYS && out.length < KEY_PICKUP_DAYS; i++) {
    const day = addDaysIso(startDate, -i);
    const win = wawWindow(w, day);
    if (!win) continue;
    const last = Math.min(toMin(win.to) - KEY_SLOT_MINUTES, day === startDate ? toMin(pickupTime) - KEY_SLOT_MINUTES : Infinity);
    const times: string[] = [];
    for (let m = toMin(win.from); m <= last; m += KEY_SLOT_MINUTES) {
      const t = fromMin(m);
      if (!now || `${day}T${t}` > now) times.push(t);
    }
    if (times.length) out.push({ date: day, times });
  }
  return out;
}

/**
 * The key pick-up choice ("YYYY-MM-DDTHH:MM") for a hire, checked against the options.
 * `required` = online bookings and hirer changes; staff may leave it blank.
 * Returns the value to store (null when the key comes at the pick-up) or an error message.
 */
export function checkKeyPickup(
  w: HireWindows, p: { startDate: string; pickupTime: string }, keyPickup: string | null | undefined,
  opts: { required: boolean; now?: string },
): { ok: true; value: string | null } | { ok: false; message: string } {
  const options = keyPickupOptions(w, p.startDate, p.pickupTime, opts.now);
  const key = keyCollection(w, p.startDate, p.pickupTime);
  if (!key?.early) return { ok: true, value: null };
  if (!keyPickup) {
    return opts.required ? { ok: false, message: "Choose when you'll collect the key from WAW" } : { ok: true, value: null };
  }
  const [date, time] = keyPickup.split("T");
  if (!time) return { ok: false, message: "Choose a time to collect the key" };
  if (!options.some((o) => o.date === date && o.times.includes(time))) {
    return { ok: false, message: "That key pick-up time isn't available. Please choose another." };
  }
  return { ok: true, value: keyPickup };
}

/** "Fri 18 Dec at 2:00 pm" for a chosen key pick-up ("YYYY-MM-DDTHH:MM", Melbourne). */
export function keyPickupText(keyPickup: string): string {
  const [date, time] = keyPickup.split("T");
  const [, m, d] = date.split("-").map(Number);
  return `${DAY_NAMES_SHORT[weekdayOf(date)]} ${d} ${MONTHS_SHORT[m - 1]} at ${fmtWallTime(time)}`;
}

/** "Friday 18 December" for a key pick-up day heading. */
export function keyDayLabel(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${DAY_NAMES[weekdayOf(date)]} ${d} ${MONTHS_LONG[m - 1]}`;
}
