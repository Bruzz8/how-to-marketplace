const express = require('express');
const { pool } = require('../config/database');
const { PURCHASE_POLICY } = require('../lib/purchasePolicy');
const { deliveryUrl } = require('../lib/cloudinary');
const { listSupportedLocales, isSupportedLocale } = require('../lib/supportedLocales');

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
  const sort = optionalQueryString(query, 'sort', 30) || 'recommended';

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
    filters.push(`(p.title ILIKE ${parameter} OR p.short_description ILIKE ${parameter} OR p.description ILIKE ${parameter} OR localized.approved_title ILIKE ${parameter} OR localized.approved_short_description ILIKE ${parameter} OR localized.approved_description ILIKE ${parameter})`);
  }
  if (category) {
    addFilter(`EXISTS (
      SELECT 1 FROM product_categories pc
      JOIN categories c ON c.id = pc.category_id
      WHERE pc.product_id = p.id AND c.slug = ? AND c.is_active = TRUE
    )`, category);
  }
  if (language) addFilter('p.language_code = ?', language);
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
  title_asc: 'LOWER(COALESCE(localized.approved_title, p.title)) ASC, p.id ASC',
  price_low: 'pv.price_minor ASC, LOWER(p.title) ASC',
  price_high: 'pv.price_minor DESC, LOWER(p.title) ASC',
};


function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function absoluteSiteUrl(path = '') {
  const configured = String(process.env.FRONTEND_URL || process.env.SITE_URL || '').trim();
  if (!configured) return '';
  try {
    const url = new URL(configured);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    return `${url.origin}${path.startsWith('/') ? path : `/${path}`}`;
  } catch {
    return '';
  }
}

function productShareHtml(product) {
  const canonical = absoluteSiteUrl(`/products/${encodeURIComponent(product.slug)}`);
  const title = `${product.title} | HOW TO?`;
  const description = String(product.short_description || product.description || 'Explore this practical learning resource on HOW TO?')
    .replace(/\s+/g, ' ').trim().slice(0, 300);
  const image = product.cover_image_key ? deliveryUrl(product.cover_image_key) : '';
  const safeCanonical = escapeHtml(canonical);
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(description);
  const safeImage = escapeHtml(image);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title><meta name="description" content="${safeDescription}">
<link rel="canonical" href="${safeCanonical}">
<meta property="og:type" content="product"><meta property="og:site_name" content="HOW TO?"><meta property="og:title" content="${safeTitle}"><meta property="og:description" content="${safeDescription}"><meta property="og:url" content="${safeCanonical}">${image ? `<meta property="og:image" content="${safeImage}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${safeImage}">` : '<meta name="twitter:card" content="summary">'}
<meta name="twitter:title" content="${safeTitle}"><meta name="twitter:description" content="${safeDescription}">
<meta http-equiv="refresh" content="0;url=${safeCanonical}"></head><body><p>Opening <a href="${safeCanonical}"> ${safeTitle}</a>…</p></body></html>`;
  return html;
}

// Only approved products with a published version are visible to the public.
router.get('/', async (req, res) => {
  const locale = typeof req.query.locale === 'string' && req.query.locale.trim() ? req.query.locale.trim() : 'en';
  if (!await isSupportedLocale(pool, locale)) return res.status(400).json({ success: false, message: 'Choose a supported display language.' });
  const built = buildCatalogueFilters(req.query);
  if (built.error) return res.status(400).json({ success: false, message: built.error });

  const page = boundedInteger(req.query.page, 1, 1, 10000);
  const limit = boundedInteger(req.query.limit, 12, 1, 48);
  const offset = (page - 1) * limit;

  const localeParameter = `${built.values.length + 1}`;
  const fromSql = `
    FROM products p
    LEFT JOIN LATERAL (
      SELECT approved_title, approved_short_description, approved_description
      FROM product_translations
      WHERE product_id = p.id AND locale_code = ${localeParameter} AND approved_title IS NOT NULL
      LIMIT 1
    ) localized ON TRUE
    JOIN LATERAL (
      SELECT id, version_label, price_minor, currency_code, is_free, status
      FROM product_versions
      WHERE product_id = p.id AND status = 'published'
      ORDER BY major_version DESC, minor_version DESC, patch_version DESC
      LIMIT 1
    ) pv ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS paid_sales
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id AND o.status = 'paid'
      WHERE oi.product_id = p.id
    ) sales ON TRUE
  `;
  const whereSql = `WHERE ${built.filters.join(' AND ')} AND (p.owner_type = 'company' OR EXISTS (SELECT 1 FROM creator_profiles cp WHERE cp.id = p.creator_id AND cp.status = 'approved'))`;

  try {
    const resultValues = [...built.values, locale, limit, offset];
    const result = await pool.query(
      `SELECT p.id, COALESCE(localized.approved_title, p.title) AS title, p.slug,
              COALESCE(localized.approved_short_description, p.short_description) AS short_description,
              COALESCE(localized.approved_description, p.description) AS description,
              p.owner_type, p.language_code, p.cover_image_key,
              pv.id AS version_id, pv.version_label, pv.price_minor,
              pv.currency_code, pv.is_free,
              COALESCE(sales.paid_sales, 0) AS paid_sales,
              COALESCE(
                (
                  SELECT json_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) ORDER BY c.display_order, c.name)
                  FROM product_categories pc
                  JOIN categories c ON c.id = pc.category_id AND c.is_active = TRUE
                  WHERE pc.product_id = p.id
                ), '[]'::json
              ) AS categories
       ${fromSql}
       ${whereSql}
       ORDER BY ${ORDER_BY[built.sort]}
       LIMIT ${built.values.length + 2} OFFSET ${built.values.length + 3}`,
      resultValues
    );

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total
       ${fromSql}
       ${whereSql}`,
      [...built.values, locale]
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
        display_locale: locale,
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

