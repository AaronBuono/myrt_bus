import Link from "next/link";
import { getDayView, getKeysOut } from "@/lib/queries/admin";
import { getKeys } from "@/lib/queries/keys";
import { keyDay, type BusKey } from "@/lib/keys";
import { getHireWindows } from "@/lib/queries/booking";
import { addDaysIso, keyPickupText } from "@/lib/hours";
import { getBlockoutsBetween } from "@/lib/queries/bus";
import { BLOCKOUT_REASONS, blockoutDates } from "@/lib/bus";
import StatusBadge from "@/components/admin/StatusBadge";
import PickupForm from "@/components/admin/PickupForm";
import ReturnForm from "@/components/admin/ReturnForm";
import KeysBackBtn from "@/components/admin/KeysBackBtn";
import MonthCalendar from "@/components/admin/MonthCalendar";
import { isMonth } from "@/lib/month-calendar";
import { fmtInstantTime, fmtDateTime, fmtIsoDateLong, todayInMelbourne } from "@/lib/time";
import { formatAuMobile } from "@/lib/validation/booking";
import { isPayable, isAmountUnknown, isPaymentMethod, PAYMENT_METHOD_LABELS } from "@/lib/payment";

type Row = Record<string, unknown>;

function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function fmtAUD(n: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(n);
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-1.5 text-[15px]">
      <span className="w-24 flex-shrink-0 text-[#5E6470]">{label}</span>
      <span className="min-w-0 break-words font-medium text-[#1A1A1A]">{children}</span>
    </div>
  );
}

type KeyOut = { reference: string; contact: string | null; returnAt: string };

