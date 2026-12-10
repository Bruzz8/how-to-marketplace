const express = require('express');
const { authenticate } = require('../middleware/authenticate');
const { pool } = require('../config/database');
const { validateEmailAddress, parseEmailAddress } = require('../lib/emailValidation');

const router = express.Router();
const requestWindows = new Map();
const RATE_LIMIT = 30;
const WINDOW_MS = 60 * 1000;

function emailPreflightRateLimited(req) {
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const current = requestWindows.get(key);

  if (!current || now - current.startedAt >= WINDOW_MS) {
    requestWindows.set(key, { startedAt: now, count: 1 });
    return false;
  }

  current.count += 1;
  return current.count > RATE_LIMIT;
}

router.post('/validate-email', async (req, res) => {
  if (emailPreflightRateLimited(req)) {
    return res.status(429).json({ success: false, valid: false, message: 'Too many email checks. Please wait a minute and try again.' });
  }
  try {
    const result = await validateEmailAddress(req.body?.email);
    if (!result.valid) {
      return res.status(422).json({ success: false, valid: false, message: result.reason, suggestedDomain: result.suggestedDomain || null });
    }
    return res.status(200).json({ success: true, valid: true, email: result.email });
  } catch (error) {
    console.warn('Email validation temporarily unavailable:', error.code || error.message);
    return res.status(503).json({ success: false, valid: false, message: 'We cannot verify this email domain right now. Please try again shortly.' });
  }
});

router.post('/email-preflight', async (req, res) => {
  if (emailPreflightRateLimited(req)) {
    return res.status(429).json({
      success: false,
      message: 'Too many email checks. Please wait a minute and try again.',
    });
  }

  const parsed = parseEmailAddress(req.body?.email);
  if (!parsed) {
    return res.status(422).json({
      success: false,
      valid: false,
      message: 'Enter a valid email address, such as name@example.com.',
    });
  }

  let validatedEmail;
  try {
    const result = await validateEmailAddress(parsed.email);

    if (!result.valid) {
      return res.status(422).json({
        success: false,
        valid: false,
        message: result.reason,
      });
    }
    validatedEmail = result.email;
  } catch (error) {
    console.warn('Email domain validation temporarily unavailable:', error.code || error.message);
    return res.status(503).json({
      success: false,
      message: 'We cannot check this email domain right now. Please try again shortly.',
    });
  }

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: 'Account availability could not be checked. Please try again shortly.',
    });
  }

  try {
    // Neon Managed Auth stores the authoritative account list in neon_auth.user.
    // Compare case-insensitively so casing cannot create a duplicate identity.
    const existing = await pool.query(
      'SELECT 1 FROM neon_auth."user" WHERE lower(email) = lower($1) LIMIT 1',
      [validatedEmail]
    );

    if (existing.rowCount > 0) {
      return res.status(409).json({
        success: false,
        valid: false,
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email address already exists. Please sign in instead.',
      });
    }

    return res.status(200).json({
      success: true,
      valid: true,
      email: validatedEmail,
    });
  } catch (error) {
    console.error('Could not check existing Neon Auth account:', error.message);
    return res.status(503).json({
      success: false,
      message: 'We cannot confirm whether this email is available right now. Please try again shortly.',
    });
  }
});

router.get('/me', authenticate, (req, res) => {
  res.status(200).json({
    success: true,
    user: req.user,
  });
});

module.exports = router;
