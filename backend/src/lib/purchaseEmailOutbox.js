const { pool } = require('../config/database');
const { buildPurchaseEmail, sendTransactionalEmail } = require('./purchaseEmail');
const { runMonitoredCycle, setWorkerEnabled } = require('./workerMonitoring');
const { reconcileUnmatchedResendEvents } = require('./resendWebhook');

const MAX_ATTEMPTS = 8;
const POLL_INTERVAL_MS = 15000;
let workerTimer;
let workerRunning = false;

/**
 * Call this using the same database client/transaction that marks an order
 * paid and its payment successful. The unique order_id makes this idempotent.
 */
async function enqueuePurchaseEmail(client, orderId) {
  if (!client || typeof client.query !== 'function') {
    throw new TypeError('A transaction-scoped database client is required.');
  }
  const result = await client.query(
    `INSERT INTO purchase_email_outbox (order_id, recipient_email)
     SELECT o.id, $2
     FROM orders o
     WHERE o.id = $1 AND o.status = 'paid'
       AND EXISTS (
         SELECT 1 FROM payments p
         WHERE p.order_id = o.id AND p.status = 'successful' AND p.verified_at IS NOT NULL
       )
     ON CONFLICT (order_id) DO NOTHING
     RETURNING id`,
    [orderId, 'ybhowto@gmail.com']
  );
  return { queued: result.rowCount === 1 };
}

async function claimNextEmail() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE purchase_email_outbox
       SET status = CASE WHEN attempt_count >= $1 THEN 'dead' ELSE 'failed' END,
           next_attempt_at = NOW(), updated_at = NOW(),
           last_error = COALESCE(last_error, 'Recovered after a worker interruption.')
       WHERE status = 'processing'
         AND updated_at < NOW() - INTERVAL '10 minutes'`,
      [MAX_ATTEMPTS]
    );
    const result = await client.query(
      `WITH candidate AS (
         SELECT id
         FROM purchase_email_outbox
         WHERE status IN ('pending', 'failed')
           AND next_attempt_at <= NOW()
           AND attempt_count < $1
         ORDER BY created_at
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       UPDATE purchase_email_outbox o
       SET status = 'processing', provider_reference = NULL,
           attempt_count = attempt_count + 1,
           updated_at = NOW()
       FROM candidate
       WHERE o.id = candidate.id
       RETURNING o.id, o.order_id, o.recipient_email, o.attempt_count`,
      [MAX_ATTEMPTS]
    );
    await client.query('COMMIT');
    return result.rows[0] || null;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function loadPaidOrder(orderId) {
  const result = await pool.query(
    `SELECT o.id, o.order_reference, o.customer_email, o.customer_name,
            o.currency_code, o.total_minor, p.provider, p.provider_reference,
            p.verified_at,
            COALESCE(
              json_agg(
                json_build_object(
                  'product_title_snapshot', oi.product_title_snapshot,
                  'version_label_snapshot', oi.version_label_snapshot,
                  'owner_type_snapshot', oi.owner_type_snapshot,
                  'line_total_minor', oi.line_total_minor,
                  'currency_code', oi.currency_code
                ) ORDER BY oi.created_at
              ) FILTER (WHERE oi.id IS NOT NULL),
              '[]'::json
            ) AS items
     FROM orders o
     JOIN payments p ON p.order_id = o.id AND p.status = 'successful' AND p.verified_at IS NOT NULL
     JOIN order_items oi ON oi.order_id = o.id
     WHERE o.id = $1 AND o.status = 'paid'
     GROUP BY o.id, p.id
     ORDER BY p.verified_at DESC
     LIMIT 1`,
    [orderId]
  );
  return result.rows[0] || null;
}

async function updateFailed(outboxId, attemptCount, error) {
  const exhausted = error.retryable === false || attemptCount >= MAX_ATTEMPTS;
  const delayMinutes = Math.min(60, 2 ** Math.min(attemptCount, 6));
  await pool.query(
    `UPDATE purchase_email_outbox
     SET status = $2,
         next_attempt_at = NOW() + ($3 * INTERVAL '1 minute'),
         last_error = $4,
         updated_at = NOW()
     WHERE id = $1 AND status = 'processing'`,
    [outboxId, exhausted ? 'dead' : 'failed', delayMinutes, String(error.message || 'Email delivery failed').slice(0, 1000)]
  );
}

async function processOnePurchaseEmail() {
  if (!pool) return false;
  const job = await claimNextEmail();
  if (!job) return false;

  try {
    const order = await loadPaidOrder(job.order_id);
    if (!order) throw new Error('Paid order/payment details were not found; refusing to send an unverified purchase alert.');
    const message = buildPurchaseEmail(order);
    const providerReference = await sendTransactionalEmail(message);
    await pool.query(
      `UPDATE purchase_email_outbox
       SET status = 'sent', provider_reference = $2, last_error = NULL,
           sent_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'processing'`,
      [job.id, providerReference]
    );
    await reconcileUnmatchedResendEvents(pool, providerReference);
    return true;
  } catch (error) {
    console.error('Purchase email delivery attempt failed:', error.message);
    await updateFailed(job.id, job.attempt_count, error);
    return false;
  }
}

async function runWorkerCycle() {
  if (workerRunning || !pool) return;
  workerRunning = true;
  const cycleStartedAt = new Date();
  try {
    await runMonitoredCycle(pool, 'purchase_email', async () => {
      let succeeded = 0;
      for (let index = 0; index < 5; index += 1) {
        if (!await processOnePurchaseEmail()) break;
        succeeded += 1;
      }
      const failures = await pool.query(
        `SELECT COUNT(*)::int AS count FROM purchase_email_outbox
         WHERE status IN ('failed', 'dead', 'bounced', 'complained', 'suppressed') AND updated_at >= $1`,
        [cycleStartedAt]
      );
      const failed = Number(failures.rows[0]?.count || 0);
      return { claimed: succeeded + failed, succeeded, failed, lastError: failed ? 'Purchase email delivery needs review; inspect its outbox state and Resend event history.' : null };
    });
  } catch (error) {
    console.error('Purchase email worker cycle failed:', error.message);
  } finally {
    workerRunning = false;
  }
}

function startPurchaseEmailWorker() {
  if (workerTimer) return;
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    console.warn('Purchase email worker is not started: configure RESEND_API_KEY and EMAIL_FROM to enable email delivery.');
    return;
  }
  setWorkerEnabled(pool, 'purchase_email', true).catch(error => console.error('Could not update purchase email worker status:', error.message));
  workerTimer = setInterval(runWorkerCycle, POLL_INTERVAL_MS);
  workerTimer.unref();
  runWorkerCycle();
}

function stopPurchaseEmailWorker() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = undefined;
  setWorkerEnabled(pool, 'purchase_email', false).catch(error => console.error('Could not update purchase email worker status:', error.message));
}

module.exports = {
  enqueuePurchaseEmail,
  processOnePurchaseEmail,
  startPurchaseEmailWorker,
  stopPurchaseEmailWorker,
};
