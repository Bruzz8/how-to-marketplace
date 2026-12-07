const crypto = require('node:crypto');
const { runMonitoredCycle, setWorkerEnabled } = require('./workerMonitoring');
const { enqueuePayoutStatusNotification } = require('./notifications');

function dateOnly(date) {
  return date.toISOString().slice(0, 10);
}

function previousCompletedWeek(now = new Date()) {
  const current = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const daysSinceMonday = (current.getUTCDay() + 6) % 7;
  current.setUTCDate(current.getUTCDate() - daysSinceMonday);
  const periodEnd = new Date(current);
  periodEnd.setUTCDate(periodEnd.getUTCDate() - 1);
  const periodStart = new Date(periodEnd);
  periodStart.setUTCDate(periodStart.getUTCDate() - 6);
  return { periodStart: dateOnly(periodStart), periodEnd: dateOnly(periodEnd) };
}

async function ensureCreatorAccount(client, creatorId, purpose, currencyCode) {
  const accountCode = `CREATOR-${creatorId}-${purpose.toUpperCase()}-${currencyCode}`;
  const result = await client.query(
    `INSERT INTO financial_accounts
       (creator_id, account_code, account_type, account_purpose, currency_code)
     VALUES ($1, $2, 'liability', $3, $4)
     ON CONFLICT (creator_id, account_purpose, currency_code) WHERE creator_id IS NOT NULL
     DO UPDATE SET is_active = TRUE
     RETURNING id`,
    [creatorId, accountCode, purpose, currencyCode]
  );
  if (!result.rowCount) throw new Error(`Could not prepare the creator ${purpose} account.`);
  return result.rows[0].id;
}

