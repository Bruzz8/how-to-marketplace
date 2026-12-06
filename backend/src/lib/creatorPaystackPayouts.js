const crypto = require('node:crypto');
const { initiatePaystackTransfer } = require('./paystack');
const { enqueuePayoutStatusNotification } = require('./notifications');

function payoutError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function assertTransferConfiguration() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED !== 'true') {
    throw payoutError(503, 'Paystack creator transfers are disabled.');
  }
  if (typeof key !== 'string' || !/^sk_(test|live)_/.test(key)) {
    throw payoutError(503, 'Paystack transfer credentials are not configured.');
  }
  if (key.startsWith('sk_live_') && process.env.PAYSTACK_PAYOUT_LIVE_ENABLED !== 'true') {
    throw payoutError(503, 'Live creator payouts require separate owner approval.');
  }
}

async function initiateApprovedPaystackPayout(database, payoutId, options = {}) {
  assertTransferConfiguration();
  if (typeof payoutId !== 'string' || !/^[0-9a-f-]{36}$/i.test(payoutId)) {
    throw payoutError(400, 'A valid payout ID is required.');
  }
  if (!database) throw payoutError(503, 'Payout storage is unavailable.');

  const client = await database.connect();
  let attempt;
  let transferInput;
  try {
    await client.query('BEGIN');
    const payoutResult = await client.query(
      "SELECT id, creator_id, currency_code, amount_minor, status, ledger_transaction_id\n       FROM payouts WHERE id = $1 FOR UPDATE",
      [payoutId]
    );
    if (!payoutResult.rowCount) throw payoutError(404, 'Payout not found.');
    const payout = payoutResult.rows[0];
    if (payout.status !== 'approved' && payout.status !== 'processing') {
      throw payoutError(409, 'Only an admin-approved payout can be sent to Paystack.');
    }
    if (payout.currency_code !== 'KES') {
      throw payoutError(409, 'The initial Paystack payout integration supports KES payouts only.');
    }
    if (!payout.ledger_transaction_id) {
      throw payoutError(409, 'This payout has no linked ledger reservation and cannot be transferred.');
    }
    const amountMinor = Number(payout.amount_minor);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw payoutError(409, 'The payout amount is not a valid Paystack transfer amount.');
    }

    const destination = await client.query(
      "SELECT provider_recipient_code\n       FROM creator_payout_destinations\n       WHERE creator_id = $1 AND provider = 'paystack'\n         AND currency_code = $2 AND provider_status = 'active'\n       FOR UPDATE",
      [payout.creator_id, payout.currency_code]
    );
    if (!destination.rowCount) throw payoutError(409, 'The creator has no active Paystack payout destination.');
    const recipientCode = destination.rows[0].provider_recipient_code;

    const latest = await client.query(
      "SELECT id, provider_reference, attempt_number, status\n       FROM payout_attempts\n       WHERE payout_id = $1 AND provider = 'paystack'\n       ORDER BY attempt_number DESC\n       LIMIT 1 FOR UPDATE",
      [payout.id]
    );
    if (latest.rowCount && latest.rows[0].status === 'successful') {
      await client.query('COMMIT');
      return { initiated: false, alreadySuccessful: true, attempt: latest.rows[0] };
    }
    if (latest.rowCount && latest.rows[0].status === 'processing') {
      await client.query('COMMIT');
      return { initiated: false, alreadyProcessing: true, attempt: latest.rows[0] };
    }

    if (latest.rowCount && latest.rows[0].status === 'pending') {
      attempt = latest.rows[0];
    } else {
      if (payout.status !== 'approved') {
        throw payoutError(409, 'A failed payout must be reviewed and re-approved before another transfer attempt.');
      }
      const attemptNumber = latest.rowCount ? Number(latest.rows[0].attempt_number) + 1 : 1;
      const reference = 'payout_' + crypto.randomUUID();
      const inserted = await client.query(
        "INSERT INTO payout_attempts\n           (payout_id, provider, provider_reference, attempt_number, status)\n         VALUES ($1, 'paystack', $2, $3, 'pending')\n         RETURNING id, provider_reference, attempt_number, status",
        [payout.id, reference, attemptNumber]
      );
      attempt = inserted.rows[0];
    }

    await client.query(
      "UPDATE payouts SET status = 'processing', updated_at = NOW() WHERE id = $1",
      [payout.id]
    );
    await enqueuePayoutStatusNotification(client, payout.id, 'processing', attempt.id);
    await client.query(
      "INSERT INTO audit_logs\n         (actor_type, action, entity_type, entity_id, description, after_data)\n       VALUES ('system', 'payout.paystack_transfer_started', 'payout', $1,\n               'An approved creator payout was submitted to Paystack using a traceable transfer reference',\n               $2::jsonb)",
      [payout.id, JSON.stringify({
        provider: 'paystack',
        providerReference: attempt.provider_reference,
        attemptNumber: attempt.attempt_number,
        amountMinor: String(payout.amount_minor),
        currencyCode: payout.currency_code,
      })]
    );
    transferInput = {
      amountMinor,
      currencyCode: payout.currency_code,
      recipientCode,
      reference: attempt.provider_reference,
      reason: 'HOW TO? creator payout ' + payout.id,
    };
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally {
    client.release();
  }

  try {
    const transfer = await (options.initiateTransfer || initiatePaystackTransfer)(
      transferInput,
      options.paystackOptions || {}
    );
    const update = await database.query(
      "UPDATE payout_attempts SET status = 'processing', failure_reason = NULL\n       WHERE id = $1 AND status = 'pending'\n       RETURNING id, provider_reference, attempt_number, status",
      [attempt.id]
    );
    return {
      initiated: true,
      transfer,
      attempt: update.rows[0] || { ...attempt, status: 'processing' },
    };
  } catch (error) {
    const definiteProviderRejection = Number.isInteger(error.status) && error.status >= 400 && error.status < 500;
    const failureClient = await database.connect();
    try {
      await failureClient.query('BEGIN');
      await failureClient.query(
        "UPDATE payout_attempts\\n         SET status = CASE WHEN $2 THEN 'failed' ELSE 'pending' END,\\n             failure_reason = $3\\n         WHERE id = $1 AND status = 'pending'",
        [attempt.id, definiteProviderRejection, String(error.message || 'Paystack transfer request failed').slice(0, 1000)]
      );
      if (definiteProviderRejection) {
        const failed = await failureClient.query(
          "UPDATE payouts SET status = 'failed', updated_at = NOW()\\n           WHERE id = $1 AND status = 'processing' RETURNING id",
          [payoutId]
        );
        if (failed.rowCount) await enqueuePayoutStatusNotification(failureClient, payoutId, 'failed', attempt.id);
      }
      await failureClient.query('COMMIT');
    } catch (recordError) {
      try { await failureClient.query('ROLLBACK'); } catch (_) {}
      console.error('Payout transfer failure could not be recorded:', recordError.message);
    } finally { failureClient.release(); }
    throw error;
  }}

module.exports = { initiateApprovedPaystackPayout };
