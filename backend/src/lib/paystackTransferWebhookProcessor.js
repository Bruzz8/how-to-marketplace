const crypto = require('node:crypto');
const { pool } = require('../config/database');
const { verifyPaystackTransfer } = require('./paystack');
const { enqueuePayoutStatusNotification } = require('./notifications');

async function ensureAccount(client, creatorId, purpose, currency) {
  const suffix = purpose === 'creator_paid' ? 'PAID' : 'AVAILABLE';
  const result = await client.query(
    "INSERT INTO financial_accounts (creator_id, account_code, account_type, account_purpose, currency_code) " +
    "VALUES ($1, $2, 'liability', $3, $4) " +
    "ON CONFLICT (creator_id, account_purpose, currency_code) WHERE creator_id IS NOT NULL " +
    "DO UPDATE SET is_active = TRUE RETURNING id",
    [creatorId, 'CREATOR-' + creatorId + '-' + suffix + '-' + currency, purpose, currency]
  );
  if (!result.rowCount) throw new Error('Could not prepare creator payout ledger account.');
  return result.rows[0].id;
}

async function postMove(client, payout, fromPurpose, toPurpose, key, description) {
  const from = await ensureAccount(client, payout.creator_id, fromPurpose, payout.currency_code);
  const to = await ensureAccount(client, payout.creator_id, toPurpose, payout.currency_code);
  const amount = BigInt(payout.amount_minor);
  if (amount <= 0n) throw new Error('Payout amount is invalid.');
  const tx = await client.query(
    "INSERT INTO ledger_transactions (transaction_reference, source_type, source_id, idempotency_key, description, currency_code) " +
    "VALUES ($1, 'creator_payout', $2, $3, $4, $5) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    ['PAYOUT-' + crypto.randomBytes(16).toString('hex').toUpperCase(), payout.id, key, description, payout.currency_code]
  );
  if (!tx.rowCount) return { duplicate: true };
  await client.query(
    "INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount_minor) " +
    "VALUES ($1, $2, 'debit', $3), ($1, $4, 'credit', $3)",
    [tx.rows[0].id, from, amount.toString(), to]
  );
  return { posted: true };
}

