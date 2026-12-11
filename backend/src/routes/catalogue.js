const express = require('express');
const { pool } = require('../config/database');
const { PURCHASE_POLICY } = require('../lib/purchasePolicy');
const { deliveryUrl } = require('../lib/cloudinary');

const router = express.Router();

const SORTS = new Set(['recommended', 'newest', 'oldest', 'title_asc', 'price_low', 'price_high']);
const OWNER_TYPES = new Set(['company', 'creator']);
const PRICE_TYPES = new Set(['free', 'paid']);

function boundedInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function optionalQueryString(query, key, maxLength) {
  if (query[key] === undefined) return '';
  if (typeof query[key] !== 'string') return null;
  return query[key].trim().slice(0, maxLength);
}

function buildCatalogueFilters(query) {
  const search = optionalQueryString(query, 'search', 120);
  const category = optionalQueryString(query, 'category', 100);
  const language = optionalQueryString(query, 'language', 12);
  const ownerType = optionalQueryString(query, 'owner_type', 20);
  const priceType = optionalQueryString(query, 'price_type', 10);
  const currencyValue = optionalQueryString(query, 'currency', 3);
  const currency = currencyValue === null ? null : currencyValue.toUpperCase();
  const sort = optionalQueryString(query, 'sort', 30) || 'newest';

  if ([search, category, language, ownerType, priceType, currency, sort].some(value => value === null)) {
    return { error: 'Each catalogue filter must be a single text value.' };
  }
  if (!SORTS.has(sort)) return { error: 'Choose a supported catalogue sort order.' };
  if (ownerType && !OWNER_TYPES.has(ownerType)) return { error: 'Choose a valid product owner filter.' };
  if (priceType && !PRICE_TYPES.has(priceType)) return { error: 'Choose free or paid products.' };
  if (currency && !/^[A-Z]{3}$/.test(currency)) return { error: 'Choose a valid three-letter currency code.' };
  if ((sort === 'price_low' || sort === 'price_high') && !currency) {
    return { error: 'Select a currency before sorting products by price.' };
  }

  const values = [];
  const filters = [
    `p.moderation_status = 'approved'`,
    `p.publication_status = 'published'`,
    `pv.status = 'published'`,
  ];
  const addFilter = (sql, value) => {
    values.push(value);
    filters.push(sql.replace('?', `$${values.length}`));
  };

  if (search) {
    values.push(`%${search}%`);
    const parameter = `$${values.length}`;
    filters.push(`(COALESCE(pv.product_snapshot->>'title',p.title) ILIKE ${parameter}
      OR COALESCE(pv.product_snapshot->>'shortDescription',p.short_description) ILIKE ${parameter}
      OR COALESCE(pv.product_snapshot->>'description',p.description) ILIKE ${parameter}
      OR cp.public_name ILIKE ${parameter}
      OR EXISTS (
        SELECT 1 FROM product_categories search_pc
        JOIN categories search_c ON search_c.id = search_pc.category_id
        WHERE search_pc.product_id = p.id AND search_c.name ILIKE ${parameter}
      )
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(pv.product_snapshot->'categories','[]'::jsonb)) sc
                 WHERE sc->>'name' ILIKE ${parameter}))`);
  }
  if (category) {
    values.push(category);
    const parameter = `$${values.length}`;
    filters.push(`(EXISTS (
      SELECT 1 FROM product_categories pc JOIN categories c ON c.id=pc.category_id
      WHERE pc.product_id = p.id AND c.slug = ${parameter} AND c.is_active = TRUE
    ) OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(COALESCE(pv.product_snapshot->'categories','[]'::jsonb)) sc
      WHERE sc->>'slug'=${parameter}) )`);
  }
  if (language) addFilter("COALESCE(pv.product_snapshot->>'languageCode',p.language_code) = ?", language);
  if (ownerType) addFilter('p.owner_type = ?', ownerType);
  if (priceType === 'free') filters.push('pv.is_free = TRUE');
  if (priceType === 'paid') filters.push('pv.is_free = FALSE');
  if (currency) addFilter('pv.currency_code = ?', currency);

  return { values, filters, sort };
}

const ORDER_BY = {
  recommended: 'sales.paid_sales DESC, p.published_at DESC NULLS LAST, p.created_at DESC',
  newest: 'p.published_at DESC NULLS LAST, p.created_at DESC',
  oldest: 'p.published_at ASC NULLS LAST, p.created_at ASC',
  title_asc: 'LOWER(p.title) ASC, p.id ASC',
  price_low: 'pv.price_minor ASC, LOWER(p.title) ASC',
  price_high: 'pv.price_minor DESC, LOWER(p.title) ASC',
};

