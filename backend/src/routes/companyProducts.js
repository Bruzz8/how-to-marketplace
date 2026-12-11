const express = require('express');
const crypto = require('crypto');
const { pool } = require('../config/database');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { uploadProductCover, deliveryUrl } = require('../lib/cloudinary');

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function slugify(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 180) || 'company-product';
}

router.use(authenticate, requireRole('super_admin', 'platform_admin'), requirePermission('company_products.manage'));

router.get('/categories', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, slug FROM categories WHERE is_active = TRUE ORDER BY display_order, name'
    );
    return res.json({ success: true, categories: result.rows });
  } catch (error) {
    console.error('Company product categories could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Product categories are temporarily unavailable.' });
  }
});

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.id, COALESCE(pv.product_snapshot->>'title',p.title) AS title, p.slug,
              CASE WHEN pv.product_snapshot ? 'shortDescription' THEN pv.product_snapshot->>'shortDescription' ELSE p.short_description END AS short_description,
              CASE WHEN pv.product_snapshot ? 'description' THEN pv.product_snapshot->>'description' ELSE p.description END AS description,
              p.publication_status, CASE WHEN pv.product_snapshot ? 'coverImageKey' THEN pv.product_snapshot->>'coverImageKey' ELSE p.cover_image_key END AS cover_image_key, p.created_at,
              pv.id AS version_id, pv.version_label, pv.price_minor,
              pv.currency_code, pv.is_free, pv.status AS version_status,
              (SELECT COUNT(*)::int FROM lessons l WHERE l.product_version_id = pv.id) AS lesson_count
       FROM products p
       LEFT JOIN LATERAL (
         SELECT id, version_label, price_minor, currency_code, is_free, status, product_snapshot
         FROM product_versions
         WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE p.owner_type = 'company' AND p.creator_id IS NULL
         AND p.publication_status <> 'archived'
       ORDER BY p.updated_at DESC, p.created_at DESC
       LIMIT 200`
    );
    return res.json({ success: true, products: result.rows.map(product => ({ ...product, cover_image_url: product.cover_image_key ? deliveryUrl(product.cover_image_key) : null })) });
  } catch (error) {
    console.error('Company catalogue could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Company products are temporarily unavailable.' });
  }
});

router.post('/', async (req, res) => {
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const shortDescription = typeof req.body.shortDescription === 'string' ? req.body.shortDescription.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const currencyCode = typeof req.body.currencyCode === 'string' ? req.body.currencyCode.trim().toUpperCase() : 'USD';
  const isFree = req.body.isFree === true;
  const priceMinor = isFree ? 0 : Number(req.body.priceMinor);
  const categoryId = typeof req.body.categoryId === 'string' && req.body.categoryId ? req.body.categoryId : null;
  const languageCode = typeof req.body.languageCode === 'string' ? req.body.languageCode.trim().toLowerCase() : 'en';

  if (title.length < 4 || title.length > 220 || shortDescription.length > 500 || description.length > 20000 || languageCode.length < 2 || languageCode.length > 12) {
    return res.status(400).json({ success: false, message: 'Check the product title and description lengths.' });
  }
  if (!/^[A-Z]{3}$/.test(currencyCode) || !Number.isSafeInteger(priceMinor) || priceMinor < 0 || (!isFree && priceMinor < 1)) {
    return res.status(400).json({ success: false, message: 'Enter a valid three-letter currency and a positive price in minor units, or mark the product as free.' });
  }
  if (categoryId && !UUID_PATTERN.test(categoryId)) {
    return res.status(400).json({ success: false, message: 'Choose a valid category.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    if (categoryId) {
      const category = await client.query('SELECT id FROM categories WHERE id = $1 AND is_active = TRUE', [categoryId]);
      if (!category.rowCount) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Choose an active category.' });
      }
    }

    const slug = `${slugify(title)}-${crypto.randomBytes(4).toString('hex')}`;
    const productResult = await client.query(
      `INSERT INTO products
       (owner_type, creator_id, created_by, title, slug, short_description, description,
        moderation_status, publication_status, language_code)
       VALUES ('company', NULL, $1, $2, $3, $4, $5, 'approved', 'draft', $6)
       RETURNING id, title, slug, short_description, description, moderation_status, publication_status, created_at`,
      [req.user.id, title, slug, shortDescription || null, description || null, languageCode]
    );
    const product = productResult.rows[0];

    if (categoryId) {
      await client.query('INSERT INTO product_categories (product_id, category_id) VALUES ($1, $2)', [product.id, categoryId]);
    }

    const versionResult = await client.query(
      `INSERT INTO product_versions
       (product_id, major_version, minor_version, patch_version, version_label,
        price_minor, currency_code, is_free, status, created_by, product_snapshot)
       VALUES ($1, 1, 0, 0, '1.0.0', $2, $3, $4, 'draft', $5, $6::jsonb)
       RETURNING id, version_label, price_minor, currency_code, is_free, status`,
      [product.id, priceMinor, currencyCode, isFree, req.user.id,
       JSON.stringify({ title, shortDescription:shortDescription || null, description:description || null,
         languageCode, coverImageKey:null, categories: categoryId ? (await client.query('SELECT id,name,slug FROM categories WHERE id=$1',[categoryId])).rows : [] })]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_created', 'product', $2,
               'Company-owned product draft created', $3::jsonb)`,
      [req.user.id, product.id, JSON.stringify({ title, ownerType: 'company', version: '1.0.0', currencyCode, priceMinor, isFree })]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, product, version: versionResult.rows[0] });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Company product rollback failed:', rollbackError.message);
      }
    }
    console.error('Company product creation failed:', error.message);
    return res.status(503).json({ success: false, message: 'The company product draft could not be created.' });
  } finally {
    if (client) client.release();
  }
});

