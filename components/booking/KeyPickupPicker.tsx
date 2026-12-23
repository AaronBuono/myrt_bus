"use client";

import { useEffect } from "react";
import { keyPickupOptions, keyDayLabel, type HireWindows } from "@/lib/hours";
import { fmtWallTime, nowInMelbourne } from "@/lib/time";

/**
 * Out-of-hours pick-up (AJ, 21 Dec): WAW is closed at the pick-up time, so the hirer chooses when
 * they'll come in for the key, from times on WAW's last openings before it. Renders nothing when
 * the key comes at the pick-up itself. Clears a choice that's no longer offered.
 *
 * Day first, then time (AJ, 23 Dec). `value` is "YYYY-MM-DDTHH:MM", or "YYYY-MM-DDT" while only the
 * day is chosen: validation refuses that, so a half-made choice is never dropped silently.
 */
export default function KeyPickupPicker({ windows, startDate, pickupTime, value, onChange, error, staffMode = false, isFree }: {
  windows: HireWindows;
  startDate: string;
  pickupTime: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  /** Staff booking: "the hirer", and the choice is optional (WAW can hand the key over now). */
  staffMode?: boolean;
  /** Hirers are only offered times when a key is free. */
  isFree?: (keyPickup: string) => boolean;
}) {
  const options = (startDate && pickupTime ? keyPickupOptions(windows, startDate, pickupTime, staffMode ? undefined : nowInMelbourne()) : [])
    .map((o) => (isFree ? { ...o, times: o.times.filter((t) => isFree(`${o.date}T${t}`)) } : o))
    .filter((o) => o.times.length > 0);
  const [chosenDay, chosenTime = ""] = value.split("T");
  const chosen = options.find((o) => o.date === chosenDay);
  const offered = !!chosen && (!chosenTime || chosen.times.includes(chosenTime));
  // Only one day on offer: no need to ask for it (staff may leave the whole choice blank).
  const day = chosen ?? (options.length === 1 && !staffMode ? options[0] : undefined);
  const time = offered ? chosenTime : "";

  useEffect(() => {
    if (value && !offered) onChange("");
  }, [value, offered, onChange]);

  if (!options.length) return null;
  const who = staffMode ? "the hirer" : "you";
  const optional = staffMode && <span style={{ color: "var(--d-ink-2, #5E6470)", fontWeight: 400 }}> (optional)</span>;
  return (
    <div id="field-keyPickup" className="wiz-key-early" role="group" aria-labelledby="key-pickup-title">
      <p id="key-pickup-title" style={{ fontWeight: 700, fontSize: 19, margin: 0 }}>
        WAW is closed at {fmtWallTime(pickupTime)} on {keyDayLabel(startDate)}
      </p>
      <p style={{ margin: "6px 0 12px" }}>
        So {who} need{staffMode ? "s" : ""} to collect the key from WAW beforehand, during opening hours.
        {staffMode ? " When will the hirer come in?" : " When will you come in?"}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 14 }}>
        <div>
          <label htmlFor="keyPickupDay" className="field-label">Key pick-up day{optional}</label>
          <select id="keyPickupDay" value={day?.date ?? ""} className="form-input form-input-lg select-menu"
            aria-invalid={(!!error && !day) || undefined} aria-describedby={error ? "keyPickup-error" : undefined}
            onChange={(e) => {
              const next = options.find((o) => o.date === e.target.value);
              // Keep the time when the new day has it too.
              onChange(next ? `${next.date}T${next.times.includes(time) ? time : ""}` : "");
            }}>
            <option value="" hidden={!staffMode}>Choose a day</option>
            {options.map((o) => <option key={o.date} value={o.date}>{keyDayLabel(o.date)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="keyPickupTime" className="field-label">Key pick-up time{optional}</label>
          <select id="keyPickupTime" value={time} disabled={!day} className="form-input form-input-lg select-menu"
            aria-invalid={(!!error && !!day) || undefined} aria-describedby={error ? "keyPickup-error" : undefined}
            onChange={(e) => day && onChange(`${day.date}T${e.target.value}`)}>
            <option value="" hidden={!staffMode}>{day ? "Choose a time" : "Choose a day first"}</option>
            {day?.times.map((t) => <option key={t} value={t}>{fmtWallTime(t)}</option>)}
          </select>
        </div>
      </div>
      {error && <p id="keyPickup-error" className="field-error" role="alert">{error}</p>}
      <p style={{ margin: "10px 0 0", fontSize: 16 }}>Bring the driver&apos;s licence. The bus is {staffMode ? "theirs" : "yours"} from {fmtWallTime(pickupTime)} on {keyDayLabel(startDate)}.</p>
    </div>
  );
}
