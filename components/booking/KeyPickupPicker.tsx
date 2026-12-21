"use client";

import { useEffect } from "react";
import { keyPickupOptions, keyDayLabel, type HireWindows } from "@/lib/hours";
import { fmtWallTime, nowInMelbourne } from "@/lib/time";

/**
 * Out-of-hours pick-up (AJ, 21 Dec): WAW is closed at the pick-up time, so the hirer chooses when
 * they'll come in for the key, from times on WAW's last openings before it. Renders nothing when
 * the key comes at the pick-up itself. Clears a choice that's no longer offered.
 */
export default function KeyPickupPicker({ windows, startDate, pickupTime, value, onChange, error, staffMode = false }: {
  windows: HireWindows;
  startDate: string;
  pickupTime: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  /** Staff booking: "the hirer", and the choice is optional (WAW can hand the key over now). */
  staffMode?: boolean;
}) {
  const options = startDate && pickupTime ? keyPickupOptions(windows, startDate, pickupTime, staffMode ? undefined : nowInMelbourne()) : [];
  const offered = options.some((o) => o.times.some((t) => `${o.date}T${t}` === value));

  useEffect(() => {
    if (value && !offered) onChange("");
  }, [value, offered, onChange]);

  if (!options.length) return null;
  const who = staffMode ? "the hirer" : "you";
  return (
    <div id="field-keyPickup" className="wiz-key-early" role="group" aria-labelledby="key-pickup-title">
      <p id="key-pickup-title" style={{ fontWeight: 700, fontSize: 19, margin: 0 }}>
        WAW is closed at {fmtWallTime(pickupTime)} on {keyDayLabel(startDate)}
      </p>
      <p style={{ margin: "6px 0 12px" }}>
        So {who} need{staffMode ? "s" : ""} to collect the key from WAW beforehand, during opening hours.
        {staffMode ? " When will the hirer come in?" : " When will you come in?"}
      </p>
      <label htmlFor="keyPickup" className="field-label">
        Key pick-up time{staffMode && <span style={{ color: "var(--d-ink-2, #5E6470)", fontWeight: 400 }}> (optional)</span>}
      </label>
      <select id="keyPickup" value={offered ? value : ""} onChange={(e) => onChange(e.target.value)}
        className="form-input form-input-lg" aria-invalid={!!error || undefined}>
        <option value="">Choose a day and time</option>
        {options.map((o) => (
          <optgroup key={o.date} label={keyDayLabel(o.date)}>
            {o.times.map((t) => (
              <option key={t} value={`${o.date}T${t}`}>{keyDayLabel(o.date)}, {fmtWallTime(t)}</option>
            ))}
          </optgroup>
        ))}
      </select>
      {error && <p className="field-error" role="alert">{error}</p>}
      <p style={{ margin: "10px 0 0", fontSize: 16 }}>Bring the driver&apos;s licence. The bus is {staffMode ? "theirs" : "yours"} from {fmtWallTime(pickupTime)} on {keyDayLabel(startDate)}.</p>
    </div>
  );
}
