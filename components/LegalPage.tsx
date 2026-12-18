import Link from "next/link";
import { HELP_TEAM, CONTACT_PATH } from "@/lib/site";

/** Plain, formal layout shared by the Privacy and Conditions pages. */
export default function LegalPage({ title, intro, children }: {
  title: string; intro?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div className="legal-wrap">
    <div className="legal-page">
      <nav aria-label="Breadcrumb" className="legal-crumbs">
        <Link href="/">Home</Link>
        <span aria-hidden>›</span>
        <span aria-current="page">{title}</span>
      </nav>
      <div className="legal-grid">
        <article className="legal-body">
          <h1>{title}</h1>
          {intro && <div className="legal-intro">{intro}</div>}
          {children}
        </article>
        <aside className="legal-help" aria-label="Help">
          <p>Need help with a booking?</p>
          <p>
            Send {HELP_TEAM} a message
            <Link href={CONTACT_PATH} style={{ display: "block", marginTop: 4 }}>Contact us</Link>
          </p>
        </aside>
      </div>
    </div>
    </div>
  );
}
