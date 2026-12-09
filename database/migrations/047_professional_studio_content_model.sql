BEGIN;

-- Versioned structured authoring data. The legacy TEXT content column remains
-- for backward compatibility while the Studio writes validated JSON documents.
ALTER TABLE lessons
  ADD COLUMN IF NOT EXISTS content_document JSONB NOT NULL DEFAULT '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb,
  ADD COLUMN IF NOT EXISTS content_schema_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS content_format VARCHAR(24) NOT NULL DEFAULT 'rich_text',
  ADD COLUMN IF NOT EXISTS source_file_key TEXT,
  ADD COLUMN IF NOT EXISTS editor_updated_by UUID REFERENCES app_users(id) ON DELETE SET NULL;

ALTER TABLE lessons
  ADD CONSTRAINT lessons_content_schema_version_check
  CHECK (content_schema_version >= 1);

ALTER TABLE lessons
  ADD CONSTRAINT lessons_content_format_check
  CHECK (content_format IN ('rich_text','ebook_page','image_guide','video_lesson','audio_lesson','mixed'));

-- Per-version editor configuration: cover design, publisher identity, watermark
-- preferences and reader presentation. Source assets are never mutated.
ALTER TABLE product_versions
  ADD COLUMN IF NOT EXISTS studio_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS document_schema_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE product_versions
  ADD CONSTRAINT product_versions_document_schema_version_check
  CHECK (document_schema_version >= 1);

-- Track uploaded/imported assets separately from their rendered derivatives.
-- storage_key is private provider storage identity, never a public URL.
CREATE TABLE IF NOT EXISTS studio_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_version_id UUID NOT NULL REFERENCES product_versions(id) ON DELETE RESTRICT,
  lesson_id UUID REFERENCES lessons(id) ON DELETE RESTRICT,
  uploaded_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  asset_kind VARCHAR(24) NOT NULL
    CHECK (asset_kind IN ('image','video','audio','document','source_import','cover','derived')),
  storage_provider VARCHAR(32) NOT NULL DEFAULT 'cloudinary',
  storage_key TEXT NOT NULL UNIQUE,
  original_filename VARCHAR(255),
  detected_content_type VARCHAR(160) NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  checksum_sha256 CHAR(64),
  processing_status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (processing_status IN ('pending','processing','ready','rejected','failed','quarantined')),
  is_source_original BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT studio_asset_version_product_fk
    FOREIGN KEY (product_id, product_version_id)
    REFERENCES product_versions(product_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS studio_assets_product_version_idx
  ON studio_assets(product_id, product_version_id, created_at DESC);
CREATE INDEX IF NOT EXISTS studio_assets_lesson_idx
  ON studio_assets(lesson_id, created_at DESC);
CREATE INDEX IF NOT EXISTS studio_assets_uploader_idx
  ON studio_assets(uploaded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS studio_assets_processing_idx
  ON studio_assets(processing_status)
  WHERE processing_status <> 'ready';

-- Short-lived server-authorized sessions for direct-to-Cloudinary chunked uploads.
-- The API secret stays on the backend; the browser only receives a scoped signature.
CREATE TABLE IF NOT EXISTS studio_upload_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_version_id UUID NOT NULL REFERENCES product_versions(id) ON DELETE RESTRICT,
  lesson_id UUID REFERENCES lessons(id) ON DELETE RESTRICT,
  uploaded_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  public_id TEXT NOT NULL UNIQUE,
  resource_type VARCHAR(16) NOT NULL CHECK (resource_type IN ('image','video')),
  detected_content_type VARCHAR(160) NOT NULL,
  original_filename VARCHAR(180) NOT NULL,
  expected_size BIGINT NOT NULL CHECK (expected_size > 0),
  upload_timestamp BIGINT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','completed','rejected','expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT studio_upload_session_version_product_fk
    FOREIGN KEY (product_id, product_version_id)
    REFERENCES product_versions(product_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS studio_upload_sessions_user_idx
  ON studio_upload_sessions(uploaded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS studio_upload_sessions_expiry_idx
  ON studio_upload_sessions(expires_at) WHERE status = 'pending';

-- Make completion retries safe if the browser loses the API response after commit.
ALTER TABLE studio_assets
  ADD COLUMN IF NOT EXISTS upload_session_id UUID UNIQUE
  REFERENCES studio_upload_sessions(id) ON DELETE SET NULL;

COMMIT;
