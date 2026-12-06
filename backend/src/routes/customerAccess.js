const express = require('express');
const { Readable } = require('node:stream');
const { authenticatedLessonMediaUrl } = require('../lib/cloudinary');
const { hashAccessToken, createSessionToken } = require('../lib/customerAccessTokens');

const SESSION_DAYS = 30;
const COOKIE_NAME = 'howto_access';
const COOKIE_SAME_SITE = process.env.NODE_ENV === 'production' ? 'none' : 'lax';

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
        `SELECT at.id AS access_token_id, pu.id AS purchase_id, pu.customer_email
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
        `INSERT INTO customer_access_sessions (purchase_id, customer_email, token_hash, expires_at)
         VALUES ($1, $2, $3, NOW() + ($4 * INTERVAL '1 day'))`,
        [purchaseId, tokenResult.rows[0].customer_email, hashAccessToken(sessionToken), SESSION_DAYS]
      );
      await client.query('COMMIT');

      res.cookie(COOKIE_NAME, sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: COOKIE_SAME_SITE,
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
         JOIN purchases pu ON LOWER(pu.customer_email) = LOWER(s.customer_email)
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
         JOIN purchases pu ON LOWER(pu.customer_email) = LOWER(s.customer_email)
         JOIN order_items oi ON oi.id = pu.order_item_id
         WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
           AND pu.id = $2 AND LOWER(pu.customer_email) = LOWER(s.customer_email)
           AND pu.entitlement_status = 'active'`,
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
      const media = await database.query(
        `SELECT lm.id, lm.lesson_id, lm.media_type, lm.content_type,
                lm.original_filename, lm.caption, lm.display_order
         FROM lesson_media lm
         JOIN lessons l ON l.id = lm.lesson_id
         WHERE l.product_version_id = $1
         ORDER BY l.display_order, lm.display_order, lm.id`,
        [purchase.rows[0].product_version_id]
      );
      const mediaByLesson = new Map();
      for (const item of media.rows) {
        const items = mediaByLesson.get(item.lesson_id) || [];
        items.push({
          id: item.id, type: item.media_type, contentType: item.content_type,
          filename: item.original_filename, caption: item.caption, displayOrder: item.display_order,
        });
        mediaByLesson.set(item.lesson_id, items);
      }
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
        lessons: lessons.rows.map(lesson => ({ ...lesson, media: mediaByLesson.get(lesson.id) || [] })),
      });
    } catch (error) {
      console.error('Protected lesson content request failed:', error.message);
      return res.status(500).json({ success: false, message: 'Lesson content is temporarily unavailable.' });
    }
  });

  router.get('/library/:purchaseId/media/:mediaId', async (req, res) => {
    const sessionToken = readCookie(req, COOKIE_NAME);
    const { purchaseId, mediaId } = req.params;
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(purchaseId) || !uuidPattern.test(mediaId)) {
      return res.status(400).json({ success: false, message: 'A valid purchase and media file are required.' });
    }
    if (!sessionToken || !database) {
      return res.status(sessionToken ? 503 : 401).json({ success: false, message: 'Open your secure purchase access link to continue.' });
    }

    try {
      const tokenHash = hashAccessToken(sessionToken);
      const result = await database.query(
        `SELECT lm.storage_key, lm.media_type, lm.content_type, lm.original_filename
         FROM customer_access_sessions s
         JOIN purchases pu ON LOWER(pu.customer_email) = LOWER(s.customer_email)
         JOIN lessons l ON l.product_version_id = pu.product_version_id
         JOIN lesson_media lm ON lm.lesson_id = l.id
         WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
           AND pu.id = $2 AND LOWER(pu.customer_email) = LOWER(s.customer_email)
           AND pu.entitlement_status = 'active' AND lm.id = $3
         LIMIT 1`,
        [tokenHash, purchaseId, mediaId]
      );
      if (!result.rowCount) return res.status(404).json({ success: false, message: 'This learning file is not available in your purchased version.' });

      const media = result.rows[0];
      const deliveryUrl = authenticatedLessonMediaUrl(media.storage_key, media.media_type, media.content_type);
      const range = String(req.get('range') || '');
      const headers = {};
      if (/^bytes=(?:\d+-\d*|-\d+)$/.test(range) && range.length <= 120) headers.Range = range;
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const upstream = await fetch(deliveryUrl, { headers, signal: controller.signal });
      if (!upstream.ok || !upstream.body) {
        console.error('Authenticated learning media delivery failed with status:', upstream.status);
        return res.status(upstream.status === 404 ? 404 : 502).json({ success: false, message: 'The learning file is temporarily unavailable.' });
      }

      const safeFilename = String(media.original_filename || 'learning-material').replace(/[\r\n"\\]/g, '_').slice(0, 180);
      res.status(upstream.status);
      res.set('Content-Type', media.content_type);
      res.set('Content-Disposition', `inline; filename="${safeFilename}"`);
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'private, no-store, max-age=0');
      res.set('Pragma', 'no-cache');
      res.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.set('Content-Length', contentLength);
      if (contentRange) res.set('Content-Range', contentRange);
      await database.query('UPDATE customer_access_sessions SET last_used_at = NOW() WHERE token_hash = $1', [tokenHash]);
      return Readable.fromWeb(upstream.body).pipe(res);
    } catch (error) {
      if (res.headersSent) {
        res.destroy(error);
        return;
      }
      console.error('Protected learning media request failed:', error.message);
      if (error.code === 'STORAGE_NOT_CONFIGURED') return res.status(503).json({ success: false, message: 'Protected learning media storage is not configured.' });
      return res.status(502).json({ success: false, message: 'The learning file is temporarily unavailable.' });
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
