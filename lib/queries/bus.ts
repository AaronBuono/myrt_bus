import { sql } from "@/lib/db";
import type { Blockout, BlockoutReason } from "@/lib/bus";

type Row = Record<string, unknown>;

export { BLOCKOUT_REASONS, isBlockoutReason, type BlockoutReason, type Blockout } from "@/lib/bus";

export type BusDetails = {
  make: string | null;
  model: string | null;
  year: number | null;
  rego: string | null;
  fleetNumber: string | null;
  notes: string | null;
  lastServiceDate: string | null;
  lastServiceNotes: string | null;
  lastTyreDate: string | null;
  lastTyreNotes: string | null;
  updatedAt: unknown;
  updatedBy: string | null;
};

export async function getBusDetails(): Promise<BusDetails> {
  const rows = (await sql`
    SELECT b.make, b.model, b.year, b.rego, b.fleet_number, b.notes,
           b.last_service_date::text AS last_service_date, b.last_service_notes,
           b.last_tyre_date::text AS last_tyre_date, b.last_tyre_notes,
           b.updated_at, u.display_name AS updated_by
    FROM bus_details b LEFT JOIN users u ON u.id = b.updated_by_user_id
    WHERE b.id = 1
  `) as Row[];
  const r = rows[0] ?? {};
  return {
    make: (r.make as string) ?? null,
    model: (r.model as string) ?? null,
    year: r.year == null ? null : Number(r.year),
    rego: (r.rego as string) ?? null,
    fleetNumber: (r.fleet_number as string) ?? null,
    notes: (r.notes as string) ?? null,
    lastServiceDate: (r.last_service_date as string) ?? null,
    lastServiceNotes: (r.last_service_notes as string) ?? null,
    lastTyreDate: (r.last_tyre_date as string) ?? null,
    lastTyreNotes: (r.last_tyre_notes as string) ?? null,
    updatedAt: r.updated_at ?? null,
    updatedBy: (r.updated_by as string) ?? null,
  };
}

export async function updateBusDetails(d: Omit<BusDetails, "updatedAt" | "updatedBy">, userId: string) {
  await sql`
    INSERT INTO bus_details (id, make, model, year, rego, fleet_number, notes,
                             last_service_date, last_service_notes, last_tyre_date, last_tyre_notes,
                             updated_at, updated_by_user_id)
    VALUES (1, ${d.make}::text, ${d.model}::text, ${d.year}::int, ${d.rego}::text, ${d.fleetNumber}::text, ${d.notes}::text,
            ${d.lastServiceDate}::date, ${d.lastServiceNotes}::text, ${d.lastTyreDate}::date, ${d.lastTyreNotes}::text,
            NOW(), ${userId}::uuid)
    ON CONFLICT (id) DO UPDATE SET
      make = EXCLUDED.make, model = EXCLUDED.model, year = EXCLUDED.year, rego = EXCLUDED.rego,
      fleet_number = EXCLUDED.fleet_number, notes = EXCLUDED.notes,
      last_service_date = EXCLUDED.last_service_date, last_service_notes = EXCLUDED.last_service_notes,
      last_tyre_date = EXCLUDED.last_tyre_date, last_tyre_notes = EXCLUDED.last_tyre_notes,
      updated_at = NOW(), updated_by_user_id = EXCLUDED.updated_by_user_id
  `;
}

function toBlockout(r: Row): Blockout {
  return {
    id: r.id as string,
    startDate: r.start_date as string,
    endDate: r.end_date as string,
    reason: r.reason as BlockoutReason,
    notes: (r.notes as string) ?? null,
    createdBy: (r.created_by as string) ?? null,
  };
}

/** Block-outs ending on or after `from` (all of them when null), soonest first. */
export async function getBlockouts(from: string | null): Promise<Blockout[]> {
  const rows = (await sql`
    SELECT bo.id, bo.start_date::text AS start_date, bo.end_date::text AS end_date, bo.reason, bo.notes,
           u.display_name AS created_by
    FROM bus_blockouts bo LEFT JOIN users u ON u.id = bo.created_by_user_id
    WHERE ${from}::date IS NULL OR bo.end_date >= ${from}::date
    ORDER BY bo.start_date ASC
  `) as Row[];
  return rows.map(toBlockout);
}

