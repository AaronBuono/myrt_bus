import Link from "next/link";
import { OPERATOR_NAME, CONTACT_PATH } from "@/lib/site";

/** Every public page. Left: the club and links (staff login lives here, not in the header). Right: the contact form, our only contact. */
export default function PublicFooter() {
  return (
    <footer className="d-footer">
      <div className="d-wrap d-footer-in">
        <nav aria-label="Footer">
          <span>© {new Date().getFullYear()} {OPERATOR_NAME}</span>
          <Link href="/privacy">Privacy</Link>
          <Link href="/conditions">Conditions</Link>
          <Link href="/login">Staff login</Link>
        </nav>
        <Link href={CONTACT_PATH} className="d-footer-help">
          Send us a message
        </Link>
      </div>
    </footer>
  );
}
