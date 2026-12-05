// Writes the booking confirmation email, filled with sample data, to an HTML file to open in a browser.
//   node --import ./tests/register.mjs tests/email-preview.ts [out.html]
import { writeFileSync } from "node:fs";
import { renderBookingConfirmation } from "@/lib/email";
import { sampleBooking } from "./email-fixture.ts";

const out = process.argv[2] ?? "email-preview.html";
const { subject, html, text } = renderBookingConfirmation(sampleBooking, "https://alpinecommunitybus.com.au/manage/sample-token");
writeFileSync(out, html);
writeFileSync(out.replace(/\.html$/, "") + ".txt", `Subject: ${subject}\n\n${text}\n`);
console.log(`Wrote ${out}`);