router.patch('/:productId/pricing', async (req, res) => {
  const { productId } = req.params;
  const isFree = req.body.isFree === true;
  const priceMinor = isFree ? 0 : Number(req.body.priceMinor);
  const currencyCode = typeof req.body.currencyCode === 'string' ? req.body.currencyCode.trim().toUpperCase() : '';
  if (!UUID_PATTERN.test(productId)
      || !Number.isSafeInteger(priceMinor) || (isFree ? priceMinor !== 0 : priceMinor < 1)
      || !/^[A-Z]{3}$/.test(currencyCode)) {
    return res.status(400).json({ success: false, message: 'Enter a valid currency and either mark the product free or provide a positive price.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const product = await client.query(
      `SELECT pv.id AS version_id
       FROM products p
       JOIN LATERAL (
         SELECT id, status FROM product_versions
         WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1
       ) pv ON TRUE
       WHERE p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
         AND p.publication_status <> 'archived' AND pv.status = 'draft'
       FOR UPDATE OF p`,
      [productId]
    );
    if (!product.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'An editable company product draft was not found.' });
    }
    const updated = await client.query(
      `UPDATE product_versions SET price_minor = $1, currency_code = $2, is_free = $3, updated_at = NOW()
       WHERE id = $4 AND status = 'draft'
       RETURNING price_minor, currency_code, is_free`,
      [priceMinor, currencyCode, isFree, product.rows[0].version_id]
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This product version is no longer editable.' });
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_pricing_updated', 'product', $2,
               'Company product draft price updated', $3::jsonb)`,
      [req.user.id, productId, JSON.stringify(updated.rows[0])]
    );
    await client.query('COMMIT');
    return res.json({ success: true, pricing: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Company product pricing update failed:', error.message);
    return res.status(503).json({ success: false, message: 'Product pricing could not be saved.' });
  } finally {
    client.release();
  }
});

router.post('/:productId/cover-image', async (req, res) => {
  const { productId } = req.params;
  const buffer = req.body;
  const contentType = String(req.get('content-type') || '').toLowerCase().split(';')[0].trim();
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!UUID_PATTERN.test(productId)) {
    return res.status(400).json({ success: false, message: 'A valid product is required.' });
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    return res.status(413).json({ success: false, message: 'Choose an image smaller than 5 MB.' });
  }
  const validSignature = Buffer.isBuffer(buffer) && (contentType === 'image/jpeg'
    ? buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
    : contentType === 'image/png'
      ? buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : contentType === 'image/webp'
        ? buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
        : false);
  if (!allowedTypes.has(contentType) || !validSignature) {
    return res.status(415).json({ success: false, message: 'Use a genuine JPEG, PNG or WebP image.' });
  }

  try {
    const product = await pool.query(
      `SELECT id FROM products
       WHERE id = $1 AND owner_type = 'company' AND creator_id IS NULL
         AND publication_status <> 'archived'
       LIMIT 1`,
      [productId]
    );
    if (!product.rowCount) {
      return res.status(404).json({ success: false, message: 'An editable company product draft was not found.' });
    }
    const draft = await pool.query(`SELECT id FROM product_versions WHERE product_id=$1 AND status='draft' ORDER BY major_version DESC,minor_version DESC,patch_version DESC LIMIT 1`,[productId]);
    if (!draft.rowCount) return res.status(409).json({success:false,message:'No editable product version exists.'});
    const uploaded = await uploadProductCover(buffer, contentType, productId);
    await pool.query(
      `UPDATE product_versions SET product_snapshot=jsonb_set(COALESCE(product_snapshot,'{}'::jsonb),'{coverImageKey}',to_jsonb($2::text),TRUE),updated_at=NOW()
       WHERE id=$1 AND status='draft'`,
      [draft.rows[0].id, uploaded.publicId]
    );
    await pool.query('UPDATE products SET updated_at=NOW() WHERE id=$1',[productId]);
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_cover_uploaded', 'product', $2,
               'Company product cover image uploaded and optimized', $3::jsonb)`,
      [req.user.id, productId, JSON.stringify({ width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes, format: uploaded.format })]
    );
    return res.status(200).json({
      success: true,
      coverImage: { url: uploaded.url, width: uploaded.width, height: uploaded.height, format: uploaded.format },
    });
  } catch (error) {
    if (error.code === 'STORAGE_NOT_CONFIGURED') {
      return res.status(503).json({ success: false, message: error.message });
    }
    if (error.code === 'IMAGE_DIMENSIONS_TOO_SMALL') {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('Company product cover upload failed:', error.message);
    return res.status(502).json({ success: false, message: 'The cover image could not be uploaded. Please try again.' });
  }
});

