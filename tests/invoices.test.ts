// Monthly invoices: drafting, sending, paying and cancelling, against in-memory Postgres.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pg, sql } from "@/lib/db";
import { cancelBooking } from "@/lib/queries/booking";
import {
  cancelInvoice, clearInvoicePaid, finaliseInvoice, getBookingInvoiceNumber, getInvoice, getInvoicePdf, getInvoices,
  getInvoiceSettings, markInvoicePaid, saveInvoicePdf, saveInvoiceSettings, syncInvoiceDrafts,
} from "@/lib/queries/invoices";
import { invoiceState, isValidAbn, missingInvoiceSettings, type InvoiceSettings } from "@/lib/invoice";
import { renderInvoicePdf } from "@/lib/invoice-pdf";

const exec = (s: string) => (pg as unknown as { exec: (s: string) => Promise<unknown> }).exec(s);
const actor = { userId: "", userLabel: "Admin" };
const org: Record<string, string> = {};
let n = 0;

async function hire(orgId: string | null, start: string, end: string, o: { status?: string; amount?: number; invoiced?: boolean } = {}) {
  const [r] = await sql`
    INSERT INTO bookings (reference, organisation_id, booker_name, contact_person, contact_phone, booker_email, category, is_invoiced_org, status,
      zone_name, rate_per_day, additional_day_rate, start_date, end_date, pickup_time, dropoff_time, pickup_at, return_at, destination, amount_due, conditions_accepted_at)
    VALUES (${`ACB-INV${++n}`}, ${orgId}::uuid, 'Org', 'Pat Booker', '+61412345678', 'pat@example.com', 'a', ${o.invoiced ?? true}, ${o.status ?? "returned"}::booking_status,
      'Local', 70, 0, ${start}::date, ${end}::date, '09:00', '17:00', (${start} || ' 09:00+11')::timestamptz, (${end} || ' 17:00+11')::timestamptz, 'Bright', ${o.amount ?? 70}, NOW())
    RETURNING id`;
  return r.id as string;
}
const drafts = async () => (await getInvoices()).filter((i) => i.status === "draft");
const send = (id: string, count: number, total: number) =>
  finaliseInvoice(id, { count, total, poNumber: "PO 7", today: "2027-02-03", dueDays: 30, ...actor });

before(async () => {
  await exec(readFileSync("db/schema.sql", "utf8"));
  await sql`INSERT INTO system_settings DEFAULT VALUES`;
  actor.userId = (await sql`INSERT INTO users (display_name, email, role) VALUES ('Admin', 'a@example.com', 'admin') RETURNING id`)[0].id as string;
  for (const [k, f] of [["monthly", "monthly"], ["quarterly", "quarterly"]]) {
    org[k] = (await sql`INSERT INTO organisations (name, category, customer_code, authorised_contact, contact_phone, contact_email, invoicing_frequency)
      VALUES (${k}, 'a', ${k}, 'Sam Accounts', '1', 'accounts@example.com', ${f}::invoicing_frequency) RETURNING id`)[0].id as string;
  }
});

test("a draft holds last month's unpaid, invoiced hires and nothing else", async () => {
  const jan = await hire(org.monthly, "2027-01-10", "2027-01-11", { amount: 140 });
  const late = await hire(org.monthly, "2026-12-20", "2026-12-20");
  await hire(org.monthly, "2027-01-31", "2027-02-01"); // ends this month
  await hire(org.monthly, "2027-01-14", "2027-01-14", { status: "cancelled" });
  await hire(org.monthly, "2027-01-15", "2027-01-15", { amount: 0 });
  await hire(org.monthly, "2027-01-16", "2027-01-16", { invoiced: false });
  await hire(org.quarterly, "2027-01-17", "2027-01-17"); // quarter not over

  assert.deepEqual((await syncInvoiceDrafts("2027-02-01")).map((c) => c.organisation), ["monthly"]);
  assert.deepEqual(await syncInvoiceDrafts("2027-02-01"), [], "a second run creates nothing, so staff are emailed once");
  const [d, ...rest] = await drafts();
  assert.equal(rest.length, 0);
  assert.deepEqual(d.lines.map((l) => l.bookingId), [late, jan]);
  assert.equal(d.total, 210);
  assert.equal(d.number, null);
  assert.equal(await getBookingInvoiceNumber(jan), null, "still editable while it's a draft");

  await sql`UPDATE bookings SET status = 'confirmed' WHERE id = ${late}::uuid`;
  await cancelBooking(late, "system", { reason: "didn't go ahead", allowPickedUp: true });
  await syncInvoiceDrafts("2027-02-01");
  assert.deepEqual((await drafts())[0].lines.map((l) => l.bookingId), [jan], "a hire cancelled later drops off the draft");
});

