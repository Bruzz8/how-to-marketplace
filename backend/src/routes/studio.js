const express = require('express');
const crypto = require('crypto');
const { pool } = require('../config/database');
const { authenticate } = require('../middleware/authenticate');
const { deliveryUrl } = require('../lib/cloudinary');
const b2 = require('../lib/b2Storage');

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTENT_FORMATS = new Set(['rich_text', 'ebook_page', 'image_guide', 'video_lesson', 'audio_lesson', 'mixed']);
const NODE_TYPES = new Set(['doc','paragraph','text','heading','bulletList','orderedList','listItem','blockquote','hardBreak','horizontalRule','codeBlock','image','table','tableRow','tableCell','tableHeader']);
const MAX_DOCUMENT_BYTES = 1024 * 1024;
const MAX_NODES = 5000;
const MAX_DEPTH = 32;
const EMPTY_DOCUMENT = { type: 'doc', content: [{ type: 'paragraph' }] };

router.use(authenticate);

function isAdmin(user) {
  return user.roles.some(role => ['super_admin', 'platform_admin'].includes(role))
    && user.permissions.includes('company_products.manage');
}

async function accessibleDraft(productId, user) {
  const result = await pool.query(
    `SELECT p.id AS product_id, p.owner_type, p.creator_id,
            COALESCE(pv.product_snapshot->>'title', p.title) AS title,
            COALESCE(pv.product_snapshot->>'shortDescription', p.short_description) AS short_description,
            COALESCE(pv.product_snapshot->>'description', p.description) AS description,
            COALESCE(pv.product_snapshot->>'coverImageKey', p.cover_image_key) AS cover_image_key,
            cp.public_name AS publisher_name,
            COALESCE((pv.product_snapshot->'categories'->0->>'id')::uuid,
              (SELECT pc.category_id FROM product_categories pc WHERE pc.product_id=p.id ORDER BY pc.assigned_at LIMIT 1)) AS category_id,
            pv.id AS version_id, pv.status AS version_status,
            pv.major_version, pv.minor_version, pv.patch_version, pv.version_label,
            pv.studio_settings, pv.document_schema_version, pv.product_snapshot
     FROM products p
     JOIN LATERAL (
       SELECT id, status, major_version, minor_version, patch_version, version_label,
              studio_settings, document_schema_version, product_snapshot
       FROM product_versions
       WHERE product_id = p.id AND status = 'draft'
       ORDER BY major_version DESC, minor_version DESC, patch_version DESC
       LIMIT 1
     ) pv ON TRUE
     LEFT JOIN creator_profiles cp ON cp.id = p.creator_id
     WHERE p.id = $1
       AND (
         (p.owner_type = 'creator' AND cp.user_id = $2 AND cp.status = 'approved'
          AND 'creator' = ANY($3::varchar[]))
         OR
         (p.owner_type = 'company' AND p.creator_id IS NULL AND $4::boolean = TRUE)
       )
     LIMIT 1`,
    [productId, user.id, user.roles, isAdmin(user)]
  );
  return result.rows[0] || null;
}

function legacyTextDocument(value) {
  const text = typeof value === 'string' ? value : '';
  const paragraphs = text.split(/\r?\n/).map(line => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] }));
  return { type: 'doc', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] };
}

