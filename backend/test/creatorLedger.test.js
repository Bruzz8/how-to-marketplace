const { test } = require('node:test');
const assert = require('node:assert/strict');
const { postCreatorSaleLedgerTransaction, postCompanySaleLedgerTransaction } = require('../src/lib/creatorLedger');

const CREATOR_ID = '123e4567-e89b-42d3-a456-426614174000';

function fakeClient(options = {}) {
  const state = { entries: [], transactions: [], accounts: [] };
  return {
    state,
    async query(sql, values = []) {
      if (sql.includes('INSERT INTO financial_accounts')) {
        state.accounts.push({ sql, values });
        if (sql.includes("'creator_pending'")) return { rowCount: 1, rows: [{ id: 'creator-pending-account' }] };
        if (values[2] === 'payment_clearing') return { rowCount: 1, rows: [{ id: 'payment-clearing-account' }] };
        if (values[2] === 'platform_commission') return { rowCount: 1, rows: [{ id: 'platform-commission-account' }] };
        if (values[2] === 'company_product_revenue') return { rowCount: 1, rows: [{ id: 'company-product-revenue-account' }] };
      }
      if (sql.includes('INSERT INTO ledger_transactions')) {
        state.transactions.push({ sql, values });
        return options.duplicate
          ? { rowCount: 0, rows: [] }
          : { rowCount: 1, rows: [{ id: 'ledger-transaction-1' }] };
      }
      if (sql.includes('INSERT INTO ledger_entries')) {
        state.entries.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected ledger query: ' + sql);
    },
  };
}

test('creator sale posts an idempotent balanced 80/20 ledger allocation', async () => {
  const client = fakeClient();
  const result = await postCreatorSaleLedgerTransaction(client, {
    id: '123e4567-e89b-42d3-a456-426614174001',
    owner_type_snapshot: 'creator',
    creator_id_snapshot: CREATOR_ID,
    currency_code: 'KES',
    line_total_minor: '1200',
    creator_share_minor: '960',
    platform_share_minor: '240',
  });
  assert.equal(result.posted, true);
  assert.equal(result.entryCount, 3);
  assert.equal(client.state.transactions.length, 1);
  assert.equal(client.state.transactions[0].values[2], 'creator-sale:123e4567-e89b-42d3-a456-426614174001');
  const debits = client.state.entries.filter(entry => entry.values[2] === 'debit').reduce((sum, entry) => sum + BigInt(entry.values[3]), 0n);
  const credits = client.state.entries.filter(entry => entry.values[2] === 'credit').reduce((sum, entry) => sum + BigInt(entry.values[3]), 0n);
  assert.equal(debits, 1200n);
  assert.equal(credits, 1200n);
  assert.deepEqual(client.state.entries.map(entry => [entry.values[2], entry.values[3]]), [
    ['debit', '1200'], ['credit', '960'], ['credit', '240'],
  ]);
});

test('duplicate creator sale ledger posting does not create duplicate entries', async () => {
  const client = fakeClient({ duplicate: true });
  const result = await postCreatorSaleLedgerTransaction(client, {
    id: '123e4567-e89b-42d3-a456-426614174001',
    owner_type_snapshot: 'creator',
    creator_id_snapshot: CREATOR_ID,
    currency_code: 'KES',
    line_total_minor: '1200',
    creator_share_minor: '960',
    platform_share_minor: '240',
  });
  assert.deepEqual(result, { posted: false, duplicate: true });
  assert.equal(client.state.entries.length, 0);
});

test('creator sale ledger rejects allocations that do not match the 80/20 snapshot', async () => {
  const client = fakeClient();
  await assert.rejects(
    postCreatorSaleLedgerTransaction(client, {
      id: '123e4567-e89b-42d3-a456-426614174001',
      owner_type_snapshot: 'creator',
      creator_id_snapshot: CREATOR_ID,
      currency_code: 'KES',
      line_total_minor: '1200',
      creator_share_minor: '900',
      platform_share_minor: '300',
    }),
    /approved 80\/20 split/i
  );
  assert.equal(client.state.transactions.length, 0);
});

test('creator sale ledger handles minor-unit rounding without zero-value entries', async () => {
  const client = fakeClient();
  const result = await postCreatorSaleLedgerTransaction(client, {
    id: '123e4567-e89b-42d3-a456-426614174001',
    owner_type_snapshot: 'creator',
    creator_id_snapshot: CREATOR_ID,
    currency_code: 'JPY',
    line_total_minor: '1',
    creator_share_minor: '0',
    platform_share_minor: '1',
  });
  assert.equal(result.entryCount, 2);
  assert.equal(client.state.entries.length, 2);
  assert.equal(client.state.accounts.filter(account => account.sql.includes("'creator_pending'")).length, 0);
});

test('company-owned sales do not create creator commission ledger entries', async () => {
  const client = fakeClient();
  const result = await postCreatorSaleLedgerTransaction(client, {
    id: '123e4567-e89b-42d3-a456-426614174001',
    owner_type_snapshot: 'company',
    creator_id_snapshot: null,
    currency_code: 'KES',
    line_total_minor: '1200',
    creator_share_minor: '0',
    platform_share_minor: '1200',
  });
  assert.deepEqual(result, { posted: false, reason: 'not_creator_owned' });
  assert.equal(client.state.transactions.length, 0);
  assert.equal(client.state.entries.length, 0);
});

test('company-owned sale credits 100% to company revenue without a creator account', async () => {
  const client = fakeClient();
  const result = await postCompanySaleLedgerTransaction(client, {
    id: '123e4567-e89b-42d3-a456-426614174004',
    owner_type_snapshot: 'company',
    creator_id_snapshot: null,
    currency_code: 'KES',
    line_total_minor: '2500',
    creator_share_minor: '0',
    platform_share_minor: '2500',
  });
  assert.equal(result.posted, true);
  assert.equal(result.entryCount, 2);
  assert.equal(client.state.entries.length, 2);
  assert.deepEqual(client.state.entries.map(entry => [entry.values[2], entry.values[3]]), [
    ['debit', '2500'], ['credit', '2500'],
  ]);
  assert.equal(client.state.accounts.filter(account => account.sql.includes("'creator_pending'")).length, 0);
  assert.equal(client.state.accounts.some(account => account.values[2] === 'company_product_revenue'), true);
});

test('company-owned sale rejects any creator allocation', async () => {
  const client = fakeClient();
  await assert.rejects(
    postCompanySaleLedgerTransaction(client, {
      id: '123e4567-e89b-42d3-a456-426614174004',
      owner_type_snapshot: 'company',
      creator_id_snapshot: null,
      currency_code: 'KES',
      line_total_minor: '2500',
      creator_share_minor: '500',
      platform_share_minor: '2000',
    }),
    /zero to creator share/i
  );
  assert.equal(client.state.transactions.length, 0);
});
