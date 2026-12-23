"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { OPERATOR_NAME } from "@/lib/site";
import { PHOTOS_PATH } from "@/lib/photos";

const LINKS = [
  { href: "/#prices", label: "Prices" },
  { href: "/#where", label: "Where to go" },
  { href: PHOTOS_PATH, label: "Bus photos" },
  { href: "/contact", label: "Contact" },
];

export default function PublicHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);

  return (
    <header className="d-header">
      <div className="d-wrap d-header-in">
        <Link href="/" className="d-brand" onClick={close}>
          <Image src="/logo-lions.png" alt="" width={48} height={48} style={{ width: 48, height: 48 }} />
          <span>
            <span className="d-brand-name">Alpine Community Bus</span>
            <span className="d-brand-sub">{OPERATOR_NAME}</span>
          </span>
        </Link>

        <nav className="d-nav" aria-label="Main">
          {LINKS.map((l) => <Link key={l.href} href={l.href}>{l.label}</Link>)}
          <Link href="/book" className="d-btn d-btn-sm">Book the bus</Link>
        </nav>

        <button
          type="button"
          className="d-menu-btn"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-expanded={menuOpen}
          aria-controls="site-menu"
        >
          {menuOpen ? "Close" : "Menu"}
        </button>
      </div>

      {menuOpen && (
        <nav id="site-menu" className="d-wrap d-menu" aria-label="Main">
          {LINKS.map((l) => <Link key={l.href} href={l.href} onClick={close}>{l.label}</Link>)}
          <Link href="/book" className="d-btn" onClick={close}>Book the bus</Link>
        </nav>
      )}
    </header>
  );
}
