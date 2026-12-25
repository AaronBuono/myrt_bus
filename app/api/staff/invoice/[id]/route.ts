import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getInvoice, getInvoicePdf, getInvoiceSettings } from "@/lib/queries/invoices";
import { renderInvoicePdf } from "@/lib/invoice-pdf";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Admin only. A sent invoice is the exact PDF that was emailed; a draft is drawn fresh, marked DRAFT.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (user?.role !== "admin") return new NextResponse("Sign in as an admin to see this invoice.", { status: 401 });
  const { id } = await params;
  const invoice = UUID.test(id) ? await getInvoice(id) : null;
  if (!invoice) return new NextResponse("Not found", { status: 404 });
  const pdf = (invoice.status !== "draft" && (await getInvoicePdf(id))) || (await renderInvoicePdf(invoice, await getInvoiceSettings()));
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${invoice.number ?? "draft-invoice"}.pdf"`,
    },
  });
}
