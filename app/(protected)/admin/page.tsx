import { requireRole } from "@/lib/auth";
import { runNoSmartphoneSweep } from "@/lib/notifications";
import DaySection from "./sections/DaySection";
import AdminNav, { type AdminSection } from "@/components/admin/AdminNav";
import DashboardSection from "./sections/DashboardSection";
import BookingsSection from "./sections/BookingsSection";
import PricingSection from "./sections/PricingSection";
import ConditionsSection from "./sections/ConditionsSection";
import OrgsSection from "./sections/OrgsSection";
import StaffSection from "./sections/StaffSection";
import SettingsSection from "./sections/SettingsSection";
import CompleteDetailsSection from "./sections/CompleteDetailsSection";
import NewBookingSection from "./sections/NewBookingSection";
import AssetsSection from "./sections/AssetsSection";
import InvoicesSection from "./sections/InvoicesSection";
import BusSection from "./sections/BusSection";

type SearchParams = Promise<{
  section?: string;
  source?: string;
  status?: string;
  category?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  editId?: string;
  create?: string;
  invite?: string;
  bookingId?: string;
  date?: string;
  month?: string;
  modify?: string;
  kind?: string;
}>;

export default async function AdminPage({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin");
  await runNoSmartphoneSweep();
  const params = await searchParams;
  const section = (params.section ?? "dashboard") as AdminSection;

  return (
    <>
      <AdminNav section={section} />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {section === "dashboard" && <DashboardSection basePath="/admin" />}
        {section === "day" && <DaySection date={params.date} month={params.month} showPii canAct adminTools basePath="/admin" />}
        {section === "bookings" && (
          <BookingsSection
            source={params.source}
            status={params.status}
            category={params.category}
            search={params.search}
            dateFrom={params.dateFrom}
            dateTo={params.dateTo}
            bookingId={params.bookingId}
            modify={params.modify === "1"}
            viewer={{ canManage: true, showPii: true, basePath: "/admin", canFlag: true }}
          />
        )}
        {params.section === "details" && <CompleteDetailsSection bookingId={params.bookingId} date={params.date} basePath="/admin" />}
        {section === "book" && (
          <NewBookingSection source={params.kind === "admin" ? "admin" : "paper"} basePath="/admin" />
        )}
        {section === "pricing" && <PricingSection />}
        {section === "conditions" && <ConditionsSection />}
        {section === "orgs" && (
          <OrgsSection
            editId={params.editId}
            create={params.create === "1"}
          />
        )}
        {section === "staff" && (
          <StaffSection
            editId={params.editId}
            create={params.create === "1"}
            invite={params.invite}
          />
        )}
        {section === "invoices" && <InvoicesSection />}
        {section === "bus" && <BusSection editId={params.editId} />}
        {section === "assets" && <AssetsSection editId={params.editId} basePath="/admin" canAct canManage />}
        {section === "settings" && <SettingsSection part="general" />}
        {section === "hours" && <SettingsSection part="hours" />}
        {section === "bank" && <SettingsSection part="bank" />}
      </div>
    </>
  );
}
