BEGIN;

CREATE OR REPLACE VIEW creator_sale_earnings_ledger AS
SELECT
    lt.id AS ledger_transaction_id,
    lt.transaction_reference,
    lt.created_at AS posted_at,
    oi.id AS order_item_id,
    fa.creator_id,
    oi.product_id,
    oi.product_version_id,
    oi.product_title_snapshot,
    oi.version_label_snapshot,
    lt.currency_code,
    oi.line_total_minor,
    le.amount_minor AS creator_earnings_minor,
    oi.platform_share_minor
FROM ledger_transactions lt
JOIN order_items oi
    ON oi.id = lt.source_id
JOIN ledger_entries le
    ON le.transaction_id = lt.id
   AND le.entry_type = 'credit'
JOIN financial_accounts fa
    ON fa.id = le.account_id
   AND fa.account_purpose = 'creator_pending'
WHERE lt.source_type = 'creator_sale'
  AND fa.creator_id = oi.creator_id_snapshot;

COMMIT;