router.post('/:productId/lessons', async (req, res) => {
  const { productId } = req.params;
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const introduction = typeof req.body.introduction === 'string' ? req.body.introduction.trim() : '';
  const content = typeof req.body.content === 'string' ? req.body.content : '';
  if (!UUID_PATTERN.test(productId) || title.length < 2 || title.length > 220 || introduction.length > 5000 || content.length > 50000 || (!introduction && !content.trim())) {
    return res.status(400).json({ success: false, message: 'Provide a valid product, lesson title, and lesson introduction or content.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const product = await client.query(
      `SELECT p.id, pv.id AS version_id
       FROM products p
       JOIN LATERAL (
         SELECT id, status FROM product_versions
         WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
         AND p.publication_status = 'draft' AND pv.status = 'draft'
       FOR UPDATE OF p`,
      [productId]
    );
    if (!product.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'An editable company product draft was not found.' });
    }
    const order = await client.query('SELECT COALESCE(MAX(display_order), 0)::int + 1 AS next_order FROM lessons WHERE product_version_id = $1', [product.rows[0].version_id]);
    const lesson = await client.query(
      `INSERT INTO lessons (product_version_id, title, introduction, lesson_type, content, display_order)
       VALUES ($1, $2, $3, 'text', $4, $5)
       RETURNING id, title, introduction, content, display_order`,
      [product.rows[0].version_id, title, introduction || null, content || null, order.rows[0].next_order]
    );
    await client.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description)
       VALUES ($1, 'user', 'company.product_lesson_created', 'product', $2, 'Lesson added to company product draft')`,
      [req.user.id, productId]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, lesson: lesson.rows[0] });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Company lesson rollback failed:', rollbackError.message);
      }
    }
    console.error('Company product lesson creation failed:', error.message);
    return res.status(503).json({ success: false, message: 'The lesson could not be saved.' });
  } finally {
    if (client) client.release();
  }
});


router.post('/:productId/publish', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) {
    return res.status(400).json({ success: false, message: 'A valid company product is required.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT p.id, COALESCE(pv.product_snapshot->>'title',p.title) AS title,
              CASE WHEN pv.product_snapshot ? 'shortDescription' THEN pv.product_snapshot->>'shortDescription' ELSE p.short_description END AS short_description,
              CASE WHEN pv.product_snapshot ? 'description' THEN pv.product_snapshot->>'description' ELSE p.description END AS description,
              CASE WHEN pv.product_snapshot ? 'coverImageKey' THEN pv.product_snapshot->>'coverImageKey' ELSE p.cover_image_key END AS cover_image_key,
              p.moderation_status, p.publication_status,
              pv.id AS version_id, pv.status AS version_status, pv.is_free,
              pv.price_minor, pv.currency_code,
              (SELECT COUNT(*)::int FROM lessons l WHERE l.product_version_id = pv.id) AS lesson_count,
              (SELECT COUNT(*)::int FROM lessons l
               WHERE l.product_version_id = pv.id
                 AND (NULLIF(BTRIM(COALESCE(l.content, '')), '') IS NOT NULL
                   OR NULLIF(BTRIM(COALESCE(l.introduction, '')), '') IS NOT NULL)) AS usable_lesson_count
       FROM products p
       JOIN LATERAL (
         SELECT id, status, is_free, price_minor, currency_code, product_snapshot
         FROM product_versions
         WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
       FOR UPDATE OF p`,
      [productId]
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Company product not found.' });
    }

    const product = result.rows[0];
    if (product.publication_status === 'published' && product.version_status === 'published') {
      await client.query('COMMIT');
      return res.status(200).json({ success: true, alreadyPublished: true, productId });
    }
    if (product.moderation_status !== 'approved') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This product must pass moderation before publication.' });
    }
    if (product.version_status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Only a draft product version can be published.' });
    }
    if (product.title.trim().length < 4 || !product.short_description?.trim() || !product.description?.trim()) {
      await client.query('ROLLBACK');
      return res.status(422).json({ success: false, message: 'Add a short description and full product description before publishing.' });
    }
    if (!product.cover_image_key) {
      await client.query('ROLLBACK');
      return res.status(422).json({ success: false, message: 'Upload a product cover image before publishing.' });
    }
    if (Number(product.lesson_count) < 1 || Number(product.usable_lesson_count) < 1) {
      await client.query('ROLLBACK');
      return res.status(422).json({ success: false, message: 'Add at least one lesson with an introduction or lesson content before publishing.' });
    }
    if (!product.is_free && (!Number.isSafeInteger(Number(product.price_minor)) || Number(product.price_minor) < 1)) {
      await client.query('ROLLBACK');
      return res.status(422).json({ success: false, message: 'Set a valid positive price before publishing.' });
    }
    if (!/^[A-Z]{3}$/.test(product.currency_code)) {
      await client.query('ROLLBACK');
      return res.status(422).json({ success: false, message: 'Set a valid ISO currency code before publishing.' });
    }

    await client.query(
      `UPDATE product_versions
       SET status = 'published', published_at = COALESCE(published_at, NOW())
       WHERE id = $1 AND product_id = $2 AND status = 'draft'`,
      [product.version_id, productId]
    );
    await client.query(
      `UPDATE products
       SET publication_status = 'published',
           published_at = COALESCE(published_at, NOW()),
           updated_at = NOW()
       WHERE id = $1 AND owner_type = 'company' AND creator_id IS NULL`,
      [productId]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_published', 'product', $2,
               'Company-owned product published to the public catalogue', $3::jsonb)`,
      [req.user.id, productId, JSON.stringify({
        versionId: product.version_id,
        currencyCode: product.currency_code,
        priceMinor: String(product.price_minor),
        isFree: product.is_free,
      })]
    );
    await client.query('COMMIT');
    return res.status(200).json({ success: true, published: true, productId, versionId: product.version_id });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Company product publication rollback failed:', rollbackError.message);
      }
    }
    console.error('Company product publication failed:', error.message);
    return res.status(503).json({ success: false, message: 'The company product could not be published. Please try again.' });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
