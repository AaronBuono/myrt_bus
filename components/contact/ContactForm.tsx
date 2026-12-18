"use client";

import { useState } from "react";
import { contactSchema } from "@/lib/validation/contact";

type Field = "name" | "email" | "phone" | "reference" | "message";

export default function ContactForm({ initialReference = "" }: { initialReference?: string }) {
  const [values, setValues] = useState<Record<Field, string>>({
    name: "", email: "", phone: "", reference: initialReference, message: "",
  });
  const [website, setWebsite] = useState(""); // honeypot
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  const set = (k: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setProblem(null);
    const body = { ...values, website };
    const parsed = contactSchema.safeParse(body);
    if (!parsed.success) {
      const errs: Partial<Record<Field, string>> = {};
      for (const i of parsed.error.issues) {
        const k = i.path[0] as Field;
        if (k && !errs[k]) errs[k] = i.message;
      }
      setErrors(errs);
      return;
    }
    setErrors({});
    setPending(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSent(true);
        return;
      }
      if (data.fields) setErrors(data.fields);
      setProblem(data.error ?? "Something went wrong. Please try again.");
    } catch {
      setProblem("No connection. Please check your internet and try again.");
    }
    setPending(false);
  }

  if (sent) {
    return (
      <div role="status" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 style={{ fontFamily: "var(--d-serif)", fontSize: 26, margin: 0 }}>Message sent</h2>
        <p>Thank you, {values.name.trim().split(/\s+/)[0]}. We&apos;ll reply to {values.email.trim()}.</p>
      </div>
    );
  }

  const input = (k: Field, label: string, opts: { type?: string; autoComplete?: string; hint?: string; optional?: boolean } = {}) => (
    <div>
      <label htmlFor={`c-${k}`} className="field-label">
        {label}{opts.optional && <span style={{ fontWeight: 400 }}> (optional)</span>}
      </label>
      {opts.hint && <p className="field-hint">{opts.hint}</p>}
      <input
        id={`c-${k}`} name={k} type={opts.type ?? "text"} value={values[k]} onChange={set(k)}
        autoComplete={opts.autoComplete} className="form-input form-input-lg"
        aria-invalid={!!errors[k] || undefined} aria-describedby={errors[k] ? `c-${k}-err` : undefined}
      />
      {errors[k] && <p id={`c-${k}-err`} className="field-error">{errors[k]}</p>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {input("name", "Your name", { autoComplete: "name" })}
      {input("email", "Your email", { type: "email", autoComplete: "email", hint: "We'll reply to this address." })}
      {input("phone", "Phone", { type: "tel", autoComplete: "tel", optional: true })}
      {input("reference", "Booking reference", { optional: true, hint: "If it's about a booking. It starts with ACB-." })}
      <div>
        <label htmlFor="c-message" className="field-label">Your message</label>
        <textarea
          id="c-message" name="message" value={values.message} onChange={set("message")} rows={6}
          className="form-input form-input-lg" style={{ resize: "vertical", minHeight: 140 }}
          aria-invalid={!!errors.message || undefined} aria-describedby={errors.message ? "c-message-err" : undefined}
        />
        {errors.message && <p id="c-message-err" className="field-error">{errors.message}</p>}
      </div>
      {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label htmlFor="c-website">Website</label>
        <input id="c-website" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      {problem && <p className="field-error" role="alert">{problem}</p>}
      <button type="submit" disabled={pending} className="btn-primary" style={{ width: "100%" }}>
        {pending ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}
