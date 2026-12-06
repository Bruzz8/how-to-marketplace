const express = require('express');
const { pool } = require('../config/database');
const { verifyWebhookSignature } = require('../lib/paystack');

function createPaystackWebhookRouter(database = pool, options = {}) {
  const router = express.Router();

  router.post('/', async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length < 2 || req.body.length > 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'A valid raw payment event is required.' });
    }
    const secret = options.webhookSecret || process.env.PAYSTACK_WEBHOOK_SECRET || process.env.PAYSTACK_SECRET_KEY;
    if (!secret) return res.status(503).json({ success: false, message: 'Payment webhook verification is not configured.' });
    if (!verifyWebhookSignature(req.body, req.headers, { webhookSecret: secret, now: typeof options.now === 'function' ? options.now() : options.now })) {
      return res.status(401).json({ success: false, message: 'Payment event signature is invalid or expired.' });
    }

    let payload;
    try { payload = JSON.parse(req.body.toString('utf8')); }
    catch { return res.status(400).json({ success: false, message: 'Payment event payload is not valid JSON.' }); }

    const eventType = typeof payload.event === 'string' ? payload.event.slice(0, 120) : '';
    const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data) ? payload.data : null;
    const rawEventId = data && (data.id ?? data.reference);
    if (!eventType || rawEventId === undefined || rawEventId === null || String(rawEventId).length < 1 || String(rawEventId).length > 180) {
      return res.status(400).json({ success: false, message: 'Payment event is missing its event type or unique transaction identifier.' });
    }
    if (!database) return res.status(503).json({ success: false, message: 'Payment event storage is unavailable.' });

    const providerEventId = `${eventType}:${String(rawEventId)}`;
    const safePayload = {
      event: eventType,
      data: {
        id: data.id ?? null,
        transfer_code: typeof data.transfer_code === 'string' ? data.transfer_code.slice(0, 100) : null,
        recipient_code: typeof data.recipient?.recipient_code === 'string' ? data.recipient.recipient_code.slice(0, 100) : (typeof data.recipient_code === 'string' ? data.recipient_code.slice(0, 100) : null),
        reference: typeof data.reference === 'string' ? data.reference.slice(0, 100) : null,
        status: typeof data.status === 'string' ? data.status.slice(0, 40) : null,
        amount: Number.isSafeInteger(data.amount) ? data.amount : null,
        currency: typeof data.currency === 'string' ? data.currency.slice(0, 3) : null,
        paid_at: typeof data.paid_at === 'string' ? data.paid_at.slice(0, 40) : null,
        metadata: data.metadata && typeof data.metadata === 'object' ? {
          order_id: typeof data.metadata.order_id === 'string' ? data.metadata.order_id.slice(0, 36) : null,
          order_reference: typeof data.metadata.order_reference === 'string' ? data.metadata.order_reference.slice(0, 80) : null,
        } : null,
      },
    };

    try {
      const result = await database.query(
        `INSERT INTO payment_webhook_events
           (provider, provider_event_id, event_type, payload, processing_status)
         VALUES ('paystack', $1, $2, $3::jsonb, 'received')
         ON CONFLICT (provider, provider_event_id) DO NOTHING
         RETURNING id`,
        [providerEventId, eventType, JSON.stringify(safePayload)]
      );
      return res.status(202).json({ success: true, received: true, duplicate: result.rowCount === 0 });
    } catch (error) {
      console.error('Paystack webhook event could not be recorded:', error.message);
      return res.status(503).json({ success: false, message: 'Payment event could not be recorded safely.' });
    }
  });

  return router;
}

module.exports = { createPaystackWebhookRouter };
