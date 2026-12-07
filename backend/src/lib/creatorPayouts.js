const crypto = require('node:crypto');
const { enqueuePayoutStatusNotification } = require('./notifications');

function payoutError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function requestEarlyWithdrawal(database, userId, amountMinorInput, currencyInput, idempotencyKey) {
  if (!/^[1-9][0-9]{0,17}$/.test(String(amountMinorInput || ''))) {
    throw payoutError(400, 'Enter a positive withdrawal amount in minor currency units.');
  }
  const amountMinor = BigInt(amountMinorInput);
  const currencyCode = String(currencyInput || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    throw payoutError(400, 'Choose a valid three-letter currency code.');
  }
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{16,180}$/.test(idempotencyKey)) {
    throw payoutError(400, 'A valid idempotency key is required. Please submit the request again.');
  }

  const client = await database.connect();
  try {
    await client.query('BEGIN');

    const existing = await client.query(
      `SELECT id, payout_reference, amount_minor, currency_code, status, request_type
       FROM payouts WHERE creator_id = (
         SELECT id FROM creator_profiles WHERE user_id = $1
       ) AND idempotency_key = $2
       FOR UPDATE`,
      [userId, idempotencyKey]
    );
    if (existing.rowCount) {
      await client.query('COMMIT');
      return { payout: existing.rows[0], duplicate: true };
    }
    const keyOwner = await client.query(
      'SELECT creator_id FROM payouts WHERE idempotency_key = $1 LIMIT 1',
      [idempotencyKey]
    );
    if (keyOwner.rowCount && keyOwner.rows[0].creator_id) {
      throw payoutError(409, 'This request key has already been used.');
    }

    const profile = await client.query(
      'SELECT id FROM creator_profiles WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    if (!profile.rowCount) throw payoutError(404, 'Creator profile not found.');
    const creatorId = profile.rows[0].id;

    const availableAccount = await client.query(
      `SELECT id FROM financial_accounts
       WHERE creator_id = $1 AND account_purpose = 'creator_available'
         AND currency_code = $2 AND is_active = TRUE
       FOR UPDATE`,
      [creatorId, currencyCode]
    );
    if (!availableAccount.rowCount) {
      throw payoutError(409, 'There are no available earnings in the selected currency.');
    }
    const balanceResult = await client.query(
      'SELECT balance_minor FROM financial_account_balances WHERE account_id = $1',
      [availableAccount.rows[0].id]
    );
    const availableMinor = BigInt(balanceResult.rows[0]?.balance_minor || 0);
    if (availableMinor < amountMinor) {
      throw payoutError(409, 'The requested amount exceeds your available earnings in this currency.');
    }

    const reservedAccount = await client.query(
      `INSERT INTO financial_accounts
         (creator_id, account_code, account_type, account_purpose, currency_code)
       VALUES ($1, $2, 'liability', 'creator_reserved', $3)
       ON CONFLICT (creator_id, account_purpose, currency_code) WHERE creator_id IS NOT NULL
       DO UPDATE SET is_active = TRUE
       RETURNING id`,
      [creatorId, `CREATOR-${creatorId}-RESERVED-${currencyCode}`, currencyCode]
    );
    if (!reservedAccount.rowCount) throw new Error('Could not prepare the creator reserved-earnings account.');

    const payoutReference = `PAYOUT-EARLY-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
    const payout = await client.query(
      `INSERT INTO payouts
         (payout_reference, creator_id, currency_code, amount_minor, status, request_type, idempotency_key)
       VALUES ($1, $2, $3, $4, 'requested', 'early_withdrawal', $5)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id, payout_reference, amount_minor, currency_code, status, request_type`,
      [payoutReference, creatorId, currencyCode, amountMinor.toString(), idempotencyKey]
    );
    if (!payout.rowCount) {
      const duplicate = await client.query(
        `SELECT id, payout_reference, amount_minor, currency_code, status, request_type
         FROM payouts WHERE creator_id = $1 AND idempotency_key = $2 FOR UPDATE`,
        [creatorId, idempotencyKey]
      );
      if (!duplicate.rowCount) throw payoutError(409, 'This withdrawal request could not be created. Please try again.');
      await client.query('COMMIT');
      return { payout: duplicate.rows[0], duplicate: true };
    }

    const payoutId = payout.rows[0].id;
    const transaction = await client.query(
      `INSERT INTO ledger_transactions
         (transaction_reference, source_type, source_id, idempotency_key, description, currency_code)
       VALUES ($1, 'early_withdrawal_reservation', $2, $3, $4, $5)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        `LEDGER-${crypto.randomBytes(16).toString('hex').toUpperCase()}`,
        payoutId,
        `early-withdrawal-reserve:${payoutId}`,
        `Reserve creator earnings for early withdrawal ${payoutReference}`,
        currencyCode,
      ]
    );
    if (!transaction.rowCount) throw new Error('Early withdrawal ledger reservation already exists unexpectedly.');
    const transactionId = transaction.rows[0].id;
    await client.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount_minor)
       VALUES ($1, $2, 'debit', $3), ($1, $4, 'credit', $3)`,
      [transactionId, availableAccount.rows[0].id, amountMinor.toString(), reservedAccount.rows[0].id]
    );
    await client.query(
      'UPDATE payouts SET ledger_transaction_id = $2, updated_at = NOW() WHERE id = $1',
      [payoutId, transactionId]
    );
    await enqueuePayoutStatusNotification(client, payoutId, 'requested', 'initial-request');
    await client.query(
      `INSERT INTO audit_logs
         (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'creator.early_withdrawal_requested', 'payout', $2,
               'Creator requested an early withdrawal; funds reserved pending payout processing',
               $3::jsonb)`,
      [userId, payoutId, JSON.stringify({ amountMinor: amountMinor.toString(), currencyCode, payoutReference })]
    );

    await client.query('COMMIT');
    return { payout: { ...payout.rows[0], id: payoutId }, duplicate: false };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { requestEarlyWithdrawal };
