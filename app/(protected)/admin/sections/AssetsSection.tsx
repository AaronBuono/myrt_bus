import Link from "next/link";
import { getKeyNeeds, getKeys, getKeyHistory, getUnnamedKeysOut } from "@/lib/queries/keys";
import type { BusKey, HolderState, KeyHolder } from "@/lib/keys";
import KeyForm from "@/components/admin/KeyForm";
import KeysBackBtn from "@/components/admin/KeysBackBtn";
import ChangeKeyForm from "@/components/admin/ChangeKeyForm";
import { fmtDateTime } from "@/lib/time";
import { keyShortages } from "@/lib/key-supply";
import { keyPickupText } from "@/lib/hours";
import { formatAuMobile } from "@/lib/validation/booking";

const STATE: Record<HolderState, { label: string; cls: string }> = {
  on_hire: { label: "Out with a hirer", cls: "badge-amber" },
  overdue: { label: "Out, overdue", cls: "badge-red" },
  dropped_off: { label: "Bus is back, key not ticked", cls: "badge-purple" },
  cancelled: { label: "Booking cancelled, key still out", cls: "badge-red" },
};

function Holder({ h, basePath, canAct }: { h: KeyHolder; basePath: string; canAct: boolean }) {
  return (
    <div className="space-y-3">
      <div className="text-[15px]">
        <p className="text-base">
          <Link href={`${basePath}?section=bookings&bookingId=${h.bookingId}`} className="font-mono font-bold text-brand-blue hover:underline">{h.reference}</Link>
          {h.contact && <> · <span className="font-semibold">{h.contact}</span></>}
          {h.phone && <> · <a href={`tel:${h.phone}`} className="text-brand-blue underline">{formatAuMobile(h.phone)}</a></>}
        </p>
        <p className="text-[#5E6470]">
          Handed over {fmtDateTime(h.collectedAt)}. {h.state === "on_hire" ? "Due back" : "Was due back"} {fmtDateTime(h.returnAt)}.
        </p>
        {h.state === "dropped_off" && <p>The hirer has dropped off the bus. Check the key slot.</p>}
      </div>
      {/* Ticking a key back ends the hire, so while the bus should still be out it takes a second tap to reach. */}
      {canAct && (h.state === "on_hire" ? (
        <details>
          <summary className="cursor-pointer text-[15px] font-semibold text-brand-blue">Key came back early?</summary>
          <div className="mt-3"><KeysBackBtn bookingId={h.bookingId} stillOut /></div>
        </details>
      ) : <KeysBackBtn bookingId={h.bookingId} stillOut={h.state === "overdue"} />)}
    </div>
  );
}

function KeyCard({ k, basePath, canAct, canManage }: { k: BusKey; basePath: string; canAct: boolean; canManage: boolean }) {
  const badge = k.holder ? STATE[k.holder.state] : !k.isActive ? { label: "Not in use", cls: "badge-slate" }
    : k.keptWith ? { label: `With ${k.keptWith}`, cls: "badge-blue" } : { label: "At WAW", cls: "badge-green" };
  return (
    <li className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-xl font-bold">{k.name}</h3>
          <span className={badge.cls}>{badge.label}</span>
          {k.holder && !k.isActive && <span className="badge-slate">Not in use</span>}
        </div>
        {canManage && <Link href={`/admin?section=assets&editId=${k.id}`} className="text-[15px] font-semibold text-brand-blue hover:underline">Edit</Link>}
      </div>
      {k.isActive && k.keptWith && <p className="text-[15px] text-[#5E6470]">WAW can&apos;t hand this key out until it&apos;s marked as at WAW.</p>}
      {k.notes && <p className="text-[15px] text-[#5E6470]">{k.notes}</p>}
      {k.holder && <Holder h={k.holder} basePath={basePath} canAct={canAct} />}
    </li>
  );
}

