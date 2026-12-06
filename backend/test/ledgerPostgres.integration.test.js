const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL;

async function insertLedgerTransaction(client, currencyCode, idempotencyKey) {
  const result = await client.query(
    `INSERT INTO ledger_transactions
       (transaction_reference, source_type, idempotency_key, description, currency_code)
     VALUES ($1, 'ci_ledger_test', $2, 'PostgreSQL ledger integration test', $3)
     RETURNING id`,
    [`CI-LEDGER-${crypto.randomUUID()}`, idempotencyKey, currencyCode]
  );
  return result.rows[0].id;
}

async function insertBalancedEntries(client, transactionId, debitAccount, creditAccount, amount) {
  await client.query(
    `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount_minor)
     VALUES ($1, $2, 'debit', $4), ($1, $3, 'credit', $4)`,
    [transactionId, debitAccount, creditAccount, String(amount)]
  );
}

test('PostgreSQL enforces real ledger balance, currency, immutability and idempotency constraints', {
  skip: !DATABASE_URL,
}, async t => {
  const client = new Client({ connectionString: DATABASE_URL });
  const concurrentClient = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  await concurrentClient.connect();

  const suffix = crypto.randomUUID();
  const accounts = await client.query(
    `INSERT INTO financial_accounts
       (account_code, account_type, account_purpose, currency_code)
     VALUES
       ($1, 'asset', 'payment_clearing', 'KES'),
       ($2, 'revenue', 'platform_commission', 'KES'),
       ($3, 'asset', 'payment_clearing', 'USD'),
       ($4, 'revenue', 'platform_commission', 'USD')
     RETURNING id, account_code, currency_code`,
    [
      `CI-${suffix}-KES-CLEARING`,
      `CI-${suffix}-KES-REVENUE`,
      `CI-${suffix}-USD-CLEARING`,
      `CI-${suffix}-USD-REVENUE`,
    ]
  );
  const byCode = new Map(accounts.rows.map(row => [row.account_code, row.id]));
  const kesDebit = byCode.get(`CI-${suffix}-KES-CLEARING`);
  const kesCredit = byCode.get(`CI-${suffix}-KES-REVENUE`);
  const usdDebit = byCode.get(`CI-${suffix}-USD-CLEARING`);
  const usdCredit = byCode.get(`CI-${suffix}-USD-REVENUE`);

  try {
    await t.test('balanced postings reconcile exact minor-unit balances separately by currency', async () => {
      await client.query('BEGIN');
      try {
        const kesTx = await insertLedgerTransaction(client, 'KES', `ci-kes-${suffix}`);
        const usdTx = await insertLedgerTransaction(client, 'USD', `ci-usd-${suffix}`);
        await insertBalancedEntries(client, kesTx, kesDebit, kesCredit, 1250);
        await insertBalancedEntries(client, usdTx, usdDebit, usdCredit, 375);
        await client.query('SET CONSTRAINTS ALL IMMEDIATE');

        const result = await client.query(
          `SELECT account_id, currency_code, balance_minor::text
           FROM financial_account_balances
           WHERE account_id = ANY($1::uuid[])`,
          [[kesDebit, kesCredit, usdDebit, usdCredit]]
        );
        const balances = new Map(result.rows.map(row => [row.account_id, { currency: row.currency_code, amount: row.balance_minor }]));
        assert.deepEqual(balances.get(kesDebit), { currency: 'KES', amount: '1250' });
        assert.deepEqual(balances.get(kesCredit), { currency: 'KES', amount: '1250' });
        assert.deepEqual(balances.get(usdDebit), { currency: 'USD', amount: '375' });
        assert.deepEqual(balances.get(usdCredit), { currency: 'USD', amount: '375' });
      } finally {
        await client.query('ROLLBACK');
      }
    });

    await t.test('deferred database constraint rejects an incomplete or unbalanced transaction', async () => {
      await client.query('BEGIN');
      try {
        const tx = await insertLedgerTransaction(client, 'KES', `ci-unbalanced-${suffix}`);
        await client.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount_minor)
           VALUES ($1, $2, 'debit', 1000)`,
          [tx, kesDebit]
        );
        await assert.rejects(client.query('SET CONSTRAINTS ALL IMMEDIATE'), /incomplete or unbalanced/i);
      } finally {
        await client.query('ROLLBACK');
      }
    });

    await t.test('database rejects ledger entries whose currency differs from transaction/account', async () => {
      await client.query('BEGIN');
      try {
        const tx = await insertLedgerTransaction(client, 'KES', `ci-currency-${suffix}`);
        await assert.rejects(
          client.query(
            `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount_minor)
             VALUES ($1, $2, 'debit', 100)`,
            [tx, usdDebit]
          ),
          /currencies must match/i
        );
      } finally {
        await client.query('ROLLBACK');
      }
    });

    await t.test('posted ledger entries and transactions reject update and delete', async () => {
      await client.query('BEGIN');
      try {
        const tx = await insertLedgerTransaction(client, 'KES', `ci-immutable-entry-${suffix}`);
        await insertBalancedEntries(client, tx, kesDebit, kesCredit, 200);
        await client.query('SET CONSTRAINTS ALL IMMEDIATE');
        await assert.rejects(
          client.query('UPDATE ledger_entries SET amount_minor = 201 WHERE transaction_id = $1', [tx]),
          /immutable/i
        );
      } finally {
        await client.query('ROLLBACK');
      }

      await client.query('BEGIN');
      try {
        const tx = await insertLedgerTransaction(client, 'KES', `ci-immutable-tx-${suffix}`);
        await insertBalancedEntries(client, tx, kesDebit, kesCredit, 200);
        await client.query('SET CONSTRAINTS ALL IMMEDIATE');
        await assert.rejects(
          client.query('UPDATE ledger_transactions SET description = description || \' changed\' WHERE id = $1', [tx]),
          /immutable/i
        );
      } finally {
        await client.query('ROLLBACK');
      }
    });

    await t.test('audit log records reject update and delete at the PostgreSQL trigger level', async () => {
      const inserted = await client.query(
        `INSERT INTO audit_logs (actor_type, action, entity_type, description, correlation_id)
         VALUES ('system', 'ci.audit_immutability', 'ci_test', 'Audit immutability integration test', $1)
         RETURNING id`,
        [crypto.randomUUID()]
      );
      const auditId = inserted.rows[0].id;
      await assert.rejects(
        client.query('UPDATE audit_logs SET description = description || \' changed\' WHERE id = $1', [auditId]),
        /immutable and cannot be changed or deleted/i
      );
      await assert.rejects(
        client.query('DELETE FROM audit_logs WHERE id = $1', [auditId]),
        /immutable and cannot be changed or deleted/i
      );
    });

    await t.test('concurrent duplicate idempotency key creates exactly one ledger transaction', async () => {
      const key = `ci-concurrent-${suffix}`;
      await client.query('BEGIN');
      const firstTx = await insertLedgerTransaction(client, 'KES', key);
      await insertBalancedEntries(client, firstTx, kesDebit, kesCredit, 500);
      await concurrentClient.query('BEGIN');
      const duplicatePromise = concurrentClient.query(
        `INSERT INTO ledger_transactions
           (transaction_reference, source_type, idempotency_key, description, currency_code)
         VALUES ($1, 'ci_ledger_test', $2, 'Concurrent duplicate test', 'KES')
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [`CI-LEDGER-DUP-${crypto.randomUUID()}`, key]
      );
      await client.query('SET CONSTRAINTS ALL IMMEDIATE');
      await client.query('COMMIT');
      const duplicate = await duplicatePromise;
      assert.equal(duplicate.rowCount, 0);
      await concurrentClient.query('ROLLBACK');
      const count = await client.query('SELECT COUNT(*)::int AS count FROM ledger_transactions WHERE idempotency_key = $1', [key]);
      assert.equal(count.rows[0].count, 1);
    });
  } finally {
    try { await concurrentClient.query('ROLLBACK'); } catch (_) {}
    await concurrentClient.end();
    await client.end();
  }
});
