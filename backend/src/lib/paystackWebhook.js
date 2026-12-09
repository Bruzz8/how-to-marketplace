const crypto = require('node:crypto');
const { pool } = require('../config/database');
const { verifyTransaction } = require('./paystack');
const { enqueuePurchaseEmail } = require('./purchaseEmailOutbox');

function getEventReference(event) {
  return typeof event?.data?.reference === 'string' ? event.data.reference : '';
}

async function processPaystackWebhook(event, database = pool, verify = verifyTransaction) {
  if (!event || typeof event.event !== 'string' || !event.data || typeof event.data !== 'object') {
    throw new TypeError('Invalid Paystack event payload.');
  }
  const reference = getEventReference(event);
  if (!reference) throw new TypeError('Paystack event is missing its transaction reference.');

  // A provider transaction is independently verified with Paystack before
  // changing any order, payment, or purchase entitlement.
  const verified = event.event === 'charge.success' ? await verify(reference) : null;
  const client = await database.connect();
  const eventId = String(event.event + ':' + (event.data.id || reference)).slice(0, 220);
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO payment_webhook_events
         (provider, provider_event_id, event_type, payload, processing_status, processing_attempts)
       VALUES ('paystack', $1, $2, $3::jsonb, 'processing', 1)
       ON CONFLICT (provider, provider_event_id) DO NOTHING
       RETURNING id`,
      [eventId, event.event, JSON.stringify(event)]
    );
    if (!inserted.rowCount) {
      await client.query('COMMIT');
      return { duplicate: true, processed: false };
    }

    const paymentResult = await client.query(
      `SELECT p.id AS payment_id, p.order_id, p.amount_minor, p.currency_code,
              p.status AS payment_status, p.provider_transaction_id,
              o.status AS order_status
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.provider = 'paystack' AND p.provider_reference = $1
       FOR UPDATE OF p, o`,
      [reference]
    );
    if (!paymentResult.rowCount) {
      await client.query(
        `UPDATE payment_webhook_events SET processing_status = 'ignored',
           processed_at = NOW(), last_error = 'No matching Paystack payment.'
         WHERE provider = 'paystack' AND provider_event_id = $1`,
        [eventId]
      );
      await client.query('COMMIT');
      return { duplicate: false, processed: false, ignored: true };
    }
    const payment = paymentResult.rows[0];

    if (event.event === 'charge.success') {
      const valid =
        verified?.status === 'success' &&
        verified.reference === reference &&
        String(verified.amount) === String(payment.amount_minor) &&
        String(verified.currency).toUpperCase() === String(payment.currency_code).toUpperCase() &&
        (!event.data.amount || String(event.data.amount) === String(payment.amount_minor)) &&
        (!event.data.currency || String(event.data.currency).toUpperCase() === String(payment.currency_code).toUpperCase());

      if (!valid) {
        await client.query(
          `UPDATE payment_webhook_events SET processing_status = 'failed',
             processed_at = NOW(), last_error = 'Paystack verification did not match the stored order amount, currency, reference, and status.'
           WHERE provider = 'paystack' AND provider_event_id = $1`,
          [eventId]
        );
        await client.query('COMMIT');
        return { duplicate: false, processed: false, rejected: true };
      }

      if (payment.payment_status !== 'successful') {
        await client.query(
          `UPDATE payments SET status = 'successful',
             provider_transaction_id = $2, verified_at = NOW(),
             failure_reason = NULL, updated_at = NOW()
           WHERE id = $1 AND status IN ('pending', 'failed')`,
          [payment.payment_id, String(verified.id || event.data.id || '')]
        );
      }
      await client.query(
        `UPDATE orders SET status = 'paid', updated_at = NOW()
         WHERE id = $1 AND status IN ('pending', 'failed')`,
        [payment.order_id]
      );
      await client.query(
        `INSERT INTO purchases
           (order_item_id, customer_email, product_id, product_version_id, entitlement_status)
         SELECT oi.id, o.customer_email, oi.product_id, oi.product_version_id, 'active'
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.order_id = $1 AND o.status = 'paid'
         ON CONFLICT (order_item_id) DO NOTHING`,
        [payment.order_id]
      );
      await enqueuePurchaseEmail(client, payment.order_id);
    } else if (event.event === 'charge.failed' && payment.payment_status === 'pending' && payment.order_status === 'pending') {
      await client.query(
        `UPDATE payments SET status = 'failed',
           failure_reason = 'Paystack reported a failed charge.',
           updated_at = NOW()
         WHERE id = $1 AND status = 'pending'`,
        [payment.payment_id]
      );
      await client.query(
        `UPDATE orders SET status = 'failed', updated_at = NOW()
         WHERE id = $1 AND status = 'pending'`,
        [payment.order_id]
      );
    }

    await client.query(
      `UPDATE payment_webhook_events SET processing_status = 'processed',
         processed_at = NOW(), last_error = NULL
       WHERE provider = 'paystack' AND provider_event_id = $1`,
      [eventId]
    );
    await client.query('COMMIT');
    return { duplicate: false, processed: true };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

function createPaystackWebhookRouter(database = pool, verify = verifyTransaction) {
  const express = require('express');
  const router = express.Router();
  const { verifyWebhookSignature } = require('./paystack');

  router.post('/', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({ success: false, message: 'A valid raw Paystack webhook payload is required.' });
    }
    if (!verifyWebhookSignature(req.body, req.headers)) {
      return res.status(401).json({ success: false, message: 'Invalid Paystack webhook signature.' });
    }
    let event;
    try { event = JSON.parse(req.body.toString('utf8')); }
    catch { return res.status(400).json({ success: false, message: 'Invalid webhook JSON.' }); }

    try {
      const result = await processPaystackWebhook(event, database, verify);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      console.error('Paystack webhook processing failed:', error.message);
      return res.status(503).json({ success: false, message: 'Webhook processing is temporarily unavailable. Paystack may retry delivery.' });
    }
  });
  return router;
}

module.exports = { processPaystackWebhook, createPaystackWebhookRouter };
