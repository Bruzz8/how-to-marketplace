const express = require('express');
const crypto = require('crypto');
const { pool } = require('../config/database');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { uploadProductCover, deliveryUrl, uploadLessonMedia, deleteLessonMedia } = require('../lib/cloudinary');
const { validateUpload, sanitizeFilename, scanBuffer, UPLOAD_POLICIES } = require('../lib/uploadSecurity');
const { createRateLimiter } = require('../middleware/rateLimit');
const { isSupportedLocale } = require('../lib/supportedLocales');
const { requireCreatorWorkspaceAccess } = require('../middleware/requireApprovedCreator');

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function slugify(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 180) || 'tutorial';
}

async function getCreatorProfile(userId) {
  const result = await pool.query(
    `SELECT id, status FROM creator_profiles WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  if (!result.rowCount) return { error: 'Creator profile not found.', status: 404 };
  if (!['pending', 'approved'].includes(result.rows[0].status)) {
    return { error: 'Your creator account cannot access the workspace. Contact platform support.', status: 403 };
  }
  return { creator: result.rows[0] };
}

async function ownedDraftVersion(userId, productId) {
  const result = await pool.query(
    `SELECT p.id AS product_id, p.title, pv.id AS version_id
     FROM products p
     JOIN creator_profiles cp ON cp.id = p.creator_id
     JOIN product_versions pv ON pv.product_id = p.id
     WHERE p.id = $1 AND cp.user_id = $2
       AND cp.status IN ('pending', 'approved')
       AND p.owner_type = 'creator'
       AND p.publication_status <> 'archived'
       AND p.moderation_status IN ('draft', 'pending', 'approved', 'rejected')
       AND pv.status = 'draft'
     ORDER BY pv.major_version DESC, pv.minor_version DESC, pv.patch_version DESC
     LIMIT 1`,
    [productId, userId]
  );
  return result.rows[0] || null;
}

router.use(authenticate, requireRole('creator'), requireCreatorWorkspaceAccess(pool));

const uploadRateLimiter = pool
  ? createRateLimiter({ pool, scope: 'creator-file-uploads', windowMs: 60 * 60 * 1000, maxRequests: 40, keyGenerator: req => req.user?.id || req.ip })
  : (req, res, next) => next();

router.get('/categories', async (req, res) => {
  try {
    const creator = await getCreatorProfile(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    const result = await pool.query(
      `SELECT id, name, slug FROM categories WHERE is_active = TRUE ORDER BY display_order, name`
    );
    res.json({ success: true, categories: result.rows });
  } catch (error) {
    console.error('Creator categories failed:', error.message);
    res.status(503).json({ success: false, message: 'Categories are temporarily unavailable.' });
  }
});

router.get('/', async (req, res) => {
  try {
    const creator = await getCreatorProfile(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    const result = await pool.query(
      `SELECT p.id, p.title, p.slug, p.short_description, p.description, p.language_code, p.moderation_status,
              p.moderation_notes, p.publication_status, p.cover_image_key, p.created_at, pv.id AS version_id,
              pv.major_version, pv.minor_version, pv.patch_version, pv.version_label,
              pv.price_minor, pv.currency_code, pv.is_free, pv.status AS version_status,
              (SELECT COUNT(*)::int FROM lessons l WHERE l.product_version_id = pv.id) AS lesson_count
       FROM products p
       LEFT JOIN LATERAL (
         SELECT id, major_version, minor_version, patch_version, status
         FROM product_versions WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1
       ) pv ON TRUE
       WHERE p.creator_id = $1 AND p.owner_type = 'creator'
       ORDER BY p.updated_at DESC, p.created_at DESC`,
      [creator.creator.id]
    );
    res.json({ success: true, products: result.rows.map(product => ({ ...product, cover_image_url: product.cover_image_key ? deliveryUrl(product.cover_image_key) : null })) });
  } catch (error) {
    console.error('Creator tutorials list failed:', error.message);
    res.status(503).json({ success: false, message: 'Your tutorials are temporarily unavailable.' });
  }
});

router.post('/', async (req, res) => {
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const shortDescription = typeof req.body.shortDescription === 'string' ? req.body.shortDescription.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const languageCode = typeof req.body.languageCode === 'string' ? req.body.languageCode.trim() : 'en';
  const categoryId = typeof req.body.categoryId === 'string' ? req.body.categoryId : null;

  if (title.length < 4 || title.length > 220) {
    return res.status(400).json({ success: false, message: 'Tutorial title must be between 4 and 220 characters.' });
  }
  if (shortDescription.length > 500 || description.length > 20000 || languageCode.length < 2 || languageCode.length > 12) {
    return res.status(400).json({ success: false, message: 'Check the description and language fields.' });
  }
  if (!await isSupportedLocale(pool, languageCode)) {
    return res.status(400).json({ success: false, message: 'Choose a supported content language.' });
  }
  if (categoryId && !UUID_PATTERN.test(categoryId)) {
    return res.status(400).json({ success: false, message: 'Choose a valid category.' });
  }

  const creator = await getCreatorProfile(req.user.id);
  if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    if (categoryId) {
      const category = await client.query('SELECT id FROM categories WHERE id = $1 AND is_active = TRUE', [categoryId]);
      if (!category.rowCount) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Choose a valid active category.' });
      }
    }

    const slug = `${slugify(title)}-${crypto.randomBytes(4).toString('hex')}`;
    const productResult = await client.query(
      `INSERT INTO products
       (owner_type, creator_id, created_by, title, slug, short_description, description, language_code, moderation_status, publication_status)
       VALUES ('creator', $1, $2, $3, $4, $5, $6, $7, 'draft', 'draft')
       RETURNING id, title, slug, moderation_status, publication_status, created_at`,
      [creator.creator.id, req.user.id, title, slug, shortDescription || null, description || null, languageCode]
    );
    const product = productResult.rows[0];
    if (categoryId) {
      await client.query('INSERT INTO product_categories (product_id, category_id) VALUES ($1, $2)', [product.id, categoryId]);
    }
    const versionResult = await client.query(
      `INSERT INTO product_versions
       (product_id, major_version, minor_version, patch_version, version_label, price_minor, currency_code, is_free, status, created_by)
       VALUES ($1, 1, 0, 0, '1.0.0', 0, 'USD', TRUE, 'draft', $2)
       RETURNING id, major_version, minor_version, patch_version, status, is_free, price_minor, currency_code`,
      [product.id, req.user.id]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.tutorial_created', 'product', $2, 'Creator created a tutorial draft', $3::jsonb)`,
      [req.user.id, product.id, JSON.stringify({ title, version: '1.0.0' })]
    );
    await client.query('COMMIT');
    res.status(201).json({ success: true, product, version: versionResult.rows[0] });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Creator tutorial rollback failed:', rollbackError.message);
      }
    }
    console.error('Creator tutorial creation failed:', error.message);
    res.status(503).json({ success: false, message: 'The tutorial draft could not be created. Please try again.' });
  } finally {
    if (client) client.release();
  }
});



