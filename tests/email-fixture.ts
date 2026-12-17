// Sample confirmation-email data: used by tests/unit.test.ts and tests/email-preview.ts.
import type { BookingEmailData } from "@/lib/email";

export const sampleBooking: BookingEmailData = {
  bookingId: "00000000-0000-0000-0000-000000000000",
  reference: "ACB-7KQ3MX",
  contactName: "Margaret Smith",
  contactMobile: "0412 345 678",
  contactEmail: "margaret@example.com",
  contactAddress: "12 Standish St, Myrtleford VIC 3737",
  organisation: "Myrtleford Probus Club",
  drivers: [
    { name: "Margaret Smith", mobile: "0412 345 678", address: "12 Standish St, Myrtleford VIC 3737", licence: "VIC licence ending 789", licenceExpiry: "Tue 4 Mar 2031" },
    { name: "John Rossi", mobile: "0423 111 222", address: "4 Clyde St, Myrtleford VIC 3737", licence: "VIC licence ending 512", licenceExpiry: "Fri 9 Aug 2030" },
    { name: "Helen Nguyen", mobile: "0438 555 010", address: "27 Delany Ave, Bright VIC 3741", licence: "NSW licence ending 0AB", licenceExpiry: "Sat 1 Jan 2028" },
  ],
  pickupText: "Fri 18 Dec 2026, 9:30 am",
  returnText: "Sat 19 Dec 2026, 4:00 pm",
  hireDays: 2,
  destination: "Mansfield (Probus Christmas lunch)",
  zoneName: "Shepparton / Mansfield",
  ratePerDay: 88,
  amountDue: 176,
  category: "a",
  customerCode: "PROBUS1",
  isInvoicedOrg: false,
  source: "online",
  pickupLocation: {
    name: "WAW Credit Union",
    address: "27 Clyde St, Myrtleford VIC 3737",
    phone: "",
    hoursText: "Mon to Fri, 9:00 am to 5:00 pm; Sat, 9:00 am to 12:00 pm; Sun, Closed",
  },
  conditions: {
    version: 3,
    content: "1. Drivers must be 21 or older and hold a full licence.\n2. Return the bus with a full tank of fuel.\n3. No smoking in the bus.",
    acceptedText: "Sat 5 Dec 2026, 2:15 pm",
  },
  replyTo: "alpinecommunitybus@gmail.com",
};
