import Link from "next/link";
import { getBusDetails, getBlockouts, getPastBlockouts, getBlockout } from "@/lib/queries/bus";
import { BLOCKOUT_REASONS, blockoutDates, type Blockout } from "@/lib/bus";
import BusDetailsForm from "@/components/admin/BusDetailsForm";
import BlockoutForm from "@/components/admin/BlockoutForm";
import DeleteBlockoutBtn from "@/components/admin/DeleteBlockoutBtn";
import { fmtDateTime, todayInMelbourne } from "@/lib/time";

function BlockoutRow({ b, today, canEdit }: { b: Blockout; today: string; canEdit: boolean }) {
  const now = b.startDate <= today && b.endDate >= today;
  return (
    <li className={`flex flex-wrap items-start justify-between gap-3 py-3 ${now ? "rounded-lg bg-red-50 px-3" : ""}`}>
      <div className="min-w-0">
        <p className="text-[15px] font-bold">
          {blockoutDates(b)}
          {now && <span className="ml-2 rounded bg-red-600 px-2 py-0.5 text-xs font-bold uppercase text-white">Off the road now</span>}
        </p>
        <p className="text-[15px]">{BLOCKOUT_REASONS[b.reason]}{b.notes ? ` · ${b.notes}` : ""}</p>
        {b.createdBy && <p className="text-sm text-[#5E6470]">Added by {b.createdBy}</p>}
      </div>
      {canEdit && (
        <div className="flex items-center gap-4">
          <Link href={`/admin?section=bus&editId=${b.id}`} className="text-sm font-semibold text-brand-blue hover:underline">Edit</Link>
          <DeleteBlockoutBtn id={b.id} label={blockoutDates(b)} />
        </div>
      )}
    </li>
  );
}

export default async function BusSection({ editId }: { editId?: string }) {
  const today = todayInMelbourne();
  const [bus, upcoming, past, editing] = await Promise.all([
    getBusDetails(),
    getBlockouts(today),
    getPastBlockouts(today),
    editId && /^[0-9a-f-]{36}$/i.test(editId) ? getBlockout(editId) : Promise.resolve(null),
  ]);
  const title = [bus.year, bus.make, bus.model].filter(Boolean).join(" ");

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="card space-y-4" aria-labelledby="blockout-heading">
        <div>
          <h2 id="blockout-heading" className="text-xl font-bold text-brand-blue">Block out the bus</h2>
          <p className="text-[15px] text-[#5E6470]">For a service, tyre change, repairs, or any day the bus can&apos;t go out. No fake booking needed.</p>
        </div>
        {editing ? (
          <div className="rounded-lg border border-brand-blue p-4">
            <h3 className="mb-3 text-base font-bold">Editing {blockoutDates(editing, true)}</h3>
            <BlockoutForm key={editing.id} blockout={editing} today={today} cancelHref="/admin?section=bus" />
          </div>
        ) : (
          <BlockoutForm today={today} />
        )}

        <div className="border-t border-[#F0F1F4] pt-3">
          <h3 className="text-base font-bold">Current and upcoming block-outs</h3>
          {upcoming.length === 0 ? (
            <p className="py-2 text-[15px] text-[#5E6470]">None. The bus is available every day bookings allow.</p>
          ) : (
            <ul className="divide-y divide-[#F0F1F4]">
              {upcoming.map((b) => <BlockoutRow key={b.id} b={b} today={today} canEdit />)}
            </ul>
          )}
        </div>
        {past.length > 0 && (
          <details className="border-t border-[#F0F1F4] pt-3">
            <summary className="cursor-pointer text-base font-bold text-brand-blue">Past block-outs ({past.length === 10 ? "last 10" : past.length})</summary>
            <ul className="divide-y divide-[#F0F1F4]">
              {past.map((b) => <BlockoutRow key={b.id} b={b} today={today} canEdit={false} />)}
            </ul>
          </details>
        )}
      </section>

      <section className="card space-y-4" aria-labelledby="bus-heading">
        <div>
          <h2 id="bus-heading" className="text-xl font-bold text-brand-blue">Bus details{title ? `: ${title}` : ""}</h2>
          {!!bus.updatedBy && <p className="text-sm text-[#5E6470]">Last updated {fmtDateTime(bus.updatedAt)} by {bus.updatedBy}</p>}
        </div>
        <BusDetailsForm bus={bus} />
      </section>
    </div>
  );
}
