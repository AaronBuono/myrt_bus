// The booking summary PDF attached to the confirmation email: every detail from the booking
// form plus the conditions the hirer agreed to. Plain pdf-lib (no browser, works on Vercel).
// Licence numbers arrive already masked in BookingEmailData.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { BookingEmailData } from "@/lib/email";
import { SITE_NAME, SITE_URL, OPERATOR_NAME, BUS_PARKING, RETURN_INSTRUCTION } from "@/lib/site";

export const NAVY = rgb(0, 0x28 / 255, 0x68 / 255);
export const GREY = rgb(0x51 / 255, 0x4c / 255, 0x42 / 255);
export const LINE = rgb(0xdd / 255, 0xd3 / 255, 0xc0 / 255);
const TINT = rgb(0xff / 255, 0xf6 / 255, 0xd6 / 255);
const GOLD = rgb(0xe8 / 255, 0xb4 / 255, 0);
export const BLACK = rgb(0.1, 0.1, 0.1);

export const A4: [number, number] = [595.28, 841.89];
export const MARGIN = 48;
const LABEL_W = 130;
const BODY = 11;
const LEADING = 15;

// Standard PDF fonts only cover WinAnsi (Latin-1 plus a few extras). Anything else becomes "?".
const WIN_ANSI_EXTRAS = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
export function pdfSafe(s: string): string {
  return Array.from(s.replace(/\r\n?/g, "\n").replace(/\t/g, "  "))
    .map((c) => (c === "\n" || (c >= " " && c.charCodeAt(0) <= 0xff && !(c >= "\x7f" && c <= "\x9f")) || WIN_ANSI_EXTRAS.has(c) ? c : "?"))
    .join("");
}

export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of pdfSafe(text).split("\n")) {
    if (!para.trim()) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
      if (line) out.push(line);
      // A single word wider than the line: break it.
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width) {
        let i = w.length - 1;
        while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--;
        out.push(w.slice(0, i));
        w = w.slice(i);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}

/** Page layout shared by the booking and invoice PDFs. `label` names the document on continued pages. */
export class Writer {
  page!: PDFPage;
  y = 0;
  pageNo = 0;
  private doc: PDFDocument;
  private font: PDFFont;
  private bold: PDFFont;
  private label: string;
  constructor(doc: PDFDocument, font: PDFFont, bold: PDFFont, label: string) {
    this.doc = doc;
    this.font = font;
    this.bold = bold;
    this.label = label;
    this.newPage();
  }

  private get width() { return A4[0] - MARGIN * 2; }

  newPage() {
    this.page = this.doc.addPage(A4);
    this.pageNo++;
    this.y = A4[1] - MARGIN;
    if (this.pageNo > 1) {
      this.page.drawText(pdfSafe(`${SITE_NAME} ${this.label} (continued)`), { x: MARGIN, y: this.y, size: 9, font: this.font, color: GREY });
      this.y -= 24;
    }
  }

  ensure(h: number) {
    if (this.y - h < MARGIN + 20) this.newPage();
  }

  header(title: string, subtitle: string) {
    const h = 78;
    // Direction D: plain white page, navy name, a thin gold rule under it (no solid band).
    this.page.drawText(pdfSafe(SITE_NAME), { x: MARGIN, y: A4[1] - 40, size: 18, font: this.bold, color: NAVY });
    this.page.drawText(pdfSafe(`Operated by the ${OPERATOR_NAME}`), { x: MARGIN, y: A4[1] - 58, size: 10, font: this.font, color: GREY });
    this.page.drawRectangle({ x: MARGIN, y: A4[1] - h, width: this.width, height: 2, color: GOLD });
    this.y = A4[1] - h - 34;
    this.page.drawText(pdfSafe(title), { x: MARGIN, y: this.y, size: 20, font: this.bold, color: NAVY });
    this.y -= 20;
    for (const l of wrap(subtitle, this.font, BODY, this.width)) {
      this.page.drawText(l, { x: MARGIN, y: this.y, size: BODY, font: this.font, color: GREY });
      this.y -= LEADING;
    }
  }

  /** keep: space to reserve so a heading isn't left alone at the bottom of a page. */
  heading(text: string, keep = 60) {
    this.ensure(keep);
    this.y -= 22;
    this.page.drawText(pdfSafe(text), { x: MARGIN, y: this.y, size: 14, font: this.bold, color: NAVY });
    this.y -= 8;
  }

