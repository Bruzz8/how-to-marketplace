BEGIN;

-- PDFs are uploaded as private source documents through the existing B2
-- multipart flow. Keep the existing image/video asset kinds unchanged.
ALTER TABLE studio_upload_sessions
  DROP CONSTRAINT IF EXISTS studio_upload_sessions_resource_type_check;

ALTER TABLE studio_upload_sessions
  ADD CONSTRAINT studio_upload_sessions_resource_type_check
  CHECK (resource_type IN ('image','video','document'));

-- studio_assets.asset_kind already permits 'document' from migration 017.
-- No public object URLs are created by this migration.

COMMIT;
