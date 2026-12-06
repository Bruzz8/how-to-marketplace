const express = require('express');
const { hashAccessToken, createSessionToken } = require('../lib/customerAccessTokens');

const SESSION_DAYS = 30;
const COOKIE_NAME = 'howto_access';

function readCookie(req, name) {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return '';
}

function createCustomerAccessRouter(database) {
  const router = express.Router();

  router.post('/exchange', async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
      return res.status(400).json({ success: false, message: 'This access link is invalid or has expired. Request a new link.' });
    }
    if (!database) return res.status(503).json({ success: false, message: 'Customer access is temporarily unavailable.' });

    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const tokenResult = await client.query(
        `SELECT at.id AS access_token_id, pu.id AS purchase_id
         FROM access_tokens at
         JOIN purchases pu ON pu.id = at.purchase_id
         WHERE at.token_hash = $1 AND at.revoked_at IS NULL
           AND at.consumed_at IS NULL AND at.expires_at > NOW()
           AND pu.entitlement_status = 'active'
         FOR UPDATE OF at, pu`,
        [hashAccessToken(token)]
      );
      if (!tokenResult.rowCount) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'This access link is invalid, expired or already used. Request a new link.' });
      }

      const sessionToken = createSessionToken();
      const purchaseId = tokenResult.rows[0].purchase_id;
      await client.query('UPDATE access_tokens SET consumed_at = NOW(), last_used_at = NOW() WHERE id = $1', [tokenResult.rows[0].access_token_id]);
      await client.query(
        `INSERT INTO customer_access_sessions (purchase_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 day'))`,
        [purchaseId, hashAccessToken(sessionToken), SESSION_DAYS]
      );
      await client.query('COMMIT');

      res.cookie(COOKIE_NAME, sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/api/customer-access',
        maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
      });
      return res.status(200).json({ success: true, message: 'Purchase access verified.' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      console.error('Customer access exchange failed:', error.message);
      return res.status(500).json({ success: false, message: 'We could not verify this access link. Please try again.' });
    } finally {
      client.release();
    }
  });

  router.get('/library', async (req, res) => {
    const sessionToken = readCookie(req, COOKIE_NAME);
    if (!sessionToken || !database) {
      return res.status(sessionToken ? 503 : 401).json({ success: false, message: 'Open your secure purchase access link to continue.' });
    }
    try {
      const tokenHash = hashAccessToken(sessionToken);
      const result = await database.query(
        `SELECT pu.id AS purchase_id, pu.product_id, pu.product_version_id,
                oi.product_title_snapshot, oi.version_label_snapshot, pu.granted_at
         FROM customer_access_sessions s
         JOIN purchases pu ON pu.id = s.purchase_id
         JOIN order_items oi ON oi.id = pu.order_item_id
         WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
           AND pu.entitlement_status = 'active'
         ORDER BY pu.granted_at DESC`,
        [tokenHash]
      );
      if (!result.rowCount) {
        res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/customer-access' });
        return res.status(401).json({ success: false, message: 'Your access session has expired. Open a fresh purchase access link.' });
      }
      await database.query('UPDATE customer_access_sessions SET last_used_at = NOW() WHERE token_hash = $1', [tokenHash]);
      return res.status(200).json({ success: true, purchases: result.rows });
    } catch (error) {
      console.error('Customer library request failed:', error.message);
      return res.status(500).json({ success: false, message: 'Your learning library is temporarily unavailable.' });
    }
  });

  router.get('/library/:purchaseId/lessons', async (req, res) => {
    const sessionToken = readCookie(req, COOKIE_NAME);
    const purchaseId = String(req.params.purchaseId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(purchaseId)) {
      return res.status(400).json({ success: false, message: 'A valid purchase is required.' });
    }
    if (!sessionToken || !database) {
      return res.status(sessionToken ? 503 : 401).json({ success: false, message: 'Open your secure purchase access link to continue.' });
    }
    try {
      const tokenHash = hashAccessToken(sessionToken);
      const purchase = await database.query(
        `SELECT pu.id AS purchase_id, pu.product_version_id,
                oi.product_title_snapshot, oi.version_label_snapshot
         FROM customer_access_sessions s
         JOIN purchases pu ON pu.id = s.purchase_id
         JOIN order_items oi ON oi.id = pu.order_item_id
         WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
           AND pu.id = $2 AND pu.entitlement_status = 'active'`,
        [tokenHash, purchaseId]
      );
      if (!purchase.rowCount) {
        return res.status(404).json({ success: false, message: 'This purchase is not available in your learning library.' });
      }
      const lessons = await database.query(
        `SELECT id, title, introduction, lesson_type, content,
                display_order, estimated_minutes
         FROM lessons WHERE product_version_id = $1
         ORDER BY display_order ASC, id ASC`,
        [purchase.rows[0].product_version_id]
      );
      await database.query('UPDATE customer_access_sessions SET last_used_at = NOW() WHERE token_hash = $1', [tokenHash]);
      res.set('Cache-Control', 'no-store, private');
      res.set('Pragma', 'no-cache');
      return res.status(200).json({
        success: true,
        product: {
          purchaseId: purchase.rows[0].purchase_id,
          title: purchase.rows[0].product_title_snapshot,
          version: purchase.rows[0].version_label_snapshot,
        },
        lessons: lessons.rows,
      });
    } catch (error) {
      console.error('Protected lesson content request failed:', error.message);
      return res.status(500).json({ success: false, message: 'Lesson content is temporarily unavailable.' });
    }
  });

  router.post('/sign-out', async (req, res) => {
    const sessionToken = readCookie(req, COOKIE_NAME);
    if (sessionToken && database) {
      try {
        await database.query('UPDATE customer_access_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL', [hashAccessToken(sessionToken)]);
      } catch (error) {
        console.error('Customer access sign-out failed:', error.message);
      }
    }
    res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/customer-access' });
    return res.status(200).json({ success: true });
  });

  return router;
}

module.exports = { createCustomerAccessRouter };
