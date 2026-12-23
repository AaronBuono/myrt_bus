-- ============================================================
-- Migration 014: where a bus key is kept (AJ, 23 Dec 2026)
--
--   bus_keys.kept_with  who has the key when it isn't at WAW, e.g. 'Lions Club'. NULL = at WAW.
--                       WAW can't hand out a key kept elsewhere, and it doesn't count
--                       towards how many hires can hold a key at once.
--
-- Safe on production before the code ships: only adds a nullable column. Safe to run twice.
--
--   npm run db:migrate -- db/migrations/014_key_kept_with.sql
-- ============================================================

BEGIN;

ALTER TABLE bus_keys ADD COLUMN IF NOT EXISTS kept_with TEXT CHECK (length(btrim(kept_with)) > 0);

COMMIT;