router.get('/languages', async (req, res) => {
  try {
    const languages = await listSupportedLocales(pool);
    return res.json({ success: true, languages });
  } catch (error) {
    console.error('Catalogue language lookup failed:', error.message);
    return res.status(503).json({ success: false, message: 'Supported languages could not be loaded.' });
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
         AND p.publication_status = 'published'
         AND (p.owner_type = 'company' OR EXISTS (SELECT 1 FROM creator_profiles cp WHERE cp.id = p.creator_id AND cp.status = 'approved'))`
    );
    return res.json({ success: true, filters: result.rows[0] });
  } catch (error) {
    console.error('Public catalogue filters could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Catalogue filters are temporarily unavailable.' });
  }
});


router.get('/sitemap.xml', async (req, res) => {
  const siteUrl = absoluteSiteUrl('');
  if (!siteUrl) return res.status(503).type('text/plain').send('Sitemap unavailable: configure FRONTEND_URL.');
  try {
    const result = await pool.query(
      `SELECT slug, COALESCE(p.published_at, p.created_at) AS last_modified
       FROM products p
       WHERE p.moderation_status = 'approved'
         AND p.publication_status = 'published'
         AND EXISTS (SELECT 1 FROM product_versions pv WHERE pv.product_id = p.id AND pv.status = 'published')
         AND (p.owner_type = 'company' OR EXISTS (SELECT 1 FROM creator_profiles cp WHERE cp.id = p.creator_id AND cp.status = 'approved'))
       ORDER BY p.published_at DESC NULLS LAST, p.created_at DESC`
    );
    const urls = [
      { loc: siteUrl, lastmod: null },
      { loc: `${siteUrl}/catalogue`, lastmod: null },
      ...result.rows.map(row => ({
        loc: `${siteUrl}/products/${encodeURIComponent(row.slug)}`,
        lastmod: row.last_modified ? new Date(row.last_modified).toISOString() : null,
      })),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(item => `<url><loc>${escapeHtml(item.loc)}</loc>${item.lastmod ? `<lastmod>${escapeHtml(item.lastmod)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>`;
    return res.type('application/xml').send(xml);
  } catch (error) {
    console.error('Sitemap could not be generated:', error.message);
    return res.status(503).type('text/plain').send('Sitemap temporarily unavailable.');
  }
});

router.get('/share/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim().slice(0, 220);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) return res.status(404).type('text/plain').send('Not found.');
  try {
    const result = await pool.query(
      `SELECT p.title, p.slug, p.short_description, p.description, p.cover_image_key
       FROM products p
       WHERE p.slug = $1 AND p.moderation_status = 'approved' AND p.publication_status = 'published'
         AND EXISTS (SELECT 1 FROM product_versions pv WHERE pv.product_id = p.id AND pv.status = 'published')
         AND (p.owner_type = 'company' OR EXISTS (SELECT 1 FROM creator_profiles cp WHERE cp.id = p.creator_id AND cp.status = 'approved'))
       LIMIT 1`,
      [slug, locale]
    );
    if (!result.rowCount) return res.status(404).type('text/plain').send('Not found.');
    return res.type('html').send(productShareHtml(result.rows[0]));
  } catch (error) {
    console.error('Product social preview could not be loaded:', error.message);
    return res.status(503).type('text/plain').send('Product preview temporarily unavailable.');
  }
});

