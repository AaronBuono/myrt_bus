import Link from "next/link";
import { OPERATOR_NAME } from "@/lib/site";

const linkStyle = { color: "inherit", textDecoration: "none" } as const;

/** Every public page: one slim row. Left: club, privacy, conditions. Right: the help email (our only contact). */
export default function PublicFooter({ helpEmail }: { helpEmail: string }) {
  return (
    <footer style={{ background: "#F7F7F7", borderTop: "1px solid #DDE1EA" }}>
      <div className="public-footer" style={{ maxWidth: 1200, margin: "0 auto", padding: "22px 24px", fontSize: 16, color: "#222" }}>
        <p>
          © {new Date().getFullYear()} {OPERATOR_NAME}
          <span aria-hidden style={{ margin: "0 10px" }}>·</span>
          <Link href="/privacy" style={linkStyle} className="footer-link">Privacy</Link>
          <span aria-hidden style={{ margin: "0 10px" }}>·</span>
          <Link href="/conditions" style={linkStyle} className="footer-link">Conditions</Link>
        </p>
        <a href={`mailto:${helpEmail}`} style={{ ...linkStyle, fontWeight: 600, wordBreak: "break-all" }} className="footer-link"
           aria-label={`Email the Alpine Community Bus team at ${helpEmail}`}>
          {helpEmail}
        </a>
      </div>
    </footer>
  );
}
