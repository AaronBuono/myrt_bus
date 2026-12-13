"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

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
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div>
        <label htmlFor="reference" className="field-label">Your booking reference</label>
        <input
          id="reference"
          value={reference}
          onChange={(e) => setReference(e.target.value.toUpperCase())}
          placeholder="ACB-"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="form-input form-input-lg"
          style={{ letterSpacing: "0.08em" }}
        />
        <p className="field-hint" style={{ marginTop: 8 }}>It&apos;s in your confirmation email and starts with ACB-.</p>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button type="submit" disabled={pending} className="btn-primary" style={{ width: "100%" }}>
        {pending ? "Checking…" : "Continue"}
      </button>
    </form>
  );
}
