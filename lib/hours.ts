// Opening-hours helpers. day_of_week: 0 = Monday … 6 = Sunday (see db/schema.sql).
// Safe to import from client and server code.

import { fmtWallTime } from "@/lib/time";

export const DAY_NAMES_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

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

/** WAW's opening hours on a date, or null when closed that day. */
export function wawWindow(w: HireWindows, iso: string): { from: string; to: string } | null {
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
  if (now && key.early && `${key.date}T${key.to}` <= now) {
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
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${DAY_NAMES_SHORT[weekdayOf(k.date)]} ${d} ${months[m - 1]}, ${fmtWallTime(k.from)} to ${fmtWallTime(k.to)}`;
}
