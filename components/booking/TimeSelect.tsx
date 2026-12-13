"use client";

import { fmtWallTime } from "@/lib/time";

/** "HH:MM" every 15 minutes from `from` to `to`, inclusive. */
function times(from: string, to: string): string[] {
  const [fh, fm] = from.split(":").map(Number);
  const [th, tm] = to.split(":").map(Number);
  const out: string[] = [];
  for (let m = fh * 60 + fm; m <= th * 60 + tm; m += 15) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  return out;
}

export default function TimeSelect({ id, value, onChange, invalid, name, from = "00:00", to = "23:45", placeholder = "Select time", className = "pub-input" }: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  name?: string;
  /** Allowed range, "HH:MM" (15-minute steps). */
  from?: string;
  to?: string;
  placeholder?: string;
  /** Public pages use pub-input; staff forms pass their own. */
  className?: string;
}) {
  const options = times(from, to);
  // Keep an existing off-list time (old 15-min data, or hours changed since) visible rather than blanking it.
  if (value && !options.includes(value)) {
    options.push(value);
    options.sort();
  }
  return (
    <select id={id} name={name} value={value} onChange={(e) => onChange(e.target.value)} className={className} aria-invalid={invalid || undefined}>
      <option value="">{placeholder}</option>
      {options.map((t) => <option key={t} value={t}>{fmtWallTime(t)}</option>)}
    </select>
  );
}
