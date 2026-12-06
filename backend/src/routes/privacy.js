const express = require('express');
const crypto = require('node:crypto');
const { hashAccessToken } = require('../lib/customerAccessTokens');
const { authenticate } = require('../middleware/authenticate');

const COOKIE_NAME = 'howto_access';
const CONSENT_TYPES = new Set(['marketing_email', 'marketing_sms', 'analytics', 'personalization', 'optional_cookies']);
const REQUEST_TYPES = new Set(['access', 'correction', 'deletion', 'portability', 'restriction', 'objection', 'other']);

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

module.exports = { createPrivacyRouter };