router.get('/:productId/versions', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid tutorial ID is required.' });
  try {
    const creator = await getCreatorProfile(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    const owned = await pool.query('SELECT id FROM products WHERE id = $1 AND creator_id = $2 AND owner_type = \'creator\'', [productId, creator.creator.id]);
    if (!owned.rowCount) return res.status(404).json({ success: false, message: 'Tutorial not found.' });
    const result = await pool.query(
      `SELECT id, major_version, minor_version, patch_version, version_label, release_notes,
              price_minor, currency_code, is_free, status, created_at, updated_at,
              (SELECT COUNT(*)::int FROM lessons l WHERE l.product_version_id = pv.id) AS lesson_count
       FROM product_versions pv WHERE product_id = $1
       ORDER BY major_version DESC, minor_version DESC, patch_version DESC`,
      [productId]
    );
    return res.json({ success: true, versions: result.rows });
  } catch (error) {
    console.error('Creator product versions failed:', error.message);
    return res.status(503).json({ success: false, message: 'Product versions are temporarily unavailable.' });
  }
});

router.patch('/:productId/pricing', async (req, res) => {
  const { productId } = req.params;
  const currencyCode = typeof req.body.currencyCode === 'string' ? req.body.currencyCode.trim().toUpperCase() : '';
  const isFree = req.body.isFree === true;
  const priceMinor = isFree ? 0 : Number(req.body.priceMinor);
  if (!UUID_PATTERN.test(productId) || !/^[A-Z]{3}$/.test(currencyCode) ||
      !Number.isSafeInteger(priceMinor) || priceMinor < 0 || (!isFree && priceMinor < 1)) {
    return res.status(400).json({ success: false, message: 'Enter a valid three-letter currency and a positive price in minor units, or mark the version as free.' });
  }
  try {
    const version = await ownedDraftVersion(req.user.id, productId);
    if (!version) return res.status(404).json({ success: false, message: 'An editable creator draft version was not found.' });
    const updated = await pool.query(
      `UPDATE product_versions SET price_minor = $1, currency_code = $2, is_free = $3, updated_at = NOW()
       WHERE id = $4 AND status = 'draft'
       RETURNING id, price_minor, currency_code, is_free`,
      [priceMinor, currencyCode, isFree, version.version_id]
    );
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.product_pricing_updated', 'product_version', $2, 'Creator updated draft version pricing', $3::jsonb)`,
      [req.user.id, version.version_id, JSON.stringify({ productId, currencyCode, priceMinor, isFree })]
    );
    return res.json({ success: true, pricing: updated.rows[0] });
  } catch (error) {
    console.error('Creator pricing update failed:', error.message);
    return res.status(503).json({ success: false, message: 'Pricing could not be updated.' });
  }
});