function validateDocument(document) {
  if (!document || typeof document !== 'object' || Array.isArray(document) || document.type !== 'doc') return 'The editor document must have a valid document root.';
  let count = 0;
  function walk(node, depth) {
    if (!node || typeof node !== 'object' || Array.isArray(node) || depth > MAX_DEPTH) return false;
    count += 1;
    if (count > MAX_NODES || !NODE_TYPES.has(node.type)) return false;
    if (node.text != null && (typeof node.text !== 'string' || node.text.length > 200000)) return false;
    if (node.attrs != null && (typeof node.attrs !== 'object' || Array.isArray(node.attrs))) return false;
    if (node.attrs?.textAlign != null && !['left','center','right','justify'].includes(node.attrs.textAlign)) return false;
    if (node.type === 'heading' && ![1,2,3].includes(Number(node.attrs?.level))) return false;
    if (node.type === 'image' && ((node.attrs?.alt != null && String(node.attrs.alt).length > 500)
        || (node.attrs?.title != null && String(node.attrs.title).length > 500))) return false;
    if (node.marks != null) {
      const safeMarks = new Set(['bold','italic','strike','underline','code','link','highlight','textStyle']);
      if (!Array.isArray(node.marks) || node.marks.some(mark => {
        if (!mark || typeof mark !== 'object' || !safeMarks.has(mark.type)) return true;
        if (mark.type === 'link') {
          const href = mark.attrs?.href;
          if (typeof href !== 'string' || href.length > 2048) return true;
          try { const url = new URL(href); if (!['https:', 'mailto:'].includes(url.protocol)) return true; }
          catch { return true; }
        }
        if (mark.type === 'textStyle') {
          if (mark.attrs?.color != null && !/^#[0-9a-f]{6}$/i.test(String(mark.attrs.color))) return true;
          if (mark.attrs?.fontFamily != null && !['Arial','Georgia','Verdana','Times New Roman','Trebuchet MS'].includes(mark.attrs.fontFamily)) return true;
          if (mark.attrs?.fontSize != null && !/^(12|14|16|18|22|28|36)px$/.test(String(mark.attrs.fontSize))) return true;
        }
        if (mark.type === 'highlight' && mark.attrs?.color != null
            && !/^#[0-9a-f]{6}$/i.test(String(mark.attrs.color))) return true;
        return false;
      })) return false;
    }
    if (node.type === 'image') {
      const src = node.attrs?.src;
      if (typeof src !== 'string' || src.length > 2048) return false;
      try { const url = new URL(src); if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com') return false; }
      catch { return false; }
    }
    if (node.content != null && (!Array.isArray(node.content) || node.content.length > MAX_NODES)) return false;
    return !node.content || node.content.every(child => walk(child, depth + 1));
  }
  if (!walk(document, 0)) return 'The document contains unsupported, oversized or deeply nested content.';
  if (Buffer.byteLength(JSON.stringify(document), 'utf8') > MAX_DOCUMENT_BYTES) return 'The document is too large. Split it into smaller lessons.';
  return null;
}

async function accessibleProductForManagement(client, productId, user) {
  const result = await client.query(
    `SELECT p.id AS product_id, p.owner_type, p.creator_id, p.publication_status,
            pv.id AS version_id, pv.major_version, pv.minor_version, pv.patch_version,
            pv.version_label, pv.status AS version_status, pv.price_minor,
            pv.currency_code, pv.is_free, pv.studio_settings, pv.document_schema_version,
            pv.product_snapshot
     FROM products p
     JOIN LATERAL (
       SELECT id, major_version, minor_version, patch_version, version_label, status,
              price_minor, currency_code, is_free, studio_settings, document_schema_version, product_snapshot
       FROM product_versions WHERE product_id = p.id
       ORDER BY major_version DESC, minor_version DESC, patch_version DESC LIMIT 1
     ) pv ON TRUE
     LEFT JOIN creator_profiles cp ON cp.id = p.creator_id
     WHERE p.id = $1 AND (
       (p.owner_type = 'creator' AND cp.user_id = $2 AND cp.status = 'approved'
        AND 'creator' = ANY($3::varchar[]))
       OR (p.owner_type = 'company' AND p.creator_id IS NULL AND $4::boolean = TRUE)
     )
     FOR UPDATE OF p`,
    [productId, user.id, user.roles, isAdmin(user)]
  );
  return result.rows[0] || null;
}

router.post('/products/:productId/versions', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid product ID is required.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const product = await accessibleProductForManagement(client, productId, req.user);
    if (!product) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'This product is not available in your workspace.' }); }
    if (product.publication_status === 'archived') { await client.query('ROLLBACK'); return res.status(409).json({ success: false, message: 'Archived products cannot be edited.' }); }
    if (product.version_status === 'draft') {
      await client.query('COMMIT');
      return res.json({ success: true, created: false, versionId: product.version_id, versionLabel: product.version_label || 'Draft' });
    }
    if (product.version_status !== 'published') { await client.query('ROLLBACK'); return res.status(409).json({ success: false, message: 'Only a published version can be used to start the next version.' }); }

    const nextMajor = Number(product.major_version) + 1;
    const versionResult = await client.query(
      `INSERT INTO product_versions
         (product_id, major_version, minor_version, patch_version, version_label,
          price_minor, currency_code, is_free, status, created_by, studio_settings, document_schema_version, product_snapshot)
       VALUES ($1,$2,0,0,$3,$4,$5,$6,'draft',$7,$8::jsonb,$9,$10::jsonb)
       RETURNING id, version_label`,
      [productId, nextMajor, `${nextMajor}.0.0`, product.price_minor,
       product.currency_code, product.is_free, req.user.id,
       JSON.stringify(product.studio_settings || {}), product.document_schema_version || 1,
       JSON.stringify(product.product_snapshot || { title: product.title, shortDescription: product.short_description,
         description: product.description, coverImageKey: product.cover_image_key, languageCode: 'en', categories: [] })]
    );
    const nextVersion = versionResult.rows[0];
    const lessons = await client.query(
      `SELECT id, title, introduction, lesson_type, content, display_order, estimated_minutes,
              is_preview, content_document, content_schema_version, content_format, source_file_key
       FROM lessons WHERE product_version_id = $1 ORDER BY display_order, created_at`,
      [product.version_id]
    );
    const lessonMap = new Map();
    for (const lesson of lessons.rows) {
      const copied = await client.query(
        `INSERT INTO lessons
           (product_version_id, title, introduction, lesson_type, content, display_order,
            estimated_minutes, is_preview, content_document, content_schema_version,
            content_format, source_file_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12) RETURNING id`,
        [nextVersion.id, lesson.title, lesson.introduction, lesson.lesson_type, lesson.content,
         lesson.display_order, lesson.estimated_minutes, lesson.is_preview,
         JSON.stringify(lesson.content_document || EMPTY_DOCUMENT), lesson.content_schema_version || 1,
         lesson.content_format || 'rich_text', lesson.source_file_key]
      );
      lessonMap.set(lesson.id, copied.rows[0].id);
    }
    const assets = await client.query(
      `SELECT lesson_id, uploaded_by, asset_kind, storage_provider, storage_key, original_filename,
              detected_content_type, size_bytes, checksum_sha256, processing_status,
              is_source_original, metadata
       FROM studio_assets WHERE product_version_id = $1 ORDER BY created_at`,
      [product.version_id]
    );
    for (const asset of assets.rows) {
      await client.query(
        `INSERT INTO studio_assets
           (product_id, product_version_id, lesson_id, uploaded_by, asset_kind, storage_provider,
            storage_key, original_filename, detected_content_type, size_bytes, checksum_sha256,
            processing_status, is_source_original, metadata)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)`,
        [productId, nextVersion.id, asset.lesson_id ? lessonMap.get(asset.lesson_id) || null : null,
         asset.uploaded_by, asset.asset_kind, asset.storage_provider, asset.storage_key,
         asset.original_filename, asset.detected_content_type, asset.size_bytes, asset.checksum_sha256,
         asset.processing_status, asset.is_source_original, JSON.stringify(asset.metadata || {})]
      );
    }
    await client.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1,'user','product.version_draft_created','product',$2,
               'Publisher created a new editable major version from the latest published version',$3::jsonb)`,
      [req.user.id, productId, JSON.stringify({ previousVersionId: product.version_id, versionId: nextVersion.id, versionLabel: nextVersion.version_label })]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, created: true, versionId: nextVersion.id, versionLabel: nextVersion.version_label });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('Product version draft creation failed:', error.message);
    return res.status(503).json({ success: false, message: 'A new product version could not be created.' });
  } finally { if (client) client.release(); }
});

router.delete('/products/:productId', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid product ID is required.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const product = await accessibleProductForManagement(client, productId, req.user);
    if (!product) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'This product is not available in your workspace.' }); }
    if (product.publication_status === 'archived') { await client.query('COMMIT'); return res.json({ success: true, archived: true, alreadyArchived: true }); }
    await client.query(`UPDATE products SET publication_status = 'archived', updated_at = NOW() WHERE id = $1`, [productId]);
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, before_data, after_data)
       VALUES ($1,'user','product.archived_by_publisher','product',$2,
               'Publisher removed product from the public catalogue while retaining historical versions and purchases',
               $3::jsonb,$4::jsonb)`,
      [req.user.id, productId, JSON.stringify({ publicationStatus: product.publication_status, versionId: product.version_id }),
       JSON.stringify({ publicationStatus: 'archived', preservesPurchaseAccess: true })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, archived: true, removedFromCatalogue: true, historicalPurchasesPreserved: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('Product archival failed:', error.message);
    return res.status(503).json({ success: false, message: 'The product could not be removed from the catalogue.' });
  } finally { if (client) client.release(); }
});

