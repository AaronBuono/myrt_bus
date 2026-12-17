"use client";

import { useState } from "react";
import React from "react";
import { MonthGrid, MONTH_NAMES, shiftMonth, getDateRange, fmtDateShort, toISO } from "./Calendar";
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
      setClosedNotice(`Pick-up isn't available on ${closed}s. Choose another day to pick up; you can drop off on any day.`);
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

  return (
    <div className="site wiz-cal card" onMouseLeave={() => setHoverDate(null)}>
      {/* Month nav */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 28 }}>
        <button type="button" onClick={goBack} disabled={atEarliestMonth} className="cal-nav-btn" aria-label="Previous month">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6"/>
          </svg>
        </button>
        <div className="cal-titles" style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <span className="cal-title">
            {MONTH_NAMES[viewMonth]} {viewYear}
          </span>
          <span className="cal-title cal-second-month">
            {MONTH_NAMES[right.month]} {right.year}
          </span>
        </div>
        <button type="button" onClick={goForward} className="cal-nav-btn" aria-label="Next month">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 18 15 12 9 6"/>
          </svg>
        </button>
      </div>

      {/* Two-month grid */}
      <div className="cal-grid">
        <MonthGrid
          year={viewYear} month={viewMonth} todayISO={todayISO}
          unavailableSet={unavailableSet} rangeFrom={rangeFrom} rangeTo={rangeTo}
          selStart={selStart} effectiveEnd={effectiveEnd}
          onDateClick={handleDateClick} onDateHover={handleDateHover}
        />
        <div className="cal-second-wrap">
          <div className="cal-second-month-label">{MONTH_NAMES[right.month]} {right.year}</div>
          <MonthGrid
            year={right.year} month={right.month} todayISO={todayISO}
            unavailableSet={unavailableSet} rangeFrom={rangeFrom} rangeTo={rangeTo}
            selStart={selStart} effectiveEnd={effectiveEnd}
            onDateClick={handleDateClick} onDateHover={handleDateHover}
          />
        </div>
      </div>

      {/* Date summary row */}
      <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--border-light)", display: "flex", alignItems: "center", gap: 16 }}>
        <div style={{ display: "flex", flex: 1, gap: 20 }}>
          <div>
            <p className="cal-sum-label">Pick-up</p>
            <p className="cal-sum-value">
              {firstDate ? fmtDateShort(firstDate) : "Not chosen"}
            </p>
          </div>
          {!isSingleDay && (
            <>
              <div>
                <p className="cal-sum-label">Drop-off</p>
                <p className="cal-sum-value">
                  {selEnd && lastDate ? fmtDateShort(lastDate) : "Not chosen"}
                </p>
              </div>
            </>
          )}
          {isSingleDay && (
            <div>
              <p className="cal-sum-label">How long</p>
              <p className="cal-sum-value">1 day</p>
            </div>
          )}
        </div>
        {selStart && (
          <button type="button" onClick={clearRange} style={{ fontSize: 17, fontWeight: 600, color: "var(--navy)", textDecoration: "underline", background: "none", border: "none", cursor: "pointer", padding: "10px 4px", minHeight: 44 }}>
            Clear dates
          </button>
        )}
      </div>

      {/* Hint text */}
      <div style={{ textAlign: "center", marginTop: 12, minHeight: 20 }}>
        {closedNotice && <p role="alert" className="cal-hint" style={{ fontWeight: 600, color: "#A61B1B" }}>{closedNotice}</p>}
        {!closedNotice && !selStart && <p className="cal-hint">Tap your pick-up day first.</p>}
        {!closedNotice && selStart && !selEnd && <p className="cal-hint now">Now tap your return day. For one day only, tap the same day again.</p>}
      </div>

      {closedWeekdays.length > 0 && (
        <p className="cal-key" style={{ textAlign: "center", marginTop: 8 }}>
          No pick-ups on {closedWeekdays.map((d) => DAY_NAMES[d]).join(" or ")}. Drop-offs any day.
        </p>
      )}

      {/* Legend */}
      <div style={{ display: "flex", justifyContent: "center", gap: 20, marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--border-light)", flexWrap: "wrap" }}>
        {([
          { swatch: { width: 18, height: 18, borderRadius: "50%", background: "var(--navy)", display: "inline-block" }, label: "Your days" },
          { swatch: { width: 18, height: 18, borderRadius: 4, background: "#E4DED2", border: "1px solid #C9C0AE", display: "inline-block" }, label: "Already booked" },
        ] as Array<{ swatch: React.CSSProperties; label: string }>).map(({ swatch, label }) => (
          <span key={label} className="cal-key" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={swatch} />{label}
          </span>
        ))}
      </div>
    </div>
  );
}
