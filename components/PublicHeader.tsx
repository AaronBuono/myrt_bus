import Image from "next/image";
import Link from "next/link";

/** Every public page. Logo and name on every screen size; "Book the bus" always visible (no menu to open). */
export default function PublicHeader({ showBook = true }: { showBook?: boolean }) {
  return (
    <header className="pub-header">
      <div className="pub-wrap pub-header-inner">
        <Link href="/" className="pub-brand" aria-label="Alpine Community Bus, home">
          <Image src="/logo-lions.png" alt="" width={44} height={44} className="rounded-full flex-shrink-0" priority />
          <span style={{ minWidth: 0 }}>
            <span className="pub-brand-name" style={{ display: "block" }}>Alpine Community Bus</span>
            <span className="pub-brand-sub">Run by the Myrtleford Lions Club</span>
          </span>
        </Link>
        {showBook && (
          <Link href="/book" className="pub-btn pub-btn-sm" style={{ flexShrink: 0 }}>Book the bus</Link>
        )}
      </div>
    </header>
  );
}