router.get('/products/:productId', async (req, res) => {
  const { productId } = req.params;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid product ID is required.' });
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'An editable product draft was not found.' });
    const lessons = await pool.query(
      `SELECT id, title, introduction, lesson_type, content, content_document,
              content_schema_version, content_format, display_order,
              estimated_minutes, is_preview, updated_at
       FROM lessons WHERE product_version_id = $1 ORDER BY display_order`,
      [product.version_id]
    );
    const versionsResult = await pool.query(
      `SELECT id, major_version, minor_version, patch_version, version_label,
              status, price_minor, currency_code, is_free, published_at, created_at, product_snapshot
       FROM product_versions WHERE product_id = $1
       ORDER BY major_version DESC, minor_version DESC, patch_version DESC, created_at DESC`,
      [productId]
    );
    let coverImageUrl = null;
    if (product.cover_image_key) { try { coverImageUrl = deliveryUrl(product.cover_image_key); } catch { /* cover remains unavailable until storage is configured */ } }
    const lessonRows = lessons.rows.map(lesson => {
      const doc = lesson.content_document;
      const isEmptyDefault = !doc || (doc.type === 'doc' && Array.isArray(doc.content)
        && doc.content.length === 1 && doc.content[0]?.type === 'paragraph'
        && (!doc.content[0].content || doc.content[0].content.length === 0));
      return { ...lesson, content_document: isEmptyDefault && lesson.content ? legacyTextDocument(lesson.content) : (doc || EMPTY_DOCUMENT) };
    });
    return res.json({ success: true, versions: versionsResult.rows, product: {
      id: product.product_id, title: product.title, shortDescription: product.short_description,
      description: product.description, coverImageKey: product.cover_image_key,
      coverImageUrl, categoryId: product.category_id,
      productSnapshot: product.product_snapshot || {}, languageCode: product.product_snapshot?.languageCode || 'en',
      ownerType: product.owner_type, publisherName: product.owner_type === 'company' ? 'YB TECH COMPANY' : product.publisher_name, versionId: product.version_id,
      versionLabel: product.version_label, majorVersion: product.major_version, minorVersion: product.minor_version, patchVersion: product.patch_version, versionStatus: product.version_status,
      studioSettings: product.studio_settings || {}, documentSchemaVersion: product.document_schema_version,
    }, lessons: lessonRows });
  } catch (error) {
    console.error('Studio project load failed:', error.message);
    return res.status(503).json({ success: false, message: 'The Studio project could not be loaded.' });
  }
});

