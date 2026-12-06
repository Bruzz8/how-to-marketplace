const express = require('express');
const { hashAccessToken } = require('../lib/customerAccessTokens');
const { enqueueAdminAlert } = require('../lib/notifications');
const { authenticate, requireRole } = require('../middleware/authenticate');

function createReviewRouter(pool) {
const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COOKIE_NAME = 'howto_access';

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

// Public ratings include only published reviews for publicly published products.
router.get('/products/:slug', async (req, res) => {
  const slug = typeof req.params.slug === 'string' ? req.params.slug.trim() : '';
  if (!slug || slug.length > 240) return res.status(400).json({ success: false, message: 'A valid product is required.' });
  try {
    const product = await pool.query(
      `SELECT id FROM products
       WHERE slug = $1 AND moderation_status = 'approved' AND publication_status = 'published'
       LIMIT 1`, [slug]
    );
    if (!product.rowCount) return res.status(404).json({ success: false, message: 'Product not found.' });
    const [summary, reviews] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS review_count, COALESCE(ROUND(AVG(rating)::numeric, 2), 0)::numeric AS average_rating
         FROM product_reviews WHERE product_id = $1 AND status = 'published'`, [product.rows[0].id]
      ),
      pool.query(
        `SELECT r.id, r.rating, r.title, r.review_text, r.reviewed_at,
                r.creator_response, r.creator_responded_at,
                'Verified purchaser' AS reviewer_name
         FROM product_reviews r
         JOIN purchases pu ON pu.id = r.purchase_id
         WHERE r.product_id = $1 AND r.status = 'published'
         ORDER BY r.reviewed_at DESC, r.id DESC
         LIMIT 50`, [product.rows[0].id]
      ),
    ]);
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return res.json({ success: true, productId: product.rows[0].id, summary: summary.rows[0], reviews: reviews.rows });
  } catch (error) {
    console.error('Public product reviews failed:', error.message);
    return res.status(503).json({ success: false, message: 'Product reviews are temporarily unavailable.' });
  }
});

// A verified customer can check whether a purchase has already been reviewed.
router.get('/purchases/:purchaseId', async (req, res) => {
  const { purchaseId } = req.params;
  const sessionToken = readCookie(req);
  if (!UUID_PATTERN.test(purchaseId)) return res.status(400).json({ success: false, message: 'A valid purchase is required.' });
  if (!sessionToken) return res.status(401).json({ success: false, message: 'Open your secure purchase access link to continue.' });
  if (!pool) return res.status(503).json({ success: false, message: 'Reviews are temporarily unavailable.' });
  try {
    const result = await pool.query(
      `SELECT r.id, r.rating, r.title, r.review_text, r.status, r.reviewed_at
       FROM customer_access_sessions s
       JOIN purchases pu ON LOWER(pu.customer_email) = LOWER(s.customer_email)
       LEFT JOIN product_reviews r ON r.purchase_id = pu.id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
         AND pu.id = $2 AND pu.entitlement_status = 'active'
       LIMIT 1`,
      [hashAccessToken(sessionToken), purchaseId]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'This purchase is not available in your verified library.' });
    return res.json({ success: true, review: result.rows[0].id ? result.rows[0] : null });
  } catch (error) {
    console.error('Purchase review lookup failed:', error.message);
    return res.status(503).json({ success: false, message: 'Review status is temporarily unavailable.' });
  }
});

// The HttpOnly howto_access cookie is scoped to /api/customer-access.
router.post('/purchases/:purchaseId', async (req, res) => {
  const { purchaseId } = req.params;
  const sessionToken = readCookie(req);
  const rating = Number(req.body?.rating);
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const reviewText = typeof req.body?.reviewText === 'string' ? req.body.reviewText.trim() : '';
  if (!UUID_PATTERN.test(purchaseId)) return res.status(400).json({ success: false, message: 'A valid purchase is required.' });
  if (!sessionToken) return res.status(401).json({ success: false, message: 'Open your secure purchase access link to review a product.' });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ success: false, message: 'Choose a rating from 1 to 5.' });
  if (title.length > 180 || reviewText.length > 5000 || (!title && !reviewText)) {
    return res.status(400).json({ success: false, message: 'Add a title or review between 1 and 5,000 characters; titles may be up to 180 characters.' });
  }
  if (!pool) return res.status(503).json({ success: false, message: 'Reviews are temporarily unavailable.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const eligible = await client.query(
      `SELECT pu.id, pu.product_id, pu.product_version_id
       FROM customer_access_sessions s
       JOIN purchases pu ON LOWER(pu.customer_email) = LOWER(s.customer_email)
       JOIN order_items oi ON oi.id = pu.order_item_id
       JOIN orders o ON o.id = oi.order_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
         AND pu.id = $2 AND pu.entitlement_status = 'active' AND o.status = 'paid'
       FOR UPDATE OF pu`,
      [hashAccessToken(sessionToken), purchaseId]
    );
    if (!eligible.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'An active, paid purchase in your verified library is required to review this product.' });
    }
    const purchase = eligible.rows[0];
    const inserted = await client.query(
      `INSERT INTO product_reviews (purchase_id, product_id, product_version_id, rating, title, review_text)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (purchase_id) DO NOTHING
       RETURNING id, rating, title, review_text, reviewed_at, status`,
      [purchase.id, purchase.product_id, purchase.product_version_id, rating, title || null, reviewText || null]
    );
    if (!inserted.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'A review has already been submitted for this purchase.' });
    }
    await client.query('UPDATE customer_access_sessions SET last_used_at = NOW() WHERE token_hash = $1', [hashAccessToken(sessionToken)]);
    await client.query('COMMIT');
    return res.status(201).json({ success: true, review: inserted.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Verified purchase review submission failed:', error.message);
    return res.status(503).json({ success: false, message: 'Your review could not be saved. Please try again.' });
  } finally { if (client) client.release(); }
});

// Creator Studio can view and respond only to reviews on the signed-in creator's own products.
router.get('/creator/products', authenticate, requireRole('creator'), async (req, res) => {
  if (!pool) return res.status(503).json({ success: false, message: 'Reviews are temporarily unavailable.' });
  try {
    const result = await pool.query(
      `SELECT p.id AS product_id, p.title AS product_title,
              r.id AS review_id, r.rating, r.title AS review_title,
              r.review_text, r.reviewed_at, r.creator_response, r.creator_responded_at
       FROM creator_profiles cp
       JOIN products p ON p.creator_id = cp.id AND p.owner_type = 'creator'
       JOIN product_reviews r ON r.product_id = p.id AND r.status = 'published'
       WHERE cp.user_id = $1
       ORDER BY r.reviewed_at DESC, r.id DESC
       LIMIT 100`,
      [req.user.id]
    );
    return res.json({ success: true, reviews: result.rows });
  } catch (error) {
    console.error('Creator review list failed:', error.message);
    return res.status(503).json({ success: false, message: 'Your product reviews are temporarily unavailable.' });
  }
});

// Only the creator who owns the reviewed product can publish a response.
router.post('/products/:productId/reviews/:reviewId/response', authenticate, requireRole('creator'), async (req, res) => {
  const { productId, reviewId } = req.params;
  const responseText = typeof req.body?.response === 'string' ? req.body.response.trim() : '';
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(reviewId)) return res.status(400).json({ success: false, message: 'A valid product review is required.' });
  if (responseText.length < 2 || responseText.length > 2000) return res.status(400).json({ success: false, message: 'Creator responses must be between 2 and 2,000 characters.' });
  if (!pool) return res.status(503).json({ success: false, message: 'Reviews are temporarily unavailable.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE product_reviews r
       SET creator_response = $3, creator_responded_at = NOW(), updated_at = NOW()
       FROM products p
       JOIN creator_profiles cp ON cp.id = p.creator_id
       WHERE r.id = $1 AND r.product_id = p.id AND p.id = $2
         AND p.owner_type = 'creator' AND cp.user_id = $4
         AND r.status = 'published'
       RETURNING r.id, r.creator_response, r.creator_responded_at`,
      [reviewId, productId, responseText, req.user.id]
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'This published review is not available for a response on your product.' });
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'review.creator_response_added', 'product_review', $2, 'Creator responded to a verified-purchase review', $3::jsonb)`,
      [req.user.id, reviewId, JSON.stringify({ productId })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, review: updated.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Creator review response failed:', error.message);
    return res.status(503).json({ success: false, message: 'The creator response could not be saved.' });
  } finally { if (client) client.release(); }
});

// Verified customers can report publicly visible products, creators and reviews.
router.post('/content-reports', async (req, res) => {
  const sessionToken = readCookie(req);
  const targetType = typeof req.body?.targetType === 'string' ? req.body.targetType : '';
  const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const targetTypes = new Set(['product', 'product_version', 'lesson', 'media', 'creator']);
  const reasons = new Set(['copyright', 'misleading', 'unsafe', 'inappropriate', 'spam', 'fraud', 'other']);
  if (!sessionToken) return res.status(401).json({ success: false, message: 'Open your secure purchase access link before submitting a report.' });
  if (!targetTypes.has(targetType) || !UUID_PATTERN.test(targetId) || !reasons.has(reason)) return res.status(400).json({ success: false, message: 'Choose a valid report target and reason.' });
  if (description.length < 10 || description.length > 4000) return res.status(400).json({ success: false, message: 'Explain the concern in 10 to 4,000 characters.' });
  if (!pool) return res.status(503).json({ success: false, message: 'Reporting is temporarily unavailable.' });
  try {
    const reporter = await pool.query(
      `SELECT customer_email FROM customer_access_sessions
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [hashAccessToken(sessionToken)]
    );
    if (!reporter.rowCount) return res.status(401).json({ success: false, message: 'Your purchase access session has expired.' });
    const targetQueries = {
      product: `SELECT id FROM products WHERE id = $1 AND moderation_status = 'approved' AND publication_status = 'published'`,
      creator: `SELECT id FROM creator_profiles WHERE id = $1 AND status = 'approved'`,
      product_version: `SELECT pv.id FROM product_versions pv JOIN products p ON p.id = pv.product_id WHERE pv.id = $1 AND pv.status = 'published' AND p.moderation_status = 'approved' AND p.publication_status = 'published'`,
      lesson: `SELECT l.id FROM lessons l JOIN product_versions pv ON pv.id = l.product_version_id JOIN products p ON p.id = pv.product_id WHERE l.id = $1 AND pv.status = 'published' AND p.moderation_status = 'approved' AND p.publication_status = 'published'`,
      media: `SELECT lm.id FROM lesson_media lm JOIN lessons l ON l.id = lm.lesson_id JOIN product_versions pv ON pv.id = l.product_version_id JOIN products p ON p.id = pv.product_id WHERE lm.id = $1 AND pv.status = 'published' AND p.moderation_status = 'approved' AND p.publication_status = 'published'`,
    };
    const target = await pool.query(targetQueries[targetType], [targetId]);
    if (!target.rowCount) return res.status(404).json({ success: false, message: 'The reported public content could not be found.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO content_reports (reporter_email, target_type, target_id, reason, description)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, status, created_at`,
        [reporter.rows[0].customer_email, targetType, targetId, reason, description]
      );
      await enqueueAdminAlert(client, {
        audience: 'moderation',
        sourceEventKey: 'content_report:' + inserted.rows[0].id,
        title: 'New content report',
        message: 'A verified customer submitted a ' + reason + ' report for ' + targetType + ' content. Review the report in the moderation queue.',
        actionUrl: '/admin/reports',
      });
      await client.query('COMMIT');
      return res.status(201).json({ success: true, report: inserted.rows[0] });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw error;
    } finally { client.release(); }
  } catch (error) {
    console.error('Content report submission failed:', error.message);
    return res.status(503).json({ success: false, message: 'Your report could not be submitted.' });
  }
});

