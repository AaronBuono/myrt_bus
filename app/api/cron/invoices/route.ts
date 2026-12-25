import { NextRequest, NextResponse } from "next/server";
import { refreshInvoiceDrafts } from "@/lib/notifications";

export const dynamic = "force-dynamic";

// Vercel Cron, daily at 20:00 UTC (6 or 7 am in Melbourne): drafts invoices for last month's hires and
// tells staff about new ones. Production only. It never emails an organisation and running it twice
// does nothing, so CRON_SECRET is optional; when it's set, Vercel sends it and it's required.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  await refreshInvoiceDrafts();
  return NextResponse.json({ ok: true });
}
