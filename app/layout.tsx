import type { Metadata, Viewport } from "next";
import { DM_Sans, Atkinson_Hyperlegible_Next } from "next/font/google";
import "./globals.css";
import { SITE_NAME, SITE_URL, SITE_DESCRIPTION, IS_TEST_SITE } from "@/lib/site";

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans" });
// Public pages: designed by the Braille Institute for low-vision readers (I, l and 1 never look alike).
const atkinson = Atkinson_Hyperlegible_Next({ subsets: ["latin"], variable: "--font-atkinson", display: "swap", fallback: ["Verdana", "sans-serif"], adjustFontFallback: false });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  manifest: "/site.webmanifest",
  openGraph: {
    type: "website",
    locale: "en_AU",
    url: "/",
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
  },
  // Staging and previews must never show up in search results.
  ...(IS_TEST_SITE && { robots: { index: false, follow: false } }),
};

export const viewport: Viewport = {
  themeColor: "#002868",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-AU" className={`${dmSans.variable} ${atkinson.variable}`}>
      <body>
        {IS_TEST_SITE && (
          <div role="note" className="bg-red-700 text-white text-center font-bold px-4 py-2" style={{ fontSize: 16 }}>
            TEST SITE: bookings made here are not real and the bus will not be held for you.
          </div>
        )}
        {children}
      </body>
    </html>
  );
}
