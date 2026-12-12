import Link from "next/link";

/** Every public page: where to get help, plus the conditions and privacy links. */
export default function PublicFooter({ helpEmail }: { helpEmail: string | null }) {
  return (
    <footer className="bg-white border-t border-[#DDE1EA]" style={{ marginTop: 32 }}>
      <div style={{ maxWidth: 960, margin: "0 auto", padding: "24px 20px", fontSize: 16, lineHeight: 1.6, color: "var(--text)" }}>
        <p style={{ fontWeight: 700, color: "var(--navy)" }}>Need help or have a problem with a booking?</p>
        {helpEmail ? (
          <p>
            Email{" "}
            <a href={`mailto:${helpEmail}`} style={{ color: "var(--navy)", textDecoration: "underline", wordBreak: "break-all" }}>{helpEmail}</a>
            . We check it every day.
          </p>
        ) : (
          <p>Ask at WAW Credit Union in Myrtleford when you collect the key.</p>
        )}
        <nav aria-label="Site information" style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px", marginTop: 12 }}>
          <Link href="/conditions" style={{ color: "var(--navy)", textDecoration: "underline" }}>Conditions of use</Link>
          <Link href="/privacy" style={{ color: "var(--navy)", textDecoration: "underline" }}>Privacy</Link>
        </nav>
        <p style={{ marginTop: 12, fontSize: 14, color: "#5E6470" }}>Alpine Community Bus is run by the Lions Club of Myrtleford.</p>
      </div>
    </footer>
  );
}
