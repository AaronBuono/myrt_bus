import Link from "next/link";
import { OPERATOR_NAME } from "@/lib/site";

/** Every public page. Left: the club and links (staff login lives here, not in the header). Right: the help email, our only contact. */
export default function PublicFooter({ helpEmail }: { helpEmail: string }) {
  return (
    <footer className="d-footer">
      <div className="d-wrap d-footer-in">
        <nav aria-label="Footer">
          <span>© {new Date().getFullYear()} {OPERATOR_NAME}</span>
          <Link href="/privacy">Privacy</Link>
          <Link href="/conditions">Conditions</Link>
          <Link href="/login">Staff login</Link>
        </nav>
        <a href={`mailto:${helpEmail}`} className="d-footer-help"
           aria-label={`Email the Alpine Community Bus team at ${helpEmail}`}>
          {helpEmail}
        </a>
      </div>
    </footer>
  );
}
