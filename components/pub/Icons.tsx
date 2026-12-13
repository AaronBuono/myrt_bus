// One stroke set (24px grid, 2px stroke) for the public pages. Decorative: hidden from screen readers.
type P = { size?: number; className?: string };
const base = (size: number) => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true,
});

export const InfoIcon = ({ size = 22, className }: P) => (
  <svg {...base(size)} className={className}><circle cx="12" cy="12" r="10" /><path d="M12 16v-5M12 8h.01" /></svg>
);
export const AlertIcon = ({ size = 22, className }: P) => (
  <svg {...base(size)} className={className}><circle cx="12" cy="12" r="10" /><path d="M12 7v6M12 17h.01" /></svg>
);
export const CheckCircleIcon = ({ size = 22, className }: P) => (
  <svg {...base(size)} className={className}><circle cx="12" cy="12" r="10" /><path d="m8 12.5 2.5 2.5L16 9.5" /></svg>
);
export const TickIcon = ({ size = 20, className }: P) => (
  <svg {...base(size)} className={className}><path d="M5 12.5 10 17.5 19 7" /></svg>
);
export const ArrowLeftIcon = ({ size = 20, className }: P) => (
  <svg {...base(size)} className={className}><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
);
export const ArrowRightIcon = ({ size = 20, className }: P) => (
  <svg {...base(size)} className={className}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
export const ChevronLeftIcon = ({ size = 22, className }: P) => (
  <svg {...base(size)} className={className}><path d="m15 6-6 6 6 6" /></svg>
);
export const ChevronRightIcon = ({ size = 22, className }: P) => (
  <svg {...base(size)} className={className}><path d="m9 6 6 6-6 6" /></svg>
);
export const KeyIcon = ({ size = 24, className }: P) => (
  <svg {...base(size)} className={className}><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M15 8l2 2" /></svg>
);
export const BusIcon = ({ size = 24, className }: P) => (
  <svg {...base(size)} className={className}><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M3 11h18M7 17v2M17 17v2M7 14h.01M17 14h.01" /></svg>
);
export const MailIcon = ({ size = 24, className }: P) => (
  <svg {...base(size)} className={className}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
);

export const CameraIcon = ({ size = 28, className }: P) => (
  <svg {...base(size)} className={className}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
);

/** Page title band used by the booking, manage, QR and trip pages. */
export function PageHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <div style={{ borderBottom: "1px solid var(--line)", background: "var(--band)" }}>
      <div className="pub-narrow" style={{ paddingTop: 32, paddingBottom: 24 }}>
        <h1 className="pub-h1" style={{ fontSize: "clamp(30px, 5vw, 40px)" }}>{title}</h1>
        {sub && <p className="pub-muted" style={{ marginTop: 6 }}>{sub}</p>}
      </div>
    </div>
  );
}

/** Tinted box with an icon: "pay at pickup", errors, "this link no longer works". */
export function Notice({ tone = "blue", children, role }: { tone?: "blue" | "amber" | "red" | "green"; children: React.ReactNode; role?: string }) {
  const Icon = tone === "red" ? AlertIcon : tone === "green" ? CheckCircleIcon : InfoIcon;
  return (
    <div className={`pub-notice pub-notice-${tone}`} role={role}>
      <Icon />
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}
