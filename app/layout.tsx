import type { Metadata, Viewport } from "next";
import { DM_Sans, Source_Serif_4, Libre_Franklin } from "next/font/google";
import "./globals.css";
import MotionProvider from "@/components/MotionProvider";
import { SITE_NAME, SITE_URL, SITE_DESCRIPTION, IS_TEST_SITE } from "@/lib/site";

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans" });
// Public site (direction D, 13 Dec 2026): serif headings, plain sans body. Neither has a slashed zero.
const serif = Source_Serif_4({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-serif" });
const sans = Libre_Franklin({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-franklin" });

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
    <html lang="en-AU" className={`${dmSans.variable} ${serif.variable} ${sans.variable}`}>
      <body>
        {IS_TEST_SITE && (
          <div role="note" className="bg-red-700 text-white text-center font-bold px-4 py-2" style={{ fontSize: 16 }}>
            TEST SITE: bookings made here are not real and the bus will not be held for you.
          </div>
        )}
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  );
}
