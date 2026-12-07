const express = require('express');
const { authenticate } = require('../middleware/authenticate');

function isValidTimezone(value) {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value !== 'string' || value.length > 80) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function createPreferencesRouter(database, authMiddleware = authenticate) {
  const router = express.Router();
  router.use(authMiddleware);

  router.get('/', (req, res) => {
    return res.json({
      success: true,
      preferences: {
        preferredLanguage: req.user.preferredLanguage || 'en',
        timezone: req.user.timezone || null,
      },
    });
  });

  router.patch('/', async (req, res) => {
    const hasLanguage = Object.prototype.hasOwnProperty.call(req.body || {}, 'preferredLanguage');
    const hasTimezone = Object.prototype.hasOwnProperty.call(req.body || {}, 'timezone');
    if (!hasLanguage && !hasTimezone) {
      return res.status(400).json({ success: false, message: 'Provide at least one preference to update.' });
    }
    const preferredLanguage = String(hasLanguage ? req.body.preferredLanguage : req.user.preferredLanguage || 'en').trim().toLowerCase();
    const timezone = hasTimezone ? req.body.timezone : req.user.timezone || null;
    if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(preferredLanguage)) {
      return res.status(422).json({ success: false, message: 'Choose a supported interface language.' });
    }
    if (!isValidTimezone(timezone)) {
      return res.status(422).json({ success: false, message: 'Choose a valid IANA time zone.' });
    }
    try {
      const updated = await database.query(
        `UPDATE app_users u
         SET preferred_language = l.locale_code, timezone = $3, updated_at = NOW()
         FROM supported_locales l
         WHERE u.id = $1 AND l.locale_code = $2 AND l.is_active = TRUE
         RETURNING u.preferred_language, u.timezone`,
        [req.user.id, preferredLanguage, timezone]
      );
      if (!updated.rowCount) {
        return res.status(422).json({ success: false, message: 'That language is not currently supported.' });
      }
      return res.json({
        success: true,
        preferences: {
          preferredLanguage: updated.rows[0].preferred_language,
          timezone: updated.rows[0].timezone,
        },
      });
    } catch (error) {
      console.error('User preference update failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your language preferences could not be saved.' });
    }
  });

  return router;
}

module.exports = { createPreferencesRouter, isValidTimezone };
