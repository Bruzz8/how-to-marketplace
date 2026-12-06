const express = require('express');
const crypto = require('node:crypto');
const { hashAccessToken } = require('../lib/customerAccessTokens');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');

const COOKIE_NAME = 'howto_access';
const CONSENT_TYPES = new Set(['marketing_email', 'marketing_sms', 'analytics', 'personalization', 'optional_cookies']);
const REQUEST_TYPES = new Set(['access', 'correction', 'deletion', 'portability', 'restriction', 'objection', 'other']);
const REQUEST_STATUSES = new Set(['received', 'identity_verification', 'in_progress', 'completed', 'rejected', 'cancelled']);
const TERMINAL_REQUEST_STATUSES = new Set(['completed', 'rejected', 'cancelled']);

function readCookie(req) {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index >= 0 && part.slice(0, index).trim() === COOKIE_NAME) {
      try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}

function createPrivacyRouter(pool, { customerSession = false } = {}) {
  const router = express.Router();
  if (!customerSession) router.use(authenticate);

  async function getCustomerEmail(req) {
    const token = readCookie(req);
    if (!token) return '';
    const result = await pool.query(
      `SELECT customer_email FROM customer_access_sessions
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()
       LIMIT 1`,
      [hashAccessToken(token)]
    );
    return result.rows[0]?.customer_email || '';
  }

  router.get('/consents', async (req, res) => {
    if (!pool) return res.status(503).json({ success: false, message: 'Privacy settings are temporarily unavailable.' });
    try {
      const identity = customerSession ? await getCustomerEmail(req) : req.user.id;
      if (!identity) return res.status(401).json({ success: false, message: 'A verified customer access session or signed-in account is required.' });
      const result = await pool.query(
        customerSession
          ? `SELECT DISTINCT ON (consent_type) consent_type, consent_version, is_granted, collection_method, recorded_at
             FROM privacy_consents WHERE LOWER(customer_email) = LOWER($1)
             ORDER BY consent_type, recorded_at DESC`
          : `SELECT DISTINCT ON (consent_type) consent_type, consent_version, is_granted, collection_method, recorded_at
             FROM privacy_consents WHERE user_id = $1
             ORDER BY consent_type, recorded_at DESC`,
        [identity]
      );
      return res.json({ success: true, consents: result.rows });
    } catch (error) {
      console.error('Privacy consent lookup failed:', error.message);
      return res.status(503).json({ success: false, message: 'Privacy settings could not be loaded.' });
    }
  });

  router.post('/consents', async (req, res) => {
    const consentType = typeof req.body?.consentType === 'string' ? req.body.consentType : '';
    const consentVersion = typeof req.body?.consentVersion === 'string' ? req.body.consentVersion.trim() : '';
    const collectionMethod = typeof req.body?.collectionMethod === 'string' ? req.body.collectionMethod : 'settings';
    if (!CONSENT_TYPES.has(consentType) || typeof req.body?.isGranted !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Choose a valid consent category and explicit true/false choice.' });
    }
    if (!consentVersion || consentVersion.length > 40 || !['cookie_banner', 'account_settings', 'customer_settings', 'checkout'].includes(collectionMethod)) {
      return res.status(400).json({ success: false, message: 'Consent version or collection method is invalid.' });
    }
    if (!pool) return res.status(503).json({ success: false, message: 'Privacy settings are temporarily unavailable.' });
    try {
      const identity = customerSession ? await getCustomerEmail(req) : req.user.id;
      if (!identity) return res.status(401).json({ success: false, message: 'A verified customer access session or signed-in account is required.' });
      const result = await pool.query(
        customerSession
          ? `INSERT INTO privacy_consents (customer_email, consent_type, consent_version, is_granted, collection_method, ip_address, user_agent)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id, consent_type, consent_version, is_granted, recorded_at`
          : `INSERT INTO privacy_consents (user_id, consent_type, consent_version, is_granted, collection_method, ip_address, user_agent)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id, consent_type, consent_version, is_granted, recorded_at`,
        [identity, consentType, consentVersion, req.body.isGranted, collectionMethod, req.ip || null, String(req.get('user-agent') || '').slice(0, 1000) || null]
      );
      return res.status(201).json({ success: true, consent: result.rows[0] });
    } catch (error) {
      console.error('Privacy consent recording failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your privacy choice could not be saved.' });
    }
  });

  router.get('/requests', async (req, res) => {
    if (!pool) return res.status(503).json({ success: false, message: 'Privacy requests are temporarily unavailable.' });
    try {
      let result;
      if (customerSession) {
        const email = await getCustomerEmail(req);
        if (!email) return res.status(401).json({ success: false, message: 'A verified customer access session or signed-in account is required.' });
        result = await pool.query(
          `SELECT request_reference, request_type, status, description, resolution_notes,
                  received_at, due_at, completed_at
           FROM data_subject_requests
           WHERE LOWER(requester_email) = LOWER($1)
           ORDER BY received_at DESC LIMIT 100`,
          [email]
        );
      } else {
        const email = String(req.user.email || '');
        if (!email) return res.status(401).json({ success: false, message: 'A verified account email is required.' });
        result = await pool.query(
          `SELECT request_reference, request_type, status, description, resolution_notes,
                  received_at, due_at, completed_at
           FROM data_subject_requests
           WHERE user_id = $1 OR LOWER(requester_email) = LOWER($2)
           ORDER BY received_at DESC LIMIT 100`,
          [req.user.id, email]
        );
      }
      return res.json({ success: true, requests: result.rows });
    } catch (error) {
      console.error('Privacy request history failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your privacy request history could not be loaded.' });
    }
  });

  router.get('/requests/:reference', async (req, res) => {
    if (!/^HTP-[A-F0-9]{24}$/.test(String(req.params.reference || ''))) {
      return res.status(400).json({ success: false, message: 'A valid privacy request reference is required.' });
    }
    if (!pool) return res.status(503).json({ success: false, message: 'Privacy requests are temporarily unavailable.' });
    try {
      let result;
      if (customerSession) {
        const email = await getCustomerEmail(req);
        if (!email) return res.status(401).json({ success: false, message: 'A verified customer access session is required.' });
        result = await pool.query(
          `SELECT request_reference, request_type, status, description, resolution_notes,
                  received_at, due_at, completed_at
           FROM data_subject_requests
           WHERE request_reference = $1 AND LOWER(requester_email) = LOWER($2) LIMIT 1`,
          [req.params.reference, email]
        );
      } else {
        result = await pool.query(
          `SELECT request_reference, request_type, status, description, resolution_notes,
                  received_at, due_at, completed_at
           FROM data_subject_requests
           WHERE request_reference = $1 AND (user_id = $2 OR LOWER(requester_email) = LOWER($3)) LIMIT 1`,
          [req.params.reference, req.user.id, String(req.user.email || '')]
        );
      }
      if (!result.rowCount) return res.status(404).json({ success: false, message: 'Privacy request not found.' });
      return res.json({ success: true, request: result.rows[0] });
    } catch (error) {
      console.error('Privacy request detail failed:', error.message);
      return res.status(503).json({ success: false, message: 'The privacy request could not be loaded.' });
    }
  });

  router.post('/requests', async (req, res) => {
    const requestType = typeof req.body?.requestType === 'string' ? req.body.requestType : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (!REQUEST_TYPES.has(requestType)) return res.status(400).json({ success: false, message: 'Choose a valid privacy request type.' });
    if (description.length > 4000) return res.status(400).json({ success: false, message: 'Request details must not exceed 4,000 characters.' });
    if (!pool) return res.status(503).json({ success: false, message: 'Privacy requests are temporarily unavailable.' });
    try {
      let userId = null;
      let email = '';
      if (customerSession) email = await getCustomerEmail(req);
      else { userId = req.user.id; email = req.user.email; }
      if (!email) return res.status(401).json({ success: false, message: 'A verified customer access session or signed-in account is required.' });
      const reference = 'HTP-' + crypto.randomBytes(12).toString('hex').toUpperCase();
      const result = await pool.query(
        `INSERT INTO data_subject_requests (request_reference, user_id, requester_email, request_type, description)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, request_reference, request_type, status, received_at`,
        [reference, userId, email, requestType, description || null]
      );
      return res.status(201).json({ success: true, request: result.rows[0], message: 'Your privacy request has been received for identity verification and review.' });
    } catch (error) {
      console.error('Data subject request submission failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your privacy request could not be submitted.' });
    }
  });

  return router;
}