/** Who has which bus key. Everyone on staff can look; WAW and admins tick keys back; admins add, edit and correct. */
export default async function AssetsSection({ editId, basePath, canAct, canManage = false }: {
  editId?: string; basePath: string; canAct: boolean; canManage?: boolean;
}) {
  const [keys, unnamed, history, supply] = await Promise.all([getKeys(), getUnnamedKeysOut(), getKeyHistory(), getKeyNeeds()]);
  const shortages = keyShortages(supply.needs, supply.keys);
  const editing = canManage ? keys.find((k) => k.id === editId) : undefined;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {shortages.length > 0 && (
        <section role="alert" className="space-y-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-4 text-[15px]" aria-labelledby="shortage-heading">
          <h2 id="shortage-heading" className="text-lg font-bold">Not enough keys</h2>
          <p>More bookings need a key at the same time than WAW has to hand out ({supply.keys}). A key dropped off while WAW is closed can&apos;t go out again until WAW opens.</p>
          <ul className="list-disc space-y-1 pl-5">
            {shortages.map((x) => (
              <li key={x.at}>
                {keyPickupText(x.at)}, {x.needing.length} needed:{" "}
                {x.needing.map((n, i) => (
                  <span key={n.id}>{i > 0 && ", "}<Link href={`${basePath}?section=bookings&bookingId=${n.id}`} className="font-mono font-bold text-brand-blue hover:underline">{n.reference}</Link>{n.contact ? ` (${n.contact})` : ""}</span>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-3" aria-labelledby="keys-heading">
        <h2 id="keys-heading" className="text-xl font-bold text-brand-blue">Bus keys</h2>
        <ul className="space-y-3">
          {keys.map((k) =>
            k.id === editing?.id ? (
              <li key={k.id} className="card space-y-3 border-brand-blue">
                <h3 className="text-lg font-bold">Editing {k.name}</h3>
                <KeyForm busKey={k} />
              </li>
            ) : (
              <KeyCard key={k.id} k={k} basePath={basePath} canAct={canAct} canManage={canManage} />
            ),
          )}
        </ul>
        {keys.length === 0 && <p className="card text-[15px] text-[#5E6470]">No keys yet.</p>}
      </section>

      {unnamed.length > 0 && (
        <section className="space-y-3" aria-labelledby="unnamed-heading">
          <div>
            <h2 id="unnamed-heading" className="text-lg font-bold">Out, but we don&apos;t know which key ({unnamed.length})</h2>
            <p className="text-[15px] text-[#5E6470]">
              The key wasn&apos;t named at the handover, so a key shown as at WAW above may be with one of these hirers.
            </p>
          </div>
          {unnamed.map((h) => (
            <div key={h.bookingId} className="card space-y-3">
              <span className={STATE[h.state].cls}>{STATE[h.state].label}</span>
              <Holder h={h} basePath={basePath} canAct={canAct} />
              {canManage && <ChangeKeyForm bookingId={h.bookingId} currentKeyId={null} keys={keys} keyIsOut />}
            </div>
          ))}
        </section>
      )}

      {canManage && !editing && (
        <details className="card">
          <summary className="cursor-pointer text-base font-bold text-brand-blue">Add a key</summary>
          <div className="mt-4"><KeyForm /></div>
        </details>
      )}

      {history.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer text-base font-bold text-brand-blue">Who had which key ({history.length === 30 ? "last 30" : history.length})</summary>
          <ul className="mt-3 divide-y divide-[#F0F1F4]">
            {history.map((r) => (
              <li key={r.id as string} className="py-3 text-[15px]">
                <p>
                  <span className="font-bold">{(r.key_name as string | null) ?? "Key not recorded"}</span>{" · "}
                  <Link href={`${basePath}?section=bookings&bookingId=${r.id as string}`} className="font-mono font-bold text-brand-blue hover:underline">{r.reference as string}</Link>
                  {" · "}{r.contact_person as string}
                </p>
                <p className="text-[#5E6470]">
                  Out {fmtDateTime(r.keys_collected_at)}{r.handed_over_by ? ` (${r.handed_over_by as string})` : ""}.{" "}
                  {r.keys_returned_at ? `Back ${fmtDateTime(r.keys_returned_at)}${r.ticked_back_by ? ` (${r.ticked_back_by as string})` : ""}.` : "Not ticked back yet."}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