router.post('/products/:productId/lessons', async (req, res) => {
  const { productId } = req.params;
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const format = CONTENT_FORMATS.has(req.body.contentFormat) ? req.body.contentFormat : 'rich_text';
  const introduction = typeof req.body.introduction === 'string' ? req.body.introduction.trim() : '';
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid product ID is required.' });
  if (title.length < 2 || title.length > 220 || introduction.length > 5000) return res.status(400).json({ success: false, message: 'Check the lesson title and introduction.' });
  const document = { type: 'doc', content: [{ type: 'paragraph' }] };
  let client;
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'An editable product draft was not found.' });
    client = await pool.connect();
    await client.query('BEGIN');
    const locked = await client.query("SELECT id FROM product_versions WHERE id = $1 AND product_id = $2 AND status = 'draft' FOR UPDATE", [product.version_id, productId]);
    if (!locked.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ success: false, message: 'This product version is no longer editable.' }); }
    const result = await client.query(
      "INSERT INTO lessons (product_version_id, title, introduction, lesson_type, content, content_document, content_schema_version, content_format, display_order) " +
      "SELECT pv.id, $2, NULLIF($3, ''), 'mixed', '', $4::jsonb, 1, $5, COALESCE(MAX(l.display_order), 0) + 1 " +
      "FROM product_versions pv LEFT JOIN lessons l ON l.product_version_id = pv.id " +
      "WHERE pv.id = $1 AND pv.status = 'draft' GROUP BY pv.id " +
      "RETURNING id, title, introduction, content_document, content_schema_version, content_format, display_order, updated_at",
      [product.version_id, title, introduction, JSON.stringify(document), format]
    );
    if (!result.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ success: false, message: 'This product version is no longer editable.' }); }
    await client.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    await client.query('COMMIT');
    return res.status(201).json({ success: true, lesson: result.rows[0] });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('Studio lesson creation failed:', error.message);
    return res.status(503).json({ success: false, message: 'The lesson could not be created.' });
  } finally {
    if (client) client.release();
  }
});

router.put('/products/:productId/lessons/:lessonId/document', async (req, res) => {
  const { productId, lessonId } = req.params;
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(lessonId)) return res.status(400).json({ success: false, message: 'Valid product and lesson IDs are required.' });
  const document = req.body.document;
  const validationError = validateDocument(document);
  if (validationError) return res.status(400).json({ success: false, message: validationError });
  const format = CONTENT_FORMATS.has(req.body.contentFormat) ? req.body.contentFormat : 'rich_text';
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const introduction = typeof req.body.introduction === 'string' ? req.body.introduction.trim() : '';
  if (title.length < 2 || title.length > 220 || introduction.length > 5000) return res.status(400).json({ success: false, message: 'Check the lesson title and introduction.' });
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'An editable product draft was not found.' });
    const result = await pool.query(
      `UPDATE lessons
       SET title = $1, introduction = NULLIF($2, ''), content_document = $3::jsonb,
           content_schema_version = 1, content_format = $4, editor_updated_by = $5, updated_at = NOW()
       WHERE id = $6 AND product_version_id = $7
         AND EXISTS (SELECT 1 FROM product_versions pv WHERE pv.id = $7 AND pv.status = 'draft')
       RETURNING id, title, introduction, content_document, content_schema_version, content_format, display_order, updated_at`,
      [title, introduction, JSON.stringify(document), format, req.user.id, lessonId, product.version_id]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Lesson not found in this editable product version.' });
    await pool.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    return res.json({ success: true, lesson: result.rows[0] });
  } catch (error) {
    console.error('Studio document save failed:', error.message);
    return res.status(503).json({ success: false, message: 'Your changes could not be saved. Keep the local draft and retry.' });
  }
});

router.patch('/products/:productId/lessons/reorder', async (req, res) => {
  const { productId } = req.params;
  const lessonIds = req.body.lessonIds;
  if (!UUID_PATTERN.test(productId) || !Array.isArray(lessonIds) || lessonIds.length > 500
      || lessonIds.some(id => typeof id !== 'string' || !UUID_PATTERN.test(id))
      || new Set(lessonIds).size !== lessonIds.length) {
    return res.status(400).json({ success: false, message: 'Provide a valid ordered list of unique lesson IDs.' });
  }
  const client = await pool.connect();
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'An editable product draft was not found.' });
    await client.query('BEGIN');
    const lockedVersion = await client.query("SELECT id FROM product_versions WHERE id = $1 AND product_id = $2 AND status = 'draft' FOR UPDATE", [product.version_id, productId]);
    if (!lockedVersion.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ success: false, message: 'This product version is no longer editable.' }); }
    const existing = await client.query('SELECT id FROM lessons WHERE product_version_id = $1 FOR UPDATE', [product.version_id]);
    if (existing.rowCount !== lessonIds.length || existing.rows.some(row => !lessonIds.includes(row.id))) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'The lesson list changed. Refresh the Studio and try again.' });
    }
    await client.query('UPDATE lessons SET display_order = display_order + 10000 WHERE product_version_id = $1', [product.version_id]);
    for (let index = 0; index < lessonIds.length; index += 1) {
      await client.query('UPDATE lessons SET display_order = $1, updated_at = NOW() WHERE id = $2 AND product_version_id = $3', [index + 1, lessonIds[index], product.version_id]);
    }
    await client.query('UPDATE products SET updated_at = NOW() WHERE id = $1', [productId]);
    await client.query('COMMIT');
    return res.json({ success: true, lessonIds });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Studio lesson reorder failed:', error.message);
    return res.status(503).json({ success: false, message: 'Lessons could not be reordered.' });
  } finally {
    client.release();
  }
});

