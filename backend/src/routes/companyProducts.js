const express = require('express');
const crypto = require('crypto');
const { pool } = require('../config/database');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { uploadProductCover, deliveryUrl, uploadLessonMedia, deleteLessonMedia } = require('../lib/cloudinary');
const { isSupportedLocale } = require('../lib/supportedLocales');

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function publicationRequirements(product, categoryCount, lessonCount) {
  const missing = [];
  if (product?.moderation_status !== 'approved') missing.push('approved company product status');
  if (typeof product?.title !== 'string' || product.title.trim().length < 4 ||
      typeof product?.short_description !== 'string' || !product.short_description.trim() ||
      typeof product?.description !== 'string' || product.description.trim().length < 40) {
    missing.push('complete product title and descriptions');
  }
  if (!product?.cover_image_key) missing.push('product cover image');
  if (Number(categoryCount) < 1) missing.push('at least one active category');
  if (Number(lessonCount) < 1) missing.push('at least one lesson in this version');
  return missing;
}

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
      `SELECT p.id, p.title, p.slug, p.short_description, p.description, p.language_code,
              p.publication_status, p.cover_image_key, p.created_at,
              pv.id AS version_id, pv.version_label, pv.price_minor,
              pv.currency_code, pv.is_free, pv.status AS version_status,
              (SELECT COUNT(*)::int FROM lessons l WHERE l.product_version_id = pv.id) AS lesson_count
       FROM products p
       LEFT JOIN LATERAL (
         SELECT id, version_label, price_minor, currency_code, is_free, status
         FROM product_versions
         WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE p.owner_type = 'company' AND p.creator_id IS NULL
       ORDER BY p.updated_at DESC, p.created_at DESC
       LIMIT 200`
    );
    return res.json({ success: true, products: result.rows.map(product => ({ ...product, cover_image_url: product.cover_image_key ? deliveryUrl(product.cover_image_key) : null })) });
  } catch (error) {
    console.error('Company catalogue could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Company products are temporarily unavailable.' });
  }
});




router.post('/:productId/versions/:versionId/publish', async (req, res) => {
  const { productId, versionId } = req.params;
  if (![productId, versionId].every(id => UUID_PATTERN.test(id))) return res.status(400).json({ success: false, message: 'Valid product and version identifiers are required.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const product = await client.query(
      `SELECT p.id, p.title, p.short_description, p.description, p.cover_image_key,
              p.moderation_status, p.publication_status
       FROM products p WHERE p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
       FOR UPDATE`,
      [productId]
    );
    if (!product.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Company product not found.' });
    }
    const version = await client.query(
      `SELECT id, status, major_version, minor_version, patch_version
       FROM product_versions WHERE id = $2 AND product_id = $1 FOR UPDATE`,
      [productId, versionId]
    );
    if (!version.rowCount || version.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Only a draft version can be published.' });
    }
    const newest = await client.query(
      `SELECT id FROM product_versions WHERE product_id = $1
       ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1`,
      [productId]
    );
    if (newest.rows[0]?.id !== versionId) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Publish the newest semantic version first.' });
    }
    const lessonCount = await client.query('SELECT COUNT(*)::int AS count FROM lessons WHERE product_version_id = $1', [versionId]);
    const categoryCount = await client.query('SELECT COUNT(*)::int AS count FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = $1 AND c.is_active = TRUE', [productId]);
    const p = product.rows[0];
    const missing = publicationRequirements(p, categoryCount.rows[0].count, lessonCount.rows[0].count);
    if (missing.length) {
      await client.query('ROLLBACK');
      return res.status(422).json({ success: false, message: 'Complete the publishing requirements before publishing.', missing });
    }
    await client.query(
      `UPDATE product_versions SET status = 'published', published_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'draft'`,
      [versionId]
    );
    await client.query(
      `UPDATE products SET publication_status = 'published', published_at = COALESCE(published_at, NOW()), updated_at = NOW()
       WHERE id = $1`,
      [productId]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_version_published', 'product_version', $2,
               'Company product version published after validation', $3::jsonb)`,
      [req.user.id, versionId, JSON.stringify({ productId, lessonCount: lessonCount.rows[0].count })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, publicationStatus: 'published', versionId });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Company product publishing failed:', error.message);
    return res.status(503).json({ success: false, message: 'The product version could not be published.' });
  } finally { if (client) client.release(); }
});

router.post('/:productId/unpublish', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid company product is required.' });
  try {
    const result = await pool.query(
      `UPDATE products SET publication_status = 'unpublished', updated_at = NOW()
       WHERE id = $1 AND owner_type = 'company' AND creator_id IS NULL AND publication_status = 'published'
       RETURNING id`,
      [productId]
    );
    if (!result.rowCount) return res.status(409).json({ success: false, message: 'Only a published company product can be unpublished.' });
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description)
       VALUES ($1, 'user', 'company.product_unpublished', 'product', $2, 'Company product removed from public catalogue')`,
      [req.user.id, productId]
    );
    return res.json({ success: true, publicationStatus: 'unpublished' });
  } catch (error) {
    console.error('Company product unpublish failed:', error.message);
    return res.status(503).json({ success: false, message: 'The product could not be unpublished.' });
  }
});

