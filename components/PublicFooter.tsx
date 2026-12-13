import Link from "next/link";
import { OPERATOR_NAME } from "@/lib/site";

/** Every public page. The help email is our only contact; staff sign in from here. */
export default function PublicFooter({ helpEmail }: { helpEmail: string }) {
  return (
    <footer className="pub-footer">
      <div className="pub-wrap pub-footer-inner">
        <div>
          <p style={{ color: "var(--ink)", fontWeight: 700 }}>Alpine Community Bus</p>
          <p>Run by the {OPERATOR_NAME}</p>
          <p style={{ marginTop: 8 }}>
            Questions? Email{" "}
            <a href={`mailto:${helpEmail}`} style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{helpEmail}</a>
          </p>
        </div>
        <nav aria-label="Footer">
          <Link href="/conditions">Conditions of use</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/login">Staff login</Link>
        </nav>
      </div>
    </footer>
  );
}