/** Past block-outs, most recent first. */
export async function getPastBlockouts(before: string, limit = 10): Promise<Blockout[]> {
  const rows = (await sql`
    SELECT bo.id, bo.start_date::text AS start_date, bo.end_date::text AS end_date, bo.reason, bo.notes,
           u.display_name AS created_by
    FROM bus_blockouts bo LEFT JOIN users u ON u.id = bo.created_by_user_id
    WHERE bo.end_date < ${before}::date
    ORDER BY bo.end_date DESC
    LIMIT ${limit}
  `) as Row[];
  return rows.map(toBlockout);
}

/** Block-outs touching the Melbourne dates [from, to] (staff calendar, Today tab). */
export async function getBlockoutsBetween(from: string, to: string): Promise<Blockout[]> {
  const rows = (await sql`
    SELECT bo.id, bo.start_date::text AS start_date, bo.end_date::text AS end_date, bo.reason, bo.notes,
           NULL::text AS created_by
    FROM bus_blockouts bo
    WHERE bo.start_date <= ${to}::date AND bo.end_date >= ${from}::date
    ORDER BY bo.start_date ASC
  `) as Row[];
  return rows.map(toBlockout);
}

export async function getBlockout(id: string): Promise<Blockout | null> {
  const rows = (await sql`
    SELECT id, start_date::text AS start_date, end_date::text AS end_date, reason, notes, NULL::text AS created_by
    FROM bus_blockouts WHERE id = ${id}::uuid
  `) as Row[];
  return rows[0] ? toBlockout(rows[0]) : null;
}

/** Active bookings that have the bus during the Melbourne dates [start, end]: what blocks a block-out. */
export async function getBookingsClashingWith(start: string, end: string) {
  return (await sql`
    SELECT b.id, b.reference, b.booker_name, b.pickup_at, b.return_at
    FROM bookings b
    WHERE b.status IN ('confirmed', 'picked_up')
      AND tstzrange(b.pickup_at, b.return_at, '[)') && bus_blockout_range(${start}::date, ${end}::date)
    ORDER BY b.pickup_at ASC
  `) as Row[];
}

/** Throws 23P01 (isOverlapViolation) if an active booking has the bus on those dates. */
export async function createBlockout(d: { startDate: string; endDate: string; reason: BlockoutReason; notes: string | null }, userId: string): Promise<string> {
  const rows = (await sql`
    INSERT INTO bus_blockouts (start_date, end_date, reason, notes, created_by_user_id)
    VALUES (${d.startDate}::date, ${d.endDate}::date, ${d.reason}, ${d.notes}::text, ${userId}::uuid)
    RETURNING id
  `) as Row[];
  return rows[0].id as string;
}

/** Returns false if it no longer exists. Throws 23P01 like createBlockout. */
export async function updateBlockout(id: string, d: { startDate: string; endDate: string; reason: BlockoutReason; notes: string | null }): Promise<boolean> {
  const rows = (await sql`
    UPDATE bus_blockouts SET start_date = ${d.startDate}::date, end_date = ${d.endDate}::date,
           reason = ${d.reason}, notes = ${d.notes}::text, updated_at = NOW()
    WHERE id = ${id}::uuid
    RETURNING id
  `) as Row[];
  return rows.length > 0;
}

export async function deleteBlockout(id: string): Promise<Blockout | null> {
  const rows = (await sql`
    DELETE FROM bus_blockouts WHERE id = ${id}::uuid
    RETURNING id, start_date::text AS start_date, end_date::text AS end_date, reason, notes, NULL::text AS created_by
  `) as Row[];
  return rows[0] ? toBlockout(rows[0]) : null;
}