router.patch('/products/:productId/metadata', async (req, res) => {
  const { productId } = req.params;
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const shortDescription = typeof req.body.shortDescription === 'string' ? req.body.shortDescription.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const languageCode = typeof req.body.languageCode === 'string' ? req.body.languageCode.trim().toLowerCase() : 'en';
  const hasCategoryUpdate = Object.prototype.hasOwnProperty.call(req.body, 'categoryId');
  const categoryId = typeof req.body.categoryId === 'string' && req.body.categoryId.trim() ? req.body.categoryId.trim() : null;
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid product ID is required.' });
  if (title.length < 4 || title.length > 220 || shortDescription.length > 500 || description.length > 20000
      || languageCode.length < 2 || languageCode.length > 12 || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(languageCode)) {
    return res.status(400).json({ success: false, message: 'Check the title, description and language fields.' });
  }
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'An editable product draft was not found.' });
    if (hasCategoryUpdate && categoryId) {
      if (!UUID_PATTERN.test(categoryId)) return res.status(400).json({ success: false, message: 'Choose a valid product category.' });
      const category = await pool.query('SELECT id FROM categories WHERE id = $1 AND is_active = TRUE', [categoryId]);
      if (!category.rowCount) return res.status(400).json({ success: false, message: 'Choose an active product category.' });
    }
    const categories = hasCategoryUpdate
      ? (categoryId ? (await pool.query('SELECT id,name,slug FROM categories WHERE id=$1 AND is_active=TRUE',[categoryId])).rows : [])
      : (product.product_snapshot?.categories || []);
    if (hasCategoryUpdate && categoryId && !categories.length) return res.status(400).json({ success:false,message:'Choose an active product category.' });
    const snapshot = { ...(product.product_snapshot || {}), title, shortDescription:shortDescription || null,
      description:description || null, languageCode, categories };
    const saved = await pool.query(
      `UPDATE product_versions SET product_snapshot=$1::jsonb, updated_at=NOW()
       WHERE id=$2 AND product_id=$3 AND status='draft' RETURNING id`,
      [JSON.stringify(snapshot), product.version_id, productId]
    );
    if (!saved.rowCount) return res.status(409).json({success:false,message:'This product version is no longer editable.'});
    await pool.query('UPDATE products SET updated_at=NOW() WHERE id=$1',[productId]);
    return res.json({success:true,product:{id:productId,title,short_description:shortDescription || null,description:description || null,language_code:languageCode,category_id:hasCategoryUpdate?categoryId:product.category_id}});
  } catch (error) {
    console.error('Studio product metadata save failed:', error.message);
    return res.status(503).json({ success: false, message: 'Product details could not be saved.' });
  }
});

router.patch('/products/:productId/settings', async (req, res) => {
  const { productId } = req.params;
  const settings = req.body.settings;
  if (!UUID_PATTERN.test(productId) || !settings || typeof settings !== 'object' || Array.isArray(settings)
      || Buffer.byteLength(JSON.stringify(settings), 'utf8') > 30000) {
    return res.status(400).json({ success: false, message: 'Valid Studio settings are required.' });
  }
  const allowed = ['coverDesign', 'watermark', 'publisher', 'reader', 'brandKit', 'format'];
  if (Object.keys(settings).some(key => !allowed.includes(key))) return res.status(400).json({ success: false, message: 'The settings contain unsupported fields.' });
  if (settings.format != null && !['ebook','step_by_step','video_course','image_guide','mixed'].includes(settings.format)) return res.status(400).json({ success: false, message: 'Choose a supported Studio project format.' });
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'An editable product draft was not found.' });
    const merged = { ...(product.studio_settings || {}), ...settings };
    const result = await pool.query(
      `UPDATE product_versions SET studio_settings = $1::jsonb, updated_at = NOW()
       WHERE id = $2 AND product_id = $3 AND status = 'draft' RETURNING studio_settings`,
      [JSON.stringify(merged), product.version_id, productId]
    );
    if (!result.rowCount) return res.status(409).json({ success: false, message: 'This product version is no longer editable.' });
    return res.json({ success: true, settings: result.rows[0].studio_settings });
  } catch (error) {
    console.error('Studio settings save failed:', error.message);
    return res.status(503).json({ success: false, message: 'Studio settings could not be saved.' });
  }
});


function detectStudioMedia(buffer, declaredType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  const signatures = [
    { type: 'image/jpeg', kind: 'image', ok: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
    { type: 'image/png', kind: 'image', ok: b => b.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])) },
    { type: 'image/webp', kind: 'image', ok: b => b.toString('ascii',0,4) === 'RIFF' && b.toString('ascii',8,12) === 'WEBP' },
    { type: 'video/mp4', kind: 'video', ok: b => b.toString('ascii',4,8) === 'ftyp' },
    { type: 'video/webm', kind: 'video', ok: b => b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])) },
    { type: 'application/pdf', kind: 'document', ok: b => b.subarray(0,5).toString('ascii') === '%PDF-' },
  ];
  return signatures.find(item => item.type === declaredType && item.ok(buffer)) || null;
}