router.post('/:productId/versions', async (req, res) => {
  const { productId } = req.params;
  const major = Number(req.body.majorVersion);
  const minor = Number(req.body.minorVersion ?? 0);
  const patch = Number(req.body.patchVersion ?? 0);
  const versionLabel = typeof req.body.versionLabel === 'string' ? req.body.versionLabel.trim() : `${major}.${minor}.${patch}`;
  const releaseNotes = typeof req.body.releaseNotes === 'string' ? req.body.releaseNotes.trim() : '';
  if (!UUID_PATTERN.test(productId) || !Number.isSafeInteger(major) || major < 1 ||
      !Number.isSafeInteger(minor) || minor < 0 || !Number.isSafeInteger(patch) || patch < 0 ||
      versionLabel.length < 1 || versionLabel.length > 80 || releaseNotes.length > 10000) {
    return res.status(400).json({ success: false, message: 'Enter a valid semantic version and release notes.' });
  }
  let client;
  try {
    const creator = await getCreatorProfile(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    client = await pool.connect();
    await client.query('BEGIN');
    const product = await client.query(
      `SELECT id FROM products WHERE id = $1 AND creator_id = $2 AND owner_type = 'creator'
       AND moderation_status = 'approved' AND publication_status <> 'archived' FOR UPDATE`,
      [productId, creator.creator.id]
    );
    if (!product.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'An approved tutorial belonging to your creator account was not found.' });
    }
    const newest = await client.query(
      `SELECT id, major_version, minor_version, patch_version, status FROM product_versions
       WHERE product_id = $1 ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1`,
      [productId]
    );
    if (!newest.rowCount || newest.rows[0].status !== 'published') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Publish the current version before creating a later version.' });
    }
    const current = newest.rows[0];
    const isNewer = major > current.major_version ||
      (major === current.major_version && minor > current.minor_version) ||
      (major === current.major_version && minor === current.minor_version && patch > current.patch_version);
    if (!isNewer) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'A new version must be greater than every existing version.' });
    }
    const created = await client.query(
      `INSERT INTO product_versions
       (product_id, major_version, minor_version, patch_version, version_label, release_notes,
        price_minor, currency_code, is_free, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 0, 'USD', TRUE, 'draft', $7)
       RETURNING id, major_version, minor_version, patch_version, version_label, release_notes,
                 price_minor, currency_code, is_free, status`,
      [productId, major, minor, patch, versionLabel, releaseNotes || null, req.user.id]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.product_version_created', 'product_version', $2, 'Creator created a later draft version', $3::jsonb)`,
      [req.user.id, created.rows[0].id, JSON.stringify({ productId, version: versionLabel })]
    );
    await client.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    await client.query('COMMIT');
    return res.status(201).json({ success: true, version: created.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Creator version creation failed:', error.message);
    return res.status(error.code === '23505' ? 409 : 503).json({ success: false, message: error.code === '23505' ? 'That product version already exists.' : 'The new version could not be created.' });
  } finally { if (client) client.release(); }
});

