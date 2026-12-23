// Booking validation, shared by the booking wizard (client) and the API routes (server).
// Keep this file free of server-only imports.

import { z } from "zod";
import { daysInclusive, todayInMelbourne } from "@/lib/time";
import { normaliseCustomerCode, CUSTOMER_CODE } from "@/lib/category";

// ── Licence ─────────────────────────────────────────────────

export const LICENCE_STATES = ["VIC", "ACT", "NSW", "NT", "QLD", "SA", "TAS", "WA", "NZ"] as const;
export type LicenceState = (typeof LICENCE_STATES)[number];

export const LICENCE_STATE_LABELS: Record<LicenceState, string> = {
  VIC: "Victoria",
  ACT: "Australian Capital Territory",
  NSW: "New South Wales",
  NT: "Northern Territory",
  QLD: "Queensland",
  SA: "South Australia",
  TAS: "Tasmania",
  WA: "Western Australia",
  NZ: "New Zealand",
};

/** Trim, drop spaces/hyphens, uppercase. Formats vary by state and change, so only a loose check follows. */
export function normaliseLicenceNumber(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

/** "AB1234" → "ending 234". A full licence number doesn't belong in an email that can be forwarded. */
export function maskLicence(licenceNumber: string): string {
  const s = licenceNumber.trim();
  if (!s) return "not recorded"; // paper bookings may have none
  return s.length > 3 ? `ending ${s.slice(-3)}` : "on file";
}

const LICENCE_NUMBER = /^[A-Z0-9]{4,15}$/;

// ── Phone ───────────────────────────────────────────────────

/**
 * Normalises an Australian mobile to E.164 (+614XXXXXXXX).
 * Accepts 04XXXXXXXX, +614XXXXXXXX and 614XXXXXXXX, ignoring spaces, hyphens, dots and brackets.
 * Returns null if it isn't an AU mobile.
 */
export function normaliseAuMobile(input: string): string | null {
  const s = input.replace(/[\s\-().]/g, "");
  if (/^04\d{8}$/.test(s)) return `+61${s.slice(1)}`;
  if (/^\+614\d{8}$/.test(s)) return s;
  if (/^614\d{8}$/.test(s)) return `+${s}`;
  return null;
}

/** "+61412345678" → "0412 345 678" for display. */
export function formatAuMobile(e164: string | null | undefined): string {
  if (!e164) return "—";
  const m = /^\+614(\d{2})(\d{3})(\d{3})$/.exec(e164);
  return m ? `04${m[1]} ${m[2]} ${m[3]}` : e164;
}

// ── Field schemas ───────────────────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

// The regex alone lets "2028-06-31" through, which Postgres then rejects.
// zod v4 still runs this after the regex fails, so it must not throw on "" or junk.
const isRealDate = (v: string) => {
  const t = new Date(`${v}T00:00:00Z`);
  return !isNaN(t.getTime()) && t.toISOString().startsWith(v);
};

const isoDate = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .regex(ISO_DATE, `${label} is required`)
    .refine(isRealDate, `${label} isn't a real date`);

const time = (label: string) =>
  z.string({ message: `${label} is required` }).regex(HH_MM, `${label} is required`);

const requiredText = (label: string, max = 200) =>
  z.string({ message: `${label} is required` }).trim().min(1, `${label} is required`).max(max, `${label} is too long`);

const auMobile = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .transform((v, ctx) => {
      const n = normaliseAuMobile(v);
      if (!n) {
        ctx.addIssue({ code: "custom", message: `${label} must be an Australian mobile, e.g. 0412 345 678` });
        return z.NEVER;
      }
      return n;
    });

// ── Hire period ─────────────────────────────────────────────

const periodFields = {
  startDate: isoDate("Pick-up date"),
  endDate: isoDate("Drop-off date"),
  pickupTime: time("Pick-up time"),
  returnTime: time("Drop-off time"),
  /** "YYYY-MM-DDTHH:MM" (Melbourne): when the hirer collects the key, if WAW is closed at the pick-up. Checked against opening hours on the server. */
  keyPickup: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})?$/, "Choose when you'll collect the key").optional().or(z.literal("")),
};

type Period = { startDate: string; endDate: string; pickupTime: string; returnTime: string };

export const MAX_HIRE_DAYS = 14;

/** Public bookings and changes only (checked in the API routes, like "pick-up is in the past"). */
export function startsTooFarAhead(startDate: string, now = new Date()): boolean {
  return daysInclusive(todayInMelbourne(now), startDate) > 366;
}

function checkPeriod(d: Period, ctx: z.RefinementCtx) {
  if (!ISO_DATE.test(d.startDate) || !ISO_DATE.test(d.endDate)) return; // field errors already reported
  if (d.endDate < d.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "Drop-off date must be on or after the pick-up date" });
  } else if (d.endDate === d.startDate && d.returnTime <= d.pickupTime) {
    ctx.addIssue({ code: "custom", path: ["returnTime"], message: "Drop-off time must be after the pick-up time" });
  } else if (daysInclusive(d.startDate, d.endDate) > MAX_HIRE_DAYS) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: `The bus can be hired for up to ${MAX_HIRE_DAYS} days at a time` });
  }
}

