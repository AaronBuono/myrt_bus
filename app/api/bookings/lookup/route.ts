import { NextRequest, NextResponse } from "next/server";
import { lookupCustomerCode } from "@/lib/queries/booking";
import { rateLimit, clientKey } from "@/lib/rate-limit";

/**
 * GET /api/bookings/lookup?code=AH01 → { name, category, isInvoicedOrg } for the booking form,
 * which fills in the organisation name and shows which rate applies. 404 if the code is unknown.
 * Rate-limited tightly: codes are short, so this is the place someone would try guessing them.
 */
export async function GET(req: NextRequest) {
  if (!(await rateLimit(`lookup:${clientKey(req.headers)}`, 20, 600))) {
    return NextResponse.json({ error: "Too many tries. Please wait a few minutes." }, { status: 429 });
  }

  const code = (req.nextUrl.searchParams.get("code") ?? "").slice(0, 40);
  if (!code.trim()) return NextResponse.json({ error: "No code" }, { status: 400 });

  const org = await lookupCustomerCode(code);
  if (!org) return NextResponse.json({ error: "Unknown code" }, { status: 404 });

  return NextResponse.json({ name: org.name, code: org.code, category: org.category, isInvoicedOrg: org.isInvoicedOrg });
}