router.post('/reviews/:reviewId/reports', async (req, res) => {
  const sessionToken = readCookie(req);
  const { reviewId } = req.params;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
  const details = typeof req.body?.details === 'string' ? req.body.details.trim() : '';
  const reasons = new Set(['fake_review', 'spam', 'abuse', 'conflict_of_interest', 'irrelevant', 'other']);
  if (!sessionToken) return res.status(401).json({ success: false, message: 'Open your secure purchase access link before reporting a review.' });
  if (!UUID_PATTERN.test(reviewId) || !reasons.has(reason)) return res.status(400).json({ success: false, message: 'Choose a valid review and report reason.' });
  if (details.length > 2000) return res.status(400).json({ success: false, message: 'Report details must not exceed 2,000 characters.' });
  if (!pool) return res.status(503).json({ success: false, message: 'Reporting is temporarily unavailable.' });
  try {
    const reporter = await pool.query(
      `SELECT customer_email FROM customer_access_sessions
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [hashAccessToken(sessionToken)]
    );
    if (!reporter.rowCount) return res.status(401).json({ success: false, message: 'Your purchase access session has expired.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO review_reports (review_id, reporter_email, reason, details)
         SELECT r.id, $2, $3, $4 FROM product_reviews r
         JOIN products p ON p.id = r.product_id
         WHERE r.id = $1 AND r.status = 'published'
           AND p.moderation_status = 'approved' AND p.publication_status = 'published'
         RETURNING id, status, created_at`,
        [reviewId, reporter.rows[0].customer_email, reason, details || null]
      );
      if (!inserted.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'The published review could not be found.' });
      }
      await enqueueAdminAlert(client, {
        audience: 'moderation',
        sourceEventKey: 'review_report:' + inserted.rows[0].id,
        title: 'New review report',
        message: 'A verified customer submitted a ' + reason + ' report about a published review. Review it in the moderation queue.',
        actionUrl: '/admin/reports',
      });
      await client.query('COMMIT');
      return res.status(201).json({ success: true, report: inserted.rows[0] });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw error;
    } finally { client.release(); }
  } catch (error) {
    console.error('Review report submission failed:', error.message);
    return res.status(503).json({ success: false, message: 'Your report could not be submitted.' });
  }
});

