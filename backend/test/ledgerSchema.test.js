const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migration004 = fs.readFileSync(path.join(__dirname, '../../database/migrations/004_creator_finances_and_payouts.sql'), 'utf8');
const migration027 = fs.readFileSync(path.join(__dirname, '../../database/migrations/027_immutable_ledger_transactions.sql'), 'utf8');
const migration028 = fs.readFileSync(path.join(__dirname, '../../database/migrations/028_creator_sale_earnings_view.sql'), 'utf8');
const migration029 = fs.readFileSync(path.join(__dirname, '../../database/migrations/029_creator_currency_balances.sql'), 'utf8');

test('ledger schema enforces balanced transactions with deferred database constraints', () => {
  assert.match(migration004, /CREATE CONSTRAINT TRIGGER ledger_balance_after_transaction[\s\S]*?DEFERRABLE INITIALLY DEFERRED/);
  assert.match(migration004, /CREATE CONSTRAINT TRIGGER ledger_balance_after_entry[\s\S]*?DEFERRABLE INITIALLY DEFERRED/);
  assert.match(migration004, /IF entry_count < 2 OR debit_total <> credit_total THEN/);
  assert.match(migration004, /ledger_entry_currency_check/);
});

test('ledger entries and ledger transactions reject update and delete mutations', () => {
  assert.match(migration004, /CREATE TRIGGER ledger_entries_immutable[\s\S]*?BEFORE UPDATE OR DELETE ON ledger_entries/);
  assert.match(migration027, /CREATE TRIGGER ledger_transactions_immutable[\s\S]*?BEFORE UPDATE OR DELETE ON ledger_transactions/);
  assert.match(migration027, /Ledger transactions are immutable/);
});

test('creator earnings view records order item, creator, version and currency', () => {
  assert.match(migration028, /CREATE OR REPLACE VIEW creator_sale_earnings_ledger/);
  assert.match(migration028, /oi\.id AS order_item_id/);
  assert.match(migration028, /fa\.creator_id/);
  assert.match(migration028, /oi\.product_version_id/);
  assert.match(migration028, /lt\.currency_code/);
  assert.match(migration028, /le\.amount_minor AS creator_earnings_minor/);
  assert.match(migration028, /fa\.account_purpose = 'creator_pending'/);
  assert.match(migration028, /fa\.creator_id = oi\.creator_id_snapshot/);
});

test('creator balance views derive balances from ledger entries and keep currencies separate', () => {
  assert.match(migration029, /CREATE OR REPLACE VIEW financial_account_balances/);
  assert.match(migration029, /LEFT JOIN ledger_entries le/);
  assert.match(migration029, /fa\.currency_code/);
  assert.match(migration029, /SUM\(balance_minor\) FILTER \(WHERE account_purpose = 'creator_pending'\)/);
  assert.match(migration029, /SUM\(balance_minor\) FILTER \(WHERE account_purpose = 'creator_available'\)/);
  assert.match(migration029, /SUM\(balance_minor\) FILTER \(WHERE account_purpose = 'creator_reserved'\)/);
  assert.match(migration029, /SUM\(balance_minor\) FILTER \(WHERE account_purpose = 'creator_paid'\)/);
  assert.match(migration029, /GROUP BY creator_id, currency_code/);
});
