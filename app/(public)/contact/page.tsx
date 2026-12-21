import type { Metadata } from "next";
import ContactForm from "@/components/contact/ContactForm";
import { HELP_TEAM } from "@/lib/site";

export const metadata: Metadata = { title: "Contact us" };

/** Public contact form (AJ, 18 Dec 2026): replaces showing the help email on the site. */
export default async function ContactPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const reference = typeof ref === "string" ? ref.toUpperCase().slice(0, 20) : "";
  return (
    <div className="site wiz">
      <div className="wiz-body" style={{ maxWidth: 640 }}>
        <div className="wiz-head" style={{ paddingTop: 4, marginBottom: 20 }}>
          <h1>Contact us</h1>
          <p>Send {HELP_TEAM} a message. We&apos;ll reply to the email address you give.</p>
        </div>
        <div className="card">
          <ContactForm initialReference={reference} />
        </div>
        <p style={{ textAlign: "center", color: "var(--d-ink-2)", marginTop: 24, fontSize: 17 }}>
          To change or cancel a booking, use the link in your confirmation email.
        </p>
      </div>
    </div>
  );
}
