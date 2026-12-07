const express = require('express');
const { createOneTimeAccessToken } = require('../lib/customerAccessTokens');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function createCustomerAccessAdminRouter(pool) {
  const router = express.Router();
  router.use(authenticate, requireRole('super_admin', 'platform_admin', 'customer_support'), requirePermission('support.manage'));

  router.get('/purchases', async (req, res) => {
    const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    if (!EMAIL_PATTERN.test(email) || email.length > 254) return res.status(400).json({ success: false, message: 'Enter a valid customer email.' });
    try {
      const result = await pool.query(
        `SELECT pu.id AS purchase_id, pu.customer_email, pu.entitlement_status,
                pu.granted_at, o.order_reference, o.status AS order_status,
                o.currency_code, oi.product_title_snapshot, oi.version_label_snapshot,
                (SELECT COUNT(*)::int FROM customer_access_sessions s
                 WHERE s.purchase_id = pu.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_sessions,
                (SELECT MAX(s.expires_at) FROM customer_access_sessions s
                 WHERE s.purchase_id = pu.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS latest_session_expiry,
                (SELECT MAX(a.created_at) FROM access_tokens a WHERE a.purchase_id = pu.id) AS last_access_link_created_at
         FROM purchases pu
         JOIN order_items oi ON oi.id = pu.order_item_id
         JOIN orders o ON o.id = oi.order_id
         WHERE LOWER(pu.customer_email) = $1
         ORDER BY pu.created_at DESC LIMIT 100`,
        [email]
      );
      return res.json({ success: true, purchases: result.rows });
    } catch (error) {
      console.error('Admin customer access lookup failed:', error.message);
      return res.status(503).json({ success: false, message: 'Customer access records could not be loaded.' });
    }
  });

  router.get('/purchases/:purchaseId/sessions', async (req, res) => {
    if (!UUID_PATTERN.test(req.params.purchaseId)) return res.status(400).json({ success: false, message: 'A valid purchase is required.' });
    try {
      const purchase = await pool.query(
        `SELECT id, customer_email, entitlement_status FROM purchases WHERE id = $1 LIMIT 1`,
        [req.params.purchaseId]
      );
      if (!purchase.rowCount) return res.status(404).json({ success: false, message: 'Purchase not found.' });
      const sessions = await pool.query(
        `SELECT id, expires_at, revoked_at, last_used_at, created_at
         FROM customer_access_sessions WHERE purchase_id = $1
         ORDER BY created_at DESC LIMIT 50`,
        [req.params.purchaseId]
      );
      return res.json({ success: true, purchase: purchase.rows[0], sessions: sessions.rows });
    } catch (error) {
      console.error('Admin customer session lookup failed:', error.message);
      return res.status(503).json({ success: false, message: 'Customer sessions could not be loaded.' });
    }
  });

  router.post('/purchases/:purchaseId/recover', async (req, res) => {
    const { purchaseId } = req.params;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!UUID_PATTERN.test(purchaseId)) return res.status(400).json({ success: false, message: 'A valid purchase is required.' });
    if (reason.length < 5 || reason.length > 1000) return res.status(400).json({ success: false, message: 'Provide a support reason between 5 and 1,000 characters.' });
    const secret = process.env.ACCESS_TOKEN_SECRET;
    if (!secret || secret.length < 32 || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      return res.status(503).json({ success: false, message: 'Secure access email delivery is not configured.' });
    }
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const purchase = await client.query(
        `SELECT pu.id, pu.customer_email FROM purchases pu
         JOIN order_items oi ON oi.id = pu.order_item_id
         JOIN orders o ON o.id = oi.order_id
         WHERE pu.id = $1 AND pu.entitlement_status = 'active' AND o.status = 'paid'
         FOR UPDATE OF pu`,
        [purchaseId]
      );
      if (!purchase.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'An active entitlement for a paid order is required.' });
      }
      const accessLink = createOneTimeAccessToken(secret);
      await client.query(
        `UPDATE access_tokens SET revoked_at = NOW()
         WHERE purchase_id = $1 AND consumed_at IS NULL AND revoked_at IS NULL`,
        [purchaseId]
      );
      await client.query(
        `INSERT INTO access_tokens (purchase_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
        [purchaseId, accessLink.tokenHash]
      );
      await client.query(
        `INSERT INTO customer_access_email_outbox (purchase_id, recipient_email, encrypted_access_token)
         VALUES ($1, $2, $3)
         ON CONFLICT (purchase_id) DO UPDATE
         SET recipient_email = EXCLUDED.recipient_email,
             encrypted_access_token = EXCLUDED.encrypted_access_token,
             status = 'pending', attempt_count = 0, next_attempt_at = NOW(),
             last_error = NULL, provider_reference = NULL, sent_at = NULL, updated_at = NOW()`,
        [purchaseId, purchase.rows[0].customer_email, accessLink.encryptedToken]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'customer_access.link_reissued', 'purchase', $2, $3, $4::jsonb)`,
        [req.user.id, purchaseId, reason, JSON.stringify({ customerEmail: purchase.rows[0].customer_email })]
      );
      await client.query('COMMIT');
      return res.status(202).json({ success: true, message: 'A fresh secure access link has been queued for delivery to the verified purchase email.' });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Admin customer access recovery failed:', error.message);
      return res.status(503).json({ success: false, message: 'A fresh access link could not be queued.' });
    } finally { if (client) client.release(); }
  });

  router.post('/purchases/:purchaseId/revoke-sessions', async (req, res) => {
    const { purchaseId } = req.params;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!UUID_PATTERN.test(purchaseId)) return res.status(400).json({ success: false, message: 'A valid purchase is required.' });
    if (reason.length < 5 || reason.length > 1000) return res.status(400).json({ success: false, message: 'Provide a security/support reason between 5 and 1,000 characters.' });
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const purchase = await client.query('SELECT id FROM purchases WHERE id = $1 FOR UPDATE', [purchaseId]);
      if (!purchase.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Purchase not found.' });
      }
      const sessions = await client.query(
        `UPDATE customer_access_sessions SET revoked_at = NOW()
         WHERE purchase_id = $1 AND revoked_at IS NULL RETURNING id`,
        [purchaseId]
      );
      await client.query(
        `UPDATE access_tokens SET revoked_at = NOW()
         WHERE purchase_id = $1 AND revoked_at IS NULL AND consumed_at IS NULL`,
        [purchaseId]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'customer_access.sessions_revoked', 'purchase', $2, $3, $4::jsonb)`,
        [req.user.id, purchaseId, reason, JSON.stringify({ revokedSessionCount: sessions.rowCount })]
      );
      await client.query('COMMIT');
      return res.json({ success: true, revokedSessionCount: sessions.rowCount });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Admin customer session revocation failed:', error.message);
      return res.status(503).json({ success: false, message: 'Customer sessions could not be revoked.' });
    } finally { if (client) client.release(); }
  });

  return router;
}

module.exports = { createCustomerAccessAdminRouter };
