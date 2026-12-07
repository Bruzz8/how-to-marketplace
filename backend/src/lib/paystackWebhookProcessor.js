const { pool } = require('../config/database');
const { createOneTimeAccessToken } = require('./customerAccessTokens');
const { verifyTransaction } = require('./paystack');
const { processPaystackTransferWebhookEvents } = require('./paystackTransferWebhookProcessor');
const { enqueuePurchaseEmail } = require('./purchaseEmailOutbox');
const { enqueueCreatorSaleNotification } = require('./notifications');
const { runMonitoredCycle, setWorkerEnabled } = require('./workerMonitoring');
const { postCreatorSaleLedgerTransaction, postCompanySaleLedgerTransaction } = require('./creatorLedger');
const crypto = require('node:crypto');

function validateVerifiedTransaction(event, transaction, expectedOrder = null) {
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
  if (expectedOrder) {
    const providerEmail = transaction.customer?.email;
    const eventOrderId = data.metadata?.order_id;
    const eventOrderReference = data.metadata?.order_reference;
    const providerOrderId = transaction.metadata?.order_id;
    const providerOrderReference = transaction.metadata?.order_reference;
    if (typeof providerEmail !== 'string' ||
        providerEmail.trim().toLowerCase() !== String(expectedOrder.customer_email).trim().toLowerCase()) {
      return { valid: false, reason: 'The verified customer email does not match the stored order.' };
    }
    if (eventOrderId !== expectedOrder.order_id ||
        eventOrderReference !== expectedOrder.order_reference ||
        providerOrderId !== expectedOrder.order_id ||
        providerOrderReference !== expectedOrder.order_reference) {
      return { valid: false, reason: 'The verified order metadata does not match the stored order.' };
    }
    if (String(expectedOrder.total_minor) !== String(transaction.amount) ||
        expectedOrder.currency_code !== transaction.currency) {
      return { valid: false, reason: 'The verified transaction does not match the stored order total.' };
    }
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
       WHERE provider = 'paystack'
         AND event_type IN ('charge.success', 'charge.failed')
         AND processing_attempts < 5
         AND (
           processing_status IN ('received', 'failed')
           OR (processing_status = 'processing'
               AND processing_started_at < NOW() - INTERVAL '10 minutes')
         )
       ORDER BY received_at, id
       FOR UPDATE SKIP LOCKED
       LIMIT $1
     )
     UPDATE payment_webhook_events e
     SET processing_status = 'processing',
         processing_started_at = NOW(),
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
        `UPDATE payment_webhook_events SET processing_status = 'ignored', processing_started_at = NULL, processed_at = NOW(),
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
        `SELECT p.id AS payment_id, p.amount_minor, p.currency_code, p.status, o.status AS order_status,
                o.id AS order_id, o.order_reference, o.customer_email,
                o.total_minor, o.currency_code AS order_currency
         FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE p.provider = 'paystack' AND p.provider_reference = $1 LIMIT 1`,
        [data.reference]
      );
      if (!payment.rowCount) {
        throw new Error('The verified provider transaction does not match a stored order.');
      }
      const storedOrder = payment.rows[0];
      const orderValidation = validateVerifiedTransaction(event, transaction, {
        order_id: storedOrder.order_id,
        order_reference: storedOrder.order_reference,
        customer_email: storedOrder.customer_email,
        total_minor: storedOrder.total_minor,
        currency_code: storedOrder.order_currency,
      });
      if (!orderValidation.valid ||
          String(storedOrder.amount_minor) !== String(data.amount) ||
          storedOrder.currency_code !== data.currency) {
        throw new Error(orderValidation.reason || 'The verified provider transaction does not match the stored order.');
      }

      if (validation.status === 'failed') {
        await database.query(
          `UPDATE payments
           SET status = 'failed', failure_reason = 'Paystack confirmed the charge failed.', updated_at = NOW()
           WHERE id = $1 AND status = 'pending'`,
          [storedOrder.payment_id]
        );
        await database.query(
          `UPDATE orders SET status = 'failed', updated_at = NOW()
           WHERE id = $1 AND status = 'pending'`,
          [storedOrder.order_id]
        );
      }

      await database.query(
        `UPDATE payment_webhook_events
         SET processing_status = 'processed', processing_started_at = NULL, processed_at = NOW(),
             payload = payload || jsonb_build_object('verification', jsonb_build_object(
               'status', $2::text, 'verified_at', NOW()
             ))
         WHERE id = $1 AND processing_status = 'processing'`,
        [event.id, validation.status]
      );
      result.verified += 1;
    } catch (error) {
      await database.query(
        `UPDATE payment_webhook_events SET processing_status = 'failed', processing_started_at = NULL, last_error = $2
         WHERE id = $1 AND processing_status = 'processing'`,
        [event.id, String(error.message || 'Provider verification failed').slice(0, 1000)]
      );
      result.failed += 1;
    }
  }
  return result;
}


function deriveAccessToken(purchaseId, secret = process.env.ACCESS_TOKEN_SECRET) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('ACCESS_TOKEN_SECRET must contain at least 32 characters before purchase access can be fulfilled.');
  }
  return crypto.createHmac('sha256', secret).update(`howto:purchase-access:${purchaseId}:v1`).digest('base64url');
}

async function fulfilVerifiedPaystackEvents(database = pool, options = {}) {
  if (!database || options.enabled === false) return { fulfilled: 0, failed: 0 };
  const secret = options.accessTokenSecret || process.env.ACCESS_TOKEN_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('ACCESS_TOKEN_SECRET must contain at least 32 characters before purchase access can be fulfilled.');
  }
  const candidates = await database.query(
    `SELECT id FROM payment_webhook_events
     WHERE provider = 'paystack' AND processing_status = 'processed'
       AND payload->'verification'->>'status' = 'success'
       AND COALESCE(payload->'fulfilment'->>'completed', 'false') <> 'true'
       AND COALESCE(NULLIF(payload->'fulfilment'->>'attempts', '')::int, 0) < 24
     ORDER BY received_at, id LIMIT $1`,
    [Number.isInteger(options.batchSize) ? Math.max(1, Math.min(options.batchSize, 25)) : 10]
  );
  const summary = { fulfilled: 0, failed: 0 };
  for (const candidate of candidates.rows) {
    let client;
    try {
      client = await database.connect();
      await client.query('BEGIN');
      const eventResult = await client.query(
        `SELECT id, payload FROM payment_webhook_events
         WHERE id = $1 AND processing_status = 'processed'
           AND payload->'verification'->>'status' = 'success'
           AND COALESCE(payload->'fulfilment'->>'completed', 'false') <> 'true'
         FOR UPDATE`,
        [candidate.id]
      );
      if (!eventResult.rowCount) {
        await client.query('ROLLBACK');
        continue;
      }
      const eventData = eventResult.rows[0].payload?.data || {};
      const reference = eventData.reference;
      const paymentResult = await client.query(
        `SELECT p.id AS payment_id, p.amount_minor, p.currency_code, p.status AS payment_status,
                o.id AS order_id, o.status AS order_status, o.total_minor, o.currency_code AS order_currency
         FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE p.provider = 'paystack' AND p.provider_reference = $1
         FOR UPDATE OF p, o`,
        [reference]
      );
      if (!paymentResult.rowCount) throw new Error('Verified payment does not match a stored order.');
      const payment = paymentResult.rows[0];
      if (String(payment.amount_minor) !== String(eventData.amount) ||
          String(payment.total_minor) !== String(eventData.amount) ||
          payment.currency_code !== eventData.currency ||
          payment.order_currency !== eventData.currency) {
        throw new Error('Verified payment amount or currency does not match the order.');
      }
      if (!['pending', 'successful'].includes(payment.payment_status) ||
          !['pending', 'paid'].includes(payment.order_status)) {
        throw new Error('The order is not in a fulfilment-eligible state.');
      }
      if (payment.payment_status === 'pending') {
        await client.query(
          `UPDATE payments SET status = 'successful', verified_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND status = 'pending'`,
          [payment.payment_id]
        );
      }
      if (payment.order_status === 'pending') {
        await client.query(`UPDATE orders SET status = 'paid', updated_at = NOW() WHERE id = $1 AND status = 'pending'`, [payment.order_id]);
      }
      const items = await client.query(
        `SELECT id, product_id, product_version_id, product_title_snapshot, owner_type_snapshot,
                creator_id_snapshot, line_total_minor, creator_share_minor,
                platform_share_minor, currency_code
         FROM order_items WHERE order_id = $1 ORDER BY created_at, id`,
        [payment.order_id]
      );
      if (!items.rowCount) throw new Error('A verified order has no items; purchase access was not granted.');
      for (const item of items.rows) {
        const purchase = await client.query(
          `INSERT INTO purchases (order_item_id, customer_email, product_id, product_version_id, entitlement_status)
           SELECT oi.id, o.customer_email, oi.product_id, oi.product_version_id, 'active'
           FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE oi.id = $1
           ON CONFLICT (order_item_id) DO NOTHING
           RETURNING id`,
          [item.id]
        );
        let purchaseId = purchase.rows[0]?.id;
        if (!purchaseId) {
          const existing = await client.query('SELECT id FROM purchases WHERE order_item_id = $1 FOR UPDATE', [item.id]);
          if (!existing.rowCount) throw new Error('Purchase entitlement could not be confirmed.');
          purchaseId = existing.rows[0].id;
        }
        if (item.owner_type_snapshot === 'creator') {
          await postCreatorSaleLedgerTransaction(client, item);
          await enqueueCreatorSaleNotification(client, item);
        } else if (item.owner_type_snapshot === 'company') {
          await postCompanySaleLedgerTransaction(client, item);
        } else {
          throw new Error('Order item is missing a valid immutable owner type snapshot.');
        }
        const accessLink = createOneTimeAccessToken(secret);
        await client.query(
          `INSERT INTO access_tokens (purchase_id, token_hash, expires_at)
           VALUES ($1, $2, NOW() + INTERVAL '30 minutes')
           ON CONFLICT (token_hash) DO NOTHING`,
          [purchaseId, accessLink.tokenHash]
        );
        await client.query(
          `INSERT INTO customer_access_email_outbox
             (purchase_id, recipient_email, encrypted_access_token)
           SELECT $1, customer_email, $2 FROM purchases WHERE id = $1
           ON CONFLICT (purchase_id) DO UPDATE
             SET encrypted_access_token = EXCLUDED.encrypted_access_token,
                 status = 'pending', attempt_count = 0,
                 next_attempt_at = NOW(), last_error = NULL, updated_at = NOW()`,
          [purchaseId, accessLink.encryptedToken]
        );
      }
      await enqueuePurchaseEmail(client, payment.order_id);
      await client.query(
        `UPDATE payment_webhook_events
         SET payload = payload || jsonb_build_object('fulfilment', jsonb_build_object('completed', true, 'completed_at', NOW()))
         WHERE id = $1`,
        [candidate.id]
      );
      await client.query('COMMIT');
      summary.fulfilled += 1;
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      try {
        await database.query(
          `UPDATE payment_webhook_events
           SET last_error = $2,
               payload = payload || jsonb_build_object(
                 'fulfilment',
                 COALESCE(payload->'fulfilment', '{}'::jsonb) ||
                   jsonb_build_object(
                     'last_error', $2::text,
                     'last_attempt_at', NOW(),
                     'attempts', COALESCE(NULLIF(payload->'fulfilment'->>'attempts', '')::int, 0) + 1
                   )
               )
           WHERE id = $1 AND processing_status = 'processed'
             AND payload->'verification'->>'status' = 'success'
             AND COALESCE(payload->'fulfilment'->>'completed', 'false') <> 'true'`,
          [candidate.id, String(error.message || 'Verified payment fulfilment failed').slice(0, 1000)]
        );
      } catch (recordError) {
        console.error('Payment fulfilment exception could not be recorded:', recordError.message);
      }
      summary.failed += 1;
      console.error('Verified payment fulfilment failed:', error.message);
    } finally {
      if (client) client.release();
    }
  }
  return summary;
}


async function reconcileStalePaystackPayments(database = pool, options = {}) {
  if (!database || options.enabled === false) return { checked: 0, queued: 0, failed: 0, abandoned: 0 };
  const verify = options.verifyTransaction || verifyTransaction;
  const batchSize = Number.isInteger(options.batchSize) ? Math.max(1, Math.min(options.batchSize, 25)) : 10;
  const candidates = await database.query(
    `SELECT p.id AS payment_id, p.provider_reference, p.amount_minor,
            p.currency_code AS payment_currency, o.id AS order_id,
            o.order_reference, o.customer_email, o.total_minor,
            o.currency_code AS order_currency
     FROM payments p JOIN orders o ON o.id = p.order_id
     WHERE p.provider = 'paystack' AND p.status = 'pending' AND o.status = 'pending'
       AND p.initialized_at IS NOT NULL
       AND p.initialized_at < NOW() - INTERVAL '15 minutes'
       AND (p.last_provider_check_at IS NULL
            OR p.last_provider_check_at < NOW() - INTERVAL '10 minutes')
       AND p.provider_check_attempts < 24
     ORDER BY p.initialized_at, p.id
     LIMIT $1`,
    [batchSize]
  );
  const result = { checked: 0, queued: 0, failed: 0, abandoned: 0 };
  for (const order of candidates.rows) {
    result.checked += 1;
    try {
      const transaction = await verify(order.provider_reference, options.paystackOptions || {});
      const expectedOrder = {
        order_id: order.order_id,
        order_reference: order.order_reference,
        customer_email: order.customer_email,
        total_minor: order.total_minor,
        currency_code: order.order_currency,
      };
      const status = transaction?.status;
      const eventType = status === 'success' ? 'charge.success' : status === 'failed' ? 'charge.failed' : null;
      if (eventType) {
        const syntheticEvent = {
          event_type: eventType,
          payload: { data: {
            reference: transaction.reference,
            amount: transaction.amount,
            currency: transaction.currency,
            metadata: transaction.metadata,
          } },
        };
        const validation = validateVerifiedTransaction(syntheticEvent, transaction, expectedOrder);
        if (!validation.valid ||
            String(order.amount_minor) !== String(transaction.amount) ||
            order.payment_currency !== transaction.currency) {
          throw new Error(validation.reason || 'Reconciled transaction does not match its stored order.');
        }
        if (status === 'success') {
          const data = {
            id: transaction.id ?? null,
            reference: transaction.reference,
            status: transaction.status,
            amount: transaction.amount,
            currency: transaction.currency,
            paid_at: transaction.paid_at ?? null,
            metadata: {
              order_id: order.order_id,
              order_reference: order.order_reference,
            },
          };
          const eventId = `reconcile:success:${order.provider_reference}`;
          const inserted = await database.query(
            `INSERT INTO payment_webhook_events
               (provider, provider_event_id, event_type, payload, processing_status)
             VALUES ('paystack', $1, 'charge.success', $2::jsonb, 'received')
             ON CONFLICT (provider, provider_event_id) DO NOTHING
             RETURNING id`,
            [eventId, JSON.stringify({ event: 'charge.success', data })]
          );
          if (inserted.rowCount) result.queued += 1;
        } else {
          await database.query(
            `UPDATE payments
             SET status = 'failed', failure_reason = 'Paystack reconciliation confirmed the charge failed.',
                 last_provider_check_at = NOW(), provider_check_attempts = provider_check_attempts + 1,
                 updated_at = NOW()
             WHERE id = $1 AND status = 'pending'`,
            [order.payment_id]
          );
          await database.query(
            `UPDATE orders SET status = 'failed', updated_at = NOW()
             WHERE id = $1 AND status = 'pending'`,
            [order.order_id]
          );
          result.failed += 1;
        }
      } else if (status === 'abandoned') {
        const identityMatches =
          transaction.reference === order.provider_reference &&
          Number.isSafeInteger(transaction.amount) &&
          String(order.amount_minor) === String(transaction.amount) &&
          transaction.currency === order.payment_currency &&
          typeof transaction.customer?.email === 'string' &&
          transaction.customer.email.trim().toLowerCase() === String(order.customer_email).trim().toLowerCase() &&
          transaction.metadata?.order_id === order.order_id &&
          transaction.metadata?.order_reference === order.order_reference;
        if (!identityMatches) throw new Error('Abandoned transaction does not match its stored order/customer.');
        await database.query(
          `UPDATE payments
           SET status = 'abandoned', failure_reason = 'Paystack confirmed the checkout was abandoned.',
               last_provider_check_at = NOW(), provider_check_attempts = provider_check_attempts + 1,
               updated_at = NOW()
           WHERE id = $1 AND status = 'pending'`,
          [order.payment_id]
        );
        await database.query(
          `UPDATE orders SET status = 'cancelled', updated_at = NOW()
           WHERE id = $1 AND status = 'pending'`,
          [order.order_id]
        );
        result.abandoned += 1;
      } else {
        await database.query(
          `UPDATE payments
           SET last_provider_check_at = NOW(), provider_check_attempts = provider_check_attempts + 1,
               updated_at = NOW()
           WHERE id = $1 AND status = 'pending'`,
          [order.payment_id]
        );
      }
    } catch (error) {
      await database.query(
        `UPDATE payments
         SET last_provider_check_at = NOW(), provider_check_attempts = provider_check_attempts + 1,
             failure_reason = $2, updated_at = NOW()
         WHERE id = $1 AND status = 'pending'`,
        [order.payment_id, String(error.message || 'Provider reconciliation failed').slice(0, 500)]
      );
      console.error('Paystack payment reconciliation failed:', error.message);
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
    Boolean(String(process.env.PAYSTACK_SUPPORTED_CURRENCIES || '').trim()) &&
    typeof process.env.ACCESS_TOKEN_SECRET === 'string' && process.env.ACCESS_TOKEN_SECRET.length >= 32;
  if (!enabled || workerTimer) return false;
  const intervalMs = Number.isInteger(options.intervalMs) ? Math.max(5000, options.intervalMs) : 15000;
  const run = async () => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      const database = options.database || pool;
      await runMonitoredCycle(database, 'paystack_webhook', async () => {
        const transferSummary = await processPaystackTransferWebhookEvents(database, options);
        const summary = await processPaystackWebhookEvents(database, options);
        const fulfilment = await fulfilVerifiedPaystackEvents(database, options);
        const reconciliation = await reconcileStalePaystackPayments(database, options);
        const reconciledEvents = reconciliation.queued
          ? await processPaystackWebhookEvents(database, options)
          : { claimed: 0, verified: 0, failed: 0, ignored: 0 };
        const reconciledFulfilment = reconciledEvents.verified
          ? await fulfilVerifiedPaystackEvents(database, options)
          : { fulfilled: 0, failed: 0 };
        const failed = Number(transferSummary.failed || 0) + Number(summary.failed || 0) +
          Number(fulfilment.failed || 0) + Number(reconciledEvents.failed || 0) +
          Number(reconciledFulfilment.failed || 0);
        const claimed = Number(transferSummary.claimed || 0) + Number(summary.claimed || 0) +
          Number(reconciliation.checked || 0) + Number(reconciledEvents.claimed || 0);
        const succeeded = Number(transferSummary.processed || 0) + Number(summary.verified || 0) +
          Number(fulfilment.fulfilled || 0) + Number(reconciledEvents.verified || 0) +
          Number(reconciledFulfilment.fulfilled || 0);
        if (claimed || succeeded || failed) {
          console.log('Paystack webhook processing batch:', {
            ...summary, ...fulfilment, transferSummary, ...reconciliation,
            reconciledEvents, reconciledFulfilment,
          });
        }
        return { claimed, succeeded, failed, lastError: failed ? 'Paystack webhook or fulfilment processing failed; inspect failed event rows.' : null };
      });
    } catch (error) {
      console.error('Paystack webhook worker failed:', error.message);
    } finally { workerRunning = false; }
  };
  setWorkerEnabled(options.database || pool, 'paystack_webhook', true).catch(error => console.error('Could not update Paystack worker status:', error.message));
  workerTimer = setInterval(run, intervalMs);
  if (typeof workerTimer.unref === 'function') workerTimer.unref();
  run();
  return true;
}

function stopPaystackWebhookWorker() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = null;
  setWorkerEnabled(pool, 'paystack_webhook', false).catch(error => console.error('Could not update Paystack worker status:', error.message));
}

module.exports = {
  processPaystackWebhookEvents,
  fulfilVerifiedPaystackEvents,
  reconcileStalePaystackPayments,
  deriveAccessToken,
  validateVerifiedTransaction,
  startPaystackWebhookWorker,
  stopPaystackWebhookWorker,
};