router.post('/:productId/archive', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid company product is required.' });
  try {
    const result = await pool.query(
      `UPDATE products SET publication_status = 'archived', updated_at = NOW()
       WHERE id = $1 AND owner_type = 'company' AND creator_id IS NULL
         AND publication_status IN ('draft', 'unpublished')
       RETURNING id`,
      [productId]
    );
    if (!result.rowCount) return res.status(409).json({ success: false, message: 'Unpublish a live product before archiving it.' });
    await pool.query(
      `UPDATE product_versions SET status = 'archived', updated_at = NOW()
       WHERE product_id = $1 AND status = 'draft'`,
      [productId]
    );
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description)
       VALUES ($1, 'user', 'company.product_archived', 'product', $2, 'Company product draft or unpublished product archived')`,
      [req.user.id, productId]
    );
    return res.json({ success: true, publicationStatus: 'archived' });
  } catch (error) {
    console.error('Company product archive failed:', error.message);
    return res.status(503).json({ success: false, message: 'The product could not be archived.' });
  }
});

router.get('/:productId/versions', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid company product is required.' });
  try {
    const result = await pool.query(
      `SELECT pv.id, pv.major_version, pv.minor_version, pv.patch_version, pv.version_label,
              pv.release_notes, pv.price_minor, pv.currency_code, pv.is_free, pv.status,
              pv.created_at, pv.updated_at,
              (SELECT COUNT(*)::int FROM lessons l WHERE l.product_version_id = pv.id) AS lesson_count
       FROM product_versions pv JOIN products p ON p.id = pv.product_id
       WHERE p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
       ORDER BY pv.major_version DESC, pv.minor_version DESC, pv.patch_version DESC`,
      [productId]
    );
    const product = await pool.query(
      `SELECT id FROM products WHERE id = $1 AND owner_type = 'company' AND creator_id IS NULL`,
      [productId]
    );
    if (!product.rowCount) return res.status(404).json({ success: false, message: 'Company product not found.' });
    return res.json({ success: true, versions: result.rows });
  } catch (error) {
    console.error('Company product versions could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Product versions are temporarily unavailable.' });
  }
});

router.post('/:productId/versions', async (req, res) => {
  const { productId } = req.params;
  const major = Number(req.body.majorVersion);
  const minor = Number(req.body.minorVersion ?? 0);
  const patch = Number(req.body.patchVersion ?? 0);
  const versionLabel = typeof req.body.versionLabel === 'string' ? req.body.versionLabel.trim() : `${major}.${minor}.${patch}`;
  const releaseNotes = typeof req.body.releaseNotes === 'string' ? req.body.releaseNotes.trim() : '';
  const currencyCode = typeof req.body.currencyCode === 'string' ? req.body.currencyCode.trim().toUpperCase() : 'USD';
  const isFree = req.body.isFree === true;
  const priceMinor = isFree ? 0 : Number(req.body.priceMinor);
  if (!UUID_PATTERN.test(productId) || !Number.isSafeInteger(major) || major < 1 || !Number.isSafeInteger(minor) || minor < 0 ||
      !Number.isSafeInteger(patch) || patch < 0 || versionLabel.length < 1 || versionLabel.length > 80 ||
      releaseNotes.length > 10000 || !/^[A-Z]{3}$/.test(currencyCode) || !Number.isSafeInteger(priceMinor) ||
      priceMinor < 0 || (!isFree && priceMinor < 1)) {
    return res.status(400).json({ success: false, message: 'Enter a valid semantic version, release notes and price.' });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const product = await client.query(
      `SELECT id FROM products WHERE id = $1 AND owner_type = 'company' AND creator_id IS NULL FOR UPDATE`,
      [productId]
    );
    if (!product.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Company product not found.' });
    }
    const newest = await client.query(
      `SELECT major_version, minor_version, patch_version FROM product_versions
       WHERE product_id = $1 ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1`,
      [productId]
    );
    if (newest.rowCount) {
      const current = newest.rows[0];
      const isNewer = major > current.major_version ||
        (major === current.major_version && minor > current.minor_version) ||
        (major === current.major_version && minor === current.minor_version && patch > current.patch_version);
      if (!isNewer) {
        await client.query('ROLLBACK');
        return res.status(409).json({ success: false, message: 'A new version must be greater than every existing version.' });
      }
    }
    const created = await client.query(
      `INSERT INTO product_versions
       (product_id, major_version, minor_version, patch_version, version_label, release_notes,
        price_minor, currency_code, is_free, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'draft', $10)
       RETURNING id, major_version, minor_version, patch_version, version_label, release_notes,
                 price_minor, currency_code, is_free, status, created_at`,
      [productId, major, minor, patch, versionLabel, releaseNotes || null, priceMinor, currencyCode, isFree, req.user.id]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_version_created', 'product_version', $2,
               'Company product draft version created', $3::jsonb)`,
      [req.user.id, created.rows[0].id, JSON.stringify({ productId, version: versionLabel, currencyCode, priceMinor, isFree })]
    );
    await client.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    await client.query('COMMIT');
    return res.status(201).json({ success: true, version: created.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Company product version creation failed:', error.message);
    return res.status(error.code === '23505' ? 409 : 503).json({ success: false, message: error.code === '23505' ? 'That product version already exists.' : 'The product version could not be created.' });
  } finally { if (client) client.release(); }
});