router.post('/products/:productId/assets/authorize', async (req, res) => {
  const productId = req.params.productId;
  const body = req.body || {};
  const fileName = typeof body.fileName === 'string' ? body.fileName.replace(/[\\/\r\n\0]/g, '').slice(0, 180) : '';
  const contentType = String(body.contentType || '').toLowerCase();
  const size = Number(body.size);
  const lessonId = body.lessonId || null;
  const kind = contentType === 'application/pdf' ? 'document' : contentType.startsWith('video/') ? 'video' : contentType.startsWith('image/') ? 'image' : null;
  const allowed = kind === 'video' ? ['video/mp4','video/webm'] : kind === 'document' ? ['application/pdf'] : ['image/jpeg','image/png','image/webp'];
  const maximum = kind === 'video' ? 500 * 1024 * 1024 : kind === 'document' ? 40 * 1024 * 1024 : 15 * 1024 * 1024;
  if (!UUID_PATTERN.test(productId) || !kind || !allowed.includes(contentType) || !Number.isSafeInteger(size) || size < 12 || size > maximum || (lessonId && !UUID_PATTERN.test(lessonId))) {
    return res.status(400).json({ success: false, message: 'Choose a JPEG/PNG/WebP image up to 15 MB, MP4/WebM video up to 500 MB, or PDF eBook up to 40 MB.' });
  }
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'An editable product draft was not found.' });
    if (lessonId) {
      const lesson = await pool.query('SELECT id FROM lessons WHERE id = $1 AND product_version_id = $2', [lessonId, product.version_id]);
      if (!lesson.rowCount) return res.status(404).json({ success: false, message: 'The selected lesson was not found in this draft.' });
    }
    const recent = await pool.query(
      "SELECT (SELECT COUNT(*) FROM studio_assets WHERE uploaded_by = $1 AND created_at > NOW() - INTERVAL '1 hour') + (SELECT COUNT(*) FROM studio_upload_sessions WHERE uploaded_by = $1 AND status = 'pending' AND created_at > NOW() - INTERVAL '1 hour') AS uploads, (SELECT COALESCE(SUM(size_bytes),0) FROM studio_assets WHERE uploaded_by = $1 AND created_at > NOW() - INTERVAL '1 hour') + (SELECT COALESCE(SUM(expected_size),0) FROM studio_upload_sessions WHERE uploaded_by = $1 AND status = 'pending' AND created_at > NOW() - INTERVAL '1 hour') AS bytes",
      [req.user.id]
    );
    if (Number(recent.rows[0]?.uploads || 0) >= 100 || Number(recent.rows[0]?.bytes || 0) + size > 2 * 1024 * 1024 * 1024) {
      return res.status(429).json({ success: false, message: 'Your Studio allowance is 100 files or 2 GB per rolling hour.' });
    }
    const uploadId = crypto.randomUUID();
    const key = b2.createObjectKey(productId, uploadId, fileName || 'studio-upload');
    const multipartId = await b2.beginMultipartUpload({
      key, contentType,
      metadata: { productid: productId, uploadsessionid: uploadId, uploadedby: req.user.id, expectedsize: String(size) },
    });
    try {
      const session = await pool.query(
        "INSERT INTO studio_upload_sessions (id, product_id, product_version_id, lesson_id, uploaded_by, public_id, resource_type, detected_content_type, original_filename, expected_size, upload_timestamp, status, expires_at, b2_multipart_upload_id, b2_object_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending',NOW() + INTERVAL '2 hours',$12,$13) RETURNING id",
        [uploadId, productId, product.version_id, lessonId, req.user.id, uploadId, kind, contentType, fileName || 'studio-upload', size, Math.floor(Date.now()/1000), multipartId, key]
      );
      const chunkSize = Math.max(b2.PART_SIZE, Math.ceil(size / b2.MAX_PARTS));
      return res.status(201).json({ success: true, uploadId: session.rows[0].id, chunkSize, expectedSize: size, provider: 'filebase_s3' });
    } catch (dbError) {
      await b2.abortMultipartUpload({ key, uploadId: multipartId }).catch(() => {});
      throw dbError;
    }
  } catch (error) {
    console.error('Studio Filebase multipart authorization failed:', error.message);
    return res.status(503).json({ success: false, message: error.code === 'STORAGE_NOT_CONFIGURED' ? 'Private media storage is not configured.' : 'A secure upload could not be authorized.' });
  }
});

router.post('/products/:productId/assets/:uploadId/parts/:partNumber/sign', async (req, res) => {
  const { productId, uploadId } = req.params;
  const partNumber = Number(req.params.partNumber);
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(uploadId) || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > b2.MAX_PARTS) {
    return res.status(400).json({ success: false, message: 'Valid upload and part identifiers are required.' });
  }
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'The editable product draft was not found.' });
    const found = await pool.query(
      "SELECT b2_object_key, b2_multipart_upload_id, expected_size FROM studio_upload_sessions WHERE id=$1 AND product_id=$2 AND product_version_id=$3 AND uploaded_by=$4 AND status='pending' AND expires_at>NOW()",
      [uploadId, productId, product.version_id, req.user.id]
    );
    if (!found.rowCount) return res.status(404).json({ success: false, message: 'This upload session has expired or is unavailable.' });
    const chunkSize = Math.max(b2.PART_SIZE, Math.ceil(Number(found.rows[0].expected_size) / b2.MAX_PARTS));
    const partCount = Math.ceil(Number(found.rows[0].expected_size) / chunkSize);
    if (partNumber > partCount) return res.status(400).json({ success: false, message: 'This part number is outside the upload size.' });
    const url = await b2.presignUploadPart({ key: found.rows[0].b2_object_key, uploadId: found.rows[0].b2_multipart_upload_id, partNumber });
    return res.json({ success: true, url, partNumber, expiresIn: 900 });
  } catch (error) {
    console.error('Studio Filebase part signing failed:', error.message);
    return res.status(503).json({ success: false, message: 'A secure upload part URL could not be created.' });
  }
});