// Copyright notices are stored for human review; submission never automatically removes content.
router.post('/copyright-notices', async (req, res) => {
  const sessionToken = readCookie(req);
  const claimantName = typeof req.body?.claimantName === 'string' ? req.body.claimantName.trim() : '';
  const claimantEmail = typeof req.body?.claimantEmail === 'string' ? req.body.claimantEmail.trim().toLowerCase() : '';
  const rightsOwnerName = typeof req.body?.rightsOwnerName === 'string' ? req.body.rightsOwnerName.trim() : '';
  const targetType = typeof req.body?.targetType === 'string' ? req.body.targetType : '';
  const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId : '';
  const workDescription = typeof req.body?.workDescription === 'string' ? req.body.workDescription.trim() : '';
  const infringingUrl = typeof req.body?.infringingUrl === 'string' ? req.body.infringingUrl.trim() : '';
  const targetTypes = new Set(['product', 'product_version', 'lesson', 'media', 'creator']);
  let parsedUrl;
  try { parsedUrl = new URL(infringingUrl); } catch { parsedUrl = null; }
  if (!sessionToken) return res.status(401).json({ success: false, message: 'Open your secure purchase access link before submitting a copyright notice.' });
  if (claimantName.length < 2 || claimantName.length > 180 || rightsOwnerName.length < 2 || rightsOwnerName.length > 180) {
    return res.status(400).json({ success: false, message: 'Enter the claimant and copyright owner names (2–180 characters each).' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(claimantEmail) || claimantEmail.length > 254) {
    return res.status(400).json({ success: false, message: 'Enter a valid claimant contact email.' });
  }
  if (!targetTypes.has(targetType) || !UUID_PATTERN.test(targetId)) return res.status(400).json({ success: false, message: 'Choose the exact public content being reported.' });
  if (workDescription.length < 20 || workDescription.length > 5000) return res.status(400).json({ success: false, message: 'Describe the copyrighted work in 20–5,000 characters.' });
  if (!parsedUrl || !['https:', 'http:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password || infringingUrl.length > 2000) {
    return res.status(400).json({ success: false, message: 'Enter the public URL where the allegedly infringing material appears.' });
  }
  if (req.body?.goodFaithConfirmed !== true || req.body?.authorityConfirmed !== true) {
    return res.status(400).json({ success: false, message: 'Confirm the good-faith belief and your authority to submit this notice.' });
  }
  if (!pool) return res.status(503).json({ success: false, message: 'Copyright notice intake is temporarily unavailable.' });
  try {
    const reporter = await pool.query(
      `SELECT customer_email FROM customer_access_sessions
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [hashAccessToken(sessionToken)]
    );
    if (!reporter.rowCount) return res.status(401).json({ success: false, message: 'Your purchase access session has expired.' });
    const targetSql = {
      product: `SELECT id FROM products WHERE id = $1 AND moderation_status = 'approved' AND publication_status = 'published'`,
      creator: `SELECT id FROM creator_profiles WHERE id = $1 AND status = 'approved'`,
      product_version: `SELECT pv.id FROM product_versions pv JOIN products p ON p.id = pv.product_id WHERE pv.id = $1 AND pv.status = 'published' AND p.moderation_status = 'approved' AND p.publication_status = 'published'`,
      lesson: `SELECT l.id FROM lessons l JOIN product_versions pv ON pv.id = l.product_version_id JOIN products p ON p.id = pv.product_id WHERE l.id = $1 AND pv.status = 'published' AND p.moderation_status = 'approved' AND p.publication_status = 'published'`,
      media: `SELECT lm.id FROM lesson_media lm JOIN lessons l ON l.id = lm.lesson_id JOIN product_versions pv ON pv.id = l.product_version_id JOIN products p ON p.id = pv.product_id WHERE lm.id = $1 AND pv.status = 'published' AND p.moderation_status = 'approved' AND p.publication_status = 'published'`,
    };
    const target = await pool.query(targetSql[targetType], [targetId]);
    if (!target.rowCount) return res.status(404).json({ success: false, message: 'The reported public content could not be found.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO copyright_notices
         (reporter_email, claimant_name, claimant_email, rights_owner_name, target_type, target_id,
          copyrighted_work_description, infringing_location_url, good_faith_confirmed, authority_confirmed)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, TRUE)
         RETURNING id, status, created_at`,
        [reporter.rows[0].customer_email, claimantName, claimantEmail, rightsOwnerName, targetType, targetId, workDescription, parsedUrl.href]
      );
      await enqueueAdminAlert(client, {
        audience: 'moderation',
        sourceEventKey: 'copyright_notice:' + inserted.rows[0].id,
        title: 'New copyright notice',
        message: 'A copyright notice has been submitted and requires human review. No content was automatically removed.',
        actionUrl: '/admin/copyright',
      });
      await client.query('COMMIT');
      return res.status(201).json({ success: true, notice: inserted.rows[0], message: 'Your notice has been received for human review. Content is not automatically removed when a notice is submitted.' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw error;
    } finally { client.release(); }
  } catch (error) {
    console.error('Copyright notice submission failed:', error.message);
    return res.status(503).json({ success: false, message: 'Your copyright notice could not be submitted.' });
  }
});

return router;
}

module.exports = { createReviewRouter };
