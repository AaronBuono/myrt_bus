"use client";

import { useState } from "react";
import { MonthGrid, MONTH_NAMES, shiftMonth, getDateRange, fmtDateLong, toISO } from "./Calendar";
import { ChevronLeftIcon, ChevronRightIcon, AlertIcon } from "@/components/pub/Icons";
import { weekdayOf, DAY_NAMES } from "@/lib/hours";

interface Props {
  unavailableDates: string[];
  selectedDates: string[];
  setSelectedDates: (d: string[]) => void;
  /** 0 = Monday … 6 = Sunday: days nobody can pick up (key holder closed). Returns are allowed. */
  closedWeekdays?: number[];
}

/** Two-month calendar for choosing a pick-up and return date. Used by the booking wizard and the manage page. */
export default function DateRangePicker({ unavailableDates, selectedDates, setSelectedDates, closedWeekdays = [] }: Props) {
  const today = new Date();
  const todayISO = toISO(today);
  const unavailableSet = new Set(unavailableDates);

  const initial = [...selectedDates].sort();
  const [viewYear, setViewYear] = useState(() => (initial[0] ? Number(initial[0].slice(0, 4)) : today.getFullYear()));
  const [viewMonth, setViewMonth] = useState(() => (initial[0] ? Number(initial[0].slice(5, 7)) - 1 : today.getMonth()));
  const [selStart, setSelStart] = useState<string | null>(initial[0] ?? null);
  const [selEnd, setSelEnd] = useState<string | null>(initial[initial.length - 1] ?? null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [closedNotice, setClosedNotice] = useState<string | null>(null);
  const closedFor = (iso: string) => (closedWeekdays.includes(weekdayOf(iso)) ? DAY_NAMES[weekdayOf(iso)] : null);

  const right = shiftMonth(viewYear, viewMonth, 1);
  const atEarliestMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();

  function goBack() {
    if (atEarliestMonth) return;
    const p = shiftMonth(viewYear, viewMonth, -1);
    setViewYear(p.year);
    setViewMonth(p.month);
  }

  function goForward() {
    const n = shiftMonth(viewYear, viewMonth, 1);
    setViewYear(n.year);
    setViewMonth(n.month);
  }

  function rangeHasUnavailable(a: string, b: string): boolean {
    return unavailableDates.some((u) => u > a && u < b);
  }

  function handleDateClick(iso: string) {
    if (iso < todayISO || unavailableSet.has(iso)) return;
    setClosedNotice(null);
    // The earlier date of a range is the pick-up day, which must be a day the key holder is open.
    const startingHere = !selStart || !!selEnd || iso < selStart;
    const closed = startingHere ? closedFor(iso) : null;
    if (closed) {
      setClosedNotice(`Pick-up isn't available on ${closed}s. Choose another day to pick up; you can return on any day.`);
      return;
    }
    if (!selStart || (selStart && selEnd)) {
      setSelStart(iso); setSelEnd(null); setHoverDate(null); setSelectedDates([iso]); return;
    }
    if (iso === selStart) { setSelEnd(iso); setHoverDate(null); setSelectedDates([iso]); return; }
    const [a, b] = iso < selStart ? [iso, selStart] : [selStart, iso];
    if (rangeHasUnavailable(a, b)) {
      // Starts again from this day, so it becomes the pick-up day.
      const closedHere = closedFor(iso);
      if (closedHere) {
        setClosedNotice(`That range crosses booked days, and pick-up isn't available on ${closedHere}s. Choose another pick-up day.`);
        clearRange();
        return;
      }
      setSelStart(iso); setSelEnd(null); setHoverDate(null); setSelectedDates([iso]); return;
    }
    setSelEnd(iso);
    setHoverDate(null);
    setSelectedDates(getDateRange(a, b));
  }

  function handleDateHover(iso: string) {
    if (selStart && !selEnd) setHoverDate(iso);
  }

  function clearRange() {
    setSelStart(null); setSelEnd(null); setHoverDate(null); setSelectedDates([]);
  }

  const effectiveEnd = selEnd ?? hoverDate;
  let rangeFrom: string | null = null;
  let rangeTo: string | null = null;
  if (selStart && effectiveEnd) {
    [rangeFrom, rangeTo] = selStart <= effectiveEnd ? [selStart, effectiveEnd] : [effectiveEnd, selStart];
  } else if (selStart) {
    rangeFrom = selStart; rangeTo = selStart;
  }

  const sorted = [...selectedDates].sort();
  const firstDate = sorted[0] ?? null;
  const lastDate = sorted[sorted.length - 1] ?? null;
  const isSingleDay = selStart !== null && selEnd !== null && selStart === selEnd;

  const navBtn = "pub-btn pub-btn-outline pub-btn-sm";
  return (
    <div className="pub-panel" onMouseLeave={() => setHoverDate(null)}>
      {/* Month nav: one month on phones, two side by side from 640px */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <button type="button" onClick={goBack} disabled={atEarliestMonth} className={navBtn} style={{ padding: "0 12px" }} aria-label="Previous month">
          <ChevronLeftIcon />
        </button>
        <div style={{ flex: 1 }} className="cal-titles">
          <span className="cal-title">{MONTH_NAMES[viewMonth]} {viewYear}</span>
          <span className="cal-title cal-second">{MONTH_NAMES[right.month]} {right.year}</span>
        </div>
        <button type="button" onClick={goForward} className={navBtn} style={{ padding: "0 12px" }} aria-label="Next month">
          <ChevronRightIcon />
        </button>
      </div>

      <div className="cal-grid">
        <MonthGrid
          year={viewYear} month={viewMonth} todayISO={todayISO}
          unavailableSet={unavailableSet} rangeFrom={rangeFrom} rangeTo={rangeTo}
          selStart={selStart} effectiveEnd={effectiveEnd}
          onDateClick={handleDateClick} onDateHover={handleDateHover}
        />
        <div className="cal-second">
          <MonthGrid
            year={right.year} month={right.month} todayISO={todayISO}
            unavailableSet={unavailableSet} rangeFrom={rangeFrom} rangeTo={rangeTo}
            selStart={selStart} effectiveEnd={effectiveEnd}
            onDateClick={handleDateClick} onDateHover={handleDateHover}
          />
        </div>
      </div>

      {/* Key */}
      <div style={{ display: "flex", gap: "8px 24px", marginTop: 12, flexWrap: "wrap", fontSize: 16, color: "var(--ink-2)" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span aria-hidden style={{ width: 18, height: 18, borderRadius: "50%", background: "var(--navy)", display: "inline-block" }} />Your dates
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span aria-hidden style={{ width: 18, height: 18, borderRadius: "50%", background: "#E4E7EC", display: "inline-block" }} />Already booked
        </span>
      </div>
      {closedWeekdays.length > 0 && (
        <p style={{ fontSize: 16, color: "var(--ink-2)", marginTop: 6 }}>
          No pick-ups on {closedWeekdays.map((d) => DAY_NAMES[d]).join(" or ")}. You can return on any day.
        </p>
      )}

      {/* What you've picked so far */}
      <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--line)", display: "flex", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flex: 1, gap: 24, flexWrap: "wrap" }}>
          <div>
            <p style={{ fontSize: 16, color: "var(--ink-2)" }}>Pick-up day</p>
            <p style={{ fontWeight: 700 }}>{firstDate ? fmtDateLong(firstDate) : "Not chosen yet"}</p>
          </div>
          <div>
            <p style={{ fontSize: 16, color: "var(--ink-2)" }}>Return day</p>
            <p style={{ fontWeight: 700 }}>
              {isSingleDay ? "Same day" : selEnd && lastDate ? fmtDateLong(lastDate) : "Not chosen yet"}
            </p>
          </div>
        </div>
        {selStart && (
          <button type="button" onClick={clearRange} className="pub-btn pub-btn-outline pub-btn-sm">
            Clear dates
          </button>
        )}
      </div>

      <div style={{ marginTop: 12 }} aria-live="polite">
        {closedNotice && <p role="alert" className="pub-error" style={{ marginTop: 0 }}><AlertIcon size={20} />{closedNotice}</p>}
        {!closedNotice && !selStart && <p className="pub-muted">Tap the day you want to pick up the bus, then tap the day you&apos;ll bring it back.</p>}
        {!closedNotice && selStart && !selEnd && <p style={{ fontWeight: 700, color: "var(--navy)" }}>Now tap the day you&apos;ll bring it back. For a one-day hire, tap the same day again.</p>}
      </div>
    </div>
  );
}
