const express = require('express');
const crypto = require('crypto');
const { pool } = require('../config/database');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { uploadProductCover, deliveryUrl } = require('../lib/cloudinary');

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function slugify(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 180) || 'tutorial';
}

async function getApprovedCreator(userId) {
  const result = await pool.query(
    `SELECT id, status FROM creator_profiles WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  if (!result.rowCount) return { error: 'Creator profile not found.', status: 404 };
  if (result.rows[0].status !== 'approved') {
    return { error: 'Your creator application must be approved before you can create tutorials.', status: 403 };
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
       AND cp.status = 'approved'
       AND p.owner_type = 'creator'
       AND p.publication_status = 'draft'
       AND p.moderation_status IN ('pending', 'approved', 'rejected')
       AND pv.status = 'draft'
     ORDER BY pv.major_version DESC, pv.minor_version DESC, pv.patch_version DESC
     LIMIT 1`,
    [productId, userId]
  );
  return result.rows[0] || null;
}

router.use(authenticate, requireRole('creator'));

router.get('/categories', async (req, res) => {
  try {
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
    const creator = await getApprovedCreator(req.user.id);
    if (creator.error) return res.status(creator.status).json({ success: false, message: creator.error });
    const result = await pool.query(
      `SELECT p.id, p.title, p.slug, p.short_description, p.moderation_status,
              p.moderation_notes, p.publication_status, p.cover_image_key, p.created_at, pv.id AS version_id,
              pv.major_version, pv.minor_version, pv.patch_version, pv.status AS version_status,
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
  const currencyCode = typeof req.body.currencyCode === 'string' ? req.body.currencyCode.trim().toUpperCase() : 'KES';
  const isFree = req.body.isFree !== false;
  const priceMinor = isFree ? 0 : Number(req.body.priceMinor);

  if (title.length < 4 || title.length > 220) {
    return res.status(400).json({ success: false, message: 'Tutorial title must be between 4 and 220 characters.' });
  }
  if (shortDescription.length > 500 || description.length > 20000 || languageCode.length < 2 || languageCode.length > 12) {
    return res.status(400).json({ success: false, message: 'Check the description and language fields.' });
  }
  if (!/^[A-Z]{3}$/.test(currencyCode) || !Number.isSafeInteger(priceMinor) || priceMinor < 0 || (!isFree && priceMinor < 1)) {
    return res.status(400).json({ success: false, message: 'Choose a valid currency and a positive price, or mark the resource as free.' });
  }
  if (categoryId && !UUID_PATTERN.test(categoryId)) {
    return res.status(400).json({ success: false, message: 'Choose a valid category.' });
  }

  const creator = await getApprovedCreator(req.user.id);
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
       VALUES ($1, 1, 0, 0, '1.0.0', $3, $4, $5, 'draft', $2)
       RETURNING id, major_version, minor_version, patch_version, status, is_free, price_minor, currency_code`,
      [product.id, req.user.id, priceMinor, currencyCode, isFree]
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


router.post('/:productId/cover-image', async (req, res) => {
  const { productId } = req.params;
  const buffer = req.body;
  const contentType = String(req.get('content-type') || '').toLowerCase().split(';')[0].trim();
  const validSignature = contentType === 'image/jpeg'
    ? Buffer.isBuffer(buffer) && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
    : contentType === 'image/png'
      ? Buffer.isBuffer(buffer) && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : contentType === 'image/webp'
        ? Buffer.isBuffer(buffer) && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
        : false;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid tutorial ID is required.' });
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    return res.status(413).json({ success: false, message: 'Choose an image smaller than 5 MB.' });
  }
  if (!validSignature) return res.status(415).json({ success: false, message: 'Use a genuine JPEG, PNG or WebP image.' });
  try {
    const draft = await ownedDraftVersion(req.user.id, productId);
    if (!draft) return res.status(404).json({ success: false, message: 'An editable tutorial draft was not found.' });
    const uploaded = await uploadProductCover(buffer, contentType, productId);
    await pool.query('UPDATE products SET cover_image_key = $2, updated_at = NOW() WHERE id = $1 AND owner_type = \'creator\'', [productId, uploaded.publicId]);
    return res.json({ success: true, coverImage: { url: uploaded.url, width: uploaded.width, height: uploaded.height, format: uploaded.format } });
  } catch (error) {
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
       WHERE p.id = $1 AND cp.user_id = $2 AND cp.status = 'approved'
         AND p.owner_type = 'creator' AND p.publication_status = 'draft'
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
    const result = await pool.query(
      `SELECT l.id, l.title, l.introduction, l.content, l.display_order,
              l.estimated_minutes, l.is_preview, pv.status AS version_status
       FROM lessons l
       JOIN product_versions pv ON pv.id = l.product_version_id
       JOIN products p ON p.id = pv.product_id
       JOIN creator_profiles cp ON cp.id = p.creator_id
       WHERE p.id = $1 AND cp.user_id = $2 AND p.owner_type = 'creator'
       ORDER BY l.display_order`,
      [req.params.productId, req.user.id]
    );
    res.json({ success: true, lessons: result.rows });
  } catch (error) {
    console.error('Creator lesson list failed:', error.message);
    res.status(503).json({ success: false, message: 'Lessons are temporarily unavailable.' });
  }
});

module.exports = router;