  rows(rows: Array<[string, string]>) {
    const valueW = this.width - LABEL_W;
    for (const [k, v] of rows) {
      const labelLines = wrap(k, this.font, 10, LABEL_W - 8);
      const valueLines = wrap(v, this.bold, BODY, valueW);
      const h = Math.max(labelLines.length, valueLines.length) * LEADING + 10;
      this.ensure(h);
      let y = this.y - LEADING;
      labelLines.forEach((l, i) => this.page.drawText(l, { x: MARGIN, y: y - i * LEADING, size: 10, font: this.font, color: GREY }));
      valueLines.forEach((l, i) => this.page.drawText(l, { x: MARGIN + LABEL_W, y: y - i * LEADING, size: BODY, font: this.bold, color: BLACK }));
      y = this.y - h;
      this.page.drawLine({ start: { x: MARGIN, y: y + 4 }, end: { x: MARGIN + this.width, y: y + 4 }, thickness: 0.5, color: LINE });
      this.y = y;
    }
  }

  callout(text: string) {
    const lines = wrap(text, this.bold, BODY, this.width - 24);
    const h = lines.length * LEADING + 16;
    this.ensure(h + 8);
    this.y -= 8;
    this.page.drawRectangle({ x: MARGIN, y: this.y - h, width: this.width, height: h, color: TINT });
    lines.forEach((l, i) => this.page.drawText(l, { x: MARGIN + 12, y: this.y - 8 - (i + 1) * LEADING + 4, size: BODY, font: this.bold, color: BLACK }));
    this.y -= h;
  }

  paragraph(text: string, size = BODY, color = BLACK) {
    const lead = size + 4;
    this.y -= 6;
    for (const l of wrap(text, this.font, size, this.width)) {
      this.ensure(lead);
      if (l) this.page.drawText(l, { x: MARGIN, y: this.y - lead + 4, size, font: this.font, color });
      this.y -= lead;
    }
  }

  footers() {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      const t = pdfSafe(`${SITE_URL.replace(/^https?:\/\//, "")}   ·   Page ${i + 1} of ${pages.length}`);
      p.drawText(t, { x: MARGIN, y: MARGIN - 20, size: 9, font: this.font, color: GREY });
    });
  }
}

export interface BookingPdfSections {
  trip: Array<[string, string]>;
  hirer: Array<[string, string]>;
  drivers: Array<{ title: string; rows: Array<[string, string]> }>;
  paymentLine: string;
}

/** Renders the booking summary PDF. Sections come from lib/email.ts so the PDF and email agree. */
export async function renderBookingPdf(
  d: BookingEmailData,
  s: BookingPdfSections,
  opts: { cancelled?: boolean } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${SITE_NAME} booking ${d.reference}`);
  doc.setAuthor(OPERATOR_NAME);
  doc.setCreator(SITE_NAME);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, font, bold, `booking ${d.reference}`);

  if (opts.cancelled) {
    w.header(`Booking ${d.reference}: CANCELLED`, `This booking has been cancelled. These are the details it had${d.conditions ? " and the conditions of use the hirer agreed to" : ""}.`);
  } else {
    w.header(`Booking ${d.reference}`, d.detailsPending
      ? "Your booking so far. The rest is filled in at WAW before you get the key."
      : "Your booking details and the conditions of use you agreed to. Keep this for your records.");
  }

  w.heading("Your trip");
  w.rows(s.trip);
  if (!opts.cancelled) w.callout(s.paymentLine);

  w.heading("Hirer");
  w.rows(s.hirer);

  for (const g of s.drivers) {
    w.heading(g.title, 40 + g.rows.length * 26); // keep each driver on one page
    w.rows(g.rows);
  }
  w.paragraph("Each driver must be 21 or older and show their licence at pickup. Licence numbers are shortened here for privacy.", 10, GREY);

  if (d.pickupLocation) {
    const loc = d.pickupLocation;
    w.heading("Pick-up and drop-off");
    w.rows([
      ["Where", `${loc.name}\n${loc.address}`],
      ...(loc.phone ? [["Phone", loc.phone] as [string, string]] : []),
      ["Opening hours", loc.hoursText.replace(/; /g, "\n")],
      ...(d.keyText ? [["Get the key", `${d.keyText}\nWAW is closed at your pick-up time`] as [string, string]] : []),
      ["Bus parked at", `${BUS_PARKING.name}\n${BUS_PARKING.address}`],
      ["Drop-off", RETURN_INSTRUCTION],
    ]);
  }

  if (d.conditions) {
    w.heading("Conditions of use");
    w.paragraph(`You agreed to version ${d.conditions.version} of these conditions on ${d.conditions.acceptedText}.`, 10, GREY);
    w.paragraph(d.conditions.content, 10);
  }

  w.footers();
  return doc.save();
}
