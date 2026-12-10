'use strict';

const express = require('express');
const crypto = require('node:crypto');
const { pool } = require('../config/database');
const { validateEmailAddress } = require('../lib/emailValidation');
const { issuePurchaseTokens } = require('../lib/buyerAccess');

const CODE_TTL_MINUTES = 10;
const MAX_REQUESTS_PER_HOUR = 5;
const MAX_VERIFY_ATTEMPTS = 5;

function codeDigest(code) {
  const secret = process.env.PURCHASE_RECOVERY_SECRET;
  if (!secret || secret.length < 32) throw new Error('Purchase recovery signing secret is not configured.');
  return crypto.createHmac('sha256', secret).update(code, 'utf8').digest('hex');
}

async function sendRecoveryCode(email, code, orderReference) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) throw new Error('Purchase recovery email delivery is not configured.');
  const html = '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#10243e"><h1>Recover your HOW TO? purchase</h1><p>Use this one-time code to verify ownership of the email address linked to order <strong>' + orderReference + '</strong>.</p><p style="font-size:32px;font-weight:800;letter-spacing:8px">' + code + '</p><p>This code expires in 10 minutes and can only be used once. If you did not request it, you can ignore this email.</p><p>HOW TO? · YB TECH COMPANY</p></div>';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ from, to: [email], subject: 'Your HOW TO? purchase recovery code', html, text: 'Your HOW TO? purchase recovery code is ' + code + '. It expires in 10 minutes and can only be used once. Order: ' + orderReference }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.id !== 'string') throw new Error('Recovery email provider rejected the message.');
}

function createPurchaseRecoveryRouter(database = pool) {
  const router = express.Router();

  router.post('/recover', async (req, res) => {
    res.set('Cache-Control', 'no-store, private');
    const emailInput = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const orderReference = typeof req.body?.orderReference === 'string' ? req.body.orderReference.trim().toUpperCase() : '';
    const ip = req.ip || null;
    if (!/^HTO-[A-F0-9]{32}$/.test(orderReference) || !emailInput) {
      return res.status(400).json({ success: false, message: 'Enter your purchase email and order reference.' });
    }
    try {
      const validation = await validateEmailAddress(emailInput);
      if (!validation.valid) return res.status(422).json({ success: false, message: validation.reason });
      const email = validation.email.toLowerCase();
      const client = await database.connect();
      let eligible = false;
      try {
        await client.query('BEGIN');
        // Serialize rate-limit checks for this email/IP pair to prevent concurrent request bursts.
        await client.query(\`SELECT pg_advisory_xact_lock(hashtext('purchase-recovery-email:' || $1)::bigint)\`, [email]);
        await client.query(\`SELECT pg_advisory_xact_lock(hashtext('purchase-recovery-ip:' || COALESCE($1, ''))::bigint)\`, [ip]);
        const rate = await client.query(
          `SELECT COUNT(*)::int AS total FROM purchase_recovery_codes
           WHERE created_at > NOW() - INTERVAL '1 hour'
             AND (LOWER(customer_email) = $1 OR request_ip = $2::inet)`,
          [email, ip]
        );
        if (Number(rate.rows[0]?.total || 0) >= MAX_REQUESTS_PER_HOUR) {
          await client.query('ROLLBACK');
          return res.status(429).json({ success: false, message: 'Too many recovery attempts. Please try again later.' });
        }
        const match = await client.query(
          `SELECT 1 FROM orders o
           JOIN order_items oi ON oi.order_id = o.id
           JOIN purchases pu ON pu.order_item_id = oi.id
           LEFT JOIN payments p ON p.order_id = o.id
           WHERE o.order_reference = $1 AND LOWER(o.customer_email) = $2
             AND o.status = 'paid' AND pu.entitlement_status = 'active'
             AND (o.total_minor = 0 OR (p.status = 'successful' AND p.verified_at IS NOT NULL))
           LIMIT 1`,
          [orderReference, email]
        );
        eligible = match.rowCount > 0;
        // Record every syntactically valid attempt, including non-matching details,
        // so the hourly limit cannot be bypassed by guessing nonexistent order references.
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        await client.query(
          `INSERT INTO purchase_recovery_codes
           (order_reference, customer_email, code_hash, request_ip, expires_at)
           VALUES ($1, $2, $3, $4::inet, NOW() + ($5 * INTERVAL '1 minute'))`,
          [orderReference, email, codeDigest(code), ip, CODE_TTL_MINUTES]
        );
        await client.query('COMMIT');
        if (eligible) await sendRecoveryCode(email, code, orderReference);
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
      // Do not disclose whether an order reference or email exists.
      return res.status(202).json({ success: true, message: 'If those details match an eligible purchase, a verification code has been sent to the purchase email.' });
    } catch (error) {
      console.error('Purchase recovery code request failed:', error.message);
      return res.status(503).json({ success: false, message: 'Purchase recovery is temporarily unavailable. Please try again later.' });
    }
  });

  router.post('/recover/verify', async (req, res) => {
    res.set('Cache-Control', 'no-store, private');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const orderReference = typeof req.body?.orderReference === 'string' ? req.body.orderReference.trim().toUpperCase() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!/^HTO-[A-F0-9]{32}$/.test(orderReference) || !/^\d{6}$/.test(code) || !email) {
      return res.status(400).json({ success: false, message: 'Enter the purchase email, order reference and six-digit code.' });
    }
    try {
      const digest = codeDigest(code);
      const client = await database.connect();
      let verified = false;
      try {
        await client.query('BEGIN');
        const result = await client.query(
          `SELECT id, code_hash, attempts FROM purchase_recovery_codes
           WHERE order_reference = $1 AND LOWER(customer_email) = $2
             AND consumed_at IS NULL AND expires_at > NOW()
           ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
          [orderReference, email]
        );
        const record = result.rows[0];
        if (record && Number(record.attempts) < MAX_VERIFY_ATTEMPTS) {
          if (crypto.timingSafeEqual(Buffer.from(record.code_hash, 'hex'), Buffer.from(digest, 'hex'))) {
            await client.query('UPDATE purchase_recovery_codes SET consumed_at = NOW() WHERE id = $1', [record.id]);
            verified = true;
          } else {
            await client.query('UPDATE purchase_recovery_codes SET attempts = attempts + 1 WHERE id = $1', [record.id]);
          }
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
      if (!verified) return res.status(400).json({ success: false, message: 'That code is invalid, expired or already used. Request a new code and try again.' });
      // Re-check the paid, active order and issue only after successful email verification.
      const credentials = await issuePurchaseTokens(database, orderReference, email);
      if (!credentials.length) return res.status(400).json({ success: false, message: 'This purchase is no longer eligible for access recovery.' });
      return res.json({ success: true, buyerAccess: credentials });
    } catch (error) {
      console.error('Purchase recovery verification failed:', error.message);
      return res.status(503).json({ success: false, message: 'Purchase recovery is temporarily unavailable. Please try again later.' });
    }
  });

  return router;
}

module.exports = { createPurchaseRecoveryRouter, codeDigest };
