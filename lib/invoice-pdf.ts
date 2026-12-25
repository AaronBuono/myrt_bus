// The invoice PDF: same look as the booking PDF. Says "Invoice", never "Tax invoice": the club isn't
// registered for GST (missingInvoiceSettings() blocks sending if it is).

import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
import { Writer, wrap, pdfSafe, NAVY, GREY, LINE, BLACK, A4, MARGIN } from "@/lib/booking-pdf";
import { formatAbn, money, type InvoiceLine, type InvoiceSettings } from "@/lib/invoice";
import { SITE_NAME, OPERATOR_NAME } from "@/lib/site";
import { fmtIsoDateLong } from "@/lib/time";

const SIZE = 9.5;
const LEAD = 13;
// Widths add up to the page width between the margins (499 pt).
const COLS = [
  { title: "Booking", w: 72 },
  { title: "Dates", w: 100 },
  { title: "Booked by", w: 94 },
  { title: "Destination", w: 103 },
  { title: "Days", w: 30, right: true },
  { title: "Per day", w: 48, right: true },
  { title: "Total", w: 52, right: true },
];

function table(w: Writer, font: PDFFont, bold: PDFFont, lines: InvoiceLine[]) {
  const row = (cells: string[], f: PDFFont, color = BLACK) => {
    const wrapped = cells.map((c, i) => wrap(c, f, SIZE, COLS[i].w - 6));
    const h = Math.max(...wrapped.map((c) => c.length)) * LEAD + 8;
    const before = w.pageNo;
    w.ensure(h);
    if (w.pageNo !== before && f !== bold) header();
    let x = MARGIN;
    wrapped.forEach((cell, i) => {
      cell.forEach((t, n) => {
        const tx = COLS[i].right ? x + COLS[i].w - f.widthOfTextAtSize(t, SIZE) : x;
        w.page.drawText(t, { x: tx, y: w.y - (n + 1) * LEAD, size: SIZE, font: f, color });
      });
      x += COLS[i].w;
    });
    w.y -= h;
    w.page.drawLine({ start: { x: MARGIN, y: w.y }, end: { x: A4[0] - MARGIN, y: w.y }, thickness: 0.5, color: LINE });
  };
  const header = () => row(COLS.map((c) => c.title), bold, GREY);
  w.ensure(70);
  header();
  for (const l of lines) {
    const dates = l.startDate === l.endDate ? fmtIsoDateLong(l.startDate) : `${fmtIsoDateLong(l.startDate)} to ${fmtIsoDateLong(l.endDate)}`;
    row([l.reference, dates, l.bookedBy, l.destination, String(l.days), money(l.ratePerDay), money(l.total)], font);
  }
}

export async function renderInvoicePdf(
  i: { number: string | null; invoiceDate: string | null; dueDate: string | null; organisation: string; contact: string; poNumber: string | null; total: number; lines: InvoiceLine[] },
  s: InvoiceSettings,
): Promise<Uint8Array> {
  const title = i.number ? `Invoice ${i.number}` : "Invoice: DRAFT, not sent";
  const doc = await PDFDocument.create();
  doc.setTitle(`${SITE_NAME} ${title}`);
  doc.setAuthor(s.registeredName || OPERATOR_NAME);
  doc.setCreator(SITE_NAME);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, font, bold, i.number ? `invoice ${i.number}` : "draft invoice");

  w.header(title, `Hire of the ${SITE_NAME}`);
  w.rows([
    ["From", [s.registeredName || OPERATOR_NAME, s.abn ? `ABN ${formatAbn(s.abn)}` : "", s.postalAddress].filter(Boolean).join("\n")],
    ["To", [i.organisation, i.contact].filter(Boolean).join("\n")],
    ["Invoice date", i.invoiceDate ? fmtIsoDateLong(i.invoiceDate) : "Set when it's sent"],
    ["Pay by", i.dueDate ? fmtIsoDateLong(i.dueDate) : `${s.dueDays} days after it's sent`],
    ...(i.poNumber ? [["Your reference", i.poNumber] as [string, string]] : []),
  ]);

  w.heading("Hires", 100);
  w.y -= 6;
  table(w, font, bold, i.lines);

  w.ensure(40);
  const total = pdfSafe(`Total due ${money(i.total)}`);
  w.page.drawText(total, { x: A4[0] - MARGIN - bold.widthOfTextAtSize(total, 14), y: w.y - 24, size: 14, font: bold, color: NAVY });
  w.y -= 28;
  w.paragraph("No GST has been charged.", 10, GREY);

  w.heading("How to pay", 130);
  w.rows([
    ["Account name", s.accountName || "Not set yet"],
    ["BSB", s.bsb || "Not set yet"],
    ["Account number", s.accountNumber || "Not set yet"],
    ["Payment reference", i.number ?? "The invoice number"],
    ...(s.treasurerName ? [["Treasurer", [s.treasurerName, s.treasurerMobile].filter(Boolean).join(", ")] as [string, string]] : []),
  ]);
  w.footers();
  return doc.save();
}
