// Site-wide branding and URLs. Safe to import from client and server code.

export const SITE_NAME = "Alpine Community Bus";
export const SITE_DOMAIN = "alpinecommunitybus.com.au";

/** Canonical origin, no trailing slash. Set NEXT_PUBLIC_APP_URL per environment (staging, preview). */
export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL ?? `https://${SITE_DOMAIN}`).replace(/\/$/, "");

export const SITE_DESCRIPTION =
  "Book the Alpine Community Bus, a 12-seater available to community groups and residents across the Alpine Shire.";

export const OPERATOR_NAME = "Lions Club of Myrtleford";

/** Server-side only. Online booking is closed unless BOOKINGS_OPEN=true (set per Vercel environment). */
export const BOOKINGS_OPEN = process.env.BOOKINGS_OPEN === "true";

/**
 * Server-side only. True on every deployment that isn't the live site (Vercel previews such as
 * staging, and local dev): shows the "test site" banner and tells search engines not to index.
 */
export const IS_TEST_SITE = process.env.VERCEL_ENV !== "production";