router.patch('/:productId/versions/:versionId', async (req, res) => {
  const { productId, versionId } = req.params;
  const major = Number(req.body.majorVersion);
  const minor = Number(req.body.minorVersion ?? 0);
  const patch = Number(req.body.patchVersion ?? 0);
  const versionLabel = typeof req.body.versionLabel === 'string' ? req.body.versionLabel.trim() : `${major}.${minor}.${patch}`;
  const releaseNotes = typeof req.body.releaseNotes === 'string' ? req.body.releaseNotes.trim() : '';
  const currencyCode = typeof req.body.currencyCode === 'string' ? req.body.currencyCode.trim().toUpperCase() : 'USD';
  const isFree = req.body.isFree === true;
  const priceMinor = isFree ? 0 : Number(req.body.priceMinor);
  if (![productId, versionId].every(id => UUID_PATTERN.test(id)) || !Number.isSafeInteger(major) || major < 1 ||
      !Number.isSafeInteger(minor) || minor < 0 || !Number.isSafeInteger(patch) || patch < 0 ||
      versionLabel.length < 1 || versionLabel.length > 80 || releaseNotes.length > 10000 ||
      !/^[A-Z]{3}$/.test(currencyCode) || !Number.isSafeInteger(priceMinor) || priceMinor < 0 || (!isFree && priceMinor < 1)) {
    return res.status(400).json({ success: false, message: 'Enter valid draft version details and price.' });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT pv.id FROM product_versions pv JOIN products p ON p.id = pv.product_id
       WHERE pv.id = $2 AND p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
         AND pv.status = 'draft' FOR UPDATE OF pv`,
      [productId, versionId]
    );
    if (!existing.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Only a draft version of this company product can be edited.' });
    }
    const duplicate = await client.query(
      `SELECT id FROM product_versions WHERE product_id = $1 AND id <> $2
       AND major_version = $3 AND minor_version = $4 AND patch_version = $5`,
      [productId, versionId, major, minor, patch]
    );
    if (duplicate.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'That semantic version already exists.' });
    }
    const newestOther = await client.query(
      `SELECT major_version, minor_version, patch_version FROM product_versions
       WHERE product_id = $1 AND id <> $2
       ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1`,
      [productId, versionId]
    );
    if (newestOther.rowCount) {
      const current = newestOther.rows[0];
      const isNewer = major > current.major_version ||
        (major === current.major_version && minor > current.minor_version) ||
        (major === current.major_version && minor === current.minor_version && patch > current.patch_version);
      if (!isNewer) {
        await client.query('ROLLBACK');
        return res.status(409).json({ success: false, message: 'The edited version must remain greater than every other existing version.' });
      }
    }
    const updated = await client.query(
      `UPDATE product_versions SET major_version = $3, minor_version = $4, patch_version = $5,
         version_label = $6, release_notes = $7, price_minor = $8, currency_code = $9,
         is_free = $10, updated_at = NOW()
       WHERE id = $2 AND product_id = $1 AND status = 'draft'
       RETURNING id, major_version, minor_version, patch_version, version_label, release_notes,
                 price_minor, currency_code, is_free, status, updated_at`,
      [productId, versionId, major, minor, patch, versionLabel, releaseNotes || null, priceMinor, currencyCode, isFree]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_version_updated', 'product_version', $2,
               'Company product draft version updated', $3::jsonb)`,
      [req.user.id, versionId, JSON.stringify({ productId, version: versionLabel, currencyCode, priceMinor, isFree })]
    );
    await client.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    await client.query('COMMIT');
    return res.json({ success: true, version: updated.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Company product version update failed:', error.message);
    return res.status(error.code === '23505' ? 409 : 503).json({ success: false, message: 'The product version could not be updated.' });
  } finally { if (client) client.release(); }
});

router.post('/:productId/versions/:versionId/archive', async (req, res) => {
  const { productId, versionId } = req.params;
  if (![productId, versionId].every(id => UUID_PATTERN.test(id))) return res.status(400).json({ success: false, message: 'Valid product and version identifiers are required.' });
  try {
    const archived = await pool.query(
      `UPDATE product_versions pv SET status = 'archived', updated_at = NOW()
       FROM products p WHERE pv.product_id = p.id AND p.id = $1 AND pv.id = $2
         AND p.owner_type = 'company' AND p.creator_id IS NULL AND pv.status = 'draft'
       RETURNING pv.id`,
      [productId, versionId]
    );
    if (!archived.rowCount) return res.status(409).json({ success: false, message: 'Only a draft version can be archived; published customer entitlements are preserved.' });
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_version_archived', 'product_version', $2, 'Company product draft version archived', $3::jsonb)`,
      [req.user.id, versionId, JSON.stringify({ productId })]
    );
    return res.json({ success: true });
  } catch (error) {
    console.error('Company product version archive failed:', error.message);
    return res.status(503).json({ success: false, message: 'The product version could not be archived.' });
  }
});

