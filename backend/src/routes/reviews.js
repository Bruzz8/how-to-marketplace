const express = require('express');
const { pool } = require('../config/database');

const router = express.Router();
const EMAIL_PATTERN = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
const ORDER_PATTERN = /^[A-Z0-9-]{8,80}$/;

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

// Public, read-only review feed. Only published reviews are exposed.
router.get('/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim().slice(0, 220);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) {
    return res.status(400).json({ success: false, message: 'A valid product address is required.' });
  }
  try {
    const product = await pool.query(
      `SELECT id FROM products
       WHERE slug = $1 AND moderation_status = 'approved'
         AND publication_status = 'published' LIMIT 1`,
      [slug]
    );
    if (!product.rowCount) return res.status(404).json({ success: false, message: 'This product is not available.' });
    const [summary, reviews] = await Promise.all([
      pool.query(
        `SELECT COALESCE(ROUND(AVG(rating)::numeric, 1), 0) AS "averageRating",
                COUNT(*)::int AS "reviewCount"
         FROM product_reviews WHERE product_id = $1 AND status = 'published'`,
        [product.rows[0].id]
      ),
      pool.query(
        `SELECT id, rating, title, review_text AS "reviewText",
                reviewed_at AS "reviewedAt"
         FROM product_reviews
         WHERE product_id = $1 AND status = 'published'
         ORDER BY reviewed_at DESC LIMIT 50`,
        [product.rows[0].id]
      ),
    ]);
    return res.json({
      success: true,
      summary: summary.rows[0],
      reviews: reviews.rows.map(review => ({ ...review, reviewerLabel: 'Verified buyer' })),
    });
  } catch (error) {
    console.error('Product reviews could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Customer reviews are temporarily unavailable.' });
  }
});

// Account-free submission, but a real paid entitlement is required.
// The order reference and checkout email must identify the same active purchase.
router.post('/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim().slice(0, 220);
  const email = clean(req.body?.email, 254).toLowerCase();
  const orderReference = clean(req.body?.orderReference, 80).toUpperCase();
  const rating = Number(req.body?.rating);
  const title = clean(req.body?.title, 180);
  const reviewText = clean(req.body?.reviewText, 3000);

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug) ||
      !EMAIL_PATTERN.test(email) || !ORDER_PATTERN.test(orderReference) ||
      !Number.isInteger(rating) || rating < 1 || rating > 5 ||
      (!title && !reviewText) || reviewText.length > 3000) {
    return res.status(400).json({ success: false, message: 'Enter a valid checkout email, order reference, 1–5 star rating, and a review title or comment.' });
  }

  try {
    const purchase = await pool.query(
      `SELECT pu.id AS purchase_id, pu.product_id, pu.product_version_id
       FROM purchases pu
       JOIN orders o ON o.id = (
         SELECT oi.order_id FROM order_items oi WHERE oi.id = pu.order_item_id
       )
       JOIN products p ON p.id = pu.product_id
       WHERE o.order_reference = $1
         AND LOWER(o.customer_email) = $2
         AND LOWER(pu.customer_email) = $2
         AND p.slug = $3
         AND o.status = 'paid'
         AND pu.entitlement_status = 'active'
         AND p.moderation_status = 'approved'
         AND p.publication_status = 'published'
       LIMIT 1`,
      [orderReference, email, slug]
    );
    if (!purchase.rowCount) {
      return res.status(403).json({ success: false, message: 'We could not verify an active paid purchase for this product with those details. Check the email and order reference on your receipt.' });
    }

    const inserted = await pool.query(
      `INSERT INTO product_reviews
         (purchase_id, product_id, product_version_id, rating, title, review_text, status)
       VALUES ($1, $2, $3, $4, NULLIF($5, ''), NULLIF($6, ''), 'published')
       ON CONFLICT (purchase_id) DO NOTHING
       RETURNING id`,
      [purchase.rows[0].purchase_id, purchase.rows[0].product_id,
       purchase.rows[0].product_version_id, rating, title, reviewText]
    );
    if (!inserted.rowCount) {
      return res.status(409).json({ success: false, message: 'A review has already been submitted for this purchase.' });
    }
    return res.status(201).json({ success: true, message: 'Thank you. Your verified review has been published.' });
  } catch (error) {
    console.error('Verified product review could not be saved:', error.message);
    return res.status(503).json({ success: false, message: 'Your review could not be saved right now. Please try again.' });
  }
});

module.exports = router;
