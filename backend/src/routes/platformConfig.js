const express = require('express');
const { pool } = require('../config/database');

const router = express.Router();
const SOCIAL_SETTING_KEYS = [
  'social_telegram_url',
  'social_whatsapp_url',
  'social_instagram_url',
  'social_facebook_url',
  'social_tiktok_url',
  'social_youtube_url',
];

router.get('/config', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT setting_key, setting_value
       FROM platform_settings
       WHERE is_public = TRUE AND setting_key = ANY($1::varchar[])`,
      [SOCIAL_SETTING_KEYS]
    );
    const social = Object.fromEntries(result.rows.map(row => [
      row.setting_key,
      typeof row.setting_value === 'string' ? JSON.parse(row.setting_value) : row.setting_value,
    ]));
    return res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
      .json({ success: true, social });
  } catch (error) {
    console.error('Public platform configuration could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Public platform configuration is temporarily unavailable.' });
  }
});

module.exports = router;
