import { getPricingZones } from "@/lib/queries/admin";
import { updateZoneRateAction } from "@/app/actions/admin";

function RateInput({ name, label, value }: { name: string; label: string; value: number }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-[#5E6470]">{label}</span>
      <span className="flex items-center gap-1">
        <span className="text-sm text-[#5E6470]">$</span>
        <input
          type="number"
          name={name}
          step="0.01"
          min="0"
          defaultValue={value.toFixed(2)}
          className="form-input w-24 text-right font-semibold"
          required
        />
      </span>
    </label>
  );
}

export default async function PricingSection() {
  const zones = await getPricingZones();

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="card">
        <h2 className="text-base font-bold text-brand-blue mb-1">Zone rates (per day)</h2>
        <p className="text-sm text-[#5E6470] mb-2">
          Changes apply to new bookings only. Existing bookings keep the rate they were booked at.
        </p>
        <ul className="text-sm text-[#5E6470] mb-4 list-disc pl-5 space-y-0.5">
          <li><strong>Cat A, Community rate:</strong> only when the booker enters a customer code for a Cat A organisation.</li>
          <li><strong>Cat B, Standard rate:</strong> everyone else, including individuals.</li>
          <li><strong>Cat C, No charge:</strong> customer codes for Cat C organisations (set in Organisations).</li>
        </ul>
        <div className="divide-y divide-[#F0F1F4]">
          {zones.map((zone) => (
            <form key={zone.id as string} action={updateZoneRateAction} className="flex flex-wrap items-end gap-4 py-4">
              <input type="hidden" name="zoneId" value={zone.id as string} />
              <div className="flex-1 min-w-[12rem]">
                <p className="font-semibold text-sm">{zone.zone_name as string}</p>
                <p className="text-xs text-[#5E6470] mt-0.5">{zone.examples as string}</p>
              </div>
              <RateInput name="rateA" label="Cat A community" value={Number(zone.rate_a)} />
              <RateInput name="rateB" label="Cat B standard" value={Number(zone.rate_b)} />
              <button type="submit" className="btn-primary text-xs px-3 py-2">
                Save
              </button>
            </form>
          ))}
        </div>
      </div>
    </div>
  );
}