router.get('/:productId', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid company product is required.' });
  try {
    const result = await pool.query(
      `SELECT p.id, p.title, p.slug, p.short_description, p.description,
              p.language_code, p.publication_status, p.cover_image_key,
              pc.category_id, c.name AS category_name,
              pv.id AS version_id, pv.major_version, pv.minor_version, pv.patch_version,
              pv.version_label, pv.price_minor, pv.currency_code, pv.is_free, pv.status AS version_status
       FROM products p
       LEFT JOIN product_categories pc ON pc.product_id = p.id
       LEFT JOIN categories c ON c.id = pc.category_id
       LEFT JOIN LATERAL (
         SELECT id, major_version, minor_version, patch_version, version_label,
                price_minor, currency_code, is_free, status
         FROM product_versions
         WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
       LIMIT 1`,
      [productId]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Company product not found.' });
    const product = result.rows[0];
    const lessons = product.version_id
      ? await pool.query(
        `SELECT id, title, introduction, content, display_order, estimated_minutes
         FROM lessons WHERE product_version_id = $1 ORDER BY display_order, created_at`,
        [product.version_id]
      )
      : { rows: [] };
    return res.json({
      success: true,
      product: { ...product, cover_image_url: product.cover_image_key ? deliveryUrl(product.cover_image_key) : null },
      lessons: lessons.rows,
      canEdit: product.publication_status === 'draft',
      canEditLessons: product.version_status === 'draft',
    });
  } catch (error) {
    console.error('Company product details could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Company product details are temporarily unavailable.' });
  }
});