router.patch('/:productId/versions/:versionId', async (req, res) => {
  const { productId, versionId } = req.params;
  const major = Number(req.body.majorVersion);
  const minor = Number(req.body.minorVersion ?? 0);
  const patch = Number(req.body.patchVersion ?? 0);
  const versionLabel = typeof req.body.versionLabel === 'string' ? req.body.versionLabel.trim() : `${major}.${minor}.${patch}`;
  const releaseNotes = typeof req.body.releaseNotes === 'string' ? req.body.releaseNotes.trim() : '';
  if (![productId, versionId].every(id => UUID_PATTERN.test(id)) || !Number.isSafeInteger(major) || major < 1 ||
      !Number.isSafeInteger(minor) || minor < 0 || !Number.isSafeInteger(patch) || patch < 0 ||
      !versionLabel || versionLabel.length > 80 || releaseNotes.length > 10000) {
    return res.status(400).json({ success: false, message: 'Enter valid semantic version details and release notes.' });
  }
  try {
    const creator = await getCreatorProfile(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    const result = await pool.query(
      `UPDATE product_versions pv SET major_version = $3, minor_version = $4, patch_version = $5,
         version_label = $6, release_notes = $7, updated_at = NOW()
       FROM products p WHERE pv.product_id = p.id AND p.id = $1 AND p.creator_id = $2
         AND p.owner_type = 'creator' AND pv.id = $8 AND pv.status = 'draft'
         AND NOT EXISTS (SELECT 1 FROM product_versions other WHERE other.product_id = p.id
           AND other.id <> pv.id AND other.major_version = $3 AND other.minor_version = $4 AND other.patch_version = $5)
       RETURNING pv.id, pv.major_version, pv.minor_version, pv.patch_version, pv.version_label, pv.release_notes`,
      [productId, creator.creator.id, major, minor, patch, versionLabel, releaseNotes || null, versionId]
    );
    if (!result.rowCount) return res.status(409).json({ success: false, message: 'Only your draft version can be edited, and its semantic version must be unique.' });
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.product_version_updated', 'product_version', $2, 'Creator updated draft version details', $3::jsonb)`,
      [req.user.id, versionId, JSON.stringify({ productId, version: versionLabel })]
    );
    return res.json({ success: true, version: result.rows[0] });
  } catch (error) {
    console.error('Creator version update failed:', error.message);
    return res.status(503).json({ success: false, message: 'The draft version could not be updated.' });
  }
});

router.post('/:productId/versions/:versionId/publish', async (req, res) => {
  const { productId, versionId } = req.params;
  if (![productId, versionId].every(id => UUID_PATTERN.test(id))) return res.status(400).json({ success: false, message: 'Valid tutorial and version IDs are required.' });
  let client;
  try {
    const creator = await getCreatorProfile(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    if (creator.creator.status !== 'approved') {
      return res.status(403).json({ success: false, code: 'CREATOR_APPROVAL_REQUIRED', creatorStatus: creator.creator.status, message: 'Your creator application must be approved before you can publish products to the public catalogue.' });
    }
    client = await pool.connect();
    await client.query('BEGIN');
    const product = await client.query(
      `SELECT p.id, p.title, p.short_description, p.description, p.cover_image_key, p.moderation_status
       FROM products p WHERE p.id = $1 AND p.creator_id = $2 AND p.owner_type = 'creator'
         AND p.moderation_status = 'approved' AND p.publication_status <> 'archived' FOR UPDATE`,
      [productId, creator.creator.id]
    );
    if (!product.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'An approved tutorial belonging to your creator account was not found.' });
    }
    const version = await client.query(
      `SELECT id, status FROM product_versions WHERE id = $2 AND product_id = $1 FOR UPDATE`,
      [productId, versionId]
    );
    if (!version.rowCount || version.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Only your current draft version can be published.' });
    }
    const newest = await client.query(
      `SELECT id FROM product_versions WHERE product_id = $1 ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1`,
      [productId]
    );
    if (newest.rows[0]?.id !== versionId) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Publish the newest semantic version first.' });
    }
    const lessonCount = await client.query(
      `SELECT COUNT(*)::int AS count FROM lessons WHERE product_version_id = $1
       AND (NULLIF(BTRIM(content), '') IS NOT NULL OR NULLIF(BTRIM(introduction), '') IS NOT NULL)`,
      [versionId]
    );
    const categoryCount = await client.query(
      `SELECT COUNT(*)::int AS count FROM product_categories pc JOIN categories c ON c.id = pc.category_id
       WHERE pc.product_id = $1 AND c.is_active = TRUE`,
      [productId]
    );
    const p = product.rows[0];
    const missing = [];
    if (p.title.trim().length < 4 || !p.short_description?.trim() || !p.description?.trim() || p.description.trim().length < 40) missing.push('complete product title and descriptions');
    if (!p.cover_image_key) missing.push('product cover image');
    if (!categoryCount.rows[0].count) missing.push('at least one active category');
    if (!lessonCount.rows[0].count) missing.push('at least one complete lesson');
    if (missing.length) {
      await client.query('ROLLBACK');
      return res.status(422).json({ success: false, message: 'Complete the publishing requirements before publishing.', missing });
    }
    await client.query(`UPDATE product_versions SET status = 'published', published_at = NOW(), updated_at = NOW() WHERE id = $1 AND status = 'draft'`, [versionId]);
    await client.query(`UPDATE products SET publication_status = 'published', published_at = COALESCE(published_at, NOW()), updated_at = NOW() WHERE id = $1`, [productId]);
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.product_version_published', 'product_version', $2, 'Creator published version under approved creator policy', $3::jsonb)`,
      [req.user.id, versionId, JSON.stringify({ productId, lessonCount: lessonCount.rows[0].count })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, publicationStatus: 'published', versionId });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Creator version publishing failed:', error.message);
    return res.status(503).json({ success: false, message: 'The tutorial version could not be published.' });
  } finally { if (client) client.release(); }
});

