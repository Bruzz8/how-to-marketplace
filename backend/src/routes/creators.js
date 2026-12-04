const express = require('express');
const { pool } = require('../config/database');
const { authenticate, requireRole } = require('../middleware/authenticate');

const router = express.Router();

router.post('/onboarding', authenticate, async (req, res) => {
  const publicName = typeof req.body.publicName === 'string' ? req.body.publicName.trim() : '';
  const countryCode = typeof req.body.countryCode === 'string' ? req.body.countryCode.trim().toUpperCase() : null;
  const preferredLanguage = typeof req.body.preferredLanguage === 'string' ? req.body.preferredLanguage.trim() : 'en';
  const timezone = typeof req.body.timezone === 'string' ? req.body.timezone.trim() : null;
  const biography = typeof req.body.biography === 'string' ? req.body.biography.trim() : null;

  if (publicName.length < 2 || publicName.length > 160) {
    return res.status(400).json({ success: false, message: 'Creator name must be between 2 and 160 characters.' });
  }
  if (countryCode && !/^[A-Z]{2}$/.test(countryCode)) {
    return res.status(400).json({ success: false, message: 'Use a valid two-letter country code.' });
  }
  if (preferredLanguage.length > 12 || (timezone && timezone.length > 80) || (biography && biography.length > 5000)) {
    return res.status(400).json({ success: false, message: 'One or more profile fields are too long.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT id FROM creator_profiles WHERE user_id = $1 FOR UPDATE', [req.user.id]);
    if (existing.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'A creator application already exists for this account.' });
    }

    const profile = await client.query(
      `INSERT INTO creator_profiles (user_id, public_name, country_code, preferred_language, timezone, biography, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       RETURNING id, public_name, status, country_code, preferred_language, timezone, created_at`,
      [req.user.id, publicName, countryCode, preferredLanguage, timezone, biography]
    );

    await client.query(
      `INSERT INTO user_role_assignments (user_id, role_id)
       SELECT $1, id FROM roles WHERE code = 'creator'
       ON CONFLICT (user_id, role_id) WHERE revoked_at IS NULL DO NOTHING`,
      [req.user.id]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description)
       VALUES ($1, 'user', 'creator.application_submitted', 'creator_profile', $2, 'Creator application submitted for review')`,
      [req.user.id, profile.rows[0].id]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, profile: profile.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Creator onboarding failed:', error.message);
    return res.status(503).json({ success: false, message: 'Creator registration is temporarily unavailable.' });
  } finally {
    client.release();
  }
});

router.get('/dashboard', authenticate, requireRole('creator'), async (req, res) => {
  try {
    const profileResult = await pool.query(
      `SELECT id, public_name, status, country_code, preferred_language, timezone, biography
       FROM creator_profiles WHERE user_id = $1 LIMIT 1`,
      [req.user.id]
    );
    if (!profileResult.rowCount) {
      return res.status(404).json({ success: false, message: 'Creator profile not found.' });
    }
    const creator = profileResult.rows[0];
    const [products, sales, payouts, balances] = await Promise.all([
      pool.query(
        `SELECT moderation_status, publication_status, COUNT(*)::int AS count
         FROM products WHERE creator_id = $1 GROUP BY moderation_status, publication_status`,
        [creator.id]
      ),
      pool.query(
        `SELECT oi.currency_code, COUNT(*)::int AS items_sold,
                COALESCE(SUM(oi.creator_share_minor) FILTER (WHERE o.status = 'paid'), 0)::text AS creator_share_minor
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.creator_id_snapshot = $1 AND o.status IN ('paid', 'partially_refunded', 'refunded')
         GROUP BY oi.currency_code ORDER BY oi.currency_code`,
        [creator.id]
      ),
      pool.query(
        `SELECT currency_code, status, request_type, COUNT(*)::int AS count,
                COALESCE(SUM(amount_minor), 0)::text AS amount_minor
         FROM payouts WHERE creator_id = $1 GROUP BY currency_code, status, request_type ORDER BY currency_code, status`,
        [creator.id]
      ),
      pool.query(
        `SELECT fa.currency_code, fa.account_purpose,
                COALESCE(SUM(
                  CASE
                    WHEN lt.id IS NULL THEN 0
                    WHEN fa.account_type IN ('asset', 'expense')
                      THEN CASE WHEN le.entry_type = 'debit' THEN le.amount_minor ELSE -le.amount_minor END
                    ELSE CASE WHEN le.entry_type = 'credit' THEN le.amount_minor ELSE -le.amount_minor END
                  END
                ), 0)::text AS balance_minor
         FROM financial_accounts fa
         LEFT JOIN ledger_entries le ON le.account_id = fa.id
         LEFT JOIN ledger_transactions lt
           ON lt.id = le.transaction_id
          AND lt.transaction_status = 'posted'
         WHERE fa.creator_id = $1
           AND fa.is_active = TRUE
           AND fa.account_purpose IN ('creator_pending','creator_available','creator_reserved','creator_paid')
         GROUP BY fa.currency_code, fa.account_purpose ORDER BY fa.currency_code, fa.account_purpose`,
        [creator.id]
      ),
    ]);
    res.json({
      success: true,
      creator,
      metrics: { products: products.rows, sales: sales.rows, payouts: payouts.rows, balances: balances.rows },
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Creator dashboard failed:', error.message);
    res.status(503).json({ success: false, message: 'Creator dashboard is temporarily unavailable.' });
  }
});

module.exports = router;
