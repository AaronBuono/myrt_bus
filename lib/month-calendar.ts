// Pure helpers for the staff month calendar (Today tab). Dates are Melbourne-local ISO strings.

export type CalendarBooking = {
  id: string;
  reference: string;
  status: string;
  booker_name: string;
  pickup_at: unknown;
  return_at: unknown;
  start_day: string; // Melbourne date of pick-up
  end_day: string;   // Melbourne date of return
};

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function isMonth(s: string | undefined): s is string {
  return !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export function monthBounds(month: string): { first: string; last: string } {
  const first = `${month}-01`;
  return { first, last: addDays(`${shiftMonth(month, 1)}-01`, -1) };
}

/** Weeks (Monday first) covering the month; days outside it are null. */
export function monthWeeks(month: string): (string | null)[][] {
  const { first, last } = monthBounds(month);
  const [y, m, d] = first.split("-").map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // 0 = Monday
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let day = first; day <= last; day = addDays(day, 1)) cells.push(day);
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Map each date in [first, last] to the bookings that have the bus out that day.
 *  A booking still picked up after its return date stays "out" until today (overdue). */
export function bookingsByDay<T extends CalendarBooking>(bookings: T[], first: string, last: string, today: string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const b of bookings) {
    const end = b.status === "picked_up" && b.end_day < today ? today : b.end_day;
    const from = b.start_day > first ? b.start_day : first;
    const to = end < last ? end : last;
    for (let day = from; day <= to; day = addDays(day, 1)) {
      const list = out.get(day) ?? [];
      list.push(b);
      out.set(day, list);
    }
  }
  return out;
}
