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
      `SELECT p.id, COALESCE(pv.product_snapshot->>'title',p.title) AS title, p.slug,
              CASE WHEN pv.product_snapshot ? 'shortDescription' THEN pv.product_snapshot->>'shortDescription' ELSE p.short_description END AS short_description,
              p.moderation_status, p.moderation_notes, p.publication_status,
              CASE WHEN pv.product_snapshot ? 'coverImageKey' THEN pv.product_snapshot->>'coverImageKey' ELSE p.cover_image_key END AS cover_image_key, p.created_at, pv.id AS version_id,
              pv.version_label, pv.major_version, pv.minor_version, pv.patch_version, pv.status AS version_status,
              (SELECT COUNT(*)::int FROM lessons l WHERE l.product_version_id = pv.id) AS lesson_count
       FROM products p
       LEFT JOIN LATERAL (
         SELECT id, major_version, minor_version, patch_version, status, product_snapshot
         FROM product_versions WHERE product_id = p.id
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1
       ) pv ON TRUE
       WHERE p.creator_id = $1 AND p.owner_type = 'creator'
         AND p.publication_status <> 'archived'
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
  // Creator monetization is not enabled yet. Creator drafts are stored as free placeholders;
  // paid pricing and publication are blocked until creator payouts are operational.
  const currencyCode = 'KES';
  const isFree = true;
  const priceMinor = 0;
  if (req.body.isFree === false || (req.body.priceMinor != null && Number(req.body.priceMinor) > 0)) {
    return res.status(403).json({ success: false, code: 'CREATOR_MONETIZATION_UNAVAILABLE', message: 'Creator monetization is coming soon. You can prepare and save drafts, but creator products cannot be priced, published or sold yet.' });
  }

  if (title.length < 4 || title.length > 220) {
    return res.status(400).json({ success: false, message: 'Tutorial title must be between 4 and 220 characters.' });
  }
  if (shortDescription.length > 500 || description.length > 20000 || languageCode.length < 2 || languageCode.length > 12) {
    return res.status(400).json({ success: false, message: 'Check the description and language fields.' });
  }
  // Currency and price are intentionally fixed for unpublished creator drafts.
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
       (product_id, major_version, minor_version, patch_version, version_label, price_minor, currency_code, is_free, status, created_by, product_snapshot)
       VALUES ($1, 1, 0, 0, '1.0.0', $3, $4, $5, 'draft', $2, $6::jsonb)
       RETURNING id, major_version, minor_version, patch_version, status, is_free, price_minor, currency_code`,
      [product.id, req.user.id, priceMinor, currencyCode, isFree,
       JSON.stringify({ title, shortDescription:shortDescription || null, description:description || null,
         languageCode, coverImageKey:null, categories:categoryId ? (await client.query('SELECT id,name,slug FROM categories WHERE id=$1',[categoryId])).rows : [] })]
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
    await pool.query(
      `UPDATE product_versions SET product_snapshot=jsonb_set(COALESCE(product_snapshot,'{}'::jsonb),'{coverImageKey}',to_jsonb($2::text),TRUE),updated_at=NOW()
       WHERE id=$1 AND status='draft'`,
      [draft.version_id, uploaded.publicId]
    );
    await pool.query('UPDATE products SET updated_at=NOW() WHERE id=$1',[productId]);
    return res.json({ success: true, coverImage: { url: uploaded.url, width: uploaded.width, height: uploaded.height, format: uploaded.format } });
  } catch (error) {
    if (error.code === 'STORAGE_NOT_CONFIGURED') return res.status(503).json({ success: false, message: error.message });
    if (error.code === 'IMAGE_DIMENSIONS_TOO_SMALL') return res.status(400).json({ success: false, message: error.message });
    console.error('Creator tutorial cover upload failed:', error.message);
    return res.status(502).json({ success: false, message: 'The cover image could not be uploaded. Please try again.' });
  }
});

router.post('/:productId/submit', async (req, res) => {
  // Keep creator content private in draft state until creator monetization and
  // the payout arrangement are enabled by the platform.
  return res.status(403).json({
    success: false,
    code: 'CREATOR_MONETIZATION_UNAVAILABLE',
    message: 'Creator publishing is not enabled yet. Your tutorial remains saved as a private draft. We will notify you when creator monetization and payouts are ready.',
  });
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
