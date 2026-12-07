const express = require('express');
const { pool } = require('../config/database');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { isSupportedLocale } = require('../lib/supportedLocales');
const { requestEarlyWithdrawal } = require('../lib/creatorPayouts');
const { getCreatorPayoutStatement } = require('../lib/creatorPayoutStatements');
const { enqueueAdminAlert } = require('../lib/notifications');
const { requireCreatorWorkspaceAccess, requireApprovedCreator } = require('../middleware/requireApprovedCreator');

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

router.get('/agreement', authenticate, async (req, res) => {
  const language = typeof req.query.language === 'string' && /^[a-z]{2,12}(?:-[a-z0-9]{2,8})?$/i.test(req.query.language) ? req.query.language.toLowerCase() : 'en';
  try {
    const result = await pool.query(
      `SELECT id, version, language_code, title, content, published_at
       FROM legal_documents WHERE document_type = 'creator_agreement' AND status = 'published'
         AND language_code IN ($1, 'en')
       ORDER BY CASE WHEN language_code = $1 THEN 0 ELSE 1 END, published_at DESC
       LIMIT 1`,
      [language]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'No current creator agreement is available. Please contact platform support.' });
    return res.json({ success: true, agreement: result.rows[0] });
  } catch (error) {
    console.error('Creator agreement could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'The creator agreement is temporarily unavailable.' });
  }
});