function createPrivacyAdminRouter(pool, {
  authenticateMiddleware = authenticate,
  requireRoleMiddleware = requireRole,
  requirePermissionMiddleware = requirePermission,
} = {}) {
  const router = express.Router();
  router.use(authenticateMiddleware, requireRoleMiddleware('super_admin', 'platform_admin'), requirePermissionMiddleware('privacy.manage'));

  router.get('/requests', async (req, res) => {
    if (!pool) return res.status(503).json({ success: false, message: 'Privacy requests are temporarily unavailable.' });
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    if (status && !REQUEST_STATUSES.has(status)) return res.status(400).json({ success: false, message: 'Choose a valid privacy request status.' });
    try {
      const result = await pool.query(
        `SELECT id, request_reference, user_id, requester_email, request_type, description,
                status, assigned_to, resolution_notes, received_at, due_at, completed_at
         FROM data_subject_requests
         WHERE ($1 = '' OR status = $1)
         ORDER BY received_at ASC LIMIT 200`,
        [status]
      );
      return res.json({ success: true, requests: result.rows });
    } catch (error) {
      console.error('Admin privacy request queue failed:', error.message);
      return res.status(503).json({ success: false, message: 'The privacy request queue is temporarily unavailable.' });
    }
  });

  router.patch('/requests/:requestId', async (req, res) => {
    const requestId = String(req.params.requestId || '');
    const status = typeof req.body?.status === 'string' ? req.body.status : '';
    const notes = typeof req.body?.resolutionNotes === 'string' ? req.body.resolutionNotes.trim() : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return res.status(400).json({ success: false, message: 'A valid privacy request is required.' });
    }
    if (!REQUEST_STATUSES.has(status) || status === 'received') {
      return res.status(400).json({ success: false, message: 'Choose a valid next privacy request status.' });
    }
    if (notes.length > 2000 || (['completed', 'rejected'].includes(status) && notes.length < 5)) {
      return res.status(400).json({ success: false, message: 'Provide resolution notes between 5 and 2,000 characters when completing or rejecting a request.' });
    }
    if (!pool) return res.status(503).json({ success: false, message: 'Privacy requests are temporarily unavailable.' });

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const current = await client.query(
        'SELECT id, request_reference, status FROM data_subject_requests WHERE id = $1 FOR UPDATE',
        [requestId]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Privacy request not found.' });
      }
      if (TERMINAL_REQUEST_STATUSES.has(current.rows[0].status)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ success: false, message: 'This privacy request has already been closed.' });
      }
      const updated = await client.query(
        `UPDATE data_subject_requests
         SET status = $2, assigned_to = COALESCE(assigned_to, $3),
             resolution_notes = COALESCE(NULLIF($4, ''), resolution_notes),
             completed_at = CASE WHEN $2 = 'completed' THEN NOW() ELSE NULL END
         WHERE id = $1
         RETURNING id, request_reference, status, assigned_to, resolution_notes, received_at, due_at, completed_at`,
        [requestId, status, req.user.id, notes]
      );
      await client.query(
        `INSERT INTO audit_logs
           (actor_user_id, actor_type, action, entity_type, entity_id, description, before_data, after_data)
         VALUES ($1, 'user', 'privacy.request_status_changed', 'data_subject_request', $2, $3, $4::jsonb, $5::jsonb)`,
        [req.user.id, requestId, 'Privacy request status updated by an authorized privacy administrator.',
          JSON.stringify({ status: current.rows[0].status }),
          JSON.stringify({ status, requestReference: current.rows[0].request_reference, resolutionNotes: notes || null })]
      );
      await client.query('COMMIT');
      return res.json({ success: true, request: updated.rows[0] });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Admin privacy request update failed:', error.message);
      return res.status(503).json({ success: false, message: 'The privacy request could not be updated.' });
    } finally {
      if (client) client.release();
    }
  });

  return router;
}

module.exports = { createPrivacyRouter, createPrivacyAdminRouter };
