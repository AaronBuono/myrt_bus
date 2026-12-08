import Link from "next/link";
import { getCalendarBookings } from "@/lib/queries/admin";
import { getBlockoutsBetween } from "@/lib/queries/bus";
import { BLOCKOUT_REASONS, blockoutDates } from "@/lib/bus";
import { bookingsByDay, monthBounds, monthWeeks, shiftMonth, type CalendarBooking } from "@/lib/month-calendar";
import { fmtDateTime, fmtIsoDateLong } from "@/lib/time";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-AU", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** Read-only month view for the Today tab: which days the bus is out. Tapping a day opens that day. */
export default async function MonthCalendar({ month, selected, today, basePath }: {
  month: string; selected: string; today: string; basePath: string;
}) {
  const { first, last } = monthBounds(month);
  const [rows, blockouts] = await Promise.all([
    getCalendarBookings(first, last) as unknown as Promise<CalendarBooking[]>,
    getBlockoutsBetween(first, last),
  ]);
  const blockoutOn = (d: string) => blockouts.find((b) => b.startDate <= d && b.endDate >= d);
  const byDay = bookingsByDay(rows, first, last, today);
  const onSelected = selected.startsWith(month) ? byDay.get(selected) ?? [] : null;
  const selectedBlockout = selected.startsWith(month) ? blockoutOn(selected) : undefined;

  const monthHref = (m: string) => `${basePath}?section=day&date=${selected}&month=${m}`;
  const dayHref = (d: string) => `${basePath}?section=day&date=${d}`;

  return (
    <section className="card space-y-3" aria-labelledby="month-cal-heading">
      <div className="flex items-center justify-between gap-2">
        <Link href={monthHref(shiftMonth(month, -1))} className="btn-secondary px-3" aria-label="Previous month">←</Link>
        <h3 id="month-cal-heading" className="text-lg font-bold text-brand-blue">{monthLabel(month)}</h3>
        <Link href={monthHref(shiftMonth(month, 1))} className="btn-secondary px-3" aria-label="Next month">→</Link>
      </div>

      <table className="w-full table-fixed border-separate border-spacing-1 text-center">
        <thead>
          <tr>
            {WEEKDAYS.map((w) => (
              <th key={w} scope="col" className="text-[13px] font-semibold text-[#5E6470]">{w}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(month).map((week, i) => (
            <tr key={i}>
              {week.map((d, j) => {
                if (!d) return <td key={j} />;
                const list = byDay.get(d) ?? [];
                const booked = list.length > 0;
                const blocked = !!blockoutOn(d);
                const isSelected = d === selected;
                const label = `${fmtIsoDateLong(d)}${blocked ? ", bus blocked out" : booked ? `, bus booked (${list.length})` : ", free"}`;
                return (
                  <td key={j} className="p-0">
                    <Link
                      href={dayHref(d)}
                      aria-label={label}
                      aria-current={isSelected ? "date" : undefined}
                      className={[
                        "flex h-11 flex-col items-center justify-center rounded-lg text-[15px] font-semibold transition-colors",
                        isSelected
                          ? "bg-brand-blue text-white"
                          : blocked
                            ? "bg-red-100 text-red-900 hover:bg-red-200"
                            : booked
                            ? "bg-brand-amber/25 text-[#1A1A1A] hover:bg-brand-amber/40"
                            : "text-[#1A1A1A] hover:bg-[#F0F1F4]",
                        d === today && !isSelected ? "ring-2 ring-brand-blue" : "",
                        d < today && !isSelected ? "opacity-60" : "",
                      ].join(" ")}
                    >
                      {Number(d.slice(8))}
                      <span
                        className={`mt-0.5 h-1.5 w-1.5 rounded-full ${!booked ? "invisible" : isSelected ? "bg-white" : "bg-brand-amber"}`}
                        aria-hidden
                      />
                    </Link>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex flex-wrap gap-4 text-[14px] text-[#5E6470]">
        <span className="flex items-center gap-1.5"><span className="h-4 w-4 rounded bg-brand-amber/25" aria-hidden /> Bus booked</span>
        <span className="flex items-center gap-1.5"><span className="h-4 w-4 rounded bg-red-100" aria-hidden /> Blocked out</span>
        <span className="flex items-center gap-1.5"><span className="h-4 w-4 rounded ring-2 ring-brand-blue" aria-hidden /> Today</span>
      </div>

      {onSelected && (
        <div className="border-t border-[#F0F1F4] pt-3">
          <p className="text-[15px] font-bold">Bus out on {fmtIsoDateLong(selected)}</p>
          {selectedBlockout && (
            <p className="text-[15px] font-semibold text-red-800">
              Blocked out: {BLOCKOUT_REASONS[selectedBlockout.reason]} ({blockoutDates(selectedBlockout)})
            </p>
          )}
          {onSelected.length === 0 && !selectedBlockout && <p className="text-[15px] text-[#5E6470]">Free all day.</p>}
          <ul className="mt-1 space-y-1">
            {onSelected.map((b) => (
              <li key={b.id} className="text-[15px]">
                <Link href={`${basePath}?section=bookings&bookingId=${b.id}`} className="font-mono font-bold text-brand-blue hover:underline">
                  {b.reference}
                </Link>{" "}
                {b.booker_name} · {fmtDateTime(b.pickup_at)} → {fmtDateTime(b.return_at)}
                {b.status === "picked_up" && b.end_day < today && <span className="ml-1 font-semibold text-red-700">(overdue)</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
