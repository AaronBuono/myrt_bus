"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertIcon } from "@/components/pub/Icons";

export default function QrEntry() {
  const router = useRouter();
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await fetch("/api/trip/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.path) {
        router.push(data.path);
        return;
      }
      setError(data.error ?? "Something went wrong. Please try again.");
    } catch {
      setError("No connection. Move to where your phone has signal and try again.");
    }
    setPending(false);
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <label htmlFor="reference" className="pub-label">Your booking reference</label>
        <p className="pub-hint">It&apos;s in your confirmation email and starts with ACB-.</p>
        <input
          id="reference"
          value={reference}
          onChange={(e) => setReference(e.target.value.toUpperCase())}
          placeholder="ACB-"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="pub-input"
          style={{ letterSpacing: "0.08em", fontSize: 22, fontWeight: 700 }}
        />
      </div>
      {error && <div className="pub-notice pub-notice-red" role="alert"><AlertIcon /><p style={{ fontWeight: 700 }}>{error}</p></div>}
      <button type="submit" disabled={pending} className="pub-btn pub-btn-block">
        {pending ? "Checking..." : "Continue"}
      </button>
    </form>
  );
}
