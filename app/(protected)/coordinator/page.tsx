import { requireRole, canSeePii, canUseCounter } from "@/lib/auth";
import Link from "next/link";
import { runNoSmartphoneSweep } from "@/lib/notifications";
import DashboardSection from "../admin/sections/DashboardSection";
import BookingsSection from "../admin/sections/BookingsSection";
import AssetsSection from "../admin/sections/AssetsSection";
import DaySection from "../admin/sections/DaySection";
import CompleteDetailsSection from "../admin/sections/CompleteDetailsSection";
import NewBookingSection from "../admin/sections/NewBookingSection";

type SearchParams = Promise<{
  section?: string;
  source?: string;
  status?: string;
  category?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  bookingId?: string;
  date?: string;
  month?: string;
}>;

const TABS = [
  { key: "day", label: "Today" },
  { key: "assets", label: "Assets" },
  { key: "dashboard", label: "Dashboard" },
  { key: "bookings", label: "Bookings" },
  { key: "book", label: "New booking" },
] as const;

type CoordSection = (typeof TABS)[number]["key"];

export default async function CoordinatorPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireRole("bus_coordinator", "waw_staff", "lions_staff");
  await runNoSmartphoneSweep();
  const params = await searchParams;
  const section = (params.section ?? (user.role === "waw_staff" ? "day" : "dashboard")) as CoordSection;
  const showPii = canSeePii(user);
  const canMakeBookings = canUseCounter(user);
  const tabs = TABS.filter((t) => t.key !== "book" || canMakeBookings);

  return (
    <>
      {/* Tab nav */}
      <nav className="bg-white border-b border-[#DDE1EA] sticky top-14 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex overflow-x-auto gap-0">
            {tabs.map((tab) => {
              const active = tab.key === section;
              return (
                <Link
                  key={tab.key}
                  href={`/coordinator?section=${tab.key}`}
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
      </nav>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {section === "day" && <DaySection date={params.date} month={params.month} showPii={showPii} canAct={canUseCounter(user)} basePath="/coordinator" />}
        {section === "dashboard" && <DashboardSection basePath="/coordinator" />}
        {section === "assets" && <AssetsSection basePath="/coordinator" canAct={canUseCounter(user)} />}
        {params.section === "details" && canMakeBookings && <CompleteDetailsSection bookingId={params.bookingId} date={params.date} basePath="/coordinator" />}
        {section === "book" && canMakeBookings && <NewBookingSection source="waw" />}
        {section === "bookings" && (
          <BookingsSection
            source={params.source}
            status={params.status}
            category={params.category}
            search={params.search}
            dateFrom={params.dateFrom}
            dateTo={params.dateTo}
            bookingId={params.bookingId}
            viewer={{ canManage: false, showPii, basePath: "/coordinator", canFlag: canMakeBookings }}
          />
        )}
      </div>
    </>
  );
}
