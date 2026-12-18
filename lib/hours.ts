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
// Pick-up happens when the key holder is open (opening hours for the pick-up day).
// Return can be any time in the return window (the key goes through the key slot).

export interface HireWindows {
  hours: HoursRow[];   // empty = no key holder set up: pick-up isn't restricted
  returnFrom: string;  // "HH:MM"
  returnTo: string;
}

/** 0 = Monday … 6 = Sunday for a plain "YYYY-MM-DD" date. */
export function weekdayOf(iso: string): number {
  return (new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** Weekdays the key holder is closed, so nobody can pick up then. */
export function closedWeekdays(w: HireWindows): number[] {
  return w.hours.filter((h) => !h.isOpen || !h.openingTime || !h.closingTime).map((h) => h.dayOfWeek);
}

/** Pick-up times allowed on a date, or null when closed that day. */
export function pickupWindow(w: HireWindows, iso: string): { from: string; to: string } | null {
  if (!w.hours.length) return { from: "00:00", to: "23:45" };
  const h = w.hours.find((x) => x.dayOfWeek === weekdayOf(iso));
  if (!h || !h.isOpen || !h.openingTime || !h.closingTime) return null;
  return { from: h.openingTime.slice(0, 5), to: h.closingTime.slice(0, 5) };
}

/** The first rule a hire period breaks, as a field error, or null when it fits. */
export function hireWindowError(
  p: { startDate: string; pickupTime: string; returnTime: string },
  w: HireWindows,
): { field: "startDate" | "pickupTime" | "returnTime"; message: string } | null {
  const pick = pickupWindow(w, p.startDate);
  if (!pick) return { field: "startDate", message: `Pick-up isn't available on ${DAY_NAMES[weekdayOf(p.startDate)]}s. Please choose another pick-up day.` };
  if (p.pickupTime < pick.from || p.pickupTime > pick.to) {
    return { field: "pickupTime", message: `Pick-up must be between ${fmtWallTime(pick.from)} and ${fmtWallTime(pick.to)} on that day` };
  }
  if (p.returnTime < w.returnFrom || p.returnTime > w.returnTo) {
    return { field: "returnTime", message: `Drop-off must be between ${fmtWallTime(w.returnFrom)} and ${fmtWallTime(w.returnTo)}` };
  }
  return null;
}