function BookingCard({ b, mode, showPii, canAct, adminTools, basePath, day, keysOut = [], keys = [] }: {
  b: Row; mode: "pickup" | "return"; showPii: boolean; canAct: boolean; adminTools: boolean; basePath: string;
  /** The day being viewed, to come back to after filling in a booking's details. */
  day: string;
  /** Other hires holding a key now: with every key out, a handover gets a warning (not a block). */
  keysOut?: KeyOut[];
  keys?: BusKey[];
}) {
  const status = b.status as string;
  const cancelled = status === "cancelled";
  // Overdue only once the booked return time has actually passed (not just "out on a day that isn't its return day").
  const overdue = mode === "return" && status === "picked_up" && b.return_time_passed === true;
  const payable = isPayable(b);
  const paid = !!b.paid_at;
  const owing = payable && !paid ? Number(b.amount_due) : null;
  const method = isPaymentMethod(b.payment_method) ? PAYMENT_METHOD_LABELS[b.payment_method].toLowerCase() : null;
  const phone = b.contact_phone as string;
  const driverMobile = b.driver_mobile as string | null;
  // The portal moved it to picked_up at the booked time (no smartphone); WAW can still record the handover.
  // Taken by WAW with only dates, name and mobile: the rest must be filled in before the key goes out.
  const detailsPending = b.details_pending === true && status === "confirmed";
  const autoOutNoHandover = status === "picked_up" && !!b.auto_picked_up_at && !b.keys_collected_at;

  return (
    <article className={`card space-y-3 ${cancelled ? "opacity-60 bg-[#F8F9FC]" : ""} ${overdue ? "border-red-300" : ""}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link href={`${basePath}?section=bookings&bookingId=${b.id as string}`} className="font-mono text-xl font-bold text-brand-blue hover:underline">
            {b.reference as string}
          </Link>
          <p className={`text-lg font-bold ${cancelled ? "line-through" : ""}`}>
            {mode === "pickup" ? "Pick up" : "Drop off"}{" "}
            {mode === "pickup" ? (b.is_key_ahead === true ? fmtDateTime(b.pickup_at) : fmtInstantTime(b.pickup_at)) : fmtInstantTime(b.return_at)}
            {overdue && <span className="ml-2 text-base text-red-700">overdue since {fmtDateTime(b.return_at)}</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!!b.no_smartphone && !cancelled && <span className="badge-amber">No smartphone</span>}
          {detailsPending && <span className="badge-amber">Details needed</span>}
          <StatusBadge status={status} />
        </div>
      </header>

      {!!b.key_pickup && status === "confirmed" && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-base font-bold text-amber-900">
          Collecting the key {keyPickupText(b.key_pickup as string)} (WAW is closed at the pick-up time)
        </p>
      )}

      {!!b.no_smartphone && !cancelled && (
        <p className="text-[15px] text-[#5E6470]">
          No smartphone: the portal marks the bus out at {fmtInstantTime(b.pickup_at)} and back at {fmtInstantTime(b.return_at)}. No pick-up or drop-off photos.
        </p>
      )}

      {cancelled && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-800">
          <p className="font-bold">Cancelled {fmtDateTime(b.cancelled_at)}. Do not hand over the key.</p>
          {!!b.replaced_by_reference && <p>Replaced by booking {b.replaced_by_reference as string}.</p>}
          {!b.replaced_by_reference && !!b.cancellation_reason && <p>{b.cancellation_reason as string}</p>}
        </div>
      )}

      <div className="divide-y divide-[#F0F1F4]">
        <Detail label="Booker">{b.booker_name as string}</Detail>
        <Detail label="Contact">
          {b.contact_person as string}
          {phone && <> · <a href={`tel:${phone}`} className="text-brand-blue underline">{formatAuMobile(phone)}</a></>}
        </Detail>
        {!!b.driver_name && (
          <Detail label="Driver">
            {b.driver_name as string}
            {driverMobile && <> · <a href={`tel:${driverMobile}`} className="text-brand-blue underline">{formatAuMobile(driverMobile)}</a></>}
          </Detail>
        )}
        {showPii && !!b.licence_number && (
          <Detail label="Licence">
            {(b.licence_state as string) ?? "—"} {b.licence_number as string}{b.licence_expiry ? `, expires ${fmtIsoDateLong(String(b.licence_expiry))}` : ""}
          </Detail>
        )}
        {showPii && !!b.home_address && <Detail label="Address">{b.home_address as string}</Detail>}
        <Detail label="Trip">{b.destination === b.zone_name ? (b.destination as string) : `${b.destination as string} (${b.zone_name as string})`}</Detail>
        <Detail label={mode === "pickup" ? "Drops off" : "Went out"}>
          {mode === "pickup" ? fmtDateTime(b.return_at) : fmtDateTime(b.keys_collected_at ?? b.pickup_at)}
        </Detail>
        {!cancelled && (mode === "pickup" || owing !== null) && (
          <Detail label="Payment">
            {paid
              ? <span className="text-green-800">✓ Paid {fmtAUD(Number(b.amount_due))}{method ? ` by ${method}` : ""}, {fmtDateTime(b.paid_at)}</span>
              : b.category === "c" ? "No charge"
              : isAmountUnknown(b) ? "Worked out once the details are filled in"
              : b.is_invoiced_org ? "Invoiced to organisation"
              : owing !== null ? <span className="font-bold text-red-700">{fmtAUD(owing)} to pay, not paid yet</span>
              : "Nothing to pay"}
          </Detail>
        )}
        {status === "returned" && mode === "return" && !!b.auto_returned_at && (
          <Detail label="Dropped off">Marked back automatically at {fmtDateTime(b.auto_returned_at)} (no smartphone)</Detail>
        )}
        {status === "returned" && mode === "return" && b.odometer_in !== null && (
          <Detail label="Dropped off">
            {b.odometer_out !== null ? <>{Number(b.odometer_in) - Number(b.odometer_out)} km · </> : null}
            fuel {b.fuel_full ? "full" : "NOT full"} · {b.bus_cleaned ? "clean" : "NOT clean"}
            {!!b.damage_notes && <> · damage: {b.damage_notes as string}</>}
          </Detail>
        )}
        {!cancelled && !!b.keys_collected_at && <Detail label="Key">{(b.key_name as string | null) ?? "Not recorded"}</Detail>}
        {mode === "return" && !!b.keys_returned_at && (
          <Detail label="Keys back">
            <span className="text-green-800">✓ {fmtDateTime(b.keys_returned_at)}{b.keys_back_by ? ` by ${b.keys_back_by as string}` : ""}</span>
          </Detail>
        )}
      </div>

      {canAct && detailsPending && mode === "pickup" && (
        <div className="space-y-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-3">
          <p className="text-[15px]">
            <strong>Some details are missing.</strong> Fill in the driver, licence and destination, and have the hirer
            agree to the conditions. Then you can hand over the key.
          </p>
          <Link href={`${basePath}?section=details&bookingId=${b.id as string}&date=${day}`} className="btn-primary btn-lg flex w-full justify-center">Fill in the rest</Link>
        </div>
      )}
      {canAct && !detailsPending && mode === "pickup" && (status === "confirmed" || autoOutNoHandover) && (b.is_pickup_day === true || b.is_key_ahead === true) && (
        <details className="rounded-lg border border-[#DDE1EA] p-3 open:bg-[#F8F9FC]">
          <summary className="cursor-pointer text-base font-bold text-brand-blue">
            Hand over keys{owing !== null ? `: collect ${fmtAUD(owing)}` : ""}
          </summary>
          <div className="mt-3">
            <PickupForm
              bookingId={b.id as string}
              owing={owing}
              keysOut={keysOut.filter((k) => k.reference !== b.reference).map((k) => ({ reference: k.reference, contact: k.contact, until: fmtDateTime(k.returnAt) }))}
              keys={keys.filter((k) => k.isActive).map((k) => ({
                id: k.id, name: k.name,
                heldBy: k.holder && {
                  bookingId: k.holder.bookingId, reference: k.holder.reference, contact: k.holder.contact,
                  until: fmtDateTime(k.holder.returnAt), live: k.holder.state === "on_hire",
                },
              }))}
              prevKeys={b.prev_keys_id ? {
                id: b.prev_keys_id as string, reference: b.prev_keys_reference as string,
                contact: (b.prev_keys_contact as string | null) ?? null,
                stillOutUntil: b.prev_keys_still_out === true ? fmtDateTime(b.prev_keys_return_at as string) : null,
                keyId: (b.prev_keys_key_id as string | null) ?? null, keyName: (b.prev_keys_key_name as string | null) ?? null,
              } : null}
            />
          </div>
        </details>
      )}
      {canAct && mode === "return" && !cancelled && !b.keys_returned_at && (status === "returned" || status === "picked_up") && (
        <KeysBackBtn bookingId={b.id as string} stillOut={status === "picked_up"} />
      )}
      {/* Admin fallback only (hirer skipped the drop-off photos): WAW never see the bus, so they just tick keys back. */}
      {adminTools && mode === "return" && status === "picked_up" && (
        <details className="rounded-lg border border-[#DDE1EA] p-3 open:bg-[#F8F9FC]">
          <summary className="cursor-pointer text-base font-bold text-brand-blue">Admin: record drop-off for the hirer (odometer, fuel, cleaning)</summary>
          <div className="mt-3"><ReturnForm bookingId={b.id as string} /></div>
        </details>
      )}
      {mode === "pickup" && status !== "confirmed" && !cancelled && !autoOutNoHandover && !!b.keys_collected_at && (
        <p className="text-[15px] text-[#5E6470]">Keys handed over {fmtDateTime(b.keys_collected_at)}{b.odometer_out !== null ? `, odometer ${String(b.odometer_out)} km` : ""}</p>
      )}
      {mode === "pickup" && !!b.auto_picked_up_at && !cancelled && (
        <p className="text-[15px] text-[#5E6470]">Marked out automatically at {fmtDateTime(b.auto_picked_up_at)} (no smartphone).</p>
      )}
    </article>
  );
}

export default async function DaySection({ date, month, showPii, canAct, adminTools = false, basePath }: {
  date?: string; month?: string; showPii: boolean; canAct: boolean;
  /** Admin only: the old staff drop-off form, kept as a fallback. */
  adminTools?: boolean; basePath: string;
}) {
  const today = todayInMelbourne();
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today;
  const [rows, blockouts, windows, keysOut, keys] = await Promise.all([getDayView(day), getBlockoutsBetween(day, day), getHireWindows(), getKeysOut(), getKeys()]);
  const calMonth = isMonth(month) ? month : day.slice(0, 7);

  const pickups = rows.filter((b) => b.is_pickup_day === true);
  // Getting the key early: from its key day (the last WAW opening before an out-of-hours pick-up),
  // or the day before any pick-up. Handed over today stays listed with its tick.
  const earlyKeys = rows.filter((b) => {
    if (b.is_key_ahead !== true || b.status === "cancelled") return false;
    if (b.status === "picked_up") return true;
    const start = b.start_day as string;
    // The hirer's chosen key pick-up day, else the last WAW opening before an out-of-hours pick-up.
    const collect = keyDay(windows, { collectedDay: null, keyPickup: b.key_pickup as string | null, startDay: start, pickupTime: b.pickup_hm as string });
    return addDaysIso(day, 1) === start || collect <= day;
  });
  const returns = rows.filter(
    (b) =>
      // Due back today, or still out after its return day, or dropped off without the keys ticked
      // back yet. A booking picked up today that returns on a later day is not a drop-off today.
      (b.is_return_day === true ||
        (b.is_after_return_day === true && (b.status === "picked_up" || (b.status === "returned" && !b.keys_returned_at)))) &&
      !(b.is_pickup_day === true && b.status === "confirmed") &&
      !(b.is_pickup_day === true && b.status === "cancelled"),
  );

  const nav = (d: string) => `${basePath}?section=day&date=${d}`;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="card space-y-3">
        <h2 className="text-xl font-bold text-brand-blue">{fmtIsoDateLong(day)}{day === today && " (today)"}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={nav(shiftDate(day, -1))} className="btn-secondary">← Prev</Link>
          {day !== today && <Link href={nav(today)} className="btn-secondary">Today</Link>}
          <Link href={nav(shiftDate(day, 1))} className="btn-secondary">Next →</Link>
          <form method="GET" action={basePath} className="flex items-center gap-2">
            <input type="hidden" name="section" value="day" />
            <label htmlFor="day-picker" className="sr-only">Go to date</label>
            <input id="day-picker" type="date" name="date" defaultValue={day} className="form-input form-input-lg w-auto" />
            <button type="submit" className="btn-primary">Go</button>
          </form>
        </div>
      </div>

      {blockouts.map((bo) => (
        <div key={bo.id} role="status" className="rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-red-900">
          <p className="text-lg font-bold">Bus off the road: {BLOCKOUT_REASONS[bo.reason]}</p>
          <p className="text-[15px]">{blockoutDates(bo, true)}{bo.notes ? ` · ${bo.notes}` : ""}</p>
          <p className="text-[15px]">It can&apos;t be booked or handed over on these days.</p>
        </div>
      ))}

      <MonthCalendar month={calMonth} selected={day} today={today} basePath={basePath} windows={windows} />

      <section className="space-y-3">
        <h3 className="text-lg font-bold">Pick-ups ({pickups.length})</h3>
        {pickups.length === 0 && <p className="card text-[15px] text-[#5E6470]">No pick-ups on this day.</p>}
        {pickups.map((b) => (
          <BookingCard key={`p-${b.id as string}`} b={b} mode="pickup" showPii={showPii} canAct={canAct} adminTools={adminTools} basePath={basePath} day={day} keysOut={keysOut} keys={keys} />
        ))}
      </section>

      {earlyKeys.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-lg font-bold">Getting the key early ({earlyKeys.length})</h3>
          <p className="text-[15px] text-[#5E6470]">These hires start on a later day. The hirer can collect the key now.</p>
          {earlyKeys.map((b) => (
            <BookingCard key={`k-${b.id as string}`} b={b} mode="pickup" showPii={showPii} canAct={canAct} adminTools={adminTools} basePath={basePath} day={day} keysOut={keysOut} keys={keys} />
          ))}
        </section>
      )}

      <section className="space-y-3">
        <h3 className="text-lg font-bold">Drop-offs ({returns.length})</h3>
        {returns.length === 0 && <p className="card text-[15px] text-[#5E6470]">No drop-offs due on this day.</p>}
        {returns.map((b) => (
          <BookingCard key={`r-${b.id as string}`} b={b} mode="return" showPii={showPii} canAct={canAct} adminTools={adminTools} basePath={basePath} day={day} />
        ))}
      </section>
    </div>
  );
}
