BEGIN;

CREATE OR REPLACE VIEW financial_account_balances AS
SELECT
    fa.id AS account_id,
    fa.creator_id,
    fa.account_code,
    fa.account_type,
    fa.account_purpose,
    fa.currency_code,
    COALESCE(
        SUM(
            CASE
                WHEN fa.account_type IN ('asset', 'expense') THEN
                    CASE WHEN le.entry_type = 'debit'
                         THEN le.amount_minor ELSE -le.amount_minor END
                ELSE
                    CASE WHEN le.entry_type = 'credit'
                         THEN le.amount_minor ELSE -le.amount_minor END
            END
        ),
        0
    ) AS balance_minor
FROM financial_accounts fa
LEFT JOIN ledger_entries le
    ON le.account_id = fa.id
GROUP BY
    fa.id,
    fa.creator_id,
    fa.account_code,
    fa.account_type,
    fa.account_purpose,
    fa.currency_code;

CREATE OR REPLACE VIEW creator_financial_balances AS
SELECT
    creator_id,
    currency_code,
    COALESCE(SUM(balance_minor) FILTER (WHERE account_purpose = 'creator_pending'), 0) AS pending_minor,
    COALESCE(SUM(balance_minor) FILTER (WHERE account_purpose = 'creator_available'), 0) AS available_minor,
    COALESCE(SUM(balance_minor) FILTER (WHERE account_purpose = 'creator_reserved'), 0) AS reserved_minor,
    COALESCE(SUM(balance_minor) FILTER (WHERE account_purpose = 'creator_paid'), 0) AS paid_minor
FROM financial_account_balances
WHERE creator_id IS NOT NULL
GROUP BY creator_id, currency_code;

COMMIT;
