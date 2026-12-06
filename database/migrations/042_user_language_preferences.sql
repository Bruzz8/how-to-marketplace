BEGIN;

INSERT INTO supported_locales (locale_code, language_name, native_name, is_rtl, is_active)
VALUES
  ('en', 'English', 'English', FALSE, TRUE),
  ('sw', 'Swahili', 'Kiswahili', FALSE, TRUE),
  ('fr', 'French', 'Français', FALSE, TRUE),
  ('es', 'Spanish', 'Español', FALSE, TRUE),
  ('pt', 'Portuguese', 'Português', FALSE, TRUE),
  ('de', 'German', 'Deutsch', FALSE, TRUE),
  ('ar', 'Arabic', 'العربية', TRUE, TRUE),
  ('hi', 'Hindi', 'हिन्दी', FALSE, TRUE),
  ('zh', 'Chinese', '中文', FALSE, TRUE),
  ('ja', 'Japanese', '日本語', FALSE, TRUE),
  ('it', 'Italian', 'Italiano', FALSE, TRUE),
  ('nl', 'Dutch', 'Nederlands', FALSE, TRUE),
  ('tr', 'Turkish', 'Türkçe', FALSE, TRUE),
  ('ru', 'Russian', 'Русский', FALSE, TRUE),
  ('id', 'Indonesian', 'Bahasa Indonesia', FALSE, TRUE),
  ('bn', 'Bengali', 'বাংলা', FALSE, TRUE),
  ('ur', 'Urdu', 'اردو', TRUE, TRUE)
ON CONFLICT (locale_code) DO UPDATE
SET language_name = EXCLUDED.language_name,
    native_name = EXCLUDED.native_name,
    is_rtl = EXCLUDED.is_rtl,
    is_active = TRUE;

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(12) NOT NULL DEFAULT 'en'
    REFERENCES supported_locales(locale_code) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS timezone VARCHAR(80);

COMMIT;