router.post('/products/:productId/assets/:uploadId/cancel', async (req, res) => {
  const { productId, uploadId } = req.params;
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(uploadId)) return res.status(400).json({ success: false, message: 'Valid upload identifiers are required.' });
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'The editable product draft was not found.' });
    const found = await pool.query(
      "SELECT b2_object_key,b2_multipart_upload_id FROM studio_upload_sessions WHERE id=$1 AND product_id=$2 AND product_version_id=$3 AND uploaded_by=$4 AND status='pending'",
      [uploadId, productId, product.version_id, req.user.id]
    );
    if (!found.rowCount) return res.json({ success: true, cancelled: false });
    await b2.abortMultipartUpload({ key: found.rows[0].b2_object_key, uploadId: found.rows[0].b2_multipart_upload_id }).catch(error => {
      // A completed multipart upload no longer has an active upload ID.
      // Treat Filebase's NoSuchUpload response as an already-finished cleanup.
      if (error.code !== 'NoSuchUpload' && error.status !== 404) throw error;
    });
    await pool.query("UPDATE studio_upload_sessions SET status='expired',updated_at=NOW() WHERE id=$1", [uploadId]);
    return res.json({ success: true, cancelled: true });
  } catch (error) {
    console.error('Studio Filebase upload cancellation failed:', error.message);
    return res.status(503).json({ success: false, message: 'The upload session could not be cancelled.' });
  }
});