async function reconcilePaystackTransferEvent(database, event, options = {}) {
  const data = event?.payload?.data || {};
  if (!['transfer.success', 'transfer.failed', 'transfer.reversed'].includes(event?.event_type) ||
      typeof data.reference !== 'string' || !data.reference ||
      !Number.isSafeInteger(data.amount) || data.amount <= 0 ||
      !/^[A-Z]{3}$/.test(data.currency || '')) {
    throw new Error('Unsupported or invalid Paystack transfer event.');
  }
  const verified = await (options.verifyTransfer || verifyPaystackTransfer)(data.reference, options.paystackOptions || {});
  const expected = event.event_type === 'transfer.success' ? 'success' : event.event_type === 'transfer.failed' ? 'failed' : 'reversed';
  if (verified.reference !== data.reference || verified.status !== expected ||
      Number(verified.amountMinor) !== data.amount ||
      String(verified.currencyCode || '').toUpperCase() !== data.currency) {
    throw new Error('Paystack transfer verification does not match the signed event.');
  }

  const client = await database.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      "SELECT pa.id AS attempt_id, pa.status AS attempt_status, p.id, p.creator_id, p.currency_code, p.amount_minor, p.status AS payout_status " +
      "FROM payout_attempts pa JOIN payouts p ON p.id = pa.payout_id " +
      "WHERE pa.provider = 'paystack' AND pa.provider_reference = $1 FOR UPDATE OF pa, p",
      [data.reference]
    );
    if (!found.rowCount) throw new Error('Transfer does not match a stored payout attempt.');
    const payout = found.rows[0];
    if (String(payout.amount_minor) !== String(data.amount) || payout.currency_code !== data.currency) {
      throw new Error('Transfer amount or currency does not match the stored payout.');
    }

    if (event.event_type === 'transfer.success') {
      if (payout.payout_status === 'paid' && payout.attempt_status === 'successful') {
        await client.query('COMMIT');
        return { processed: true, duplicate: true };
      }
      if (!['processing', 'approved'].includes(payout.payout_status) ||
          !['pending', 'processing'].includes(payout.attempt_status)) {
        throw new Error('Payout is not in a state that can be marked paid.');
      }
      await postMove(client, payout, 'creator_reserved', 'creator_paid',
        'creator-payout-paid:' + payout.id, 'Confirmed Paystack creator payout ' + payout.id);
      await client.query("UPDATE payout_attempts SET status = 'successful', failure_reason = NULL, completed_at = NOW() WHERE id = $1", [payout.attempt_id]);
      await client.query("UPDATE payouts SET status = 'paid', processed_at = NOW(), updated_at = NOW() WHERE id = $1", [payout.id]);
      await enqueuePayoutStatusNotification(client, payout.id, 'paid', payout.attempt_id);
      await client.query(
        "INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, description, after_data) " +
        "VALUES ('system', 'payout.paystack_transfer_succeeded', 'payout', $1, 'Paystack confirmed creator payout and ledger settlement', $2::jsonb)",
        [payout.id, JSON.stringify({ reference: data.reference, amountMinor: String(data.amount), currencyCode: data.currency })]
      );
    } else if (event.event_type === 'transfer.failed') {
      if (payout.payout_status === 'paid' || payout.attempt_status === 'successful') {
        throw new Error('A completed payout cannot be changed by a later failed event.');
      }
      await client.query("UPDATE payout_attempts SET status = 'failed', failure_reason = 'Paystack confirmed the transfer failed.', completed_at = NOW() WHERE id = $1 AND status <> 'successful'", [payout.attempt_id]);
      await client.query("UPDATE payouts SET status = 'failed', updated_at = NOW() WHERE id = $1 AND status <> 'paid'", [payout.id]);
      await enqueuePayoutStatusNotification(client, payout.id, 'failed', payout.attempt_id);
      await client.query(
        "INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, description, after_data) " +
        "VALUES ('system', 'payout.paystack_transfer_failed', 'payout', $1, 'Paystack confirmed transfer failure; reserved earnings remain reserved for review', $2::jsonb)",
        [payout.id, JSON.stringify({ reference: data.reference, amountMinor: String(data.amount), currencyCode: data.currency })]
      );
    } else {
      if (payout.payout_status !== 'paid' || payout.attempt_status !== 'successful') {
        throw new Error('A reversed transfer must match a previously completed payout.');
      }
      await postMove(client, payout, 'creator_paid', 'creator_available',
        'creator-payout-reversed:' + payout.id, 'Paystack reversal returned creator payout ' + payout.id);
      await client.query("UPDATE payout_attempts SET status = 'failed', failure_reason = 'Paystack reversed the transfer.', completed_at = NOW() WHERE id = $1", [payout.attempt_id]);
      await client.query("UPDATE payouts SET status = 'failed', updated_at = NOW() WHERE id = $1", [payout.id]);
      await enqueuePayoutStatusNotification(client, payout.id, 'reversed', payout.attempt_id);
      await client.query(
        "INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, description, after_data) " +
        "VALUES ('system', 'payout.paystack_transfer_reversed', 'payout', $1, 'Paystack reversal returned creator earnings to available balance', $2::jsonb)",
        [payout.id, JSON.stringify({ reference: data.reference, amountMinor: String(data.amount), currencyCode: data.currency })]
      );
    }

    await client.query(
      "UPDATE payment_webhook_events SET processing_status = 'processed', processing_started_at = NULL, processed_at = NOW(), last_error = NULL, " +
      "payload = payload || jsonb_build_object('verification', jsonb_build_object('status', $2::text, 'verified_at', NOW())) " +
      "WHERE id = $1 AND processing_status = 'processing'",
      [event.id, expected]
    );
    await client.query('COMMIT');
    return { processed: true, status: expected };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally {
    client.release();
  }
}

async function processPaystackTransferWebhookEvents(database = pool, options = {}) {
  if (!database || options.enabled === false || process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED !== 'true') {
    return { claimed: 0, processed: 0, failed: 0 };
  }
  const claimed = await database.query(
    "WITH next_events AS (" +
    " SELECT id FROM payment_webhook_events WHERE provider = 'paystack' " +
    " AND event_type IN ('transfer.success', 'transfer.failed', 'transfer.reversed') AND processing_attempts < 10 " +
    " AND (processing_status IN ('received', 'failed') OR (processing_status = 'processing' AND processing_started_at < NOW() - INTERVAL '10 minutes')) " +
    " ORDER BY received_at, id FOR UPDATE SKIP LOCKED LIMIT $1" +
    ") UPDATE payment_webhook_events e SET processing_status = 'processing', processing_started_at = NOW(), " +
    "processing_attempts = e.processing_attempts + 1, last_error = NULL FROM next_events n WHERE e.id = n.id " +
    "RETURNING e.id, e.event_type, e.payload",
    [Number.isInteger(options.batchSize) ? Math.max(1, Math.min(options.batchSize, 25)) : 10]
  );
  const result = { claimed: claimed.rowCount, processed: 0, failed: 0 };
  for (const event of claimed.rows) {
    try {
      await reconcilePaystackTransferEvent(database, event, options);
      result.processed += 1;
    } catch (error) {
      await database.query(
        "UPDATE payment_webhook_events SET processing_status = 'failed', processing_started_at = NULL, last_error = $2 " +
        "WHERE id = $1 AND processing_status = 'processing'",
        [event.id, String(error.message || 'Transfer reconciliation failed').slice(0, 1000)]
      );
      result.failed += 1;
    }
  }
  return result;
}

module.exports = { reconcilePaystackTransferEvent, processPaystackTransferWebhookEvents };
