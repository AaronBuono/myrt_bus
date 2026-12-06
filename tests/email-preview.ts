// Writes the booking confirmation email and its PDF attachment, filled with sample data, to files.
//   node --import ./tests/register.mjs tests/email-preview.ts [out.html]
import { writeFileSync } from "node:fs";
import { renderBookingConfirmation, bookingPdf } from "@/lib/email";
import { sampleBooking } from "./email-fixture.ts";

const out = process.argv[2] ?? "email-preview.html";
const base = out.replace(/\.html$/, "");
const { subject, html, text } = renderBookingConfirmation(sampleBooking, "https://alpinecommunitybus.com.au/manage/sample-token");
writeFileSync(out, html);
writeFileSync(`${base}.txt`, `Subject: ${subject}\n\n${text}\n`);
writeFileSync(`${base}.pdf`, await bookingPdf(sampleBooking));
console.log(`Wrote ${out}, ${base}.txt and ${base}.pdf`);
