BEGIN;

-- A private stored object may be referenced by multiple immutable product versions.
-- Each version gets its own studio_assets row, while the underlying storage object
-- remains private and is not duplicated.
ALTER TABLE studio_assets
  DROP CONSTRAINT IF EXISTS studio_assets_storage_key_key;

CREATE INDEX IF NOT EXISTS studio_assets_storage_key_idx
  ON studio_assets(storage_key);

COMMIT;