router.post('/:productId/unpublish', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid tutorial ID is required.' });
  try {
    const creator = await getCreatorProfile(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    const result = await pool.query(
      `UPDATE products SET publication_status = 'unpublished', updated_at = NOW()
       WHERE id = $1 AND creator_id = $2 AND owner_type = 'creator' AND publication_status = 'published'
       RETURNING id`,
      [productId, creator.creator.id]
    );
    if (!result.rowCount) return res.status(409).json({ success: false, message: 'Only your published tutorial can be unpublished.' });
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description)
       VALUES ($1, 'user', 'creator.product_unpublished', 'product', $2, 'Creator unpublished their tutorial')`,
      [req.user.id, productId]
    );
    return res.json({ success: true, publicationStatus: 'unpublished' });
  } catch (error) {
    console.error('Creator unpublish failed:', error.message);
    return res.status(503).json({ success: false, message: 'The tutorial could not be unpublished.' });
  }
});

router.post('/:productId/cover-image', uploadRateLimiter, async (req, res) => {
  const { productId } = req.params;
  const buffer = req.body;
  const contentType = String(req.get('content-type') || '').toLowerCase().split(';')[0].trim();
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid tutorial ID is required.' });
  const validation = validateUpload(buffer, contentType, { maxBytes: 5 * 1024 * 1024 });
  if (!validation.valid) return res.status(validation.status).json({ success: false, message: 'Use a genuine JPEG, PNG or WebP image smaller than 5 MB.' });
  try {
    const draft = await ownedDraftVersion(req.user.id, productId);
    if (!draft) return res.status(404).json({ success: false, message: 'An editable tutorial draft was not found.' });
    await scanBuffer(buffer);
    const uploaded = await uploadProductCover(buffer, contentType, productId);
    await pool.query('UPDATE products SET cover_image_key = $2, updated_at = NOW() WHERE id = $1 AND owner_type = \'creator\'', [productId, uploaded.publicId]);
    return res.json({ success: true, coverImage: { url: uploaded.url, width: uploaded.width, height: uploaded.height, format: uploaded.format } });
  } catch (error) {
    if (error.code === 'UPLOAD_SCANNER_UNAVAILABLE') return res.status(503).json({ success: false, message: error.message });
    if (error.code === 'MALWARE_DETECTED') return res.status(422).json({ success: false, message: error.message });
    if (error.code === 'STORAGE_NOT_CONFIGURED') return res.status(503).json({ success: false, message: error.message });
    if (error.code === 'IMAGE_DIMENSIONS_TOO_SMALL') return res.status(400).json({ success: false, message: error.message });
    console.error('Creator tutorial cover upload failed:', error.message);
    return res.status(502).json({ success: false, message: 'The cover image could not be uploaded. Please try again.' });
  }
});

router.post('/:productId/submit', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) {
    return res.status(400).json({ success: false, message: 'A valid tutorial ID is required.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const draft = await client.query(
      `SELECT p.id, p.title, pv.id AS version_id
       FROM products p
       JOIN creator_profiles cp ON cp.id = p.creator_id
       JOIN product_versions pv ON pv.product_id = p.id
       WHERE p.id = $1 AND cp.user_id = $2 AND cp.status IN ('pending', 'approved')
         AND p.owner_type = 'creator' AND p.publication_status <> 'archived'
         AND pv.status = 'draft'
       ORDER BY pv.major_version DESC, pv.minor_version DESC, pv.patch_version DESC
       LIMIT 1
       FOR UPDATE OF p, pv`,
      [productId, req.user.id]
    );

    if (!draft.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'An editable tutorial draft was not found.' });
    }

    const lessonCount = await client.query(
      `SELECT COUNT(*)::int AS count
       FROM lessons
       WHERE product_version_id = $1
         AND (
           NULLIF(BTRIM(content), '') IS NOT NULL
           OR NULLIF(BTRIM(introduction), '') IS NOT NULL
         )`,
      [draft.rows[0].version_id]
    );
    if (lessonCount.rows[0].count < 1) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Add at least one lesson with an introduction or lesson content before submitting.' });
    }

    // Creator applications are reviewed once. After approval, new tutorials
    // are trusted submissions and do not return to the manual moderation queue.
    // They remain unpublished until the creator completes the separate pricing
    // and publication workflow.
    // Keep the version editable as a draft. Creator approval is a one-time
    // trust decision; this product-level approval prevents repeat moderation
    // while the creator continues preparing the content for publication.
    await client.query(
      `UPDATE product_versions
       SET updated_at = NOW()
       WHERE id = $1`,
      [draft.rows[0].version_id]
    );
    await client.query(
      `UPDATE products
       SET moderation_status = 'approved', reviewed_by = NULL, reviewed_at = NULL,
           moderation_notes = NULL, updated_at = NOW()
       WHERE id = $1`,
      [productId]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.tutorial_trusted_submission', 'product', $2,
               'Approved creator submitted content under the trusted creator policy; no manual review required', $3::jsonb)`,
      [req.user.id, productId, JSON.stringify({ versionId: draft.rows[0].version_id, moderation: 'trusted_creator_auto_approved' })]
    );

    await client.query('COMMIT');
    return res.json({
      success: true,
      product: { id: draft.rows[0].id, title: draft.rows[0].title, moderationStatus: 'approved', versionStatus: 'draft' },
    });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Tutorial submission rollback failed:', rollbackError.message);
      }
    }
    console.error('Tutorial submission failed:', error.message);
    return res.status(503).json({ success: false, message: 'The tutorial could not be submitted for review.' });
  } finally {
    if (client) client.release();
  }
});