router.patch('/:productId', async (req, res) => {
  const { productId } = req.params;
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const shortDescription = typeof req.body.shortDescription === 'string' ? req.body.shortDescription.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const languageCode = typeof req.body.languageCode === 'string' ? req.body.languageCode.trim().toLowerCase() : '';
  const categoryId = req.body.categoryId === null || req.body.categoryId === '' ? null : req.body.categoryId;

  if (!UUID_PATTERN.test(productId) || title.length < 4 || title.length > 220 ||
      shortDescription.length > 500 || description.length > 20000 ||
      !/^[a-z]{2,12}(?:-[a-z0-9]{2,8})?$/i.test(languageCode) ||
      (categoryId !== null && (typeof categoryId !== 'string' || !UUID_PATTERN.test(categoryId)))) {
    return res.status(400).json({ success: false, message: 'Check the product title, descriptions, language and category.' });
  }
  if (!await isSupportedLocale(pool, languageCode)) {
    return res.status(400).json({ success: false, message: 'Choose a supported content language.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const editable = await client.query(
      `SELECT p.id
       FROM products p
       JOIN LATERAL (
         SELECT status FROM product_versions
         WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
         AND p.publication_status = 'draft' AND pv.status = 'draft'
       FOR UPDATE OF p`,
      [productId]
    );
    if (!editable.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Only an editable company product draft can be changed.' });
    }
    if (categoryId) {
      const category = await client.query('SELECT id FROM categories WHERE id = $1 AND is_active = TRUE', [categoryId]);
      if (!category.rowCount) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Choose an active category.' });
      }
    }
    const updated = await client.query(
      `UPDATE products
       SET title = $2, short_description = $3, description = $4,
           language_code = $5, updated_at = NOW()
       WHERE id = $1
       RETURNING id, title, slug, short_description, description, language_code, publication_status, updated_at`,
      [productId, title, shortDescription || null, description || null, languageCode]
    );
    await client.query('DELETE FROM product_categories WHERE product_id = $1', [productId]);
    if (categoryId) {
      await client.query('INSERT INTO product_categories (product_id, category_id) VALUES ($1, $2)', [productId, categoryId]);
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_updated', 'product', $2,
               'Company product draft information updated', $3::jsonb)`,
      [req.user.id, productId, JSON.stringify({ title, shortDescription, languageCode, categoryId })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, product: updated.rows[0], categoryId });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Company product update rollback failed:', rollbackError.message);
      }
    }
    console.error('Company product update failed:', error.message);
    return res.status(503).json({ success: false, message: 'Company product changes could not be saved.' });
  } finally {
    if (client) client.release();
  }
});

router.patch('/:productId/lessons/:lessonId', async (req, res) => {
  const { productId, lessonId } = req.params;
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const introduction = typeof req.body.introduction === 'string' ? req.body.introduction.trim() : '';
  const content = typeof req.body.content === 'string' ? req.body.content : '';
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(lessonId) ||
      title.length < 2 || title.length > 220 || introduction.length > 5000 ||
      content.length > 50000 || (!introduction && !content.trim())) {
    return res.status(400).json({ success: false, message: 'Provide a valid lesson title, introduction or lesson content.' });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE lessons l
       SET title = $3, introduction = $4, content = $5, updated_at = NOW()
       FROM product_versions pv, products p
       WHERE l.id = $2 AND l.product_version_id = pv.id AND pv.product_id = p.id
         AND p.id = $1 AND p.owner_type = 'company' AND p.creator_id IS NULL
         AND pv.status = 'draft'
       RETURNING l.id, l.title, l.introduction, l.content, l.display_order, l.estimated_minutes`,
      [productId, lessonId, title, introduction || null, content || null]
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'An editable lesson in this company product draft was not found.' });
    }
    await client.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.product_lesson_updated', 'lesson', $2,
               'Lesson updated in company product draft', $3::jsonb)`,
      [req.user.id, lessonId, JSON.stringify({ productId, title })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, lesson: updated.rows[0] });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Company lesson update rollback failed:', rollbackError.message);
      }
    }
    console.error('Company product lesson update failed:', error.message);
    return res.status(503).json({ success: false, message: 'The lesson could not be updated.' });
  } finally {
    if (client) client.release();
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
  if (!await isSupportedLocale(pool, languageCode)) {
    return res.status(400).json({ success: false, message: 'Choose a supported content language.' });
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
        price_minor, currency_code, is_free, status, created_by)
       VALUES ($1, 1, 0, 0, '1.0.0', $2, $3, $4, 'draft', $5)
       RETURNING id, version_label, price_minor, currency_code, is_free, status`,
      [product.id, priceMinor, currencyCode, isFree, req.user.id]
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
         AND publication_status = 'draft'
       LIMIT 1`,
      [productId]
    );
    if (!product.rowCount) {
      return res.status(404).json({ success: false, message: 'An editable company product draft was not found.' });
    }
    const uploaded = await uploadProductCover(buffer, contentType, productId);
    await pool.query(
      `UPDATE products SET cover_image_key = $2, updated_at = NOW()
       WHERE id = $1 AND owner_type = 'company' AND publication_status = 'draft'`,
      [productId, uploaded.publicId]
    );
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


const MEDIA_TYPES = new Map([
  ['image/jpeg', { type: 'image', max: 10 * 1024 * 1024 }],
  ['image/png', { type: 'image', max: 10 * 1024 * 1024 }],
  ['image/webp', { type: 'image', max: 10 * 1024 * 1024 }],
  ['video/mp4', { type: 'video', max: 100 * 1024 * 1024 }],
  ['video/webm', { type: 'video', max: 100 * 1024 * 1024 }],
  ['application/pdf', { type: 'document', max: 20 * 1024 * 1024 }],
]);

function validMediaSignature(buffer, contentType) {
  if (!Buffer.isBuffer(buffer)) return false;
  if (contentType === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === 'image/png') return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (contentType === 'image/webp') return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (contentType === 'video/mp4') return buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp';
  if (contentType === 'video/webm') return buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (contentType === 'application/pdf') return buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-';
  return false;
}

router.get('/:productId/lessons/:lessonId/media', async (req, res) => {
  const { productId, lessonId } = req.params;
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(lessonId)) return res.status(400).json({ success: false, message: 'A valid product and lesson are required.' });
  try {
    const result = await pool.query(
      `SELECT lm.id, lm.media_type, lm.original_filename, lm.content_type, lm.size_bytes, lm.display_order, lm.caption, lm.created_at
       FROM lesson_media lm JOIN lessons l ON l.id = lm.lesson_id
       JOIN product_versions pv ON pv.id = l.product_version_id
       JOIN products p ON p.id = pv.product_id
       WHERE p.id = $1 AND l.id = $2 AND p.owner_type = 'company' AND p.creator_id IS NULL
       ORDER BY lm.display_order, lm.created_at`,
      [productId, lessonId]
    );
    return res.json({ success: true, media: result.rows });
  } catch (error) {
    console.error('Company lesson media could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Learning files are temporarily unavailable.' });
  }
});

router.post('/:productId/lessons/:lessonId/media', async (req, res) => {
  const { productId, lessonId } = req.params;
  const contentType = String(req.get('content-type') || '').toLowerCase().split(';')[0].trim();
  const policy = MEDIA_TYPES.get(contentType);
  const buffer = req.body;
  let filename = String(req.get('x-file-name') || 'learning-material');
  try { filename = decodeURIComponent(filename); } catch { filename = 'learning-material'; }
  filename = filename.replace(/[\\r\\n\\0]/g, '').split(/[\\\\/]/).pop().slice(0, 255) || 'learning-material';
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(lessonId)) return res.status(400).json({ success: false, message: 'A valid product and lesson are required.' });
  if (!policy || !Buffer.isBuffer(buffer) || buffer.length < 1 || buffer.length > policy.max) {
    return res.status(413).json({ success: false, message: 'Unsupported file or file exceeds its allowed size.' });
  }
  if (!validMediaSignature(buffer, contentType)) return res.status(415).json({ success: false, message: 'The file content does not match its declared format.' });
  const caption = typeof req.query.caption === 'string' ? req.query.caption.trim().slice(0, 500) : null;
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const lesson = await client.query(
      `SELECT l.id FROM lessons l JOIN product_versions pv ON pv.id = l.product_version_id
       JOIN products p ON p.id = pv.product_id
       WHERE p.id = $1 AND l.id = $2 AND p.owner_type = 'company' AND p.creator_id IS NULL
         AND pv.status = 'draft' FOR UPDATE OF p`,
      [productId, lessonId]
    );
    if (!lesson.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'An editable lesson in a company product draft was not found.' });
    }
    const uploaded = await uploadLessonMedia(buffer, contentType, productId, lessonId, policy.type, filename);
    const order = await client.query('SELECT COALESCE(MAX(display_order), 0)::int + 1 AS next_order FROM lesson_media WHERE lesson_id = $1', [lessonId]);
    const saved = await client.query(
      `INSERT INTO lesson_media (lesson_id, media_type, storage_key, original_filename, content_type, size_bytes, display_order, caption)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, media_type, original_filename, content_type, size_bytes, display_order, caption, created_at`,
      [lessonId, policy.type, uploaded.publicId, filename, contentType, buffer.length, order.rows[0].next_order, caption]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.lesson_media_uploaded', 'lesson_media', $2, 'Private learning material uploaded', $3::jsonb)`,
      [req.user.id, saved.rows[0].id, JSON.stringify({ productId, lessonId, mediaType: policy.type, bytes: buffer.length })]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, media: saved.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Company lesson media upload failed:', error.message);
    return res.status(error.code === 'STORAGE_NOT_CONFIGURED' ? 503 : 502).json({ success: false, message: error.code === 'STORAGE_NOT_CONFIGURED' ? error.message : 'The learning file could not be uploaded.' });
  } finally {
    if (client) client.release();
  }
});

