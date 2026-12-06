BEGIN;

ALTER TABLE creator_profiles
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT,
  ADD COLUMN IF NOT EXISTS reinstated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS creator_profiles_suspended_idx
  ON creator_profiles(suspended_at DESC)
  WHERE status = 'suspended';

COMMIT;
