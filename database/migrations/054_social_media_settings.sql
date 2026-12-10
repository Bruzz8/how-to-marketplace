BEGIN;

-- Public social destinations are editable by authorized platform administrators.
-- Values are URLs or JSON null; no credentials or secrets are stored here.
INSERT INTO platform_settings
  (setting_key, setting_value, description, is_sensitive, is_public)
VALUES
  ('social_telegram_url', '"https://t.me/ybhowto"'::jsonb, 'Public Telegram channel URL', FALSE, TRUE),
  ('social_whatsapp_url', '"https://whatsapp.com/channel/0029VbEjMQBKWEKjwwGjsZ1x"'::jsonb, 'Public WhatsApp channel URL', FALSE, TRUE),
  ('social_instagram_url', '"https://www.instagram.com/aff_kilimall?knvt=cHBjcWlnZ3BqbWNw"'::jsonb, 'Public Instagram profile URL', FALSE, TRUE),
  ('social_facebook_url', '"https://www.facebook.com/AffKilimall?mibextid=ZbWKwL"'::jsonb, 'Public Facebook page URL', FALSE, TRUE),
  ('social_tiktok_url', 'null'::jsonb, 'Public TikTok profile URL', FALSE, TRUE),
  ('social_youtube_url', 'null'::jsonb, 'Public YouTube channel URL', FALSE, TRUE)
ON CONFLICT (setting_key) DO NOTHING;

COMMIT;
