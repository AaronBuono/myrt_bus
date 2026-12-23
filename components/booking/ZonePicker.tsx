import type { PricingZone } from "@/lib/queries/home";

/** The "Where are you going?" choices. `labelledBy` is the id of the heading above them. */
export default function ZonePicker({ zones, value, onChange, labelledBy }: {
  zones: PricingZone[]; value: string; onChange: (id: string) => void; labelledBy: string;
}) {
  return (
    <div className="wiz-zones" role="radiogroup" aria-labelledby={labelledBy}>
      {zones.map((z) => (
        <button type="button" key={z.id} role="radio" aria-checked={value === z.id}
          onClick={() => onChange(z.id)}
          className={`zone-btn${value === z.id ? " zone-btn-active" : ""}`}>
          <span className="zone-dot" aria-hidden="true" />
          <span>
            <span className="zone-name">{z.zoneName}</span>
            {z.examples && <span className="zone-eg">{z.examples}</span>}
          </span>
          <span className="zone-rate">${z.rateB} <small>a day</small></span>
        </button>
      ))}
    </div>
  );
}
