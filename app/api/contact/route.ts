import { NextRequest, NextResponse } from "next/server";
import { contactSchema } from "@/lib/validation/contact";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { sendContactMessage } from "@/lib/email";

/**
 * POST /api/contact: the public contact form. Emails the help address (Settings →
 * "Hirer contact & reply email", the shared Gmail) with Reply-To set to the sender,
 * so the team answers by pressing Reply. Rate-limited per IP; a filled-in honeypot
 * is answered as if sent and dropped.
 */
export async function POST(req: NextRequest) {
  if (!(await rateLimit(`contact:${clientKey(req.headers)}`, 5, 3600))) {
    return NextResponse.json({ error: "You've sent several messages already. Please wait an hour and try again." }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "");
      if (key && !fields[key]) fields[key] = issue.message;
    }
    return NextResponse.json({ error: "Please check the form.", fields }, { status: 400 });
  }
  if (parsed.data.website) return NextResponse.json({ ok: true });

  try {
    await sendContactMessage(parsed.data);
  } catch (err) {
    console.error("contact form send failed:", err);
    return NextResponse.json({ error: "Your message didn't send. Please try again in a few minutes." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