router.post('/:productId/lessons', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) {
    return res.status(400).json({ success: false, message: 'A valid tutorial ID is required.' });
  }
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const introduction = typeof req.body.introduction === 'string' ? req.body.introduction.trim() : '';
  const content = typeof req.body.content === 'string' ? req.body.content : '';
  const estimatedMinutes = req.body.estimatedMinutes === '' || req.body.estimatedMinutes == null
    ? null : Number(req.body.estimatedMinutes);
  if (title.length < 2 || title.length > 220 || introduction.length > 5000 || content.length > 50000) {
    return res.status(400).json({ success: false, message: 'Check the lesson title and content lengths.' });
  }
  if (estimatedMinutes !== null && (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 0 || estimatedMinutes > 10000)) {
    return res.status(400).json({ success: false, message: 'Estimated minutes must be a whole number from 0 to 10000.' });
  }

  try {
    const version = await ownedDraftVersion(req.user.id, productId);
    if (!version) return res.status(404).json({ success: false, message: 'Editable tutorial draft not found.' });
    const orderResult = await pool.query(
      'SELECT COALESCE(MAX(display_order), 0)::int + 1 AS next_order FROM lessons WHERE product_version_id = $1',
      [version.version_id]
    );
    const lessonResult = await pool.query(
      `INSERT INTO lessons (product_version_id, title, introduction, lesson_type, content, display_order, estimated_minutes)
       VALUES ($1, $2, $3, 'text', $4, $5, $6)
       RETURNING id, title, introduction, content, display_order, estimated_minutes, is_preview, created_at`,
      [version.version_id, title, introduction || null, content || null, orderResult.rows[0].next_order, estimatedMinutes]
    );
    await pool.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    res.status(201).json({ success: true, lesson: lessonResult.rows[0] });
  } catch (error) {
    console.error('Creator lesson creation failed:', error.message);
    res.status(503).json({ success: false, message: 'The lesson could not be saved. Please try again.' });
  }
});

