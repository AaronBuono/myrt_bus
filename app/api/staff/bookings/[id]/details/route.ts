import { NextRequest, NextResponse, after } from "next/server";
import { revalidatePath } from "next/cache";
import { getUser, canUseCounter } from "@/lib/auth";
import { staffBookingSchema, fieldErrors, MAX_ADDITIONAL_DRIVERS } from "@/lib/validation/booking";
import { getPricingSnapshot, getCurrentConditions, lookupCustomerCode, rotateManageToken } from "@/lib/queries/booking";
import { getPendingBooking, mergePendingDetails, completeBookingDetails } from "@/lib/queries/details";
import { sendConfirmationFor, notifyStaff } from "@/lib/notifications";

/**
 * WAW (or an admin) fills in the rest of a booking taken with only dates, a name and a mobile.
 * Everything an ordinary staff booking needs is required here; the key can't be handed over before it.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (!canUseCounter(user)) return NextResponse.json({ error: "Your account can't change bookings." }, { status: 403 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  try {
    const { id } = await params;
    const pending = await getPendingBooking(id);
    if (!pending) {
      return NextResponse.json({ error: "This booking doesn't need details any more. It may be filled in already, or cancelled." }, { status: 409 });
    }

    const parsed = staffBookingSchema.safeParse(mergePendingDetails(pending, body as Record<string, unknown>));
    if (!parsed.success) {
      return NextResponse.json({ error: "Please check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) }, { status: 400 });
    }
    const d = parsed.data;
    if (pending.extraDrivers.length + d.additionalDrivers.length > MAX_ADDITIONAL_DRIVERS) {
      return NextResponse.json({ error: `A booking can have up to ${MAX_ADDITIONAL_DRIVERS} additional drivers.` }, { status: 400 });
    }

    const [{ zones }, conditions, org] = await Promise.all([
      getPricingSnapshot(),
      getCurrentConditions(),
      d.customerCode ? lookupCustomerCode(d.customerCode) : Promise.resolve(null),
    ]);
    if (d.customerCode && !org) {
      const message = "We don't recognise that customer code. Check it, or leave it blank.";
      return NextResponse.json({ error: message, fieldErrors: { customerCode: message } }, { status: 400 });
    }
    const zone = zones.find((z) => z.id === d.zoneId);
    if (!zone) return NextResponse.json({ error: "Choose where they're going.", fieldErrors: { zoneId: "Choose where they're going" } }, { status: 400 });
    if (!conditions) {
      return NextResponse.json({ error: "The conditions of use couldn't be loaded. Please try again.", code: "no_conditions" }, { status: 503 });
    }
    if (d.conditionsVersionId !== conditions.id) {
      return NextResponse.json(
        {
          error: "The conditions of use were just updated. Please show the hirer the new ones and tick the box again.",
          code: "conditions_changed",
          conditions: { id: conditions.id, version: conditions.version, content: conditions.content },
        },
        { status: 409 },
      );
    }

    const saved = await completeBookingDetails(pending, d, {
      zone, org, conditionsId: conditions.id, actor: { userId: user.id, label: user.displayName },
    });
    if (!saved) return NextResponse.json({ error: "This booking was just changed by someone else. Go back and open it again." }, { status: 409 });

    after(async () => {
      // The hirer's copy of the full booking and the conditions they agreed to. No email given: nothing to send.
      const token = d.contactEmail ? await rotateManageToken(id) : null;
      await Promise.all([
        token ? sendConfirmationFor(id, token, { isCompleted: true }) : null,
        notifyStaff(id, { type: "details_completed", by: user.displayName }),
      ]);
    });
    revalidatePath("/admin");
    revalidatePath("/coordinator");
    return NextResponse.json({ saved: true, amountDue: saved.amountDue });
  } catch (err) {
    console.error("Completing booking details failed:", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
