const express = require('express');
const { authenticate } = require('../middleware/authenticate');
const { validateEmailAddress } = require('../lib/emailValidation');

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

router.post('/email-preflight', async (req, res) => {
  if (emailPreflightRateLimited(req)) {
    return res.status(429).json({
      success: false,
      message: 'Too many email checks. Please wait a minute and try again.',
    });
  }

  try {
    const result = await validateEmailAddress(req.body?.email);

    if (!result.valid) {
      return res.status(422).json({
        success: false,
        valid: false,
        message: result.reason,
      });
    }

    return res.status(200).json({
      success: true,
      valid: true,
      email: result.email,
    });
  } catch (error) {
    console.warn('Email domain validation temporarily unavailable:', error.code || error.message);
    return res.status(503).json({
      success: false,
      message: 'We cannot check this email domain right now. Please try again shortly.',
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
