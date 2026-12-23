"use client";

import { useState, useEffect } from "react";
import React from "react";
import { useRouter } from "next/navigation";
import type { PricingZone } from "@/lib/queries/home";
import type { BookingResult, ConditionsInfo } from "./BookingWizard";
import { fmtDateLong } from "./Calendar";
import {
  bookingSchema,
  staffBookingSchema,
  parseStaffBooking,
  fieldErrors,
  LICENCE_STATES,
  LICENCE_STATE_LABELS,
  formatAuMobile,
  MAX_ADDITIONAL_DRIVERS,
  type BookingInput,
} from "@/lib/validation/booking";
import TimeSelect from "./TimeSelect";
import { pickupWindow, hireWindowError, checkKeyPickup, type HireWindows } from "@/lib/hours";
import type { PendingDetails } from "./CompleteDetails";
import KeyPickupPicker from "./KeyPickupPicker";
import { keyIsFree, keyShortage, keySpan, type KeySupply } from "@/lib/key-supply";
import type { StaffSource } from "@/lib/validation/booking";
import { normaliseCustomerCode, rateFor, type Category } from "@/lib/category";
import { daysInclusive, fmtWallTime, nowInMelbourne } from "@/lib/time";

function SectionHeader({ title }: { title: string }) {
  return <h2 className="wiz-h2" style={{ marginBottom: 18 }}>{title}</h2>;
}

const ON_FILE_HINT = "Already given. Leave blank to keep it, or type a new one.";
const LICENCE_ADDRESS_HINT = "Check it matches the address on the licence.";
// An unrecognised autocomplete token: browsers then don't offer saved addresses
// (plain "off" is ignored by Chrome for address-like fields).
const NO_AUTOFILL = "licence-address";

