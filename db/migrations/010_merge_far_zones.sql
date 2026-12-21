-- ============================================================
-- Migration 010: one "Melbourne and beyond" zone instead of the last three
--
-- AJ, 18 Dec 2026: Melbourne, Melbourne Outer and Far Destinations (display_order 4, 5, 6)
-- become a single zone, "Melbourne and beyond": $150 a day community rate (Cat A),
-- $175 a day standard rate (Cat B). Cat C stays free.
--
--   npm run db:migrate -- db/migrations/010_merge_far_zones.sql
--
-- The three old zones are not deleted: existing bookings point at them (zone_id) and
-- keep their own zone name, rate and amount (snapshotted at booking). They are marked
-- is_active = FALSE, so the home page, booking form and Pricing tab stop showing them
-- and no new booking can use them.
-- Can run twice. Single transaction.
-- ============================================================

BEGIN;

ALTER TABLE pricing_zones ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE pricing_zones SET is_active = FALSE, updated_at = NOW()
WHERE display_order IN (4, 5, 6) AND is_active
  AND NOT EXISTS (SELECT 1 FROM pricing_zones WHERE zone_name = 'Melbourne and beyond');

INSERT INTO pricing_zones (zone_name, examples, rate_a, rate_b, display_order)
SELECT 'Melbourne and beyond', 'Melbourne, Geelong, Mornington Peninsula, Surf Coast, Phillip Island, Canberra', 150.00, 175.00, 4
WHERE NOT EXISTS (SELECT 1 FROM pricing_zones WHERE zone_name = 'Melbourne and beyond');

COMMIT;

-- Check: four active zones, the old three inactive.
SELECT zone_name, rate_a, rate_b, display_order, is_active FROM pricing_zones ORDER BY is_active DESC, display_order;
