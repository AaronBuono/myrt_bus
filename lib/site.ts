// Site-wide branding and URLs. Safe to import from client and server code.

export const SITE_NAME = "Alpine Community Bus";
export const SITE_DOMAIN = "alpinecommunitybus.com.au";

/** Canonical origin, no trailing slash. Set NEXT_PUBLIC_APP_URL per environment (staging, preview). */
export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL ?? `https://${SITE_DOMAIN}`).replace(/\/$/, "");

export const SITE_DESCRIPTION =
  "Book the Alpine Community Bus, a 12-seater available to community groups and residents across the Alpine Shire.";

export const OPERATOR_NAME = "Myrtleford Lions Club";

/** The team hirers contact. The address comes from Settings, else HELP_EMAIL, else DEFAULT_HELP_EMAIL. */
export const HELP_TEAM = "the Alpine Community Bus team";
export const DEFAULT_HELP_EMAIL = "alpinecommunitybus@gmail.com";

/**
 * The contact form (AJ, 18 Dec 2026): the public site and hirer emails point people here
 * instead of showing the help address. Messages are emailed to the help address.
 */
export const CONTACT_PATH = "/contact";
export const CONTACT_URL = `${SITE_URL}${CONTACT_PATH}`;

/** Server-side only. Online booking is closed unless BOOKINGS_OPEN=true (set per Vercel environment). */
export const BOOKINGS_OPEN = process.env.BOOKINGS_OPEN === "true";

/**
 * Server-side only. True on every deployment that isn't the live site (Vercel previews such as
 * staging, and local dev): shows the "test site" banner and tells search engines not to index.
 */
export const IS_TEST_SITE = process.env.VERCEL_ENV !== "production";

/**
 * Where the bus lives (confirmed by AJ, 12 Dec 2026). Keys are handed over by WAW staff at WAW;
 * the bus is collected from and returned to Alpine Health; keys go back through the WAW key slot.
 */
export const BUS_PARKING = {
  name: "Alpine Health Myrtleford",
  address: "30 O'Donnell Ave, Myrtleford VIC 3737",
} as const;

/** Home page hero photo of the wrapped bus (files in /public): one crop for computers, a closer one for phones. */
export const HOME_HERO_PHOTO = { wide: "/bus-hero.webp", phone: "/bus-hero-phone.webp" } as const;

/** Photo of the wrapped bus at its sign, once it exists (put the file in /public). null = placeholder. */
export const BUS_PARKING_PHOTO: string | null = null;

export const RETURN_INSTRUCTION =
  `Park the bus back at ${BUS_PARKING.name}, then drop the key through the key slot at WAW.`;
