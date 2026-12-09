BEGIN;

-- Switch newly registered Studio media to the Backblaze B2 S3-compatible
-- provider. Existing Cloudinary rows retain their original provider and keys.
ALTER TABLE studio_assets
  ALTER COLUMN storage_provider SET DEFAULT 'backblaze_b2';

-- Keep provider-neutral multipart fields; legacy R2-prefixed fields from
-- migration 018 are retained for compatibility but are not used by B2.
ALTER TABLE studio_upload_sessions
  ADD COLUMN IF NOT EXISTS b2_multipart_upload_id TEXT,
  ADD COLUMN IF NOT EXISTS b2_object_key TEXT,
  ADD COLUMN IF NOT EXISTS b2_completed_parts JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE studio_upload_sessions
  ADD CONSTRAINT studio_upload_sessions_b2_completed_parts_array_check
  CHECK (jsonb_typeof(b2_completed_parts) = 'array');

CREATE INDEX IF NOT EXISTS studio_upload_sessions_b2_multipart_idx
  ON studio_upload_sessions(b2_multipart_upload_id)
  WHERE b2_multipart_upload_id IS NOT NULL;

COMMIT;
