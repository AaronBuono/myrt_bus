import { NextRequest, NextResponse, after } from "next/server";
import { recordEmailStatus } from "@/lib/queries/admin";
import { verifySvixSignature } from "@/lib/webhook";
import { notifyStaff } from "@/lib/notifications";

const isUndelivered = (s: string) => s === "bounced" || s === "failed";

// Resend delivery webhooks (signed with Svix). Updates email_log so admins can see
// who never received their confirmation. Configure in Resend → Webhooks.

const STATUS_BY_EVENT: Record<string, string> = {
  "email.sent": "sent",
  "email.delivery_delayed": "delivery_delayed",
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
};

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    console.error("RESEND_WEBHOOK_SECRET is not set; ignoring Resend webhook");
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 });
  }

  const id = req.headers.get("svix-id");
  const timestamp = req.headers.get("svix-timestamp");
  const signature = req.headers.get("svix-signature");
  const body = await req.text();

  if (!id || !timestamp || !signature || !verifySvixSignature({ secret, id, timestamp, signatureHeader: signature, body })) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: {
    type?: string;
    data?: { email_id?: string; bounce?: { message?: string }; failed?: { reason?: string } };
  };
  try {
    event = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const status = event.type ? STATUS_BY_EVENT[event.type] : undefined;
  const emailId = event.data?.email_id;
  if (!status || !emailId) return NextResponse.json({ ignored: true });

  const error = event.data?.bounce?.message ?? event.data?.failed?.reason ?? null;

  const { known, updated: u } = await recordEmailStatus(emailId, status, error);

  // The event can beat our email_log insert; a non-2xx makes Resend retry later.
  if (!known) return NextResponse.json({ error: "Unknown email" }, { status: 404 });

  // A hirer's confirmation that never arrived: tell staff once, so someone can phone them.
  if (u && u.kind === "booking_confirmation" && u.booking_id && isUndelivered(status) && !isUndelivered(u.old_status)) {
    const bookingId = u.booking_id;
    after(() => notifyStaff(bookingId, { type: "bounced", to: u.to_address, error }));
  }
  return NextResponse.json({ ok: true });
}