router.delete('/:productId/lessons/:lessonId/media/:mediaId', async (req, res) => {
  const { productId, lessonId, mediaId } = req.params;
  if (![productId, lessonId, mediaId].every(id => UUID_PATTERN.test(id))) return res.status(400).json({ success: false, message: 'Valid product, lesson and file identifiers are required.' });
  try {
    const result = await pool.query(
      `SELECT lm.id, lm.storage_key, lm.media_type FROM lesson_media lm
       JOIN lessons l ON l.id = lm.lesson_id JOIN product_versions pv ON pv.id = l.product_version_id
       JOIN products p ON p.id = pv.product_id
       WHERE p.id = $1 AND l.id = $2 AND lm.id = $3 AND p.owner_type = 'company'
         AND p.creator_id IS NULL AND p.publication_status = 'draft' AND pv.status = 'draft'`,
      [productId, lessonId, mediaId]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'An attached file in an editable company draft was not found.' });
    await deleteLessonMedia(result.rows[0].storage_key, result.rows[0].media_type);
    await pool.query('DELETE FROM lesson_media WHERE id = $1', [mediaId]);
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'company.lesson_media_deleted', 'lesson_media', $2, 'Private learning material removed', $3::jsonb)`,
      [req.user.id, mediaId, JSON.stringify({ productId, lessonId })]
    );
    return res.json({ success: true });
  } catch (error) {
    console.error('Company lesson media removal failed:', error.message);
    return res.status(502).json({ success: false, message: 'The learning file could not be removed safely.' });
  }
});

router.publicationRequirements = publicationRequirements;

module.exports = router;
