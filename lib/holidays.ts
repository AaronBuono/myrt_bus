// Victorian public holidays, when WAW is closed. From business.vic.gov.au (checked 21 Dec 2026).
// Not listed: the Friday before the AFL Grand Final in 2027 and 2028 (not set yet), and Melbourne
// Cup Day, which country councils such as Alpine Shire may swap for a local holiday. Add new
// years here before the list runs out (after 2028).
// Safe to import from client and server code.

export const VIC_PUBLIC_HOLIDAYS: ReadonlySet<string> = new Set([
  // 2026
  "2026-01-01", "2026-01-26", "2026-03-09", "2026-04-03", "2026-04-04", "2026-04-05", "2026-04-06",
  "2026-04-25", "2026-06-08", "2026-09-25", "2026-12-25", "2026-12-26", "2026-12-28",
  // 2027
  "2027-01-01", "2027-01-26", "2027-03-08", "2027-03-26", "2027-03-27", "2027-03-28", "2027-03-29",
  "2027-04-25", "2027-06-14", "2027-12-25", "2027-12-26", "2027-12-27", "2027-12-28",
  // 2028
  "2028-01-01", "2028-01-03", "2028-01-26", "2028-03-13", "2028-04-14", "2028-04-15", "2028-04-16",
  "2028-04-17", "2028-04-25", "2028-06-12", "2028-12-25", "2028-12-26",
]);

export function isPublicHoliday(iso: string): boolean {
  return VIC_PUBLIC_HOLIDAYS.has(iso.slice(0, 10));
}