/** Changing dates on an existing booking (manage page and admin). */
export const periodSchema = z.object(periodFields).superRefine(checkPeriod);
export type PeriodInput = z.input<typeof periodSchema>;

// ── Full booking ────────────────────────────────────────────

// Organisation is optional until Lions confirm otherwise. To make it mandatory,
// swap this for requiredText() and add an "Individual / no organisation" choice in Step2Details.
const organisation = z
  .string()
  .trim()
  .max(200, "Organisation name is too long")
  .optional()
  .transform((v) => (v ? v : null));

/** Optional customer code: blank → null. Whether it exists is checked on the server. */
const customerCode = z
  .string()
  .optional()
  .transform((v) => (v ? normaliseCustomerCode(v) : ""))
  .refine((v) => v === "" || CUSTOMER_CODE.test(v), "A customer code is 2 to 20 letters or numbers")
  .transform((v) => (v ? v : null));

const licenceNumber = z
  .string({ message: "Licence number is required" })
  .transform(normaliseLicenceNumber)
  .refine((v) => v.length > 0, "Licence number is required")
  .refine((v) => v.length === 0 || LICENCE_NUMBER.test(v), "Licence number should be 4–15 letters or numbers");
const licenceState = z.enum(LICENCE_STATES, { message: "Select where the licence was issued" });
const ageConfirmed = z.literal(true, { message: "Confirm the driver is 21 or older" });

export const MAX_ADDITIONAL_DRIVERS = 3;

/** An additional driver: the same details as the main driver. */
export const additionalDriverSchema = z.object({
  name: requiredText("Driver's full name", 120),
  mobile: auMobile("Driver's mobile"),
  address: requiredText("Driver's home address", 300),
  licenceNumber,
  licenceState,
  licenceExpiry: isoDate("Licence expiry date"),
  ageConfirmed,
});
export type AdditionalDriverInput = z.input<typeof additionalDriverSchema>;
export type AdditionalDriver = z.output<typeof additionalDriverSchema>;

const contactEmail = z
  .string({ message: "Email address is required" })
  .trim()
  .toLowerCase()
  .min(1, "Email address is required")
  .pipe(z.email("Enter a valid email address"));

/** WAW staff booking on a hirer's behalf: the hirer may have no email (the confirmation then goes to staff). */
const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address, or leave it blank");

// ── Paper bookings: old forms often lack details, so only who, when and where are required ──
// Blank text comes out as "" (stored as "", or NULL where the column allows it).

const optionalText = (label: string, max: number) =>
  z.string().trim().max(max, `${label} is too long`).optional().transform((v) => v ?? "");

/** Any phone number from the paper form: an Australian mobile is normalised, anything else kept as written. */
const optionalPhone = (label: string) =>
  z.string().trim().max(30, `${label} is too long`).optional().transform((v) => (v ? normaliseAuMobile(v) ?? v : ""));

const optionalLicenceNumber = z
  .string()
  .optional()
  .transform((v) => normaliseLicenceNumber(v ?? ""))
  .refine((v) => v.length === 0 || LICENCE_NUMBER.test(v), "Licence number should be 4–15 letters or numbers");

const optionalLicenceState = z
  .union([z.enum(LICENCE_STATES), z.literal("")], { message: "Select where the licence was issued" })
  .optional()
  .transform((v) => v ?? "");

const optionalDate = (label: string) =>
  z.string().optional().transform((v) => v ?? "")
    .refine((v) => v === "" || (ISO_DATE.test(v) && isRealDate(v)), `${label} isn't a real date`);

const requiredFields = {
  contactMobile: auMobile("Contact mobile"),
  contactAddress: requiredText("Contact address", 300),
  driverName: requiredText("Driver's full name", 120),
  driverMobile: auMobile("Driver's mobile"),
  driverAddress: requiredText("Driver's home address", 300),
  licenceNumber,
  licenceState,
  licenceExpiry: isoDate("Licence expiry date"),
  ageConfirmed,
};

/** Blank, or a valid Australian mobile (unlike optionalPhone, a typo is an error). */
const optionalMobile = (label: string) =>
  z.string().trim().optional().transform((v, ctx) => {
    if (!v) return "";
    const n = normaliseAuMobile(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: `${label} must be an Australian mobile, e.g. 0412 345 678` });
      return z.NEVER;
    }
    return n;
  });

