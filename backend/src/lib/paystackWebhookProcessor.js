const { pool } = require('../config/database');
const { verifyTransaction } = require('./paystack');

function validateVerifiedTransaction(event, transaction) {
  const data = event?.payload?.data || {};
  const expectedStatus = event.event_type === 'charge.success' ? 'success' : 'failed';
  if (!['charge.success', 'charge.failed'].includes(event.event_type)) {
    return { valid: false, reason: 'Unsupported Paystack event type.' };
  }
  if (!transaction || transaction.status !== expectedStatus) {
    return { valid: false, reason: 'The provider verification status does not match the webhook event.' };
  }
  if (transaction.reference !== data.reference) {
    return { valid: false, reason: 'The provider reference does not match the signed event.' };
  }
  if (!Number.isSafeInteger(transaction.amount) || transaction.amount !== data.amount) {
    return { valid: false, reason: 'The verified amount does not match the signed event.' };
  }
  if (transaction.currency !== data.currency) {
    return { valid: false, reason: 'The verified currency does not match the signed event.' };
  }
  return { valid: true, status: expectedStatus };
}

async function processPaystackWebhookEvents(database = pool, options = {}) {
  if (!database || options.enabled === false) return { claimed: 0, verified: 0, failed: 0, ignored: 0 };
  const batchSize = Number.isInteger(options.batchSize) ? Math.max(1, Math.min(options.batchSize, 25)) : 10;
  const verify = options.verifyTransaction || verifyTransaction;
  const claimed = await database.query(
    `WITH next_events AS (
       SELECT id FROM payment_webhook_events
       WHERE provider = 'paystack' AND processing_status IN ('received', 'failed')
         AND processing_attempts < 5
       ORDER BY received_at, id
       FOR UPDATE SKIP LOCKED
       LIMIT $1
     )
     UPDATE payment_webhook_events e
     SET processing_status = 'processing',
         processing_attempts = e.processing_attempts + 1,
         last_error = NULL
     FROM next_events n
     WHERE e.id = n.id
     RETURNING e.id, e.event_type, e.payload, e.processing_attempts`,
    [batchSize]
  );

  const result = { claimed: claimed.rowCount, verified: 0, failed: 0, ignored: 0 };
  for (const event of claimed.rows) {
    const data = event.payload?.data || {};
    if (!['charge.success', 'charge.failed'].includes(event.event_type)) {
      await database.query(
        `UPDATE payment_webhook_events SET processing_status = 'ignored', processed_at = NOW(),
           payload = payload || '{"verification":{"status":"ignored"}}'::jsonb
         WHERE id = $1 AND processing_status = 'processing'`,
        [event.id]
      );
      result.ignored += 1;
      continue;
    }

    try {
      if (typeof data.reference !== 'string' || !data.reference || !Number.isSafeInteger(data.amount) || !/^[A-Z]{3}$/.test(data.currency || '')) {
        throw new Error('The signed event does not contain a valid reference, amount and currency.');
      }
      const transaction = await verify(data.reference, options.paystackOptions || {});
      const validation = validateVerifiedTransaction(event, transaction);
      if (!validation.valid) throw new Error(validation.reason);

      const payment = await database.query(
        `SELECT p.id, p.amount_minor, p.currency_code, p.status, o.status AS order_status
         FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE p.provider = 'paystack' AND p.provider_reference = $1 LIMIT 1`,
        [data.reference]
      );
      if (!payment.rowCount ||
          String(payment.rows[0].amount_minor) !== String(data.amount) ||
          payment.rows[0].currency_code !== data.currency) {
        throw new Error('The verified provider transaction does not match a stored order.');
      }

      await database.query(
        `UPDATE payment_webhook_events
         SET processing_status = 'processed', processed_at = NOW(),
             payload = payload || jsonb_build_object('verification', jsonb_build_object(
               'status', $2::text, 'verified_at', NOW()
             ))
         WHERE id = $1 AND processing_status = 'processing'`,
        [event.id, validation.status]
      );
      result.verified += 1;
    } catch (error) {
      await database.query(
        `UPDATE payment_webhook_events SET processing_status = 'failed', last_error = $2
         WHERE id = $1 AND processing_status = 'processing'`,
        [event.id, String(error.message || 'Provider verification failed').slice(0, 1000)]
      );
      result.failed += 1;
    }
  }
  return result;
}


let workerTimer = null;
let workerRunning = false;

function startPaystackWebhookWorker(options = {}) {
  const enabled = process.env.PAYMENTS_ENABLED === 'true' &&
    process.env.PAYMENT_FEE_POLICY_CONFIRMED === 'true' &&
    Boolean(process.env.PAYSTACK_SECRET_KEY) &&
    Boolean(process.env.PAYSTACK_WEBHOOK_SECRET || process.env.PAYSTACK_SECRET_KEY) &&
    Boolean(String(process.env.PAYSTACK_SUPPORTED_CURRENCIES || '').trim());
  if (!enabled || workerTimer) return false;
  const intervalMs = Number.isInteger(options.intervalMs) ? Math.max(5000, options.intervalMs) : 15000;
  const run = async () => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      const summary = await processPaystackWebhookEvents(options.database || pool, options);
      if (summary.claimed) console.log('Paystack webhook processing batch:', summary);
    } catch (error) {
      console.error('Paystack webhook worker failed:', error.message);
    } finally { workerRunning = false; }
  };
  workerTimer = setInterval(run, intervalMs);
  if (typeof workerTimer.unref === 'function') workerTimer.unref();
  run();
  return true;
}

function stopPaystackWebhookWorker() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = null;
}

module.exports = {
  processPaystackWebhookEvents,
  validateVerifiedTransaction,
  startPaystackWebhookWorker,
  stopPaystackWebhookWorker,
};
