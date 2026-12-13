"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { shrinkImage } from "./shrink";
import { PHOTO_LABELS } from "@/lib/trip-messages";
import { AlertIcon, CameraIcon, TickIcon } from "@/components/pub/Icons";

type Kind = "check_in" | "check_out";
const SLOTS = ["front", "back", "left", "right", "dash"] as const;
type Slot = (typeof SLOTS)[number];

type SlotState = { status: "empty" | "saved" | "uploading" | "failed"; preview?: string; error?: string };

export interface TripFlowProps {
  token: string;
  kind: Kind;
  savedSlots: Slot[];
  odometerOut: number | null;
}

function YesNo({ label, value, onChange, id }: { label: string; value: boolean | null; onChange: (v: boolean) => void; id: string }) {
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="pub-label">{label}</legend>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {[true, false].map((v) => (
          <label key={String(v)} className="pub-choice" style={{ alignItems: "center" }}>
            <input type="radio" name={id} checked={value === v} onChange={() => onChange(v)} />
            <span style={{ fontWeight: 700 }}>{v ? "Yes" : "No"}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function PhotoSlot({ slot, n, state, onPick, onRetry }: { slot: Slot; n: number; state: SlotState; onPick: (f: File) => void; onRetry?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const label = PHOTO_LABELS[slot];
  const done = state.status === "saved";
  const failed = state.status === "failed";
  return (
    <div className="pub-panel" style={{ padding: 16, borderWidth: 2, borderColor: done ? "#B6D9C0" : failed ? "#F3B8B2" : "var(--line)", background: done ? "var(--green-tint)" : "#fff" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div style={{ width: 84, height: 84, flexShrink: 0, borderRadius: 10, overflow: "hidden", background: "var(--band)", display: "flex", alignItems: "center", justifyContent: "center", color: done ? "var(--green)" : "var(--ink-2)" }}>
          {state.preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={state.preview} alt={`${label.title} photo`} style={{ width: 84, height: 84, objectFit: "cover" }} />
          ) : done ? <TickIcon size={32} /> : <CameraIcon size={32} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p className="pub-small pub-muted">Photo {n} of 5</p>
          <p style={{ fontWeight: 700, fontSize: 19 }}>{label.title}</p>
          <p className="pub-small pub-muted">{label.hint}</p>
          {done && <p style={{ fontWeight: 700, color: "var(--green)", display: "flex", gap: 6, alignItems: "center" }}><TickIcon size={18} /> Saved</p>}
          {state.status === "uploading" && <p style={{ fontWeight: 700, color: "var(--navy)" }}>Uploading...</p>}
          {failed && <p className="pub-error"><AlertIcon size={20} />{state.error ?? "Didn't upload. Tap to try again."}</p>}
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
        onClick={() => (failed && onRetry ? onRetry() : input.current?.click())}
        className={`pub-btn pub-btn-block ${done ? "pub-btn-outline pub-btn-sm" : ""}`}
        style={{ marginTop: 14 }}
      >
        {done ? "Retake photo" : failed ? "Try again" : <><CameraIcon size={22} /> Take photo</>}
      </button>
    </div>
  );
}

export default function TripFlow({ token, kind, savedSlots, odometerOut }: TripFlowProps) {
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
    if (missing.length) {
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
      router.refresh();
    } catch {
      setError("No signal. Your photos are saved; move to where you have signal and press the button again.");
      setPending(false);
    }
  }

  const isOut = kind === "check_out";
  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 className="pub-h3">Step 1: Five photos of the bus</h2>
        <p style={{ fontWeight: 700 }} aria-live="polite">{5 - missing.length} of 5 photos added</p>
        <div className="pub-notice pub-notice-amber"><p>
          These photos are the record of the bus&apos;s condition and fuel {isOut ? "when you returned it" : "when you took it"}, if
          there&apos;s ever a question about damage or fuel. Please photograph the bus, not people.
        </p></div>
        {SLOTS.map((slot, i) => (
          <PhotoSlot
            key={slot}
            slot={slot}
            n={i + 1}
            state={slots[slot]}
            onPick={(f) => upload(slot, f)}
            onRetry={lastFile.current[slot] ? () => upload(slot, lastFile.current[slot]!) : undefined}
          />
        ))}
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <h2 className="pub-h3">Step 2: {isOut ? "After your trip" : "Before you drive"}</h2>
        <div>
          <label htmlFor="odometer" className="pub-label">Odometer reading (km)</label>
          <p className="pub-hint">
            The number on the dashboard, in whole kilometres.
            {isOut && odometerOut !== null ? ` At check-in it read ${odometerOut.toLocaleString("en-AU")} km.` : ""}
          </p>
          <input
            id="odometer"
            value={odometer}
            onChange={(e) => setOdometer(e.target.value)}
            inputMode="numeric"
            pattern="[0-9 ,]*"
            autoComplete="off"
            className="pub-input pub-num"
            style={{ fontSize: 22, fontWeight: 700, maxWidth: 260 }}
            placeholder="e.g. 123456"
          />
        </div>
        {isOut && <YesNo id="fuel" label="Is the fuel tank full?" value={fuelFull} onChange={setFuelFull} />}
        {isOut && <YesNo id="clean" label="Is the bus clean inside?" value={busCleaned} onChange={setBusCleaned} />}
        <YesNo id="damage" label={isOut ? "Any damage or problems during the trip?" : "Any damage or problems with the bus?"} value={damage} onChange={setDamage} />
        {damage && (
          <div>
            <label htmlFor="damageNotes" className="pub-label">What and where?</label>
            <textarea id="damageNotes" value={damageNotes} onChange={(e) => setDamageNotes(e.target.value)} rows={3} maxLength={2000} className="pub-input" style={{ resize: "vertical" }} />
            <p className="pub-hint" style={{ marginTop: 6 }}>The Lions team will see this straight away, with your photos.</p>
          </div>
        )}
      </section>

      {error && <div className="pub-notice pub-notice-red" role="alert"><AlertIcon /><p style={{ fontWeight: 700 }}>{error}</p></div>}
      <button type="submit" disabled={pending || uploading} className="pub-btn pub-btn-block">
        {pending ? "Sending..." : uploading ? "Waiting for photos..." : isOut ? "Check out and finish" : "Check in"}
      </button>
    </form>
  );
}
