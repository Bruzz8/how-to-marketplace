const express = require('express');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { authenticatedLessonMediaUrl } = require('../lib/cloudinary');
const { hashAccessToken, createSessionToken, createOneTimeAccessToken } = require('../lib/customerAccessTokens');

const SESSION_DAYS = 30;
const COOKIE_NAME = 'howto_access';
const COOKIE_SAME_SITE = process.env.NODE_ENV === 'production' ? 'none' : 'lax';

function readCookie(req, name) {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}

function isTrustedMediaRequest(req) {
  const configuredOrigins = String(process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')
    .map(value => {
      try { return new URL(value.trim()).origin; } catch { return null; }
    })
    .filter(Boolean);
  if (!configuredOrigins.length) return false;

  const requestOrigin = req.headers?.origin || req.get('origin');
  if (requestOrigin) {
    try { return configuredOrigins.includes(new URL(requestOrigin.trim()).origin); } catch { return false; }
  }

  // Cross-origin document links may omit Origin but retain the storefront Referer.
  const referer = req.headers?.referer || req.get('referer');
  if (referer) {
    try { return configuredOrigins.includes(new URL(referer.trim()).origin); } catch { return false; }
  }
  return false;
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


  router.post('/recover', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const orderReference = typeof req.body?.orderReference === 'string' ? req.body.orderReference.trim().toUpperCase() : '';
    const genericResponse = {
      success: true,
      message: "If those details match an active purchase, we'll email a fresh secure access link shortly.",
    };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254 ||
        !/^HTO-[A-F0-9]{24,64}$/.test(orderReference)) {
      return res.status(202).json(genericResponse);
    }
    const secret = process.env.ACCESS_TOKEN_SECRET;
    if (!database || typeof secret !== 'string' || secret.length < 32 ||
        !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      return res.status(503).json({ success: false, message: 'Access recovery is temporarily unavailable. Please try again later.' });
    }

    const lookupHash = crypto.createHmac('sha256', secret)
      .update(email + '\\n' + orderReference, 'utf8')
      .digest('hex');
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const limit = await client.query(
        `INSERT INTO customer_access_recovery_limits (lookup_hash, window_started_at, attempt_count)
         VALUES ($1, NOW(), 1)
         ON CONFLICT (lookup_hash) DO UPDATE
         SET attempt_count = CASE
               WHEN customer_access_recovery_limits.window_started_at <= NOW() - INTERVAL '30 minutes' THEN 1
               ELSE customer_access_recovery_limits.attempt_count + 1
             END,
             window_started_at = CASE
               WHEN customer_access_recovery_limits.window_started_at <= NOW() - INTERVAL '30 minutes' THEN NOW()
               ELSE customer_access_recovery_limits.window_started_at
             END,
             updated_at = NOW()
         RETURNING attempt_count`,
        [lookupHash]
      );
      if (Number(limit.rows[0]?.attempt_count || 0) > 3) {
        await client.query('COMMIT');
        return res.status(202).json(genericResponse);
      }

      const purchase = await client.query(
        `SELECT pu.id AS purchase_id, pu.customer_email
         FROM purchases pu
         JOIN order_items oi ON oi.id = pu.order_item_id
         JOIN orders o ON o.id = oi.order_id
         WHERE o.order_reference = $1
           AND LOWER(o.customer_email) = $2
           AND LOWER(pu.customer_email) = $2
           AND o.status = 'paid'
           AND pu.entitlement_status = 'active'
         LIMIT 1
         FOR UPDATE OF pu`,
        [orderReference, email]
      );
      if (!purchase.rowCount) {
        await client.query('COMMIT');
        return res.status(202).json(genericResponse);
      }

      const purchaseId = purchase.rows[0].purchase_id;
      const accessLink = createOneTimeAccessToken(secret);
      await client.query(
        `UPDATE access_tokens
         SET revoked_at = NOW()
         WHERE purchase_id = $1 AND consumed_at IS NULL AND revoked_at IS NULL`,
        [purchaseId]
      );
      await client.query(
        `INSERT INTO access_tokens (purchase_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
        [purchaseId, accessLink.tokenHash]
      );
      await client.query(
        `INSERT INTO customer_access_email_outbox
           (purchase_id, recipient_email, encrypted_access_token)
         VALUES ($1, $2, $3)
         ON CONFLICT (purchase_id) DO UPDATE
         SET recipient_email = EXCLUDED.recipient_email,
             encrypted_access_token = EXCLUDED.encrypted_access_token,
             status = 'pending', attempt_count = 0,
             next_attempt_at = NOW(), last_error = NULL,
             provider_reference = NULL, sent_at = NULL, updated_at = NOW()`,
        [purchaseId, email, accessLink.encryptedToken]
      );
      await client.query('COMMIT');
      return res.status(202).json(genericResponse);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      console.error('Customer access recovery failed:', error.message);
      return res.status(503).json({ success: false, message: 'Access recovery is temporarily unavailable. Please try again later.' });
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
                pu.entitlement_status, oi.product_title_snapshot, oi.version_label_snapshot,
                oi.line_total_minor, oi.currency_code, o.order_reference, o.created_at AS purchased_at
         FROM customer_access_sessions s
         JOIN purchases pu ON LOWER(pu.customer_email) = LOWER(s.customer_email)
         JOIN order_items oi ON oi.id = pu.order_item_id
         JOIN orders o ON o.id = oi.order_id
         WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
         ORDER BY o.created_at DESC, pu.granted_at DESC`,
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
    res.set('Cache-Control', 'private, no-store, max-age=0');
    res.set('Pragma', 'no-cache');
    res.set('Vary', 'Cookie, Origin');
    res.set('X-Content-Type-Options', 'nosniff');
    const sessionToken = readCookie(req, COOKIE_NAME);
    const { purchaseId, mediaId } = req.params;
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(purchaseId) || !uuidPattern.test(mediaId)) {
      return res.status(400).json({ success: false, message: 'A valid purchase and media file are required.' });
    }
    if (!sessionToken || !database) {
      return res.status(sessionToken ? 503 : 401).json({ success: false, message: 'Open your secure purchase access link to continue.' });
    }
    if (!isTrustedMediaRequest(req)) {
      return res.status(403).json({ success: false, message: 'This learning file can only be opened from the official learning platform.' });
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
      await database.query('UPDATE customer_access_sessions SET last_used_at = NOW() WHERE token_hash = $1', [tokenHash]);
      const deliveryUrl = authenticatedLessonMediaUrl(media.storage_key, media.media_type, media.content_type);
      const range = String(req.get('range') || '');
      const headers = {};
      if (/^bytes=(?:\d+-\d*|-\d+)$/.test(range) && range.length <= 120) headers.Range = range;
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const upstream = await fetch(deliveryUrl, { headers, signal: controller.signal, redirect: 'error' });
      if (upstream.status === 416) {
        if (upstream.body) await upstream.body.cancel().catch(() => {});
        res.status(416);
        res.set('Cache-Control', 'private, no-store, max-age=0');
        res.set('Pragma', 'no-cache');
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.set('Content-Range', contentRange);
        res.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
        return res.end();
      }
      if (![200, 206].includes(upstream.status) || !upstream.body) {
        if (upstream.body) await upstream.body.cancel().catch(() => {});
        console.error('Authenticated learning media delivery failed with status:', upstream.status);
        return res.status(upstream.status === 404 ? 404 : 502).json({ success: false, message: 'The learning file is temporarily unavailable.' });
      }

      const safeFilename = String(media.original_filename || 'learning-material')
        .replace(/[\u0000-\u001f\u007f"\\/]/g, '_').slice(0, 180) || 'learning-material';
      const fallbackFilename = safeFilename.replace(/[^\x20-\x7e]/g, '_');
      const encodedFilename = encodeURIComponent(safeFilename).replace(/['()*]/g, character =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`
      );
      res.status(upstream.status);
      res.set('Content-Type', media.content_type);
      res.set('Content-Disposition', `inline; filename="${fallbackFilename}"; filename*=UTF-8''${encodedFilename}`);
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'private, no-store, max-age=0');
      res.set('Pragma', 'no-cache');
      res.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.set('Content-Length', contentLength);
      if (contentRange) res.set('Content-Range', contentRange);
      await pipeline(Readable.fromWeb(upstream.body), res);
      return;
    } catch (error) {
      if (res.destroyed || res.writableEnded) return;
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