router.post('/products/:productId/assets/complete', async (req, res) => {
  const productId = req.params.productId;
  const { uploadId, parts } = req.body || {};
  if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(uploadId || '') || !Array.isArray(parts) || !parts.length) {
    return res.status(400).json({ success: false, message: 'A valid Filebase multipart completion receipt is required.' });
  }
  let client;
  let completionStage = 'DRAFT_ACCESS_CHECK';
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'The editable product draft was not found.' });
    completionStage = 'DATABASE_TRANSACTION_START';
    client = await pool.connect();
    await client.query('BEGIN');
    completionStage = 'UPLOAD_SESSION_LOOKUP';
    const found = await client.query("SELECT * FROM studio_upload_sessions WHERE id=$1 AND product_id=$2 AND product_version_id=$3 AND uploaded_by=$4 FOR UPDATE", [uploadId, productId, product.version_id, req.user.id]);
    const session = found.rows[0];
    if (!session) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'This upload session is unavailable.' }); }
    if (session.status === 'completed') {
      const existing = await client.query('SELECT id,lesson_id,asset_kind,original_filename,detected_content_type,size_bytes,processing_status,created_at FROM studio_assets WHERE upload_session_id=$1', [uploadId]);
      await client.query('COMMIT');
      if (!existing.rowCount) return res.status(409).json({ success: false, message: 'The completed upload record needs reconciliation.' });
      return res.json({ success: true, asset: existing.rows[0], idempotent: true, delivery: 'protected_delivery_pending' });
    }
    if (session.status !== 'pending' || new Date(session.expires_at).getTime() <= Date.now() || !session.b2_object_key || !session.b2_multipart_upload_id) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This upload session expired or is no longer active.' });
    }
    const chunkSize = Math.max(b2.PART_SIZE, Math.ceil(Number(session.expected_size) / b2.MAX_PARTS));
    const expectedParts = Math.ceil(Number(session.expected_size) / chunkSize);
    if (parts.length !== expectedParts || parts.some((part, index) => Number(part?.PartNumber) !== index + 1 || typeof part?.ETag !== 'string' || !/^"?[a-f0-9-]{16,80}"?$/i.test(part.ETag))) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'The uploaded parts are incomplete or have invalid ETags.' });
    }
    completionStage = 'FILEBASE_MULTIPART_FINALIZATION';
    await b2.completeMultipartUpload({ key: session.b2_object_key, uploadId: session.b2_multipart_upload_id, parts });
    completionStage = 'FILEBASE_OBJECT_RANGE_VERIFICATION';
    // One authenticated ranged GET verifies the object and returns its true
    // total size, content type, ETag and file signature in a single request.
    // This avoids relying on a separate HEAD request after multipart completion.
    const object = await b2.readObjectPrefix(session.b2_object_key, 16);
    completionStage = 'MEDIA_CONTENT_VALIDATION';
    const detected = detectStudioMedia(object.buffer, session.detected_content_type);
    if (!detected || Number(object.ContentLength) !== Number(session.expected_size) || String(object.ContentType || '').toLowerCase() !== String(session.detected_content_type).toLowerCase()) {
      await b2.deleteObject(session.b2_object_key).catch(() => {});
      await client.query("UPDATE studio_upload_sessions SET status='rejected',updated_at=NOW() WHERE id=$1", [uploadId]);
      await client.query('COMMIT');
      return res.status(400).json({ success: false, message: 'The stored file size or media type did not match the authorized upload.' });
    }
    completionStage = 'DATABASE_ASSET_INSERT';
    const inserted = await client.query(
      "INSERT INTO studio_assets (product_id,product_version_id,lesson_id,uploaded_by,upload_session_id,asset_kind,storage_provider,storage_key,original_filename,detected_content_type,size_bytes,processing_status,is_source_original,metadata) VALUES ($1,$2,$3,$4,$5,$6,'filebase_s3',$7,$8,$9,$10,'ready',TRUE,$11::jsonb) RETURNING id,lesson_id,asset_kind,original_filename,detected_content_type,size_bytes,processing_status,created_at",
      [productId,product.version_id,session.lesson_id,req.user.id,uploadId,session.resource_type,session.b2_object_key,session.original_filename,session.detected_content_type,session.expected_size,JSON.stringify({ provider:'filebase_s3', etag:object.ETag || null, versionId:object.VersionId || null })]
    );
    completionStage = 'DATABASE_SESSION_FINALIZATION';
    await client.query("UPDATE studio_upload_sessions SET status='completed',updated_at=NOW() WHERE id=$1", [uploadId]);
    completionStage = 'DATABASE_COMMIT';
    await client.query('COMMIT');
    return res.status(201).json({ success: true, asset: inserted.rows[0], delivery: 'protected_delivery_pending', message: 'Media stored in the private Filebase bucket. Buyer delivery remains disabled until purchase-authorized reader delivery is completed.' });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    const diagnosticCode = String(error.code || error.name || 'UNKNOWN_ERROR').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80) || 'UNKNOWN_ERROR';
    const diagnosticStatus = Number.isInteger(error.status) ? error.status : null;
    console.error('Studio Filebase multipart completion failed:', JSON.stringify({
      stage: completionStage,
      code: diagnosticCode,
      status: diagnosticStatus,
      message: String(error.message || 'Unknown error').slice(0, 500),
    }));
    return res.status(503).json({
      success: false,
      code: 'MEDIA_REGISTRATION_FAILED',
      stage: completionStage,
      diagnostic: diagnosticCode,
      message: `Media registration failed at ${completionStage} (${diagnosticCode}). Retry once; if it persists, share this diagnostic with support.`,
    });
  } finally { if (client) client.release(); }
});
router.post('/products/:productId/assets', async (req, res) => {
  const { productId } = req.params;
  const buffer = req.body;
  const declaredType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const filename = String(req.headers['x-file-name'] || 'upload').replace(/[\\/\r\n\0]/g, '').slice(0, 180);
  if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid product ID is required.' });
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > 25 * 1024 * 1024) {
    return res.status(413).json({ success: false, message: 'Choose a non-empty image or video up to 25 MB.' });
  }
  const detected = detectStudioMedia(buffer, declaredType);
  if (!detected) return res.status(415).json({ success: false, message: 'Only verified JPEG, PNG, WebP, MP4 and WebM media files are accepted.' });
  let uploaded;
  try {
    const product = await accessibleDraft(productId, req.user);
    if (!product) return res.status(404).json({ success: false, message: 'An editable product draft was not found.' });
    const recent = await pool.query(
      `SELECT COUNT(*)::int AS uploads, COALESCE(SUM(size_bytes), 0)::bigint AS bytes
       FROM studio_assets WHERE uploaded_by = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
      [req.user.id]
    );
    // Higher per-user allowance; per-file request size remains bounded by the
    // Cloudflare Worker proxy until direct chunked uploads are enabled.
    if (Number(recent.rows[0]?.uploads || 0) >= 100
        || Number(recent.rows[0]?.bytes || 0) + buffer.length > 2 * 1024 * 1024 * 1024) {
      return res.status(429).json({ success: false, message: 'Your Studio allowance is 100 files or 2 GB per rolling hour. Please try again later.' });
    }
    uploaded = await uploadAuthenticatedStudioMedia(buffer, detected.type, productId, detected.kind);
    const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
    const result = await pool.query(
      `INSERT INTO studio_assets
         (product_id, product_version_id, uploaded_by, asset_kind, storage_provider,
          storage_key, original_filename, detected_content_type, size_bytes,
          checksum_sha256, processing_status, is_source_original, metadata)
       VALUES ($1,$2,$3,$4,'cloudinary',$5,$6,$7,$8,$9,'ready',TRUE,$10::jsonb)
       RETURNING id, asset_kind, original_filename, detected_content_type, size_bytes, processing_status, created_at`,
      [productId, product.version_id, req.user.id, detected.kind,
       `${uploaded.resourceType}/authenticated/${uploaded.publicId}`,
       filename || 'upload', detected.type, uploaded.bytes, checksum,
       JSON.stringify({ resourceType: uploaded.resourceType, format: uploaded.format,
         width: uploaded.width, height: uploaded.height, duration: uploaded.duration })]
    );
    return res.status(201).json({
      success: true,
      asset: result.rows[0],
      delivery: 'protected_delivery_pending',
      message: 'Media stored as a private authenticated asset. Buyer delivery will remain unavailable until purchase-authorized reader delivery is completed.',
    });
  } catch (error) {
    if (uploaded) {
      try { await deleteAuthenticatedStudioMedia(uploaded.resourceType, uploaded.publicId); }
      catch (cleanupError) { console.error('Studio orphaned private asset cleanup failed:', cleanupError.message); }
    }
    console.error('Studio private media upload failed:', error.message);
    const status = error.code === 'STORAGE_NOT_CONFIGURED' ? 503
      : error.code === 'STORAGE_UPLOAD_FAILED' ? 502 : 503;
    return res.status(status).json({ success: false, message: 'The private media upload could not be completed.' });
  }
});

router.validateDocument = validateDocument;
router.detectStudioMedia = detectStudioMedia;
module.exports = router;