router.post('/onboarding', authenticate, async (req, res) => {
  try {
    const setting = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = 'creator_applications_enabled'");
    if (setting.rows[0]?.setting_value === false) {
      return res.status(403).json({ success: false, message: 'New creator applications are temporarily closed.' });
    }
  } catch (error) {
    console.error('Creator application availability check failed:', error.message);
    return res.status(503).json({ success: false, message: 'Creator registration is temporarily unavailable.' });
  }
  const publicName = typeof req.body.publicName === 'string' ? req.body.publicName.trim() : '';
  const countryCode = typeof req.body.countryCode === 'string' ? req.body.countryCode.trim().toUpperCase() : null;
  const preferredLanguage = typeof req.body.preferredLanguage === 'string' ? req.body.preferredLanguage.trim() : 'en';
  const timezone = typeof req.body.timezone === 'string' ? req.body.timezone.trim() : null;
  const biography = typeof req.body.biography === 'string' ? req.body.biography.trim() : null;
  const agreementId = typeof req.body.agreementId === 'string' ? req.body.agreementId : '';

  if (!UUID_PATTERN.test(agreementId)) return res.status(400).json({ success: false, message: 'Read and accept the current creator agreement before applying.' });
  if (publicName.length < 2 || publicName.length > 160) {
    return res.status(400).json({ success: false, message: 'Creator name must be between 2 and 160 characters.' });
  }
  if (countryCode && !/^[A-Z]{2}$/.test(countryCode)) {
    return res.status(400).json({ success: false, message: 'Use a valid two-letter country code.' });
  }
  if (preferredLanguage.length > 12 || (timezone && timezone.length > 80) || (biography && biography.length > 5000)) {
    return res.status(400).json({ success: false, message: 'One or more profile fields are too long.' });
  }
  if (!await isSupportedLocale(pool, preferredLanguage.toLowerCase())) {
    return res.status(400).json({ success: false, message: 'Choose a supported creator language.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const agreement = await client.query(
      `SELECT id FROM legal_documents
       WHERE id = $1 AND document_type = 'creator_agreement' AND status = 'published'
         AND language_code IN ($2, 'en') FOR SHARE`,
      [agreementId, preferredLanguage.toLowerCase()]
    );
    if (!agreement.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'The creator agreement has changed. Reload and accept the current version.' });
    }
    const existing = await client.query('SELECT id, status FROM creator_profiles WHERE user_id = $1 FOR UPDATE', [req.user.id]);
    if (existing.rowCount && existing.rows[0].status !== 'rejected') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'A creator application already exists for this account.' });
    }
    if (existing.rowCount && existing.rows[0].status === 'rejected') {
      const profile = await client.query(
        `UPDATE creator_profiles
         SET public_name = $2, country_code = $3, preferred_language = $4, timezone = $5,
             biography = $6, status = 'pending', reviewed_by = NULL, reviewed_at = NULL,
             rejection_reason = NULL, updated_at = NOW()
         WHERE id = $1
         RETURNING id, public_name, status, country_code, preferred_language, timezone, created_at, updated_at`,
        [existing.rows[0].id, publicName, countryCode, preferredLanguage, timezone, biography]
      );
      await client.query(
        `INSERT INTO legal_document_acceptances
         (legal_document_id, user_id, acceptance_context, ip_address, user_agent)
         VALUES ($1, $2, 'creator_registration', $3, $4)`,
        [agreementId, req.user.id, req.ip || null, String(req.get('user-agent') || '').slice(0, 1000) || null]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'creator.application_resubmitted', 'creator_profile', $2, 'Creator application updated and resubmitted after rejection', $3::jsonb)`,
        [req.user.id, existing.rows[0].id, JSON.stringify({ agreementId, countryCode, preferredLanguage })]
      );
      await enqueueAdminAlert(client, {
        audience: 'moderation',
        sourceEventKey: 'creator_application:' + profile.rows[0].id + ':resubmitted:' + String(new Date(profile.rows[0].updated_at).getTime()),
        title: 'Creator application resubmitted',
        message: 'A previously rejected creator application has been updated and resubmitted for review.',
        actionUrl: '/admin',
      });
      await client.query('COMMIT');
      return res.status(200).json({ success: true, profile: profile.rows[0], resubmitted: true });
    }
    const profile = await client.query(
      `INSERT INTO creator_profiles (user_id, public_name, country_code, preferred_language, timezone, biography, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       RETURNING id, public_name, status, country_code, preferred_language, timezone, created_at`,
      [req.user.id, publicName, countryCode, preferredLanguage, timezone, biography]
    );

    await client.query(
      `INSERT INTO legal_document_acceptances
       (legal_document_id, user_id, acceptance_context, ip_address, user_agent)
       VALUES ($1, $2, 'creator_registration', $3, $4)`,
      [agreementId, req.user.id, req.ip || null, String(req.get('user-agent') || '').slice(0, 1000) || null]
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
    await enqueueAdminAlert(client, {
      audience: 'moderation',
      sourceEventKey: 'creator_application:' + profile.rows[0].id + ':submitted',
      title: 'New creator application',
      message: 'A new creator application is awaiting moderation review.',
      actionUrl: '/admin',
    });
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

router.patch('/profile', authenticate, requireRole('creator'), requireCreatorWorkspaceAccess(pool), async (req, res) => {
  const publicName = typeof req.body.publicName === 'string' ? req.body.publicName.trim() : '';
  const biography = typeof req.body.biography === 'string' ? req.body.biography.trim() : '';
  const countryCode = typeof req.body.countryCode === 'string' && req.body.countryCode.trim() ? req.body.countryCode.trim().toUpperCase() : null;
  const preferredLanguage = typeof req.body.preferredLanguage === 'string' ? req.body.preferredLanguage.trim().toLowerCase() : 'en';
  const timezone = typeof req.body.timezone === 'string' && req.body.timezone.trim() ? req.body.timezone.trim() : null;
  if (publicName.length < 2 || publicName.length > 160 || biography.length > 5000 ||
      (countryCode && !/^[A-Z]{2}$/.test(countryCode)) ||
      !/^[a-z]{2,12}(?:-[a-z0-9]{2,8})?$/.test(preferredLanguage) ||
      (timezone && timezone.length > 80)) {
    return res.status(400).json({ success: false, message: 'Check the public name, biography, country, language and time zone.' });
  }
  if (!await isSupportedLocale(pool, preferredLanguage)) {
    return res.status(400).json({ success: false, message: 'Choose a supported creator language.' });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE creator_profiles SET public_name = $2, biography = $3, country_code = $4,
         preferred_language = $5, timezone = $6, updated_at = NOW()
       WHERE user_id = $1 AND status IN ('pending', 'approved')
       RETURNING id, public_name, biography, country_code, preferred_language, timezone, status`,
      [req.user.id, publicName, biography || null, countryCode, preferredLanguage, timezone]
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: 'Your creator profile cannot be updated in its current status.' });
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.profile_updated', 'creator_profile', $2, 'Creator updated public profile details', $3::jsonb)`,
      [req.user.id, updated.rows[0].id, JSON.stringify({ publicName, countryCode, preferredLanguage, timezone })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, creator: updated.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Creator profile update failed:', error.message);
    return res.status(503).json({ success: false, message: 'Your creator profile could not be updated.' });
  } finally { if (client) client.release(); }
});


