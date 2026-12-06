const express = require('express');
const { pool } = require('../config/database');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');

const router = express.Router();
const adminRoles = ['super_admin', 'platform_admin', 'content_moderator', 'customer_support', 'finance_admin', 'analytics_viewer'];
const DOCUMENT_TYPES = new Set(['terms_of_service', 'privacy_policy', 'creator_agreement', 'content_policy', 'cookie_policy', 'refund_policy']);
const LANGUAGE_PATTERN = /^[a-z]{2,12}(?:-[a-z0-9]{2,8})?$/i;

router.get('/:documentType', async (req, res) => {
  const documentType = String(req.params.documentType || '');
  const language = typeof req.query.language === 'string' && LANGUAGE_PATTERN.test(req.query.language) ? req.query.language.toLowerCase() : 'en';
  if (!DOCUMENT_TYPES.has(documentType)) return res.status(404).json({ success: false, message: 'Legal document not found.' });
  try {
    const result = await pool.query(
      `SELECT id, document_type, version, language_code, title, content, published_at
       FROM legal_documents
       WHERE document_type = $1 AND status = 'published'
         AND language_code IN ($2, 'en')
       ORDER BY CASE WHEN language_code = $2 THEN 0 ELSE 1 END, published_at DESC
       LIMIT 1`,
      [documentType, language]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'This legal document has not been published yet.' });
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    return res.json({ success: true, document: result.rows[0] });
  } catch (error) {
    console.error('Public legal document lookup failed:', error.message);
    return res.status(503).json({ success: false, message: 'Legal documents are temporarily unavailable.' });
  }
});

const admin = express.Router();
admin.use(authenticate, requireRole(...adminRoles), requirePermission('platform.settings.manage'));

admin.get('/documents', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, document_type, version, language_code, title, status, published_at, created_at
       FROM legal_documents ORDER BY document_type, language_code, created_at DESC LIMIT 200`
    );
    return res.json({ success: true, documents: result.rows });
  } catch (error) {
    console.error('Admin legal document list failed:', error.message);
    return res.status(503).json({ success: false, message: 'Legal documents could not be loaded.' });
  }
});

admin.get('/documents/:documentId', async (req, res) => {
  const { documentId } = req.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(documentId)) return res.status(400).json({ success: false, message: 'A valid legal document is required.' });
  try {
    const result = await pool.query(
      `SELECT id, document_type, version, language_code, title, content, status
       FROM legal_documents WHERE id = $1 LIMIT 1`, [documentId]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Legal document not found.' });
    return res.json({ success: true, document: result.rows[0] });
  } catch (error) {
    console.error('Admin legal document detail failed:', error.message);
    return res.status(503).json({ success: false, message: 'The legal document could not be loaded.' });
  }
});

admin.post('/documents', async (req, res) => {
  const documentType = typeof req.body?.documentType === 'string' ? req.body.documentType : '';
  const version = typeof req.body?.version === 'string' ? req.body.version.trim() : '';
  const language = typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim().toLowerCase() : 'en';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!DOCUMENT_TYPES.has(documentType)) return res.status(400).json({ success: false, message: 'Choose a supported legal document type.' });
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(version)) return res.status(400).json({ success: false, message: 'Enter a document version up to 40 characters.' });
  if (!LANGUAGE_PATTERN.test(language)) return res.status(400).json({ success: false, message: 'Enter a valid language code.' });
  if (title.length < 3 || title.length > 220 || content.length < 50 || content.length > 100000) {
    return res.status(400).json({ success: false, message: 'Enter a title and document content (50–100,000 characters).' });
  }
  try {
    const result = await pool.query(
      `INSERT INTO legal_documents (document_type, version, language_code, title, content, status, created_by)
       VALUES ($1, $2, $3, $4, $5, 'draft', $6)
       RETURNING id, document_type, version, language_code, title, status, created_at`,
      [documentType, version, language, title, content, req.user.id]
    );
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'legal_document.draft_created', 'legal_document', $2, 'Legal document draft created', $3::jsonb)`,
      [req.user.id, result.rows[0].id, JSON.stringify({ documentType, version, language })]
    );
    return res.status(201).json({ success: true, document: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'That document type, version and language already exist.' });
    console.error('Legal document draft creation failed:', error.message);
    return res.status(503).json({ success: false, message: 'The legal document draft could not be saved.' });
  }
});

admin.patch('/documents/:documentId', async (req, res) => {
  const { documentId } = req.params;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(documentId)) return res.status(400).json({ success: false, message: 'A valid legal document is required.' });
  if (title.length < 3 || title.length > 220 || content.length < 50 || content.length > 100000) return res.status(400).json({ success: false, message: 'Enter a title and document content (50–100,000 characters).' });
  try {
    const result = await pool.query(
      `UPDATE legal_documents SET title = $2, content = $3
       WHERE id = $1 AND status = 'draft'
       RETURNING id, document_type, version, language_code, title, status, created_at`,
      [documentId, title, content]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Only an existing draft can be edited. Published documents require a new version.' });
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description)
       VALUES ($1, 'user', 'legal_document.draft_updated', 'legal_document', $2, 'Legal document draft updated')`,
      [req.user.id, documentId]
    );
    return res.json({ success: true, document: result.rows[0] });
  } catch (error) {
    console.error('Legal document draft update failed:', error.message);
    return res.status(503).json({ success: false, message: 'The legal document draft could not be updated.' });
  }
});

admin.post('/documents/:documentId/publish', async (req, res) => {
  const { documentId } = req.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(documentId)) return res.status(400).json({ success: false, message: 'A valid legal document is required.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query('SELECT id, document_type, language_code, status FROM legal_documents WHERE id = $1 FOR UPDATE', [documentId]);
    if (!current.rowCount || current.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Only a draft legal document can be published.' });
    }
    const document = current.rows[0];
    await client.query(
      `UPDATE legal_documents SET status = 'superseded'
       WHERE document_type = $1 AND language_code = $2 AND status = 'published'`,
      [document.document_type, document.language_code]
    );
    const published = await client.query(
      `UPDATE legal_documents SET status = 'published', published_at = NOW()
       WHERE id = $1 RETURNING id, document_type, version, language_code, title, status, published_at`,
      [documentId]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'legal_document.published', 'legal_document', $2, 'Legal document published and previous version superseded', $3::jsonb)`,
      [req.user.id, documentId, JSON.stringify({ documentType: document.document_type, language: document.language_code })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, document: published.rows[0] });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('Legal document publishing failed:', error.message);
    return res.status(503).json({ success: false, message: 'The legal document could not be published.' });
  } finally { client.release(); }
});

router.use('/admin', admin);
module.exports = router;
