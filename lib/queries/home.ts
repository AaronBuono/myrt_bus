import { helpAddress } from "@/lib/email";
import { sql } from "@/lib/db";

export interface PricingZone {
  id: string;
  zoneName: string;
  examples: string | null;
  /** Cat A community rate (with a customer code). */
  rateA: number;
  /** Cat B standard rate. */
  rateB: number;
  displayOrder: number;
}

export interface OpeningHour {
  dayOfWeek: number;
  isOpen: boolean;
  openingTime: string | null;
  closingTime: string | null;
}

export interface ActiveBank {
  bankName: string;
  streetAddress: string;
  phone: string;
}

type Row = Record<string, unknown>;

export async function getHomePageData() {
  const [zones, bank, hours, settings] = await Promise.all([
    sql`SELECT id, zone_name, examples, rate_a, rate_b, display_order
        FROM pricing_zones WHERE is_active ORDER BY display_order ASC` as Promise<Row[]>,
    sql`SELECT bank_name, street_address, phone
        FROM bank_records WHERE is_active = TRUE LIMIT 1` as Promise<Row[]>,
    sql`SELECT oh.day_of_week, oh.is_open, oh.opening_time, oh.closing_time
        FROM opening_hours oh
        JOIN bank_records br ON br.id = oh.bank_record_id
        WHERE br.is_active = TRUE
        ORDER BY oh.day_of_week ASC` as Promise<Row[]>,
    sql`SELECT email_reply_to FROM system_settings LIMIT 1` as Promise<Row[]>,
  ]);

  return {
    zones: zones.map((r) => ({
      id: r.id as string,
      zoneName: r.zone_name as string,
      examples: r.examples as string | null,
      rateA: Number(r.rate_a),
      rateB: Number(r.rate_b),
      displayOrder: Number(r.display_order),
    })) as PricingZone[],
    bank: bank[0]
      ? ({
          bankName: bank[0].bank_name as string,
          streetAddress: bank[0].street_address as string,
          phone: bank[0].phone as string,
        } as ActiveBank)
      : null,
    hours: hours.map((r) => ({
      dayOfWeek: Number(r.day_of_week),
      isOpen: r.is_open as boolean,
      openingTime: r.opening_time as string | null,
      closingTime: r.closing_time as string | null,
    })) as OpeningHour[],
    contactEmail: helpAddress(settings[0]?.email_reply_to as string | null),
  };
}

/** The address hirers email for help: Settings → "Hirer contact & reply email", else HELP_EMAIL. */
export async function getHelpEmail(): Promise<string> {
  try {
    const rows = (await sql`SELECT email_reply_to FROM system_settings LIMIT 1`) as Row[];
    return helpAddress(rows[0]?.email_reply_to as string | null);
  } catch {
    return helpAddress(null);
  }
}