router.post('/payouts/early-withdrawal', authenticate, requireRole('creator'), requireApprovedCreator(pool), async (req, res) => {
  const amountMinor = typeof req.body?.amountMinor === 'string' || typeof req.body?.amountMinor === 'number'
    ? String(req.body.amountMinor).trim()
    : '';
  const currencyCode = typeof req.body?.currencyCode === 'string' ? req.body.currencyCode.trim().toUpperCase() : '';
  const idempotencyKey = req.get('Idempotency-Key') || '';
  try {
    const result = await requestEarlyWithdrawal(pool, req.user.id, amountMinor, currencyCode, idempotencyKey);
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      payout: result.payout,
      message: 'Your withdrawal request is recorded and the amount is reserved. Transfer will proceed after payout destination verification and provider processing are enabled.',
    });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 503;
    if (status >= 500) console.error('Creator early withdrawal request failed:', error.message);
    return res.status(status).json({
      success: false,
      message: status >= 500 ? 'Your withdrawal request is temporarily unavailable. Please try again later.' : error.message,
    });
  }
});

router.get('/payouts/statement', authenticate, requireRole('creator'), requireCreatorWorkspaceAccess(pool), async (req, res) => {
  try {
    const profile = await pool.query('SELECT id FROM creator_profiles WHERE user_id = $1 LIMIT 1', [req.user.id]);
    if (!profile.rowCount) return res.status(404).json({ success: false, message: 'Creator profile not found.' });
    const statement = await getCreatorPayoutStatement(pool, profile.rows[0].id, { page: req.query.page, pageSize: req.query.pageSize });
    return res.json({ success: true, ...statement });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 503;
    if (status >= 500) console.error('Creator payout statement failed:', error.message);
    return res.status(status).json({ success: false, message: status >= 500 ? 'Your payout statement is temporarily unavailable.' : error.message });
  }
});

router.get('/dashboard', authenticate, requireRole('creator'), async (req, res) => {
  try {
    const profileResult = await pool.query(
      `SELECT id, public_name, status, country_code, preferred_language, timezone, biography, rejection_reason, suspension_reason
       FROM creator_profiles WHERE user_id = $1 LIMIT 1`,
      [req.user.id]
    );
    if (!profileResult.rowCount) {
      return res.status(404).json({ success: false, message: 'Creator profile not found.' });
    }
    const creator = profileResult.rows[0];
    const [products, sales, payouts, productSales, dailySales, balances] = await Promise.all([
      pool.query(
        `SELECT moderation_status, publication_status, COUNT(*)::int AS count
         FROM products WHERE creator_id = $1 GROUP BY moderation_status, publication_status`,
        [creator.id]
      ),
      pool.query(
        `SELECT oi.currency_code, COUNT(*)::int AS items_sold,
                COALESCE(SUM(oi.creator_share_minor) FILTER (WHERE o.status = 'paid'), 0)::text AS creator_share_minor
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.creator_id_snapshot = $1 AND o.status = 'paid'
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
        `SELECT oi.product_id, oi.product_title_snapshot, oi.currency_code,
                COUNT(*)::int AS items_sold,
                COALESCE(SUM(oi.line_total_minor), 0)::text AS gross_sales_minor,
                COALESCE(SUM(oi.creator_share_minor), 0)::text AS creator_share_minor
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.creator_id_snapshot = $1 AND o.status = 'paid'
         GROUP BY oi.product_id, oi.product_title_snapshot, oi.currency_code
         ORDER BY items_sold DESC, oi.product_title_snapshot, oi.currency_code`,
        [creator.id]
      ),
      pool.query(
        `SELECT DATE(o.created_at) AS day, oi.currency_code,
                COUNT(*)::int AS items_sold,
                COALESCE(SUM(oi.creator_share_minor), 0)::text AS creator_share_minor
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.creator_id_snapshot = $1 AND o.status = 'paid'
           AND o.created_at >= NOW() - INTERVAL '30 days'
         GROUP BY DATE(o.created_at), oi.currency_code
         ORDER BY day, oi.currency_code`,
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
      metrics: { products: products.rows, sales: sales.rows, payouts: payouts.rows, balances: balances.rows, productSales: productSales.rows, dailySales: dailySales.rows },
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Creator dashboard failed:', error.message);
    res.status(503).json({ success: false, message: 'Creator dashboard is temporarily unavailable.' });
  }
});

module.exports = router;
