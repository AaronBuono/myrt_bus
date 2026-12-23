import { getBookingsList } from "@/lib/queries/admin";
import { isAmountUnknown } from "@/lib/payment";
import { CATEGORY_LABELS } from "@/lib/category";
import StatusBadge, { SourceBadge } from "@/components/admin/StatusBadge";
import CancelBookingBtn from "@/components/admin/CancelBookingBtn";
import BookingDetailSection from "./BookingDetailSection";
import ClickableRow from "@/components/admin/ClickableRow";
import { formatAuMobile } from "@/lib/validation/booking";

export type BookingViewer = {
  /** Admin only: cancel, change dates, resend confirmation */
  canManage: boolean;
  /** Licence numbers and addresses */
  showPii: boolean;
  basePath: string;
  /** Admin and WAW (counter roles): turn "No smartphone" on or off, tick keys back */
  canFlag?: boolean;
};

function fmtDate(d: unknown) {
  if (!d) return "-";
  return new Date(d as string).toLocaleDateString("en-AU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function fmtAUD(n: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(n);
}

// "current" is the default when the page opens (no status in the URL); "" (All) is what the
// form submits when someone picks All statuses.
const STATUS_OPTIONS = [
  { value: "current", label: "Upcoming & active" },
  { value: "", label: "All statuses" },
  { value: "confirmed", label: "Confirmed" },
  { value: "picked_up", label: "Picked up" },
  { value: "returned", label: "Dropped off" },
  { value: "cancelled", label: "Cancelled" },
];

const CAT_OPTIONS = [
  { value: "", label: "All categories" },
  { value: "a", label: CATEGORY_LABELS.a },
  { value: "b", label: CATEGORY_LABELS.b },
  { value: "c", label: CATEGORY_LABELS.c },
];

const SOURCE_OPTIONS = [
  { value: "", label: "All sources" },
  { value: "online", label: "Online" },
  { value: "waw", label: "WAW (on behalf)" },
  { value: "paper", label: "Paper (copied in)" },
  { value: "admin", label: "Admin (taken by)" },
];

type Props = {
  source?: string;
  status?: string;
  category?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  bookingId?: string;
  modify?: boolean;
  viewer: BookingViewer;
};

export default async function BookingsSection({
  source,
  status = "current",
  category,
  search,
  dateFrom,
  dateTo,
  bookingId,
  modify = false,
  viewer,
}: Props) {
  const canCancel = viewer.canManage;
  if (bookingId) {
    return <BookingDetailSection bookingId={bookingId} viewer={viewer} modify={modify} />;
  }

  const bookings = await getBookingsList({ status, category, search, dateFrom, dateTo, source });
  // Same filters, every status: so a search for an old reference is one click away.
  const allStatusesHref = `?${new URLSearchParams({
    section: "bookings",
    status: "",
    ...Object.fromEntries(
      Object.entries({ search, category, source, dateFrom, dateTo }).filter(([, v]) => v),
    ),
  })}`;

  return (
    <div className="space-y-4">
      {/* Filters */}
      <form method="GET" className="card p-4">
        <input type="hidden" name="section" value="bookings" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <label className="form-label">Search</label>
            <input
              name="search"
              defaultValue={search}
              placeholder="Name, ref, email…"
              className="form-input"
            />
          </div>
          <div>
            <label className="form-label">Status</label>
            <select name="status" defaultValue={status} className="form-input">
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="form-label">Category</label>
            <select name="category" defaultValue={category} className="form-input">
              {CAT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="form-label">Source</label>
            <select name="source" defaultValue={source} className="form-input">
              {SOURCE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="form-label">From Date</label>
            <input
              type="date"
              name="dateFrom"
              defaultValue={dateFrom}
              className="form-input"
            />
          </div>
          <div>
            <label className="form-label">To Date</label>
            <input
              type="date"
              name="dateTo"
              defaultValue={dateTo}
              className="form-input"
            />
          </div>
        </div>
        <div className="flex gap-2 mt-3">
          <button type="submit" className="btn-primary">Filter</button>
          <a href="?section=bookings" className="btn-secondary">Reset</a>
        </div>
      </form>

      {/* Results count */}
      <p className="text-sm text-[#5E6470] font-medium">
        {bookings.length} {status === "current" && "upcoming or active "}booking{bookings.length !== 1 ? "s" : ""} found
        {bookings.length === 200 && " (showing first 200)"}
        {status === "current" && (
          <>
            {" · "}
            <a href={allStatusesHref} className="text-brand-blue font-semibold hover:underline">
              Include dropped off and cancelled
            </a>
          </>
        )}
      </p>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#F8F9FC] border-b border-[#DDE1EA]">
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Ref</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Booker</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide hidden lg:table-cell">Contact</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Dates</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide hidden md:table-cell">Zone</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide hidden md:table-cell">Driver</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Amount</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Status</th>
                {canCancel && <th className="px-4 py-3" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F4]">
              {bookings.length === 0 && (
                <tr>
                  <td colSpan={canCancel ? 9 : 8} className="px-4 py-10 text-center text-[#5E6470]">
                    No bookings match the current filters.
                    {status === "current" && (
                      <>
                        {" "}
                        <a href={allStatusesHref} className="text-brand-blue font-semibold hover:underline">
                          Search dropped-off and cancelled bookings too
                        </a>
                      </>
                    )}
                  </td>
                </tr>
              )}
              {bookings.map((b) => (
                <ClickableRow key={b.id as string} href={`?section=bookings&bookingId=${b.id as string}`} className="hover:bg-[#F8F9FC] transition-colors">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-blue whitespace-nowrap">
                    {b.reference as string}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold">{b.booker_name as string}</p>
                    {!!b.booker_email && (
                      <p className="text-xs text-[#5E6470]">{b.booker_email as string}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell text-[#5E6470]">
                    {formatAuMobile(b.contact_phone as string)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-[#5E6470]">
                    {fmtDate(b.start_date)}
                    {!!b.end_date && b.end_date !== b.start_date && (
                      <span> – {fmtDate(b.end_date)}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell text-[#5E6470]">
                    {b.zone_name as string}
                    {b.km_used !== null && b.km_used !== undefined && (
                      <p className="text-xs font-semibold text-[#1A1D23]">{Number(b.km_used).toLocaleString("en-AU")} km</p>
                    )}
                    {(b.status === "picked_up" || b.status === "returned") && <TripBadge checkedIn={!!b.checked_in} checkedOut={!!b.checked_out} />}
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell">
                    {b.driver_name ? (
                      <>
                        <p className="font-medium text-xs">{b.driver_name as string}</p>
                        <p className="text-xs text-[#5E6470]">{formatAuMobile(b.driver_mobile as string)}</p>
                      </>
                    ) : (
                      <span className="text-[#5E6470]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap">
                    {isAmountUnknown(b) ? "To be confirmed" : fmtAUD(Number(b.amount_due))}
                    {b.status !== "cancelled" && Number(b.amount_due) > 0 && (
                      b.paid_at
                        ? <p className="text-xs font-semibold text-green-800">Paid</p>
                        : <p className="text-xs font-semibold text-red-700">Not paid</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      <StatusBadge status={b.status as string} />
                      {b.details_pending === true && b.status === "confirmed" && <span className="badge-amber">Details needed</span>}
                      <SourceBadge source={b.source as string} by={b.created_by as string | null} />
                    </div>
                  </td>
                  {canCancel && (
                    <td className="px-4 py-3">
                      {(b.status === "confirmed" || b.status === "picked_up") && (
                        <CancelBookingBtn bookingId={b.id as string} />
                      )}
                    </td>
                  )}
                </ClickableRow>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** Whether the hirer sent their before / after photos. */
function TripBadge({ checkedIn, checkedOut }: { checkedIn: boolean; checkedOut: boolean }) {
  const label = checkedIn && checkedOut ? "Photos: pick-up + drop-off" : checkedIn ? "Photos: pick-up only" : checkedOut ? "Photos: drop-off only" : "No photos";
  const cls = checkedIn && checkedOut ? "text-[#1B4332]" : "text-[#B42318]";
  return <p className={`text-xs ${cls}`}>{label}</p>;
}