// Only approved products with a published version are visible to the public.
router.get('/', async (req, res) => {
  const built = buildCatalogueFilters(req.query);
  if (built.error) return res.status(400).json({ success: false, message: built.error });

  const page = boundedInteger(req.query.page, 1, 1, 10000);
  const limit = boundedInteger(req.query.limit, 12, 1, 48);
  const offset = (page - 1) * limit;

  const fromSql = `
    FROM products p
    JOIN LATERAL (
      SELECT id, version_label, price_minor, currency_code, is_free, status, product_snapshot
      FROM product_versions
      WHERE product_id = p.id AND status = 'published'
      ORDER BY major_version DESC, minor_version DESC, patch_version DESC
      LIMIT 1
    ) pv ON TRUE
    LEFT JOIN creator_profiles cp ON cp.id = p.creator_id
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS paid_sales
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id AND o.status = 'paid'
      WHERE oi.product_id = p.id
    ) sales ON TRUE
    LEFT JOIN LATERAL (
      SELECT ROUND(AVG(rating)::numeric, 1) AS average_rating, COUNT(*)::int AS review_count
      FROM product_reviews
      WHERE product_id = p.id AND status = 'published'
    ) ratings ON TRUE
  `;
  const whereSql = `WHERE ${built.filters.join(' AND ')}`;

  try {
    const resultValues = [...built.values, limit, offset];
    const result = await pool.query(
      `SELECT p.id, COALESCE(pv.product_snapshot->>'title',p.title) AS title, p.slug,
              COALESCE(pv.product_snapshot->>'shortDescription',p.short_description) AS short_description,
              COALESCE(pv.product_snapshot->>'description',p.description) AS description,
              p.owner_type, COALESCE(pv.product_snapshot->>'languageCode',p.language_code) AS language_code,
              COALESCE(pv.product_snapshot->>'coverImageKey',p.cover_image_key) AS cover_image_key,
              CASE WHEN p.owner_type = 'company' THEN 'YB TECH COMPANY' ELSE COALESCE(cp.public_name, 'Independent creator') END AS publisher_name,
              pv.id AS version_id, pv.version_label, pv.price_minor,
              pv.currency_code, pv.is_free,
              COALESCE(sales.paid_sales, 0) AS paid_sales,
              COALESCE(ratings.average_rating, 0) AS average_rating,
              COALESCE(ratings.review_count, 0) AS review_count,
              COALESCE(pv.product_snapshot->'categories',
                (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug)
                  ORDER BY c.display_order,c.name),'[]'::jsonb)
                 FROM product_categories pc JOIN categories c ON c.id=pc.category_id AND c.is_active=TRUE
                 WHERE pc.product_id=p.id)) AS categories
       ${fromSql}
       ${whereSql}
       ORDER BY ${ORDER_BY[built.sort]}
       LIMIT $${built.values.length + 1} OFFSET $${built.values.length + 2}`,
      resultValues
    );

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total
       ${fromSql}
       ${whereSql}`,
      built.values
    );

    return res.json({
      success: true,
      products: result.rows.map(product => ({
        ...product,
        cover_image_url: product.cover_image_key ? deliveryUrl(product.cover_image_key) : null,
      })),
      applied: {
        sort: built.sort,
        category: typeof req.query.category === 'string' ? req.query.category : '',
        language: typeof req.query.language === 'string' ? req.query.language : '',
        owner_type: typeof req.query.owner_type === 'string' ? req.query.owner_type : '',
        price_type: typeof req.query.price_type === 'string' ? req.query.price_type : '',
        currency: typeof req.query.currency === 'string' ? req.query.currency : '',
      },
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
       JOIN LATERAL (
         SELECT id FROM product_versions
         WHERE product_id = p.id AND status = 'published'
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE c.is_active = TRUE
       ORDER BY c.name`
    );
    return res.json({ success: true, categories: result.rows });
  } catch (error) {
    console.error('Public catalogue categories could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Categories are temporarily unavailable.' });
  }
});