router.get('/creators/:creatorId', async (req, res) => {
  const { creatorId } = req.params;
  const locale = typeof req.query.locale === 'string' && req.query.locale.trim() ? req.query.locale.trim() : 'en';
  if (!await isSupportedLocale(pool, locale)) return res.status(400).json({ success: false, message: 'Choose a supported display language.' });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(creatorId)) {
    return res.status(400).json({ success: false, message: 'A valid creator profile is required.' });
  }
  try {
    const profile = await pool.query(
      `SELECT id, public_name, biography, country_code, preferred_language
       FROM creator_profiles WHERE id = $1 AND approved_title IS NOT NULL LIMIT 1`,
      [creatorId, locale]
    );
    if (!profile.rowCount) return res.status(404).json({ success: false, message: 'This creator profile is not available.' });
    const products = await pool.query(
      `SELECT p.id, COALESCE(pt.approved_title, p.title) AS title, p.slug,
              COALESCE(pt.approved_short_description, p.short_description) AS short_description, p.cover_image_key,
              pv.version_label, pv.price_minor, pv.currency_code, pv.is_free
       FROM products p
       LEFT JOIN product_translations pt ON pt.product_id = p.id AND pt.locale_code = $2 AND pt.approved_title IS NOT NULL
       JOIN LATERAL (
         SELECT version_label, price_minor, currency_code, is_free
         FROM product_versions WHERE product_id = p.id AND status = 'published'
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1
       ) pv ON TRUE
       WHERE p.creator_id = $1 AND p.owner_type = 'creator'
         AND p.moderation_status = 'approved' AND p.publication_status = 'published'
       ORDER BY p.published_at DESC NULLS LAST, p.created_at DESC`,
      [creatorId]
    );
    return res.json({
      success: true,
      creator: profile.rows[0],
      products: products.rows.map(product => ({ ...product, cover_image_url: product.cover_image_key ? deliveryUrl(product.cover_image_key) : null })),
    });
  } catch (error) {
    console.error('Public creator profile could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'This creator profile could not be loaded right now.' });
  }
});

router.get('/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim().slice(0, 220);
  const locale = typeof req.query.locale === 'string' && req.query.locale.trim() ? req.query.locale.trim() : 'en';
  if (!await isSupportedLocale(pool, locale)) return res.status(400).json({ success: false, message: 'Choose a supported display language.' });
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) {
    return res.status(400).json({ success: false, message: 'A valid product address is required.' });
  }
  try {
    const productResult = await pool.query(
      `SELECT p.id, COALESCE(pt.approved_title, p.title) AS title, p.slug,
              COALESCE(pt.approved_short_description, p.short_description) AS short_description,
              COALESCE(pt.approved_description, p.description) AS description,
              p.owner_type, p.language_code, p.cover_image_key,
              cp.id AS creator_profile_id, cp.public_name AS creator_public_name,
              cp.biography AS creator_biography,
              COALESCE(
                json_agg(DISTINCT jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug))
                  FILTER (WHERE c.id IS NOT NULL), '[]'
              ) AS categories
       FROM products p
       LEFT JOIN creator_profiles cp ON cp.id = p.creator_id AND cp.status = 'approved'
       LEFT JOIN product_translations pt ON pt.product_id = p.id AND pt.locale_code = $2 AND pt.approved_title IS NOT NULL
       LEFT JOIN product_categories pc ON pc.product_id = p.id
       LEFT JOIN categories c ON c.id = pc.category_id AND c.is_active = TRUE
       WHERE p.slug = $1
         AND p.moderation_status = 'approved'
         AND p.publication_status = 'published'
         AND (p.owner_type = 'company' OR cp.status = 'approved')
       GROUP BY p.id, cp.id
       LIMIT 1`,
      [slug, locale]
    );
    if (!productResult.rowCount) return res.status(404).json({ success: false, message: 'This learning product is not available.' });

    const product = productResult.rows[0];
    const versionsResult = await pool.query(
      `SELECT id, major_version, minor_version, patch_version, version_label,
              price_minor, currency_code, is_free, published_at
       FROM product_versions
       WHERE product_id = $1 AND status = 'published'
       ORDER BY major_version DESC, minor_version DESC, patch_version DESC, published_at DESC NULLS LAST`,
      [product.id]
    );
    if (!versionsResult.rowCount) return res.status(404).json({ success: false, message: 'This learning product has no published version available.' });

    const versionIds = versionsResult.rows.map(version => version.id);
    const lessonsResult = await pool.query(
      `SELECT product_version_id, id, title, introduction, lesson_type,
              display_order, estimated_minutes, is_preview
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
      lessons: lessonsByVersion.get(version.id) || [],
    }));
    const currentVersion = versions[0];
    Object.assign(product, {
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
module.exports.escapeHtml = escapeHtml;
module.exports.productShareHtml = productShareHtml;
