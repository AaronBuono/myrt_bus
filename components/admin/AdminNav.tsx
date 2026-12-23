import Link from "next/link";

// Day-to-day tabs. Set-and-forget config lives under Settings as sub-tabs,
// so the main bar stays short.
const TABS = [
  { key: "dashboard", label: "Dashboard" },
  { key: "day", label: "Today" },
  { key: "bookings", label: "Bookings" },
  { key: "book", label: "New booking" },
  { key: "bus", label: "Bus" },
  { key: "assets", label: "Assets" },
  { key: "settings", label: "Settings" },
] as const;

// Settings sub-tabs. Each keeps its own ?section= key, so links such as
// /admin?section=staff&editId=… still work.
export const SETTINGS_TABS = [
  { key: "settings", label: "General" },
  { key: "hours", label: "Opening hours" },
  { key: "bank", label: "Bank" },
  { key: "pricing", label: "Pricing" },
  { key: "conditions", label: "Conditions" },
  { key: "orgs", label: "Organisations" },
  { key: "staff", label: "Staff" },
] as const;

export type AdminSection = (typeof TABS)[number]["key"] | (typeof SETTINGS_TABS)[number]["key"];

const SETTINGS_KEYS: readonly string[] = SETTINGS_TABS.map((t) => t.key);

export function isSettingsSection(section: string): boolean {
  return SETTINGS_KEYS.includes(section);
}

export default function AdminNav({ section }: { section: AdminSection }) {
  const inSettings = isSettingsSection(section);
  return (
    <nav className="bg-white border-b border-[#DDE1EA] sticky top-14 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex overflow-x-auto scrollbar-hide gap-0">
          {TABS.map((tab) => {
            const active = tab.key === "settings" ? inSettings : tab.key === section;
            return (
              <Link
                key={tab.key}
                href={`/admin?section=${tab.key}`}
                aria-current={active ? "page" : undefined}
                className={[
                  "flex-shrink-0 px-4 py-3.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap",
                  active
                    ? "border-brand-blue text-brand-blue"
                    : "border-transparent text-[#5E6470] hover:text-brand-blue hover:border-brand-blue/30",
                ].join(" ")}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>
      </div>
      {inSettings && (
        <div className="bg-[#F5F6F8] border-t border-[#DDE1EA]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex overflow-x-auto scrollbar-hide gap-2 py-2" aria-label="Settings">
              {SETTINGS_TABS.map((tab) => {
                const active = tab.key === section;
                return (
                  <Link
                    key={tab.key}
                    href={`/admin?section=${tab.key}`}
                    aria-current={active ? "page" : undefined}
                    className={[
                      "flex-shrink-0 rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
                      active
                        ? "bg-brand-blue text-white"
                        : "bg-white text-[#5E6470] border border-[#DDE1EA] hover:text-brand-blue hover:border-brand-blue/40",
                    ].join(" ")}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