router.get('/filters', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         COALESCE(array_agg(DISTINCT p.language_code::text ORDER BY p.language_code::text), ARRAY[]::text[]) AS languages,
         COALESCE(array_agg(DISTINCT pv.currency_code::text ORDER BY pv.currency_code::text), ARRAY[]::text[]) AS currencies
       FROM products p
       JOIN LATERAL (
         SELECT currency_code
         FROM product_versions
         WHERE product_id = p.id AND status = 'published'
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE p.moderation_status = 'approved'
         AND p.publication_status = 'published'`
    );
    return res.json({ success: true, filters: result.rows[0] });
  } catch (error) {
    console.error('Public catalogue filters could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Catalogue filters are temporarily unavailable.' });
  }
});

router.get('/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim().slice(0, 220);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) {
    return res.status(400).json({ success: false, message: 'A valid product address is required.' });
  }
  try {
    const productResult = await pool.query(
      `SELECT p.id, p.title, p.slug, p.short_description, p.description,
              p.owner_type, p.language_code, p.cover_image_key,
              CASE WHEN p.owner_type = 'company' THEN 'YB TECH COMPANY' ELSE COALESCE(MAX(cp.public_name), 'Independent creator') END AS publisher_name,
              COALESCE(
                json_agg(DISTINCT jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug))
                  FILTER (WHERE c.id IS NOT NULL), '[]'
              ) AS categories
       FROM products p
       LEFT JOIN creator_profiles cp ON cp.id = p.creator_id
       LEFT JOIN product_categories pc ON pc.product_id = p.id
       LEFT JOIN categories c ON c.id = pc.category_id AND c.is_active = TRUE
       WHERE p.slug = $1
         AND p.moderation_status = 'approved'
         AND p.publication_status = 'published'
       GROUP BY p.id
       LIMIT 1`,
      [slug]
    );
    if (!productResult.rowCount) return res.status(404).json({ success: false, message: 'This learning product is not available.' });

    const product = productResult.rows[0];
    const versionsResult = await pool.query(
      `SELECT id, major_version, minor_version, patch_version, version_label,
              price_minor, currency_code, is_free, published_at, product_snapshot
       FROM product_versions
       WHERE product_id = $1 AND status = 'published'
       ORDER BY major_version DESC, minor_version DESC, patch_version DESC, published_at DESC NULLS LAST`,
      [product.id]
    );
    if (!versionsResult.rowCount) return res.status(404).json({ success: false, message: 'This learning product has no published version available.' });

    const versionIds = versionsResult.rows.map(version => version.id);
    const lessonsResult = await pool.query(
      `SELECT product_version_id, id, title, introduction, lesson_type, content,
              content_document, content_format, display_order, estimated_minutes, is_preview
       FROM lessons
       WHERE product_version_id = ANY($1::uuid[])
       ORDER BY product_version_id, display_order, created_at`,
      [versionIds]
    );
    const lessonsByVersion = new Map();
    for (const lesson of lessonsResult.rows) {
      if (!lessonsByVersion.has(lesson.product_version_id)) lessonsByVersion.set(lesson.product_version_id, []);
      lessonsByVersion.get(lesson.product_version_id).push(lesson);
    }
    const versions = versionsResult.rows.map(version => ({
      ...version,
      version_label: version.version_label || `${version.major_version}.${version.minor_version}.${version.patch_version}`,
      product_snapshot: version.product_snapshot || {},
      cover_image_url: version.product_snapshot?.coverImageKey ? deliveryUrl(version.product_snapshot.coverImageKey) : null,
      lessons: lessonsByVersion.get(version.id) || [],
    }));
    const currentVersion = versions[0];
    const snapshot = currentVersion.product_snapshot;
    Object.assign(product, {
      title: snapshot.title || product.title,
      short_description: snapshot.shortDescription ?? product.short_description,
      description: snapshot.description ?? product.description,
      language_code: snapshot.languageCode || product.language_code,
      categories: snapshot.categories || product.categories,
      cover_image_key: snapshot.coverImageKey || product.cover_image_key,
      version_id: currentVersion.id,
      version_label: currentVersion.version_label,
      major_version: currentVersion.major_version,
      minor_version: currentVersion.minor_version,
      patch_version: currentVersion.patch_version,
      price_minor: currentVersion.price_minor,
      currency_code: currentVersion.currency_code,
      is_free: currentVersion.is_free,
      cover_image_url: product.cover_image_key ? deliveryUrl(product.cover_image_key) : null,
    });
    return res.json({ success: true, product, versions, lessons: currentVersion.lessons, purchasePolicy: PURCHASE_POLICY });
  } catch (error) {
    console.error('Public product detail could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'This product could not be loaded right now.' });
  }
});

module.exports = router;
module.exports.buildCatalogueFilters = buildCatalogueFilters;
module.exports.ORDER_BY = ORDER_BY;
