const express = require('express');

function createPlatformConfigRouter(pool) {
  const router = express.Router();
  router.get('/', async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT setting_key, setting_value
         FROM platform_settings
         WHERE is_public = TRUE AND setting_key IN (
           'creator_applications_enabled',
           'product_requests_enabled',
           'support_tickets_enabled',
           'storefront_announcement'
         )`
      );
      const settings = Object.fromEntries(result.rows.map(row => [row.setting_key, row.setting_value]));
      return res.json({ success: true, settings });
    } catch (error) {
      console.error('Public platform configuration read failed:', error.message);
      return res.status(503).json({ success: false, message: 'Platform configuration is temporarily unavailable.' });
    }
  });
  return router;
}

module.exports = { createPlatformConfigRouter };