function Field({ id, label, required, hint, error, children }: {
  id: string; label: string; required?: boolean; hint?: string; error?: string; children: React.ReactNode;
}) {
  return (
    <div id={`field-${id}`}>
      <label htmlFor={id} className="field-label">
        {label}{!required && <span style={{ color: "var(--d-ink-2, #5E6470)", fontWeight: 400 }}> (optional)</span>}
      </label>
      {hint && <p className="field-hint">{hint}</p>}
      {children}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}

interface Props {
  selectedDates: string[];
  zoneId: string;
  zones: PricingZone[];
  initialConditions: ConditionsInfo;
  windows: HireWindows;
  /** Keys out or promised. Left out when filling in the rest of a booking: its dates are already held. */
  keySupply?: KeySupply;
  staffSource?: StaffSource;
  /** Filling in the rest of a WAW booking taken with only dates, a name and a mobile. Its dates and times are fixed here. */
  complete?: PendingDetails;
  onBack: () => void;
  /** Called without a result when `complete` was saved. */
  onConfirmed: (result?: BookingResult) => void;
}

type ExtraDriver = {
  name: string; mobile: string; address: string; licenceNumber: string; licenceState: string;
  day: string; month: string; year: string; ageConfirmed: boolean;
};
const EMPTY_DRIVER: ExtraDriver = {
  name: "", mobile: "", address: "", licenceNumber: "", licenceState: "", day: "", month: "", year: "", ageConfirmed: false,
};
const DRIVER_KEYS = ["name", "mobile", "licenceState", "licenceNumber", "licenceExpiry", "address", "ageConfirmed"];
const expiryOf = (day: string, month: string, year: string) =>
  day && month && year ? `${year}-${month}-${day.padStart(2, "0")}` : "";

const FIELD_ORDER = [
  "zoneId",
  "endDate",
  "customerCode", "organisation", "contactName", "contactMobile", "contactEmail", "contactAddress",
  "driverName", "driverMobile", "licenceState", "licenceNumber", "licenceExpiry", "driverAddress", "ageConfirmed",
  "additionalDrivers",
  ...Array.from({ length: MAX_ADDITIONAL_DRIVERS }, (_, i) => DRIVER_KEYS.map((k) => `additionalDrivers.${i}.${k}`)).flat(),
  "pickupTime", "returnTime", "keyPickup", "keyShortage", "destination", "conditionsAccepted",
];

export default function Step2Details({
  selectedDates, zoneId, zones, initialConditions, windows, keySupply, staffSource, complete, onBack, onConfirmed,
}: Props) {
  const staffMode = !!staffSource;
  // Copying an old paper form: phone, address, driver and licence details may be missing.
  const paper = staffSource === "paper";
  // WAW holding the bus for a caller: only the name and mobile are needed now, the rest before the key goes out.
  const hold = staffSource === "waw" && !complete;
  const loose = paper || hold;
  const router = useRouter();
  const sortedDates = [...selectedDates].sort();
  const startDate = sortedDates[0];
  const endDate = sortedDates[sortedDates.length - 1];
  const zone = zones.find((z) => z.id === zoneId);

  const [conditions, setConditions] = useState(initialConditions);
  const [noSmartphone, setNoSmartphone] = useState(false);

  // Section A — you
  const [organisation, setOrganisation] = useState(complete?.organisation ?? "");
  const [contactName, setContactName] = useState(complete?.contactName ?? "");
  const [contactMobile, setContactMobile] = useState(complete ? formatAuMobile(complete.contactMobile) : "");
  const [contactEmail, setContactEmail] = useState(complete?.contactEmail ?? "");
  const [contactAddress, setContactAddress] = useState("");
  const [customerCode, setCustomerCode] = useState(complete?.customerCode ?? "");
  /** The organisation the code belongs to, once checked; its name replaces whatever was typed. */
  const [codeOrg, setCodeOrg] = useState<{ code: string; name: string; category: Category; isInvoicedOrg: boolean } | null>(null);
  const [codeChecking, setCodeChecking] = useState(false);
  const clearCodeError = () => setErrors((e) => { const next = { ...e }; delete next.customerCode; return next; });

  // Section B — driver
  const expiry = (complete?.licenceExpiry ?? "").split("-");
  const [driverName, setDriverName] = useState(complete?.driverName ?? "");
  const [driverMobile, setDriverMobile] = useState(complete?.driverMobile ? formatAuMobile(complete.driverMobile) : "");
  const [licenceState, setLicenceState] = useState(complete?.licenceState ?? "");
  const [licenceNumber, setLicenceNumber] = useState("");
  const [licenceDay, setLicenceDay] = useState(expiry[2] ? String(Number(expiry[2])) : "");
  const [licenceMonth, setLicenceMonth] = useState(expiry[1] ?? "");
  const [licenceYear, setLicenceYear] = useState(expiry[0] ?? "");
  const [driverAddress, setDriverAddress] = useState("");
  const [isDriver, setIsDriver] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(complete?.ageConfirmed ?? false);
  const [extraDrivers, setExtraDrivers] = useState<ExtraDriver[]>([]);
  const maxExtra = MAX_ADDITIONAL_DRIVERS - (complete?.extraDrivers.length ?? 0);
  // Already given at booking: WAW can't see it, and a blank keeps it. A different driver needs their own.
  const sameDriver = !complete?.driverName || driverName.trim().toLowerCase() === complete.driverName.trim().toLowerCase();
  const onFile: Record<string, boolean> = {
    contactAddress: !!complete?.onFile.contactAddress,
    driverAddress: !!complete?.onFile.driverAddress && sameDriver,
    licenceNumber: !!complete?.onFile.licenceNumber && sameDriver,
  };
  const updateExtra = (i: number, patch: Partial<ExtraDriver>) =>
    setExtraDrivers((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  // Section C — trip
  const pick = pickupWindow(windows, startDate);
  const within = (t: string, from: string, to: string) => (t < from ? from : t > to ? to : t);
  const [pickupTime, setPickupTime] = useState(complete?.pickupTime ?? (pick ? within("09:00", pick.from, pick.to) : ""));
  const [returnTime, setReturnTime] = useState(complete?.returnTime ?? within("17:00", windows.returnFrom, windows.returnTo));
  const [destination, setDestination] = useState(complete?.destination ?? "");
  // Out-of-hours pick-up: when the hirer will collect the key from WAW ("YYYY-MM-DDTHH:MM").
  const [keyPickup, setKeyPickup] = useState("");
  // No key would be free: hirers have to change something; staff are warned and can book anyway.
  const [keyShortageOk, setKeyShortageOk] = useState(false);
  const clearKeyShortage = () => setErrors(({ keyShortage: _, ...rest }) => rest);
  const period = { startDate, endDate, pickupTime, returnTime };
  const noKey = keySupply ? keyShortage(keySupply, period, {
    keyPickup: keyPickup.split("T")[1] ? keyPickup : null, now: staffMode ? undefined : nowInMelbourne(),
  }) : null;

  const [conditionsAccepted, setConditionsAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [datesTaken, setDatesTaken] = useState(false);

  // "I am the driver": copy the booker's name, mobile and address and keep them in step while ticked.
  // The address stays editable (the hint asks to check it against the licence, a Lions ask:
  // a home address can differ from the licence one). Unticking leaves the copied values to edit.
  useEffect(() => {
    if (!isDriver) return;
    setDriverName(contactName);
    setDriverMobile(contactMobile);
    // A blank contact address may be one that's on file: don't wipe the driver's with it.
    if (contactAddress || !complete) setDriverAddress(contactAddress);
  }, [isDriver, contactName, contactMobile, contactAddress, complete]);

  // A code given at booking: show its organisation and rate straight away.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (complete?.customerCode) void checkCustomerCode(); }, []);

  async function checkCustomerCode() {
    const code = normaliseCustomerCode(customerCode);
    if (!code) { setCodeOrg(null); clearCodeError(); return; }
    if (codeOrg?.code.toUpperCase() === code) return;
    setCodeChecking(true);
    try {
      const res = await fetch(`/api/bookings/lookup?code=${encodeURIComponent(code)}`);
      if (res.ok) {
        const data = await res.json();
        setCodeOrg({ code: data.code, name: data.name, category: data.category, isInvoicedOrg: !!data.isInvoicedOrg });
        setOrganisation(data.name);
        clearCodeError();
      } else {
        setCodeOrg(null);
        setErrors((e) => ({
          ...e,
          customerCode: res.status === 429
            ? "Too many tries. Please wait a few minutes."
            : "We don't recognise that customer code. Check it with your organisation, or leave it blank.",
        }));
      }
    } catch {
      // Network trouble: the server checks the code again when the booking is sent.
    } finally {
      setCodeChecking(false);
    }
  }

  // What the booking will cost, worked out the same way as createBooking(): the category's day
  // rate x days, inclusive. Without a checked code it's the standard (Cat B) rate.
  const hireDays = startDate && endDate ? daysInclusive(startDate, endDate) : 0;
  const totalCategory: Category = codeOrg?.category ?? "b";
  const total = zone ? rateFor(totalCategory, zone) * hireDays : null;
  const totalNote = totalCategory === "c"
    ? "No charge."
    : codeOrg?.isInvoicedOrg
      ? `${codeOrg.name} will be invoiced. Nothing to pay at pick-up.`
      : `${staffMode ? "The hirer pays" : "Paid"} at WAW when ${staffMode ? "they pick" : "you pick"} up the key.`;

  const codeHint = (() => {
    if (!codeOrg) return null;
    const rate = codeOrg.category === "c"
      ? "No charge"
      : codeOrg.category === "a" ? `Community rate${zone ? `, $${zone.rateA} a day` : ""}` : `Standard rate${zone ? `, $${zone.rateB} a day` : ""}`;
    return `${codeOrg.name}: ${rate}${codeOrg.isInvoicedOrg && codeOrg.category !== "c" ? ". Your organisation will be invoiced" : ""}.`;
  })();

  function buildPayload(): BookingInput {
    const licenceExpiry = expiryOf(licenceDay, licenceMonth, licenceYear);
    return {
      startDate, endDate, pickupTime, returnTime, keyPickup, zoneId, destination,
      organisation, customerCode, contactName, contactMobile, contactEmail, contactAddress,
      driverName, driverMobile, driverAddress,
      licenceNumber, licenceState: licenceState as BookingInput["licenceState"], licenceExpiry,
      ageConfirmed: ageConfirmed as true,
      additionalDrivers: extraDrivers.map((x) => ({
        name: x.name, mobile: x.mobile, address: x.address, licenceNumber: x.licenceNumber,
        licenceState: x.licenceState as BookingInput["licenceState"],
        licenceExpiry: expiryOf(x.day, x.month, x.year), ageConfirmed: x.ageConfirmed as true,
      })),
      conditionsAccepted: conditionsAccepted as true,
      conditionsVersionId: conditions.id,
    };
  }

  function showErrors(errs: Record<string, string>) {
    setErrors(errs);
    const first = FIELD_ORDER.find((k) => errs[k]);
    if (first) document.getElementById(`field-${first}`)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setDatesTaken(false);

    const payload = buildPayload();
    if (complete) {
      const check = staffBookingSchema.safeParse(payload);
      const errs = check.success ? {} : fieldErrors(check.error);
      for (const k of Object.keys(onFile)) {
        if (onFile[k] && !String(payload[k as keyof BookingInput] ?? "").trim()) delete errs[k];
      }
      if (errs.zoneId) errs.zoneId = "Choose where they're going";
      if (Object.keys(errs).length > 0) {
        showErrors(errs);
        setFormError("Please check the highlighted fields.");
        return;
      }
      await send(`/api/staff/bookings/${complete.id}/details`, payload);
      return;
    }
    const parsed = staffSource ? parseStaffBooking(staffSource, payload) : bookingSchema.safeParse(payload);
    const keyCheck = paper || !pickupTime
      ? null
      : checkKeyPickup(windows, payload, keyPickup, { required: !staffMode, now: staffMode ? undefined : nowInMelbourne() });
    const keyError: Record<string, string> | null = noKey && !(staffMode && keyShortageOk)
      ? { keyShortage: staffMode ? "No key would be free. Change the times, or tick to book anyway." : noKey }
      : keyCheck && !keyCheck.ok ? { keyPickup: keyCheck.message } : null;
    if (!parsed.success) {
      showErrors({ ...fieldErrors(parsed.error), ...keyError });
      setFormError("Please check the highlighted fields.");
      return;
    }
    const outside = hireWindowError(payload, windows, staffMode ? undefined : nowInMelbourne());
    if (outside) {
      showErrors({ [outside.field === "startDate" ? "pickupTime" : outside.field]: outside.message });
      setFormError("Please check the highlighted fields.");
      return;
    }
    if (keyError) {
      showErrors(keyError);
      setFormError("Please check the highlighted fields.");
      return;
    }
    await send(staffMode ? "/api/staff/bookings" : "/api/bookings", staffSource ? { ...payload, source: staffSource, noSmartphone, keyShortageOk } : payload);
  }

  async function send(url: string, body: unknown) {
    setErrors({});
    setSubmitting(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error ?? "Something went wrong. Please try again.");
        if (data.fieldErrors) showErrors(data.fieldErrors);
        if (data.code === "conditions_changed" && data.conditions) {
          setConditions(data.conditions);
          setConditionsAccepted(false);
          document.getElementById("field-conditionsAccepted")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
        }
        if (data.code === "unavailable") setDatesTaken(true);
        return;
      }
      onConfirmed(complete ? undefined : data as BookingResult);
    } catch {
      setFormError("Something went wrong. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const days31 = Array.from({ length: 31 }, (_, i) => String(i + 1));
  const months = ["01","02","03","04","05","06","07","08","09","10","11","12"];
  const monthNames = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const years = Array.from({ length: 12 }, (_, i) => String(new Date().getFullYear() + i));

  const grid2: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 };

  // WAW holds need the times, so this card sits above the optional driver details for them.
  const tripCard = (
    <div className="card">
      <SectionHeader title={complete ? "Destination" : "Your trip"} />
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {!complete && <div style={grid2}>
          <Field id="pickupTime" label={`Pick-up time, ${fmtDateLong(startDate)}`} required error={errors.pickupTime}>
            <TimeSelect id="pickupTime" value={pickupTime} onChange={(t) => { setPickupTime(t); clearKeyShortage(); }} invalid={!!errors.pickupTime}
              from={pick?.from} to={pick?.to} placeholder="Select time" />
          </Field>
          <Field id="returnTime" label={`Drop-off time, ${fmtDateLong(endDate)}`} required error={errors.returnTime}>
            <TimeSelect id="returnTime" value={returnTime} onChange={(t) => { setReturnTime(t); clearKeyShortage(); }} invalid={!!errors.returnTime}
              from={windows.returnFrom} to={windows.returnTo} />
          </Field>
        </div>}
        {!paper && !complete && <KeyPickupPicker windows={windows} startDate={startDate} pickupTime={pickupTime} value={keyPickup}
          onChange={(v) => { setKeyPickup(v); setErrors(({ keyPickup: _, ...rest }) => rest); }} error={errors.keyPickup} staffMode={staffMode}
          isFree={staffMode || !keySupply ? undefined : (k) => keyIsFree(keySupply, keySpan(keySupply.windows, period, k))} />}
        {/* The server's answer covers a key taken by another booking while this form was open. */}
        {!complete && (noKey || errors.keyShortage) && (
          <div id="field-keyShortage" className="wiz-key-early" role="alert">
            <p style={{ fontWeight: 700, fontSize: 19, margin: 0 }}>No key free</p>
            <p style={{ margin: "6px 0 0" }}>{noKey ?? errors.keyShortage}</p>
            {staffMode && (
              <label className="checkbox-label" style={{ fontSize: 16, marginTop: 12 }}>
                <input type="checkbox" checked={keyShortageOk} onChange={(e) => setKeyShortageOk(e.target.checked)} className="form-checkbox" />
                <span>Book it anyway. I&apos;ll make sure they have a key.</span>
              </label>
            )}
          </div>
        )}
        <Field id="destination" label="Destination" required={!hold} error={errors.destination}>
          <input id="destination" className="form-input form-input-lg" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Town or venue" aria-invalid={!!errors.destination || undefined} />
        </Field>
      </div>
    </div>
  );

  return (
    <form onSubmit={handleSubmit} noValidate style={{ display: "flex", flexDirection: "column", gap: 20 }}>

      {/* Booking summary strip */}
      <div className="wiz-summary">
        <div>
          <b>{fmtDateLong(startDate)}</b>
          {endDate !== startDate && <> to <b>{fmtDateLong(endDate)}</b></>}
          <span style={{ display: "block" }}>
            {complete ? `Pick up ${fmtWallTime(pickupTime)}, drop off ${fmtWallTime(returnTime)}` : zone?.zoneName ?? "Destination to be confirmed"}
          </span>
        </div>
        {!complete && <button type="button" onClick={onBack}>Change</button>}
      </div>

      {hold && (
        <p className="wiz-sub" style={{ margin: 0 }}>
          Taking a call? <strong>The contact name, mobile and times are enough to hold the bus.</strong> Everything
          else is optional for now, but it must be filled in before the key is handed over.
        </p>
      )}

      {/* Section A */}
      <div className="card">
        <SectionHeader title={staffMode ? "Hirer's details" : "Your details"} />
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <Field id="customerCode" label="Customer code" error={errors.customerCode}
            hint="Only for groups given a code by the Alpine Community Bus team. Leave blank if you don't have one.">
            <input id="customerCode" className="form-input form-input-lg" value={customerCode}
              onChange={(e) => { setCustomerCode(e.target.value.toUpperCase()); if (codeOrg) setCodeOrg(null); }}
              onBlur={checkCustomerCode} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              style={{ textTransform: "uppercase", maxWidth: 260 }} maxLength={20}
              aria-invalid={!!errors.customerCode || undefined} />
            {codeChecking && <p className="wiz-sub">Checking the code…</p>}
            {codeHint && <p className="wiz-ok">{codeHint}</p>}
          </Field>
          <Field id="organisation" label="Organisation or group" error={errors.organisation}
            hint={codeOrg ? "Filled in from your customer code." : "Leave blank if you're booking as an individual."}>
            <input id="organisation" className="form-input form-input-lg" value={organisation} onChange={(e) => setOrganisation(e.target.value)}
              readOnly={!!codeOrg} autoComplete="organization" placeholder="e.g. Myrtleford Senior Citizens" />
          </Field>
          <Field id="contactName" label="Contact name" required error={errors.contactName}>
            <input id="contactName" className="form-input form-input-lg" value={contactName} onChange={(e) => setContactName(e.target.value)} autoComplete="name" aria-invalid={!!errors.contactName || undefined} />
          </Field>
          <div style={grid2}>
            <Field id="contactMobile" label={paper ? "Phone" : "Mobile"} required={!paper} error={errors.contactMobile}>
              <input id="contactMobile" className="form-input form-input-lg" type="tel" inputMode="tel" value={contactMobile} onChange={(e) => setContactMobile(e.target.value)} autoComplete="tel" placeholder="04XX XXX XXX" aria-invalid={!!errors.contactMobile || undefined} />
            </Field>
            <Field id="contactEmail" label="Email" required={!staffMode} error={errors.contactEmail}
              hint={staffMode ? `If the hirer has no email, leave this blank and the confirmation comes to your ${staffSource === "waw" ? "WAW " : ""}login email.` : undefined}>
              <input id="contactEmail" className="form-input form-input-lg" type="email" inputMode="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} autoComplete={staffMode ? "off" : "email"} placeholder="name@example.com" aria-invalid={!!errors.contactEmail || undefined} />
            </Field>
          </div>
          <Field id="contactAddress" label="Address" required={!loose} hint={onFile.contactAddress ? ON_FILE_HINT : undefined} error={errors.contactAddress}>
            <input id="contactAddress" className="form-input form-input-lg" value={contactAddress}
              onChange={(e) => setContactAddress(e.target.value)}
              autoComplete="street-address" placeholder="Street, town, postcode" aria-invalid={!!errors.contactAddress || undefined} />
          </Field>
        </div>
      </div>

      {hold && tripCard}

      {/* Section B */}
      <div className="card">
        <SectionHeader title="Driver" />
        <p className="wiz-sub" style={{ marginTop: -8 }}>
          A standard car licence is enough for this bus. <strong>Australian or New Zealand licences only.</strong>
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <label className="checkbox-label" style={{ fontSize: 17 }}>
            <input type="checkbox" checked={isDriver} onChange={(e) => setIsDriver(e.target.checked)} className="form-checkbox" />
            <span style={{ fontWeight: 600 }}>{staffMode ? "The hirer is the driver" : "I am the driver"}</span>
          </label>
          <div style={grid2}>
            <Field id="driverName" label="Driver's full name" required={!loose} hint={paper ? "Leave blank if the contact is the driver." : undefined} error={errors.driverName}>
              <input id="driverName" className="form-input form-input-lg" value={driverName} onChange={(e) => setDriverName(e.target.value)} aria-invalid={!!errors.driverName || undefined} />
            </Field>
            <Field id="driverMobile" label={paper ? "Driver's phone" : "Driver's mobile"} required={!loose} error={errors.driverMobile}>
              <input id="driverMobile" className="form-input form-input-lg" type="tel" inputMode="tel" value={driverMobile} onChange={(e) => setDriverMobile(e.target.value)} placeholder="04XX XXX XXX" aria-invalid={!!errors.driverMobile || undefined} />
            </Field>
          </div>
          <div style={grid2}>
            <Field id="licenceState" label="Licence issued in" required={!loose} error={errors.licenceState}>
              <select id="licenceState" className="form-input form-input-lg select-menu" value={licenceState} onChange={(e) => setLicenceState(e.target.value)} aria-invalid={!!errors.licenceState || undefined}>
                <option value="">Select state or country</option>
                {LICENCE_STATES.map((s) => <option key={s} value={s}>{LICENCE_STATE_LABELS[s]}</option>)}
              </select>
            </Field>
            <Field id="licenceNumber" label="Licence number" required={!loose} hint={onFile.licenceNumber ? ON_FILE_HINT : undefined} error={errors.licenceNumber}>
              <input id="licenceNumber" className="form-input form-input-lg" value={licenceNumber} onChange={(e) => setLicenceNumber(e.target.value)}
                autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-invalid={!!errors.licenceNumber || undefined} />
            </Field>
          </div>
          <Field id="licenceExpiry" label="Licence expiry" required={!loose} error={errors.licenceExpiry}>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.4fr) minmax(0, 1.25fr)", gap: 6, maxWidth: 380 }}>
              <select aria-label="Expiry day" id="licenceExpiry" className="form-input form-input-lg select-menu select-menu-sm" value={licenceDay} onChange={(e) => setLicenceDay(e.target.value)}>
                <option value="">Day</option>
                {days31.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select aria-label="Expiry month" className="form-input form-input-lg select-menu select-menu-sm" value={licenceMonth} onChange={(e) => setLicenceMonth(e.target.value)}>
                <option value="">Month</option>
                {months.map((m, i) => <option key={m} value={m}>{monthNames[i]}</option>)}
              </select>
              <select aria-label="Expiry year" className="form-input form-input-lg select-menu select-menu-sm" value={licenceYear} onChange={(e) => setLicenceYear(e.target.value)}>
                <option value="">Year</option>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          </Field>
          <Field id="driverAddress" label="Address" required={!loose} hint={onFile.driverAddress ? ON_FILE_HINT : LICENCE_ADDRESS_HINT} error={errors.driverAddress}>
            <input id="driverAddress" className="form-input form-input-lg" value={driverAddress}
              onChange={(e) => setDriverAddress(e.target.value)}
              autoComplete={NO_AUTOFILL} placeholder="Street, town, postcode" aria-invalid={!!errors.driverAddress || undefined} />
          </Field>
          <div id="field-ageConfirmed">
            <label className="checkbox-label">
              <input type="checkbox" checked={ageConfirmed} onChange={(e) => setAgeConfirmed(e.target.checked)} className="form-checkbox" />
              <span>I confirm the driver is 21 years of age or older</span>
            </label>
            {errors.ageConfirmed && <p className="field-error" role="alert">{errors.ageConfirmed}</p>}
          </div>
        </div>
      </div>

      {/* Additional drivers */}
      <div className="card">
        <SectionHeader title="Other drivers" />
        <p className="wiz-sub" style={{ marginTop: -8 }}>
          {complete?.extraDrivers.length
            ? <>Already on the booking: {complete.extraDrivers.join(", ")}.{maxExtra > 0 ? ` You can add ${maxExtra} more.` : ""}</>
            : <>Anyone else who will drive the bus, up to {MAX_ADDITIONAL_DRIVERS}. Leave this empty if there&apos;s only one driver.</>}
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          {extraDrivers.map((x, i) => {
            const id = (k: string) => `additionalDrivers.${i}.${k}`;
            const err = (k: string) => errors[id(k)];
            return (
              <fieldset key={i} className="wiz-extra">
                <legend>Driver {i + 2}</legend>
                <div style={grid2}>
                  <Field id={id("name")} label="Full name" required error={err("name")}>
                    <input id={id("name")} className="form-input form-input-lg" value={x.name} onChange={(e) => updateExtra(i, { name: e.target.value })} aria-invalid={!!err("name") || undefined} />
                  </Field>
                  <Field id={id("mobile")} label="Mobile" required error={err("mobile")}>
                    <input id={id("mobile")} className="form-input form-input-lg" type="tel" inputMode="tel" value={x.mobile} onChange={(e) => updateExtra(i, { mobile: e.target.value })} placeholder="04XX XXX XXX" aria-invalid={!!err("mobile") || undefined} />
                  </Field>
                </div>
                <div style={grid2}>
                  <Field id={id("licenceState")} label="Licence issued in" required error={err("licenceState")}>
                    <select id={id("licenceState")} className="form-input form-input-lg select-menu" value={x.licenceState} onChange={(e) => updateExtra(i, { licenceState: e.target.value })} aria-invalid={!!err("licenceState") || undefined}>
                      <option value="">Select state or country</option>
                      {LICENCE_STATES.map((s) => <option key={s} value={s}>{LICENCE_STATE_LABELS[s]}</option>)}
                    </select>
                  </Field>
                  <Field id={id("licenceNumber")} label="Licence number" required error={err("licenceNumber")}>
                    <input id={id("licenceNumber")} className="form-input form-input-lg" value={x.licenceNumber} onChange={(e) => updateExtra(i, { licenceNumber: e.target.value })}
                      autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-invalid={!!err("licenceNumber") || undefined} />
                  </Field>
                </div>
                <Field id={id("licenceExpiry")} label="Licence expiry" required error={err("licenceExpiry")}>
                  <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.4fr) minmax(0, 1.25fr)", gap: 6, maxWidth: 380 }}>
                    <select aria-label="Expiry day" id={id("licenceExpiry")} className="form-input form-input-lg select-menu select-menu-sm" value={x.day} onChange={(e) => updateExtra(i, { day: e.target.value })}>
                      <option value="">Day</option>
                      {days31.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <select aria-label="Expiry month" className="form-input form-input-lg select-menu select-menu-sm" value={x.month} onChange={(e) => updateExtra(i, { month: e.target.value })}>
                      <option value="">Month</option>
                      {months.map((m, mi) => <option key={m} value={m}>{monthNames[mi]}</option>)}
                    </select>
                    <select aria-label="Expiry year" className="form-input form-input-lg select-menu select-menu-sm" value={x.year} onChange={(e) => updateExtra(i, { year: e.target.value })}>
                      <option value="">Year</option>
                      {years.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                </Field>
                <Field id={id("address")} label="Address" required hint={LICENCE_ADDRESS_HINT} error={err("address")}>
                  <input id={id("address")} className="form-input form-input-lg" value={x.address} onChange={(e) => updateExtra(i, { address: e.target.value })} autoComplete={NO_AUTOFILL} placeholder="Street, town, postcode" aria-invalid={!!err("address") || undefined} />
                </Field>
                <div id={`field-${id("ageConfirmed")}`}>
                  <label className="checkbox-label">
                    <input type="checkbox" checked={x.ageConfirmed} onChange={(e) => updateExtra(i, { ageConfirmed: e.target.checked })} className="form-checkbox" />
                    <span>I confirm this driver is 21 years of age or older</span>
                  </label>
                  {err("ageConfirmed") && <p className="field-error" role="alert">{err("ageConfirmed")}</p>}
                </div>
                <button type="button" className="btn-secondary" style={{ alignSelf: "flex-start" }}
                  onClick={() => { setExtraDrivers((ds) => ds.filter((_, j) => j !== i)); setErrors({}); }}>
                  Remove driver {i + 2}
                </button>
              </fieldset>
            );
          })}
          {extraDrivers.length < maxExtra && (
            <button type="button" className="btn-secondary" style={{ alignSelf: "flex-start" }}
              onClick={() => setExtraDrivers((ds) => [...ds, { ...EMPTY_DRIVER }])}>
              Add {extraDrivers.length ? "another" : "a"} driver
            </button>
          )}
        </div>
      </div>

      {/* Section C */}
      {!hold && tripCard}

      {/* No smartphone (staff bookings only) */}
      {staffMode && !complete && (
        <div className="card" id="field-noSmartphone">
          <label className="checkbox-label" style={{ fontSize: 16 }}>
            <input type="checkbox" checked={noSmartphone} onChange={(e) => setNoSmartphone(e.target.checked)} className="form-checkbox" />
            <span>
              <span style={{ fontWeight: 700 }}>No smartphone</span>
              <span style={{ display: "block", fontSize: 15, color: "var(--text-muted, #5E6470)", marginTop: 4 }}>
                Tick if the hirer can&apos;t do the pick-up and drop-off photos at the bus. The portal will mark the bus
                out at the pick-up time and back at the return time by itself.
              </span>
            </span>
          </label>
        </div>
      )}

      {/* Conditions of Use */}
      <div className="card">
        <SectionHeader title="Conditions of use" />
        <div tabIndex={0} aria-label="Conditions of use" className="wiz-conditions">
          {conditions.content}
        </div>
        <div id="field-conditionsAccepted">
          <label className="checkbox-label" style={{ fontSize: 16 }}>
            <input type="checkbox" checked={conditionsAccepted} onChange={(e) => setConditionsAccepted(e.target.checked)} className="form-checkbox" />
            <span style={{ fontWeight: 700 }}>{staffSource === "paper" ? "The hirer signed the paper booking form" : staffMode ? "The hirer has read and agrees to the conditions of use" : "I agree to the conditions of use"}</span>
          </label>
          {hold && <p className="field-hint" style={{ marginTop: 6 }}>This can wait until they collect the key.</p>}
          {errors.conditionsAccepted && <p className="field-error" role="alert">{errors.conditionsAccepted}</p>}
        </div>
      </div>

      {/* Errors */}
      {formError && (
        <div role="alert" className="wiz-errors">
          <p style={{ fontSize: 18, fontWeight: 700 }}>{formError}</p>
          {Object.keys(errors).length > 0 && (
            <ul>
              {FIELD_ORDER.filter((k) => errors[k]).map((k) => (
                <li key={k} style={{ marginBottom: 4 }}><a href={`#field-${k}`}>{errors[k]}</a></li>
              ))}
            </ul>
          )}
          {datesTaken && (
            <button type="button" className="btn-secondary" style={{ marginTop: 12 }} onClick={() => { router.refresh(); onBack(); }}>
              Choose different dates
            </button>
          )}
        </div>
      )}

      {total !== null && (
        <div className="wiz-total" aria-live="polite" id="booking-total">
          <span>
            <span style={{ display: "block", fontWeight: 600 }}>{staffMode ? "The hirer will owe" : "You will owe"}</span>
            <span style={{ color: "var(--d-ink-2)", fontSize: 17 }}>
              {hireDays} day{hireDays !== 1 ? "s" : ""}, {zone?.zoneName}
              {totalCategory === "a" ? ", community rate" : ""}. {totalNote}
            </span>
          </span>
          <span className="amt">${total}</span>
        </div>
      )}

      <div className="wiz-actions">
        <button type="button" onClick={onBack} className="btn-secondary">Back</button>
        <button type="submit" disabled={submitting} className="btn-primary">
          {complete ? (submitting ? "Saving…" : "Save details") : submitting ? "Booking…" : "Book the bus"}
        </button>
      </div>
    </form>
  );
}