test("a quarterly organisation is drafted once the quarter is over", async () => {
  await syncInvoiceDrafts("2027-03-31");
  assert.ok(!(await drafts()).some((d) => d.organisation === "quarterly"));
  await syncInvoiceDrafts("2027-04-01");
  assert.ok((await drafts()).some((d) => d.organisation === "quarterly"));
});

test("sending numbers and freezes the invoice; paying and undoing carry to its hires", async () => {
  const d = (await drafts()).find((x) => x.organisation === "monthly")!;
  assert.equal(await send(d.id, d.lines.length + 1, d.total), false, "refused when the draft isn't what the admin saw");
  assert.equal(await send(d.id, d.lines.length, d.total), true);
  assert.equal(await send(d.id, d.lines.length, d.total), false, "can't be sent twice");

  const sent = (await getInvoice(d.id))!;
  assert.equal(sent.number, "INV-0001", "refused sends don't use up a number");
  assert.equal(sent.dueDate, "2027-03-05");
  assert.equal(sent.poNumber, "PO 7");
  assert.equal(await getBookingInvoiceNumber(sent.lines[0].bookingId), "INV-0001");
  await sql`UPDATE bookings SET destination = 'Changed' WHERE id = ${sent.lines[0].bookingId}::uuid`;
  await sql`UPDATE organisations SET contact_email = 'new@example.com' WHERE id = ${org.monthly}::uuid`;
  const again = (await getInvoice(d.id))!;
  assert.deepEqual([again.lines[0].destination, again.email], ["Bright", "accounts@example.com"]);

  const paidCount = async () => Number((await sql`SELECT COUNT(paid_at) AS n FROM bookings WHERE invoice_id = ${d.id}::uuid`)[0].n);
  assert.equal(await markInvoicePaid(d.id, { ...actor, method: "eft" }), true);
  assert.equal(await paidCount(), sent.lines.length);
  assert.equal(await cancelInvoice(d.id, { ...actor, reason: "x" }), false, "a paid invoice can't be cancelled");
  assert.equal(await clearInvoicePaid(d.id, actor), true);
  assert.equal(await paidCount(), 0);
});

test("cancelling frees the hires for a corrected invoice with a new number", async () => {
  const old = (await getInvoices()).find((i) => i.number === "INV-0001")!;
  assert.equal(await cancelInvoice(old.id, { ...actor, reason: "Wrong email" }), true);
  assert.equal(await markInvoicePaid(old.id, { ...actor, method: "eft" }), false);
  await syncInvoiceDrafts("2027-04-01");
  const d = (await drafts()).find((x) => x.organisation === "monthly")!;
  for (const l of old.lines) assert.ok(d.lines.some((x) => x.bookingId === l.bookingId));
  assert.equal(await send(d.id, d.lines.length, d.total), true);
  assert.equal((await getInvoice(d.id))!.number, "INV-0002");
  assert.equal((await getInvoice(old.id))!.lines.length, old.lines.length, "the cancelled one keeps its record");
});

test("the PDF is kept as sent, and long invoices run over pages", async () => {
  const i = (await getInvoices()).find((x) => x.number === "INV-0002")!;
  const lines = Array.from({ length: 45 }, () => ({ ...i.lines[0], destination: "A long way away, via Bright and Mount Beauty" }));
  const pdf = await renderInvoicePdf({ ...i, lines }, await getInvoiceSettings());
  await saveInvoicePdf(i.id, pdf);
  assert.deepEqual(new Uint8Array((await getInvoicePdf(i.id))!), pdf);
  assert.equal(await getInvoicePdf("00000000-0000-0000-0000-000000000000"), null);
});

test("nothing can be sent until the club's details are complete and GST is answered No", async () => {
  assert.equal(missingInvoiceSettings(await getInvoiceSettings()).length, 5);
  const full: InvoiceSettings = {
    registeredName: "Test Club Inc.", abn: "51 824 753 556", postalAddress: "PO Box 1", treasurerName: "", treasurerMobile: "",
    accountName: "Test Club", bsb: "000-000", accountNumber: "1234", dueDays: 14, gstRegistered: false,
  };
  await saveInvoiceSettings(full);
  assert.deepEqual(await getInvoiceSettings(), full);
  assert.deepEqual(missingInvoiceSettings(full), []);
  assert.equal(missingInvoiceSettings({ ...full, gstRegistered: true }).length, 1);
  assert.equal(missingInvoiceSettings({ ...full, abn: "51 824 753 557" }).length, 1);
  assert.ok(!isValidAbn("123"));
});

test("an invoice is overdue the day after it's due", () => {
  const i = { status: "sent", cancelledAt: null, dueDate: "2027-03-05" };
  assert.equal(invoiceState(i, "2027-03-05"), "sent");
  assert.equal(invoiceState(i, "2027-03-06"), "overdue");
  assert.equal(invoiceState({ ...i, cancelledAt: "x" }, "2027-03-06"), "cancelled");
});
