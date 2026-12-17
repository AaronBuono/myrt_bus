"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { shrinkImage } from "./shrink";
import { PHOTO_LABELS } from "@/lib/trip-messages";

type Kind = "check_in" | "check_out";
// Same order as PHOTO_SLOTS in lib/queries/trip.ts (server-only, so not imported here).
const SLOTS = ["front", "back", "left", "right", "dash", "cabin"] as const;
type Slot = (typeof SLOTS)[number];

type SlotState = { status: "empty" | "saved" | "uploading" | "failed"; preview?: string; error?: string };

export interface TripFlowProps {
  token: string;
  kind: Kind;
  savedSlots: Slot[];
  odometerOut: number | null;
  /** Test site only (staging, local): photos may be skipped. Always false in production. */
  photosOptional?: boolean;
}

function YesNo({ label, value, onChange, id }: { label: string; value: boolean | null; onChange: (v: boolean) => void; id: string }) {
  return (
    <fieldset>
      <legend className="field-label">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {[true, false].map((v) => (
          <label key={String(v)} className="counter-choice">
            <input type="radio" name={id} checked={value === v} onChange={() => onChange(v)} />
            <span>{v ? "Yes" : "No"}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function PhotoSlot({ slot, state, onPick, onRetry }: { slot: Slot; state: SlotState; onPick: (f: File) => void; onRetry?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const label = PHOTO_LABELS[slot];
  const done = state.status === "saved";
  return (
    <div className="trip-slot" style={{ borderColor: done ? "var(--d-navy)" : state.status === "failed" ? "#A61B1B" : undefined }}>
      <div className="flex items-center gap-3">
        <div className="shrink-0 overflow-hidden flex items-center justify-center" style={{ width: 72, height: 72, borderRadius: 12, background: "var(--d-bg)" }}>
          {state.preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={state.preview} alt={`${label.title} photo`} style={{ width: 72, height: 72, objectFit: "cover" }} />
          ) : (
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#6B665C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
            </svg>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p style={{ fontWeight: 700 }}>{label.title} {done && <span style={{ color: "var(--d-navy)", fontWeight: 600 }}>(saved)</span>}</p>
          <p style={{ fontSize: 16, color: "var(--d-ink-2)", lineHeight: 1.4 }}>{label.hint}</p>
          {state.status === "uploading" && <p style={{ fontSize: 16, color: "var(--d-navy)", marginTop: 4 }}>Uploading…</p>}
          {state.status === "failed" && <p className="field-error mt-1">{state.error ?? "Didn't upload. Tap to try again."}</p>}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPick(f);
        }}
      />
      <button
        type="button"
        disabled={state.status === "uploading"}
        onClick={() => (state.status === "failed" && onRetry ? onRetry() : input.current?.click())}
        className={done ? "btn-secondary" : "btn-primary"}
        style={{ width: "100%", marginTop: 12 }}
      >
        {done ? "Retake photo" : state.status === "failed" ? "Try again" : "Take photo"}
      </button>
    </div>
  );
}

export default function TripFlow({ token, kind, savedSlots, odometerOut, photosOptional = false }: TripFlowProps) {
  const router = useRouter();
  const [slots, setSlots] = useState<Record<Slot, SlotState>>(() =>
    Object.fromEntries(SLOTS.map((s) => [s, { status: savedSlots.includes(s) ? "saved" : "empty" }])) as Record<Slot, SlotState>,
  );
  const lastFile = useRef<Partial<Record<Slot, File>>>({});
  const [odometer, setOdometer] = useState("");
  const [damage, setDamage] = useState<boolean | null>(null);
  const [damageNotes, setDamageNotes] = useState("");
  const [fuelFull, setFuelFull] = useState<boolean | null>(null);
  const [busCleaned, setBusCleaned] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Free preview memory when leaving the page.
  useEffect(() => () => Object.values(slots).forEach((s) => s.preview && URL.revokeObjectURL(s.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function upload(slot: Slot, original: File) {
    setSlots((s) => ({ ...s, [slot]: { ...s[slot], status: "uploading", error: undefined } }));
    const file = await shrinkImage(original, `${slot}.jpg`);
    lastFile.current[slot] = file;
    const preview = URL.createObjectURL(file);
    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("slot", slot);
    fd.set("photo", file, file.name);
    try {
      const res = await fetch(`/api/trip/${token}/photo`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Didn't upload. Tap to try again.");
      setSlots((s) => ({ ...s, [slot]: { status: "saved", preview } }));
    } catch (err) {
      const msg = err instanceof TypeError ? "No signal. Tap Try again when you have signal." : (err as Error).message;
      setSlots((s) => ({ ...s, [slot]: { status: "failed", preview, error: msg } }));
    }
  }

  const missing = SLOTS.filter((s) => slots[s].status !== "saved");
  const uploading = SLOTS.some((s) => slots[s].status === "uploading");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (missing.length && !photosOptional) {
      setError(`Please add the ${missing.map((s) => PHOTO_LABELS[s].title.toLowerCase()).join(", ")} photo${missing.length === 1 ? "" : "s"}.`);
      return;
    }
    setPending(true);
    try {
      const res = await fetch(`/api/trip/${token}/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, odometer, damage, damageNotes, fuelFull, busCleaned }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        if (Array.isArray(data.missing)) {
          setSlots((s) => {
            const next = { ...s };
            for (const m of data.missing as Slot[]) next[m] = { status: "empty" };
            return next;
          });
        }
        setPending(false);
        return;
      }
      // Show the "done" screen from the top of the page, so they can see it worked.
      router.replace(`/trip/${token}?done=${kind === "check_in" ? "pickup" : "dropoff"}`, { scroll: true });
      window.scrollTo(0, 0);
    } catch {
      setError("No signal. Your photos are saved; move to where you have signal and press the button again.");
      setPending(false);
    }
  }

  const isOut = kind === "check_out";
  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 28 }} aria-busy={pending || undefined}>
      {pending && (
        // Covers the filled-in form while it sends and until the "done" screen loads, so it doesn't look frozen.
        <div role="status" aria-live="assertive"
          style={{ position: "fixed", inset: 0, zIndex: 50, background: "var(--d-cream, #F7F2E8)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div className="card" style={{ maxWidth: 440, width: "100%", textAlign: "center", display: "flex", flexDirection: "column", gap: 12 }}>
            <p style={{ fontWeight: 700, fontSize: 22 }}>{isOut ? "Sending your drop-off…" : "Sending your pick-up…"}</p>
            <p>This can take a few seconds on a slow connection. Please keep this page open and don&apos;t refresh.</p>
          </div>
        </div>
      )}
      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 className="wiz-h2">1. Six photos of the bus</h2>
        {photosOptional && (
          <p className="field-hint" style={{ color: "#B42318", fontWeight: 600 }}>Test site: photos are optional here. They are required on the live site.</p>
        )}
        <p className="wiz-summary" style={{ display: "block" }}>
          These photos are the record of the bus&apos;s condition and fuel {isOut ? "when you dropped it off" : "when you picked it up"}, if
          there&apos;s ever a question about damage or fuel. Please photograph the bus, not people.
        </p>
        {SLOTS.map((slot) => (
          <PhotoSlot
            key={slot}
            slot={slot}
            state={slots[slot]}
            onPick={(f) => upload(slot, f)}
            onRetry={lastFile.current[slot] ? () => upload(slot, lastFile.current[slot]!) : undefined}
          />
        ))}
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <h2 className="wiz-h2">2. {isOut ? "After your trip" : "Before you drive"}</h2>
        <div>
          <label htmlFor="odometer" className="field-label">Odometer reading (km)</label>
          <input
            id="odometer"
            value={odometer}
            onChange={(e) => setOdometer(e.target.value)}
            inputMode="numeric"
            pattern="[0-9 ,]*"
            autoComplete="off"
            className="form-input form-input-lg"
            placeholder="e.g. 123456"
          />
          <p className="field-hint" style={{ marginTop: 8 }}>
            Whole kilometres, as shown on the dashboard.
            {isOut && odometerOut !== null ? ` At pick-up it read ${odometerOut.toLocaleString("en-AU")} km.` : ""}
          </p>
        </div>
        {isOut && <YesNo id="fuel" label="Is the fuel tank full?" value={fuelFull} onChange={setFuelFull} />}
        {isOut && <YesNo id="clean" label="Is the bus clean inside?" value={busCleaned} onChange={setBusCleaned} />}
        <YesNo id="damage" label={isOut ? "Any damage or problems during the trip?" : "Any damage or problems with the bus?"} value={damage} onChange={setDamage} />
        {damage && (
          <div>
            <label htmlFor="damageNotes" className="field-label">What and where?</label>
            <textarea id="damageNotes" value={damageNotes} onChange={(e) => setDamageNotes(e.target.value)} rows={3} maxLength={2000} className="form-input form-input-lg resize-y" />
            <p className="field-hint" style={{ marginTop: 8 }}>The Lions team will see this straight away, with your photos.</p>
          </div>
        )}
      </section>

      {error && <p className="field-error" role="alert">{error}</p>}
      <button type="submit" disabled={pending || uploading} className="btn-primary" style={{ width: "100%" }}>
        {pending ? "Sending…" : uploading ? "Waiting for photos…" : isOut ? "Drop off and finish" : "Confirm pick-up"}
      </button>
    </form>
  );
}
