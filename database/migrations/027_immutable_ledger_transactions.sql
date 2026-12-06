BEGIN;

CREATE OR REPLACE FUNCTION prevent_ledger_transaction_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Ledger transactions are immutable. Post a new linked reversal or adjustment transaction instead.';
END;
$$;

DROP TRIGGER IF EXISTS ledger_transactions_immutable ON ledger_transactions;

CREATE TRIGGER ledger_transactions_immutable
BEFORE UPDATE OR DELETE ON ledger_transactions
FOR EACH ROW
EXECUTE FUNCTION prevent_ledger_transaction_mutation();

COMMIT;