const paperFields = {
  contactMobile: optionalPhone("Contact phone"),
  contactAddress: optionalText("Contact address", 300),
  driverName: optionalText("Driver's full name", 120),
  driverMobile: optionalPhone("Driver's phone"),
  driverAddress: optionalText("Driver's home address", 300),
  licenceNumber: optionalLicenceNumber,
  licenceState: optionalLicenceState,
  licenceExpiry: optionalDate("Licence expiry date"),
  ageConfirmed: z.boolean().optional().transform((v) => v ?? false),
};

const sharedFields = (email: typeof contactEmail | typeof optionalEmail) => ({
  ...periodFields,
  zoneId: requiredText("Destination zone", 64),
  destination: requiredText("Destination"),

  organisation,
  customerCode,
  contactName: requiredText("Contact name", 120),
  contactEmail: email,

  additionalDrivers: z
    .array(additionalDriverSchema)
    .max(MAX_ADDITIONAL_DRIVERS, `Up to ${MAX_ADDITIONAL_DRIVERS} additional drivers`)
    .default([]),

  conditionsAccepted: z.literal(true, { message: "You must agree to the conditions of use" }),
  conditionsVersionId: z
    .string({ message: "The conditions of use couldn't be loaded. Please contact us before booking." })
    .min(1, "The conditions of use couldn't be loaded. Please contact us before booking."),
});

function checkBooking(d: Period & { licenceExpiry: string; additionalDrivers: Array<{ licenceExpiry: string }> }, ctx: z.RefinementCtx) {
  checkPeriod(d, ctx);
  if (ISO_DATE.test(d.licenceExpiry) && ISO_DATE.test(d.endDate) && d.licenceExpiry < d.endDate) {
    ctx.addIssue({ code: "custom", path: ["licenceExpiry"], message: "The driver's licence expires before the drop-off date" });
  }
  d.additionalDrivers.forEach((a, i) => {
    if (ISO_DATE.test(a.licenceExpiry) && ISO_DATE.test(d.endDate) && a.licenceExpiry < d.endDate) {
      ctx.addIssue({ code: "custom", path: ["additionalDrivers", i, "licenceExpiry"], message: "This driver's licence expires before the drop-off date" });
    }
  });
}

export const bookingSchema = z.object({ ...sharedFields(contactEmail), ...requiredFields }).superRefine(checkBooking);
/** Same as bookingSchema, but contactEmail may be "" (the server fills in the staff member's email). */
export const staffBookingSchema = z.object({ ...sharedFields(optionalEmail), ...requiredFields }).superRefine(checkBooking);
/**
 * An admin copying an old paper form: only contact name, dates, zone and destination are required.
 * Phone, address, driver and licence details may be blank ("" out; a blank driver name means the
 * contact). The output fits BookingData except that those fields can be "" and ageConfirmed false;
 * createBooking stores blanks as "" or NULL.
 */
export const paperBookingSchema = z.object({ ...sharedFields(optionalEmail), ...paperFields }).superRefine(checkBooking);

/**
 * WAW holding the bus for a caller: dates, contact name and mobile are enough. The rest is filled in
 * before the key is handed over (bookings.details_pending). Anything that is given is still checked.
 */
export const wawHoldSchema = z.object({
  ...sharedFields(optionalEmail),
  ...paperFields,
  contactMobile: auMobile("Contact mobile"),
  driverMobile: optionalMobile("Driver's mobile"),
  zoneId: optionalText("Destination zone", 64),
  destination: optionalText("Destination", 200),
  conditionsAccepted: z.boolean().optional().transform((v) => v ?? false),
}).superRefine(checkBooking);

type StaffParse =
  | { success: true; data: BookingData; pending: boolean }
  | { success: false; error: z.ZodError };

/**
 * Validates a staff booking by source, in the wizard and in the API. A WAW booking with everything
 * filled in is an ordinary booking; with gaps it's accepted as `pending`. As with paper bookings,
 * a pending booking's missing fields come out as "" and its ticks as false.
 */
export function parseStaffBooking(source: StaffSource, body: unknown): StaffParse {
  const full = (source === "paper" ? paperBookingSchema : staffBookingSchema).safeParse(body);
  if (full.success) return { success: true, data: full.data as BookingData, pending: false };
  if (source !== "waw") return { success: false, error: full.error };
  const hold = wawHoldSchema.safeParse(body);
  if (hold.success) return { success: true, data: hold.data as unknown as BookingData, pending: true };
  return { success: false, error: hold.error };
}

export type BookingInput = z.input<typeof bookingSchema>;
export type BookingData = z.output<typeof bookingSchema>;

/** Flattens zod issues to { fieldName: firstMessage }; nested paths join with dots, e.g. "additionalDrivers.0.name". */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/**
 * Who entered a staff booking (bookings.source):
 *   waw   — WAW counter staff, on a hirer's behalf
 *   paper — an admin copying an old paper booking into the portal
 *   admin — an admin taking a booking directly (phone, in person)
 */
export const STAFF_SOURCES = ["waw", "paper", "admin"] as const;
export type StaffSource = (typeof STAFF_SOURCES)[number];
