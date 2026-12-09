BEGIN;

-- R2 becomes the default provider for newly created Studio assets. Existing
-- Cloudinary rows remain identifiable and can be migrated separately.
ALTER TABLE studio_assets
  ALTER COLUMN storage_provider SET DEFAULT 'r2';

-- Reuse the existing opaque public_id column as a private object-key namespace
-- for R2 upload sessions. The browser never receives bucket credentials.
ALTER TABLE studio_upload_sessions
  ADD COLUMN IF NOT EXISTS r2_multipart_upload_id TEXT,
  ADD COLUMN IF NOT EXISTS r2_object_key TEXT,
  ADD COLUMN IF NOT EXISTS completed_parts JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE studio_upload_sessions
  ADD CONSTRAINT studio_upload_sessions_completed_parts_array_check
  CHECK (jsonb_typeof(completed_parts) = 'array');

CREATE INDEX IF NOT EXISTS studio_upload_sessions_r2_multipart_idx
  ON studio_upload_sessions(r2_multipart_upload_id)
  WHERE r2_multipart_upload_id IS NOT NULL;

COMMIT;
