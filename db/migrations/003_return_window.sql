-- Return window (key goes in the lockbox, so returns needn't be in opening hours).
-- Pick-up times come from opening_hours; this sets when the bus may be returned.
ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS return_earliest TIME NOT NULL DEFAULT '06:00',
  ADD COLUMN IF NOT EXISTS return_latest   TIME NOT NULL DEFAULT '23:00';
