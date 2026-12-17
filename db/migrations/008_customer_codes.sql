-- ============================================================
-- Migration 008: Customer codes and three price categories
--
-- Pricing (Chris, Dec 2026): two rates per zone.
--   Cat A  community rate   only with a valid customer code (organisations.customer_code)
--   Cat B  standard rate    everyone else (individuals, clubs without a code)
--   Cat C  no charge        organisations set to Cat C (Lions, RSL, Legacy), also by code
-- An organisation's category decides the rate when its code is entered. Typing an
-- organisation name alone no longer changes the category.
--
--   npm run db:migrate -- db/migrations/008_customer_codes.sql
--
-- Data changes: sets the new A and B rates on the six zones (by display_order) and adds
-- Mulwala to the local zone's examples. Existing bookings are NOT touched: their category,
-- rate and amount stay as booked (paper bookings already on production included). Old Cat A
-- rows with no code keep their 'a' label.
-- pricing_zones.rate_per_day is kept (unused by the new code) so the migration can run
-- before the new code is deployed; drop it later.
--
-- ALTER TYPE ... ADD VALUE must commit before the new value is used, so it runs on
-- its own, before the transaction.
-- ============================================================

ALTER TYPE booking_category ADD VALUE IF NOT EXISTS 'b';

BEGIN;

ALTER TABLE pricing_zones
  ADD COLUMN IF NOT EXISTS rate_a NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS rate_b NUMERIC(10,2);

UPDATE pricing_zones SET
  rate_a = CASE display_order WHEN 1 THEN 70 WHEN 2 THEN 90 WHEN 3 THEN 110 WHEN 4 THEN 130 WHEN 5 THEN 200 WHEN 6 THEN 250 ELSE rate_per_day END,
  rate_b = CASE display_order WHEN 1 THEN 90 WHEN 2 THEN 100 WHEN 3 THEN 125 WHEN 4 THEN 190 WHEN 5 THEN 250 WHEN 6 THEN 300 ELSE rate_per_day END,
  updated_at = NOW()
WHERE rate_a IS NULL;

UPDATE pricing_zones SET examples = 'Albury-Wodonga, Wangaratta, Yarrawonga, Mulwala, Benalla-Euroa'
WHERE display_order = 1 AND examples = 'Albury-Wodonga, Wangaratta, Yarrawonga, Benalla-Euroa';

ALTER TABLE pricing_zones
  ALTER COLUMN rate_a SET NOT NULL,
  ALTER COLUMN rate_b SET NOT NULL,
  ALTER COLUMN rate_per_day DROP NOT NULL;

-- Which rate a history row is about ('a' or 'b'); NULL for rows from before this migration.
ALTER TABLE pricing_history ADD COLUMN IF NOT EXISTS category TEXT CHECK (category IN ('a', 'b'));

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS customer_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_organisations_customer_code
  ON organisations (UPPER(customer_code)) WHERE customer_code IS NOT NULL;

-- The code the booker entered, as stored on the organisation (snapshot for invoicing).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_code TEXT;

COMMIT;