async function createWeeklyPayoutBatches(database, options = {}) {
  if (!database) return { batchesCreated: 0, payoutsCreated: 0 };
  const { periodStart, periodEnd } = previousCompletedWeek(options.now || new Date());
  const client = await database.connect();
  const summary = { batchesCreated: 0, payoutsCreated: 0 };
  try {
    await client.query('BEGIN');
    const balances = await client.query(
      `SELECT creator_id, currency_code
       FROM creator_financial_balances
       WHERE available_minor > 0
       ORDER BY currency_code, creator_id`
    );
    const currencies = [...new Set(balances.rows.map(row => row.currency_code))];

    for (const currencyCode of currencies) {
      const currencyCreators = balances.rows.filter(row => row.currency_code === currencyCode);
      if (!currencyCreators.length) continue;
      const batchReference = `WEEKLY-${periodStart.replaceAll('-', '')}-${currencyCode}`;
      const batch = await client.query(
        `INSERT INTO payout_batches (batch_reference, period_start, period_end, currency_code, status)
         VALUES ($1, $2, $3, $4, 'draft')
         ON CONFLICT (period_start, period_end, currency_code) DO NOTHING
         RETURNING id`,
        [batchReference, periodStart, periodEnd, currencyCode]
      );
      if (!batch.rowCount) continue;
      const batchId = batch.rows[0].id;
      let batchPayoutCount = 0;

      for (const row of currencyCreators) {
        const availableAccount = await client.query(
          `SELECT id FROM financial_accounts
           WHERE creator_id = $1 AND account_purpose = 'creator_available'
             AND currency_code = $2 AND is_active = TRUE
           FOR UPDATE`,
          [row.creator_id, currencyCode]
        );
        if (!availableAccount.rowCount) continue;
        const balance = await client.query(
          'SELECT balance_minor FROM financial_account_balances WHERE account_id = $1',
          [availableAccount.rows[0].id]
        );
        const amount = BigInt(balance.rows[0]?.balance_minor || 0);
        if (amount <= 0n) continue;

        const payoutReference = `PAYOUT-WEEKLY-${periodStart.replaceAll('-', '')}-${row.creator_id}-${currencyCode}`;
        const payout = await client.query(
          `INSERT INTO payouts
             (payout_reference, creator_id, payout_batch_id, currency_code, amount_minor, status, request_type)
           VALUES ($1, $2, $3, $4, $5, 'requested', 'scheduled')
           ON CONFLICT (payout_reference) DO NOTHING
           RETURNING id`,
          [payoutReference, row.creator_id, batchId, currencyCode, amount.toString()]
        );
        if (!payout.rowCount) continue;
        const payoutId = payout.rows[0].id;
        const reservedAccountId = await ensureCreatorAccount(client, row.creator_id, 'creator_reserved', currencyCode);
        const idempotencyKey = `weekly-payout-reserve:${payoutId}`;
        const transaction = await client.query(
          `INSERT INTO ledger_transactions
             (transaction_reference, source_type, source_id, idempotency_key, description, currency_code)
           VALUES ($1, 'payout_reservation', $2, $3, $4, $5)
           ON CONFLICT (idempotency_key) DO NOTHING
           RETURNING id`,
          [
            `LEDGER-${crypto.randomBytes(16).toString('hex').toUpperCase()}`,
            payoutId,
            idempotencyKey,
            `Reserve creator earnings for scheduled payout ${payoutReference}`,
            currencyCode,
          ]
        );
        if (!transaction.rowCount) throw new Error('Scheduled payout reservation already exists without its payout link.');
        const transactionId = transaction.rows[0].id;
        await client.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount_minor)
           VALUES ($1, $2, 'debit', $3), ($1, $4, 'credit', $3)`,
          [transactionId, availableAccount.rows[0].id, amount.toString(), reservedAccountId]
        );
        await client.query(
          'UPDATE payouts SET ledger_transaction_id = $2, updated_at = NOW() WHERE id = $1',
          [payoutId, transactionId]
        );
        await enqueuePayoutStatusNotification(client, payoutId, 'requested', 'scheduled-batch');
        batchPayoutCount += 1;
      }

      if (batchPayoutCount === 0) {
        await client.query("DELETE FROM payout_batches WHERE id = $1 AND status = 'draft'", [batchId]);
      } else {
        summary.batchesCreated += 1;
        summary.payoutsCreated += batchPayoutCount;
      }
    }

    await client.query('COMMIT');
    return summary;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally {
    client.release();
  }
}

let schedulerTimer;
let schedulerDatabase;

function startWeeklyPayoutScheduler(database, options = {}) {
  if (schedulerTimer || process.env.PAYOUT_SCHEDULER_ENABLED !== 'true') return;
  const intervalMs = Number.isInteger(options.intervalMs) ? Math.max(60_000, options.intervalMs) : 60 * 60 * 1000;
  const run = async () => {
    try {
      const result = await runMonitoredCycle(database, 'weekly_payout_scheduler', async () => {
        const summary = await createWeeklyPayoutBatches(database);
        return { claimed: summary.payoutsCreated, succeeded: summary.payoutsCreated, failed: 0, batchesCreated: summary.batchesCreated };
      });
      if (result?.batchesCreated) console.info('Weekly payout batches prepared:', result);
    } catch (error) {
      console.error('Weekly payout batch preparation failed:', error.message);
    }
  };
  schedulerDatabase = database;
  setWorkerEnabled(database, 'weekly_payout_scheduler', true).catch(error => console.error('Could not update weekly payout worker status:', error.message));
  schedulerTimer = setInterval(run, intervalMs);
  schedulerTimer.unref();
  run();
}

function stopWeeklyPayoutScheduler() {
  if (schedulerTimer) clearInterval(schedulerTimer);
  schedulerTimer = undefined;
  if (schedulerDatabase) setWorkerEnabled(schedulerDatabase, 'weekly_payout_scheduler', false).catch(error => console.error('Could not update weekly payout worker status:', error.message));
  schedulerDatabase = undefined;
}

module.exports = { previousCompletedWeek, createWeeklyPayoutBatches, startWeeklyPayoutScheduler, stopWeeklyPayoutScheduler };