router.patch('/:productId/lessons/:lessonId', async (req, res) => {
  const { productId, lessonId } = req.params;
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(lessonId)) {
    return res.status(400).json({ success: false, message: 'Valid tutorial and lesson IDs are required.' });
  }
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const introduction = typeof req.body.introduction === 'string' ? req.body.introduction.trim() : '';
  const content = typeof req.body.content === 'string' ? req.body.content : '';
  if (title.length < 2 || title.length > 220 || introduction.length > 5000 || content.length > 50000) {
    return res.status(400).json({ success: false, message: 'Check the lesson title and content lengths.' });
  }
  try {
    const version = await ownedDraftVersion(req.user.id, productId);
    if (!version) return res.status(404).json({ success: false, message: 'Editable tutorial draft not found.' });
    const result = await pool.query(
      `UPDATE lessons SET title = $1, introduction = $2, content = $3, updated_at = NOW()
       WHERE id = $4 AND product_version_id = $5
       RETURNING id, title, introduction, content, display_order, estimated_minutes, is_preview`,
      [title, introduction || null, content || null, lessonId, version.version_id]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Lesson not found in this tutorial draft.' });
    await pool.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    res.json({ success: true, lesson: result.rows[0] });
  } catch (error) {
    console.error('Creator lesson update failed:', error.message);
    res.status(503).json({ success: false, message: 'The lesson could not be updated. Please try again.' });
  }
});

router.get('/:productId/lessons', async (req, res) => {
  if (!UUID_PATTERN.test(req.params.productId)) {
    return res.status(400).json({ success: false, message: 'A valid tutorial ID is required.' });
  }
  try {
    const creator = await getCreatorProfile(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    const result = await pool.query(
      `SELECT l.id, l.title, l.introduction, l.content, l.display_order,
              l.estimated_minutes, l.is_preview, pv.status AS version_status
       FROM lessons l
       JOIN product_versions pv ON pv.id = l.product_version_id
       JOIN products p ON p.id = pv.product_id
       JOIN creator_profiles cp ON cp.id = p.creator_id
       WHERE p.id = $1 AND cp.user_id = $2 AND p.owner_type = 'creator'
         AND pv.id = (SELECT id FROM product_versions WHERE product_id = p.id ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1)
       ORDER BY l.display_order`,
      [req.params.productId, req.user.id]
    );
    res.json({ success: true, lessons: result.rows });
  } catch (error) {
    console.error('Creator lesson list failed:', error.message);
    res.status(503).json({ success: false, message: 'Lessons are temporarily unavailable.' });
  }
});




router.get('/:productId/lessons/:lessonId/media', async (req, res) => {
  const { productId, lessonId } = req.params;
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(lessonId)) return res.status(400).json({ success: false, message: 'Valid tutorial and lesson IDs are required.' });
  try {
    const version = await ownedDraftVersion(req.user.id, productId);
    if (!version) return res.status(404).json({ success: false, message: 'Editable tutorial draft not found.' });
    const result = await pool.query(
      `SELECT lm.id, lm.media_type, lm.original_filename, lm.content_type, lm.size_bytes, lm.display_order, lm.caption, lm.created_at
       FROM lesson_media lm JOIN lessons l ON l.id = lm.lesson_id
       WHERE l.id = $1 AND l.product_version_id = $2 ORDER BY lm.display_order, lm.created_at`,
      [lessonId, version.version_id]
    );
    return res.json({ success: true, media: result.rows });
  } catch (error) {
    console.error('Creator lesson media listing failed:', error.message);
    return res.status(503).json({ success: false, message: 'Learning files are temporarily unavailable.' });
  }
});

