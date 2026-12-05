const express = require('express');
const { pool } = require('../config/database');
const { PURCHASE_POLICY } = require('../lib/purchasePolicy');
const { deliveryUrl } = require('../lib/cloudinary');

const router = express.Router();

function boundedInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

// Only approved products with a published version are visible to the public.
router.get('/', async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().slice(0, 100) : '';
  const page = boundedInteger(req.query.page, 1, 1, 10000);
  const limit = boundedInteger(req.query.limit, 12, 1, 48);
  const values = [];
  const filters = [
    `p.moderation_status = 'approved'`,
    `p.publication_status = 'published'`,
    `pv.status = 'published'`,
  ];

  if (search) {
    values.push(`%${search}%`);
    filters.push(`(p.title ILIKE $${values.length} OR p.short_description ILIKE $${values.length} OR p.description ILIKE $${values.length})`);
  }
  if (category) {
    values.push(category);
    filters.push(`EXISTS (
      SELECT 1 FROM product_categories pc
      JOIN categories c ON c.id = pc.category_id
      WHERE pc.product_id = p.id AND c.slug = $${values.length} AND c.is_active = TRUE
    )`);
  }
  values.push(limit, (page - 1) * limit);

  try {
    const result = await pool.query(
      `SELECT p.id, p.title, p.slug, p.short_description, p.description,
              p.owner_type, p.language_code, p.cover_image_key,
              pv.id AS version_id, pv.version_label, pv.price_minor,
              pv.currency_code, pv.is_free,
              COALESCE(
                json_agg(DISTINCT jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug))
                  FILTER (WHERE c.id IS NOT NULL), '[]'
              ) AS categories
       FROM products p
       JOIN LATERAL (
         SELECT id, version_label, price_minor, currency_code, is_free, status
         FROM product_versions
         WHERE product_id = p.id AND status = 'published'
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       LEFT JOIN product_categories pc ON pc.product_id = p.id
       LEFT JOIN categories c ON c.id = pc.category_id AND c.is_active = TRUE
       WHERE ${filters.join(' AND ')}
       GROUP BY p.id, pv.id
       ORDER BY p.updated_at DESC, p.created_at DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );
    const countValues = values.slice(0, values.length - 2);
    const countResult = await pool.query(
      `SELECT COUNT(DISTINCT p.id)::int AS total
       FROM products p
       JOIN product_versions pv ON pv.product_id = p.id
       WHERE ${filters.join(' AND ')}`,
      countValues
    );
    return res.json({
      success: true,
      products: result.rows.map(product => ({ ...product, cover_image_url: product.cover_image_key ? deliveryUrl(product.cover_image_key) : null })),
      pagination: { page, limit, total: countResult.rows[0].total, pages: Math.ceil(countResult.rows[0].total / limit) },
    });
  } catch (error) {
    console.error('Public catalogue could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'The learning catalogue is temporarily unavailable.' });
  }
});

router.get('/categories', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT DISTINCT c.id, c.name, c.slug
       FROM categories c
       JOIN product_categories pc ON pc.category_id = c.id
       JOIN products p ON p.id = pc.product_id
         AND p.moderation_status = 'approved'
         AND p.publication_status = 'published'
       JOIN product_versions pv ON pv.product_id = p.id AND pv.status = 'published'
       WHERE c.is_active = TRUE
       ORDER BY c.name`
    );
    return res.json({ success: true, categories: result.rows });
  } catch (error) {
    console.error('Public catalogue categories could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Categories are temporarily unavailable.' });
  }
});

router.get('/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim().slice(0, 220);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) {
    return res.status(400).json({ success: false, message: 'A valid product address is required.' });
  }
  try {
    const result = await pool.query(
      `SELECT p.id, p.title, p.slug, p.short_description, p.description,
              p.owner_type, p.language_code,
              pv.id AS version_id, pv.version_label, pv.major_version,
              pv.price_minor, pv.currency_code, pv.is_free,
              COALESCE(
                json_agg(DISTINCT jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug))
                  FILTER (WHERE c.id IS NOT NULL), '[]'
              ) AS categories
       FROM products p
       JOIN LATERAL (
         SELECT id, version_label, major_version, price_minor, currency_code, is_free
         FROM product_versions
         WHERE product_id = p.id AND status = 'published'
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       LEFT JOIN product_categories pc ON pc.product_id = p.id
       LEFT JOIN categories c ON c.id = pc.category_id AND c.is_active = TRUE
       WHERE p.slug = $1
         AND p.moderation_status = 'approved'
         AND p.publication_status = 'published'
       GROUP BY p.id, pv.id
       LIMIT 1`,
      [slug]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'This learning product is not available.' });
    const product = result.rows[0];
    product.cover_image_url = product.cover_image_key ? deliveryUrl(product.cover_image_key) : null;
    const lessons = await pool.query(
      `SELECT id, title, introduction, lesson_type, display_order
       FROM lessons WHERE product_version_id = $1 ORDER BY display_order, created_at`,
      [product.version_id]
    );
    return res.json({ success: true, product, lessons: lessons.rows, purchasePolicy: PURCHASE_POLICY });
  } catch (error) {
    console.error('Public product detail could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'This product could not be loaded right now.' });
  }
});

module.exports = router;
