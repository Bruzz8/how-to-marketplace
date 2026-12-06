const crypto = require('node:crypto');

async function ensurePlatformAccount(client, accountCode, accountType, purpose, currencyCode) {
  const result = await client.query(
    `INSERT INTO financial_accounts
       (creator_id, account_code, account_type, account_purpose, currency_code)
     VALUES (NULL, $1, $2, $3, $4)
     ON CONFLICT (account_code, currency_code) WHERE creator_id IS NULL
     DO UPDATE SET is_active = TRUE
     RETURNING id`,
    [accountCode, accountType, purpose, currencyCode]
  );
  if (!result.rowCount) throw new Error(`Could not prepare the ${purpose} financial account.`);
  return result.rows[0].id;
}

async function ensureCreatorPendingAccount(client, creatorId, currencyCode) {
  const result = await client.query(
    `INSERT INTO financial_accounts
       (creator_id, account_code, account_type, account_purpose, currency_code)
     VALUES ($1, $2, 'liability', 'creator_pending', $3)
     ON CONFLICT (creator_id, account_purpose, currency_code) WHERE creator_id IS NOT NULL
     DO UPDATE SET is_active = TRUE
     RETURNING id`,
    [creatorId, `CREATOR-${creatorId}-PENDING-${currencyCode}`, currencyCode]
  );
  if (!result.rowCount) throw new Error('Could not prepare the creator pending-earnings account.');
  return result.rows[0].id;
}

async function postCreatorSaleLedgerTransaction(client, item) {
  if (item?.owner_type_snapshot !== 'creator') return { posted: false, reason: 'not_creator_owned' };
  if (typeof item.creator_id_snapshot !== 'string' || !/^[0-9a-f-]{36}$/i.test(item.creator_id_snapshot)) {
    throw new Error('Creator sale is missing its immutable creator ownership snapshot.');
  }
  const currencyCode = String(item.currency_code || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currencyCode)) throw new Error('Creator sale currency is invalid.');

  let totalMinor;
  let creatorShareMinor;
  let platformShareMinor;
  try {
    totalMinor = BigInt(item.line_total_minor);
    creatorShareMinor = BigInt(item.creator_share_minor);
    platformShareMinor = BigInt(item.platform_share_minor);
  } catch {
    throw new Error('Creator sale amounts are invalid.');
  }
  if (totalMinor <= 0n || creatorShareMinor < 0n || platformShareMinor < 0n ||
      creatorShareMinor + platformShareMinor !== totalMinor ||
      creatorShareMinor !== (totalMinor * 80n) / 100n) {
    throw new Error('Creator sale allocation does not match the approved 80/20 split.');
  }

  const paymentClearingAccountId = await ensurePlatformAccount(
    client, `PAYMENT-CLEARING-${currencyCode}`, 'asset', 'payment_clearing', currencyCode
  );
  const platformCommissionAccountId = await ensurePlatformAccount(
    client, `PLATFORM-COMMISSION-${currencyCode}`, 'revenue', 'platform_commission', currencyCode
  );
  const creatorPendingAccountId = creatorShareMinor > 0n
    ? await ensureCreatorPendingAccount(client, item.creator_id_snapshot, currencyCode)
    : null;

  const idempotencyKey = `creator-sale:${item.id}`;
  const transaction = await client.query(
    `INSERT INTO ledger_transactions
       (transaction_reference, source_type, source_id, idempotency_key, description, currency_code)
     VALUES ($1, 'creator_sale', $2, $3, $4, $5)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [
      `LEDGER-${crypto.randomBytes(16).toString('hex').toUpperCase()}`,
      item.id,
      idempotencyKey,
      `Creator sale allocation for order item ${item.id}`,
      currencyCode,
    ]
  );
  if (!transaction.rowCount) return { posted: false, duplicate: true };

  const transactionId = transaction.rows[0].id;
  const entries = [
    { accountId: paymentClearingAccountId, entryType: 'debit', amountMinor: totalMinor },
  ];
  if (creatorShareMinor > 0n) {
    entries.push({ accountId: creatorPendingAccountId, entryType: 'credit', amountMinor: creatorShareMinor });
  }
  if (platformShareMinor > 0n) {
    entries.push({ accountId: platformCommissionAccountId, entryType: 'credit', amountMinor: platformShareMinor });
  }
  const debits = entries.filter(entry => entry.entryType === 'debit').reduce((sum, entry) => sum + entry.amountMinor, 0n);
  const credits = entries.filter(entry => entry.entryType === 'credit').reduce((sum, entry) => sum + entry.amountMinor, 0n);
  if (entries.length < 2 || debits !== credits) {
    throw new Error('Creator sale ledger transaction is incomplete or unbalanced.');
  }

  for (const entry of entries) {
    await client.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount_minor)
       VALUES ($1, $2, $3, $4)`,
      [transactionId, entry.accountId, entry.entryType, entry.amountMinor.toString()]
    );
  }
  return { posted: true, transactionId, entryCount: entries.length };
}


async function postCompanySaleLedgerTransaction(client, item) {
  if (item?.owner_type_snapshot !== 'company') return { posted: false, reason: 'not_company_owned' };
  if (item.creator_id_snapshot !== null && item.creator_id_snapshot !== undefined) {
    throw new Error('Company-owned sale must not contain a creator ownership snapshot.');
  }
  const currencyCode = String(item.currency_code || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currencyCode)) throw new Error('Company sale currency is invalid.');

  let totalMinor;
  let creatorShareMinor;
  let platformShareMinor;
  try {
    totalMinor = BigInt(item.line_total_minor);
    creatorShareMinor = BigInt(item.creator_share_minor);
    platformShareMinor = BigInt(item.platform_share_minor);
  } catch {
    throw new Error('Company sale amounts are invalid.');
  }
  if (totalMinor <= 0n || creatorShareMinor !== 0n || platformShareMinor !== totalMinor) {
    throw new Error('Company-owned sale must allocate 100% to company revenue and zero to creator share.');
  }

  const paymentClearingAccountId = await ensurePlatformAccount(
    client, `PAYMENT-CLEARING-${currencyCode}`, 'asset', 'payment_clearing', currencyCode
  );
  const companyRevenueAccountId = await ensurePlatformAccount(
    client, `COMPANY-PRODUCT-REVENUE-${currencyCode}`, 'revenue', 'company_product_revenue', currencyCode
  );

  const idempotencyKey = `company-sale:${item.id}`;
  const transaction = await client.query(
    `INSERT INTO ledger_transactions
       (transaction_reference, source_type, source_id, idempotency_key, description, currency_code)
     VALUES ($1, 'company_sale', $2, $3, $4, $5)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [
      `LEDGER-${crypto.randomBytes(16).toString('hex').toUpperCase()}`,
      item.id,
      idempotencyKey,
      `Company-owned product sale for order item ${item.id}`,
      currencyCode,
    ]
  );
  if (!transaction.rowCount) return { posted: false, duplicate: true };

  const transactionId = transaction.rows[0].id;
  for (const entry of [
    { accountId: paymentClearingAccountId, entryType: 'debit' },
    { accountId: companyRevenueAccountId, entryType: 'credit' },
  ]) {
    await client.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount_minor)
       VALUES ($1, $2, $3, $4)`,
      [transactionId, entry.accountId, entry.entryType, totalMinor.toString()]
    );
  }
  return { posted: true, transactionId, entryCount: 2 };
}

module.exports = { postCreatorSaleLedgerTransaction, postCompanySaleLedgerTransaction };
