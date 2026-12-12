"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { shrinkImage } from "./shrink";
import { PHOTO_LABELS } from "@/lib/trip-messages";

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
    <div className="rounded-xl border p-3" style={{ borderColor: done ? "#1B4332" : state.status === "failed" ? "#B42318" : "#DDE1EA", background: done ? "#F1F8F4" : "#fff" }}>
      <div className="flex items-center gap-3">
        <div className="shrink-0 rounded-lg overflow-hidden bg-[#F5F6F8] flex items-center justify-center" style={{ width: 72, height: 72 }}>
          {state.preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={state.preview} alt={`${label.title} photo`} style={{ width: 72, height: 72, objectFit: "cover" }} />
          ) : (
            <span style={{ fontSize: 28 }} aria-hidden>{done ? "✓" : "📷"}</span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-[17px]">{label.title} {done && <span className="text-[#1B4332]">✓ saved</span>}</p>
          <p className="text-[14px] text-[#5E6470] leading-snug">{label.hint}</p>
          {state.status === "uploading" && <p className="text-[14px] text-brand-blue mt-1">Uploading…</p>}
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
        className={`${done ? "btn-secondary" : "btn-primary"} w-full mt-3`}
        style={{ minHeight: 48, fontSize: 16 }}
      >
        {done ? "Retake photo" : state.status === "failed" ? "Try again" : "Take photo"}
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
    <form onSubmit={submit} className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-[20px] font-bold text-brand-blue">1. Five photos of the bus</h2>
        <p className="text-[15px] text-[#3A3F4A] p-3 rounded-lg bg-[#FEF7E6]">
          These photos are the record of the bus&apos;s condition and fuel {isOut ? "when you returned it" : "when you took it"}, if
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

      <section className="space-y-4">
        <h2 className="text-[20px] font-bold text-brand-blue">2. {isOut ? "After your trip" : "Before you drive"}</h2>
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
          <p className="field-hint mt-1">
            Whole kilometres, as shown on the dashboard.
            {isOut && odometerOut !== null ? ` At check-in it read ${odometerOut.toLocaleString("en-AU")} km.` : ""}
          </p>
        </div>
        {isOut && <YesNo id="fuel" label="Is the fuel tank full?" value={fuelFull} onChange={setFuelFull} />}
        {isOut && <YesNo id="clean" label="Is the bus clean inside?" value={busCleaned} onChange={setBusCleaned} />}
        <YesNo id="damage" label={isOut ? "Any damage or problems during the trip?" : "Any damage or problems with the bus?"} value={damage} onChange={setDamage} />
        {damage && (
          <div>
            <label htmlFor="damageNotes" className="field-label">What and where?</label>
            <textarea id="damageNotes" value={damageNotes} onChange={(e) => setDamageNotes(e.target.value)} rows={3} maxLength={2000} className="form-input form-input-lg resize-y" />
            <p className="field-hint mt-1">The Lions team will see this straight away, with your photos.</p>
          </div>
        )}
      </section>

      {error && <p className="field-error" role="alert">{error}</p>}
      <button type="submit" disabled={pending || uploading} className="btn-primary btn-lg w-full">
        {pending ? "Sending…" : uploading ? "Waiting for photos…" : isOut ? "Check out and finish" : "Check in"}
      </button>
    </form>
  );
}