router.post('/:productId/lessons/:lessonId/media', uploadRateLimiter, async (req, res) => {
  const { productId, lessonId } = req.params;
  const contentType = String(req.get('content-type') || '').toLowerCase().split(';')[0].trim();
  const policy = UPLOAD_POLICIES[contentType];
  const buffer = req.body;
  const filename = sanitizeFilename(req.get('x-file-name') || 'learning-material');
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(lessonId)) return res.status(400).json({ success: false, message: 'Valid tutorial and lesson IDs are required.' });
  const validation = validateUpload(buffer, contentType);
  if (!validation.valid) return res.status(validation.status).json({ success: false, message: 'Unsupported file, invalid file content or file exceeds its allowed size.' });
  let uploaded;
  let client;
  try {
    const version = await ownedDraftVersion(req.user.id, productId);
    if (!version) return res.status(404).json({ success: false, message: 'Editable tutorial draft not found.' });
    const lesson = await pool.query('SELECT id FROM lessons WHERE id = $1 AND product_version_id = $2', [lessonId, version.version_id]);
    if (!lesson.rowCount) return res.status(404).json({ success: false, message: 'Lesson not found in your editable tutorial draft.' });
    await scanBuffer(buffer);
    uploaded = await uploadLessonMedia(buffer, contentType, productId, lessonId, policy.mediaType, filename);
    client = await pool.connect();
    await client.query('BEGIN');
    const stillEditable = await client.query(
      `SELECT pv.id FROM products p
       JOIN creator_profiles cp ON cp.id = p.creator_id
       JOIN product_versions pv ON pv.product_id = p.id
       JOIN lessons l ON l.product_version_id = pv.id
       WHERE p.id = $1 AND l.id = $2 AND cp.user_id = $3 AND cp.status IN ('pending', 'approved')
         AND p.owner_type = 'creator' AND p.publication_status <> 'archived'
         AND pv.id = $4 AND pv.status = 'draft'
       FOR UPDATE OF p, pv`,
      [productId, lessonId, req.user.id, version.version_id]
    );
    if (!stillEditable.rowCount) {
      await client.query('ROLLBACK');
      await deleteLessonMedia(uploaded.publicId, policy.mediaType);
      uploaded = null;
      return res.status(404).json({ success: false, message: 'The tutorial draft changed while the file was being uploaded. Refresh and try again.' });
    }
    const order = await client.query('SELECT COALESCE(MAX(display_order), 0)::int + 1 AS next_order FROM lesson_media WHERE lesson_id = $1', [lessonId]);
    const saved = await client.query(
      `INSERT INTO lesson_media (lesson_id, media_type, storage_key, original_filename, content_type, size_bytes, display_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, media_type, original_filename, content_type, size_bytes, display_order, created_at`,
      [lessonId, policy.mediaType, uploaded.publicId, filename, contentType, buffer.length, order.rows[0].next_order]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.lesson_media_uploaded', 'lesson_media', $2, 'Creator uploaded private lesson media', $3::jsonb)`,
      [req.user.id, saved.rows[0].id, JSON.stringify({ productId, lessonId, mediaType: policy.mediaType, bytes: buffer.length })]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, media: saved.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    if (uploaded?.publicId) {
      try { await deleteLessonMedia(uploaded.publicId, policy.mediaType); } catch (cleanupError) { console.error('Creator media orphan cleanup failed:', cleanupError.message); }
    }
    if (error.code === 'UPLOAD_SCANNER_UNAVAILABLE' || error.code === 'STORAGE_NOT_CONFIGURED') return res.status(503).json({ success: false, message: error.message });
    if (error.code === 'MALWARE_DETECTED') return res.status(422).json({ success: false, message: error.message });
    console.error('Creator lesson media upload failed:', error.message);
    return res.status(502).json({ success: false, message: 'The learning file could not be uploaded.' });
  } finally { if (client) client.release(); }
});

router.delete('/:productId/lessons/:lessonId/media/:mediaId', async (req, res) => {
  const { productId, lessonId, mediaId } = req.params;
  if (![productId, lessonId, mediaId].every(id => UUID_PATTERN.test(id))) return res.status(400).json({ success: false, message: 'Valid tutorial, lesson and file IDs are required.' });
  try {
    const version = await ownedDraftVersion(req.user.id, productId);
    if (!version) return res.status(404).json({ success: false, message: 'Editable tutorial draft not found.' });
    const media = await pool.query(
      `SELECT lm.id, lm.storage_key, lm.media_type FROM lesson_media lm
       JOIN lessons l ON l.id = lm.lesson_id
       WHERE lm.id = $1 AND l.id = $2 AND l.product_version_id = $3`,
      [mediaId, lessonId, version.version_id]
    );
    if (!media.rowCount) return res.status(404).json({ success: false, message: 'Learning file not found in your editable tutorial draft.' });
    await deleteLessonMedia(media.rows[0].storage_key, media.rows[0].media_type);
    await pool.query('DELETE FROM lesson_media WHERE id = $1', [mediaId]);
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.lesson_media_deleted', 'lesson_media', $2, 'Creator removed private lesson media', $3::jsonb)`,
      [req.user.id, mediaId, JSON.stringify({ productId, lessonId })]
    );
    return res.json({ success: true });
  } catch (error) {
    console.error('Creator lesson media removal failed:', error.message);
    return res.status(502).json({ success: false, message: 'The learning file could not be removed safely.' });
  }
});

module.exports = router;
