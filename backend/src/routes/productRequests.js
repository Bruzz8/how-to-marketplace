const express = require('express');
const crypto = require('node:crypto');
const { hashAccessToken } = require('../lib/customerAccessTokens');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COOKIE_NAME = 'howto_access';
const STATUSES = new Set(['submitted', 'under_review', 'planned', 'in_progress', 'available', 'declined', 'archived']);
const PRIORITIES = new Set(['low', 'normal', 'high']);

function readCookie(req) {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index >= 0 && part.slice(0, index).trim() === COOKIE_NAME) {
      try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}

function createCustomerProductRequestRouter(pool) {
  const router = express.Router();
  async function getEmail(req) {
    const token = readCookie(req);
    if (!token) return '';
    const result = await pool.query(
      `SELECT customer_email FROM customer_access_sessions
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [hashAccessToken(token)]
    );
    return result.rows[0]?.customer_email || '';
  }

  router.get('/public', async (req, res) => {
    try {
      const enabled = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = 'product_requests_enabled'");
      if (enabled.rows[0]?.setting_value === false) return res.json({ success: true, enabled: false, requests: [] });
      const result = await pool.query(
        `SELECT r.id, r.request_reference, r.title, r.description, r.category,
                r.requested_language, r.status, r.priority, r.published_at,
                r.linked_product_id, p.slug AS linked_product_slug, p.title AS linked_product_title,
                COUNT(s.id)::int AS supporter_count
         FROM product_requests r
         LEFT JOIN products p ON p.id = r.linked_product_id
         LEFT JOIN product_request_support s ON s.request_id = r.id
         WHERE r.is_public = TRUE AND r.status IN ('under_review', 'planned', 'in_progress', 'available')
         GROUP BY r.id, p.slug, p.title
         ORDER BY CASE r.status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 WHEN 'under_review' THEN 2 ELSE 3 END,
                  supporter_count DESC, r.created_at DESC
         LIMIT 100`
      );
      return res.json({ success: true, requests: result.rows });
    } catch (error) {
      console.error('Public product requests failed:', error.message);
      return res.status(503).json({ success: false, message: 'Product requests are temporarily unavailable.' });
    }
  });

  router.get('/mine', async (req, res) => {
    try {
      const email = await getEmail(req);
      if (!email) return res.status(401).json({ success: false, message: 'Open your secure purchase access link to manage requests.' });
      const result = await pool.query(
        `SELECT r.id, r.request_reference, r.title, r.description, r.category,
                r.requested_language, r.status, r.priority, r.is_public,
                r.linked_product_id, r.moderation_reason, r.created_at, r.updated_at,
                COUNT(s.id)::int AS supporter_count
         FROM product_requests r
         LEFT JOIN product_request_support s ON s.request_id = r.id
         WHERE LOWER(r.customer_email) = LOWER($1)
         GROUP BY r.id ORDER BY r.created_at DESC LIMIT 100`,
        [email]
      );
      return res.json({ success: true, requests: result.rows });
    } catch (error) {
      console.error('Customer product request list failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your product requests could not be loaded.' });
    }
  });

  router.post('/', async (req, res) => {
    const enabled = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = 'product_requests_enabled'");
    if (enabled.rows[0]?.setting_value === false) return res.status(403).json({ success: false, message: 'Product requests are temporarily disabled.' });
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
    const language = typeof req.body?.language === 'string' ? req.body.language.trim().toLowerCase() : 'en';
    const isPublic = req.body?.isPublic === true;
    if (title.length < 5 || title.length > 220 || description.length < 20 || description.length > 5000) {
      return res.status(400).json({ success: false, message: 'Enter a title (5–220 characters) and description (20–5,000 characters).' });
    }
    if (!/^[\p{L}\p{N} &/.-]{2,80}$/u.test(category) || !/^[a-z]{2,12}(?:-[a-z0-9]{2,8})?$/i.test(language)) {
      return res.status(400).json({ success: false, message: 'Enter a valid category and language code.' });
    }
    let client;
    try {
      const email = await getEmail(req);
      if (!email) return res.status(401).json({ success: false, message: 'A verified purchase access session is required to submit a request.' });
      client = await pool.connect();
      await client.query('BEGIN');
      const reference = 'HTR-' + crypto.randomBytes(10).toString('hex').toUpperCase();
      const inserted = await client.query(
        `INSERT INTO product_requests (request_reference, customer_email, title, description, category, requested_language, is_public)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, request_reference, title, status, is_public, created_at`,
        [reference, email, title, description, category, language, isPublic]
      );
      await client.query(
        `INSERT INTO product_request_support (request_id, customer_email, notify_when_available)
         VALUES ($1, $2, TRUE) ON CONFLICT DO NOTHING`,
        [inserted.rows[0].id, email]
      );
      await client.query('COMMIT');
      return res.status(201).json({ success: true, request: inserted.rows[0] });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Customer product request creation failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your product request could not be submitted.' });
    } finally { if (client) client.release(); }
  });

  router.post('/:requestId/support', async (req, res) => {
    const { requestId } = req.params;
    if (!UUID_PATTERN.test(requestId)) return res.status(400).json({ success: false, message: 'A valid product request is required.' });
    try {
      const email = await getEmail(req);
      if (!email) return res.status(401).json({ success: false, message: 'A verified purchase access session is required to support a request.' });
      const inserted = await pool.query(
        `INSERT INTO product_request_support (request_id, customer_email, notify_when_available)
         SELECT id, $2, TRUE FROM product_requests
         WHERE id = $1 AND is_public = TRUE AND status IN ('under_review', 'planned', 'in_progress')
         ON CONFLICT (request_id, (LOWER(customer_email))) DO NOTHING
         RETURNING id`,
        [requestId, email]
      );
      if (!inserted.rowCount) {
        const existing = await pool.query(
          `SELECT s.id FROM product_request_support s
           JOIN product_requests r ON r.id = s.request_id
           WHERE s.request_id = $1 AND LOWER(s.customer_email) = LOWER($2)
             AND r.is_public = TRUE AND r.status IN ('under_review', 'planned', 'in_progress')`,
          [requestId, email]
        );
        if (!existing.rowCount) return res.status(404).json({ success: false, message: 'This request is not currently open for support.' });
      }
      const count = await pool.query('SELECT COUNT(*)::int AS supporter_count FROM product_request_support WHERE request_id = $1', [requestId]);
      return res.json({ success: true, supporterCount: count.rows[0].supporter_count, alreadySupported: !inserted.rowCount });
    } catch (error) {
      console.error('Product request support failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your support could not be recorded.' });
    }
  });

  return router;
}

function createAdminProductRequestRouter(pool) {
  const router = express.Router();
  router.use(authenticate, requireRole('super_admin', 'platform_admin', 'content_moderator'), requirePermission('products.moderate'));

  router.get('/', async (req, res) => {
    if (req.query.status !== undefined && (typeof req.query.status !== 'string' || !STATUSES.has(req.query.status))) return res.status(400).json({ success: false, message: 'Choose a valid product request status.' });
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    try {
      const result = await pool.query(
        `SELECT r.id, r.request_reference, r.customer_email, r.title, r.description,
                r.category, r.requested_language, r.status, r.priority, r.is_public,
                r.linked_product_id, r.moderation_reason, r.created_at, r.updated_at,
                COUNT(s.id)::int AS supporter_count
         FROM product_requests r LEFT JOIN product_request_support s ON s.request_id = r.id
         WHERE ($1 = '' OR r.status = $1)
         GROUP BY r.id ORDER BY
           CASE r.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
           r.created_at ASC LIMIT 200`,
        [status]
      );
      return res.json({ success: true, requests: result.rows });
    } catch (error) {
      console.error('Admin product request queue failed:', error.message);
      return res.status(503).json({ success: false, message: 'Product request queue is temporarily unavailable.' });
    }
  });

  router.patch('/:requestId', async (req, res) => {
    const { requestId } = req.params;
    const status = typeof req.body?.status === 'string' ? req.body.status : '';
    const priority = typeof req.body?.priority === 'string' ? req.body.priority : '';
    const isPublic = req.body?.isPublic === true;
    const requestedLinkedProductId = typeof req.body?.linkedProductId === 'string' && UUID_PATTERN.test(req.body.linkedProductId) ? req.body.linkedProductId : null;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!UUID_PATTERN.test(requestId)) return res.status(400).json({ success: false, message: 'A valid product request is required.' });
    if (!STATUSES.has(status) || !PRIORITIES.has(priority)) return res.status(400).json({ success: false, message: 'Choose a valid status and priority.' });
    if (reason.length < 5 || reason.length > 2000) return res.status(400).json({ success: false, message: 'Provide a moderation note between 5 and 2,000 characters.' });
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const current = await client.query('SELECT * FROM product_requests WHERE id = $1 FOR UPDATE', [requestId]);
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Product request not found.' });
      }
      const linkedProductId = requestedLinkedProductId || current.rows[0].linked_product_id;
      if (status === 'available') {
        if (!linkedProductId) {
          await client.query('ROLLBACK');
          return res.status(400).json({ success: false, message: 'Link a published product before marking a request available.' });
        }
        const product = await client.query(
          `SELECT id, slug, title FROM products
           WHERE id = $1 AND moderation_status = 'approved' AND publication_status = 'published'`,
          [linkedProductId]
        );
        if (!product.rowCount) {
          await client.query('ROLLBACK');
          return res.status(400).json({ success: false, message: 'The linked product must be approved and published.' });
        }
      }
      const updated = await client.query(
        `UPDATE product_requests
         SET status = $2, priority = $3, is_public = $4, linked_product_id = $5,
             moderation_reason = $6, moderated_by = $7, moderated_at = NOW(),
             published_at = CASE WHEN $4 = TRUE AND published_at IS NULL THEN NOW() ELSE published_at END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, request_reference, status, priority, is_public, linked_product_id, customer_email`,
        [requestId, status, priority, isPublic, linkedProductId, reason, req.user.id]
      );
      if (status === 'available' && current.rows[0].status !== 'available') {
        const subscribers = await client.query(
          `SELECT DISTINCT customer_email FROM product_request_support
           WHERE request_id = $1 AND notify_when_available = TRUE`,
          [requestId]
        );
        const product = await client.query('SELECT slug, title FROM products WHERE id = $1', [linkedProductId]);
        for (const subscriber of subscribers.rows) {
          await client.query(
            `INSERT INTO notifications (recipient_email, notification_type, title, message, action_url, delivery_channel)
             VALUES ($1, 'product_request.available', 'A requested product is available',
                     $2, $3, 'email')`,
            [subscriber.customer_email, product.rows[0].title + ' is now available.', '/products/' + product.rows[0].slug]
          );
        }
      }
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'product_request.moderated', 'product_request', $2, $3, $4::jsonb)`,
        [req.user.id, requestId, reason, JSON.stringify({ status, priority, isPublic, linkedProductId })]
      );
      await client.query('COMMIT');
      return res.json({ success: true, request: updated.rows[0] });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Admin product request moderation failed:', error.message);
      return res.status(503).json({ success: false, message: 'Product request could not be updated.' });
    } finally { if (client) client.release(); }
  });

  return router;
}

module.exports = { createCustomerProductRequestRouter, createAdminProductRequestRouter };
