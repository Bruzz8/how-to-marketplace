BEGIN;

ALTER TABLE orders
    ADD COLUMN purchase_policy_version VARCHAR(40),
    ADD COLUMN purchase_policy_acknowledged_at TIMESTAMPTZ;

ALTER TABLE orders
    ADD CONSTRAINT orders_purchase_policy_ack_pair_check
    CHECK (
        (purchase_policy_version IS NULL AND purchase_policy_acknowledged_at IS NULL)
        OR
        (purchase_policy_version IS NOT NULL AND purchase_policy_acknowledged_at IS NOT NULL)
    );

CREATE INDEX orders_purchase_policy_ack_idx
    ON orders(purchase_policy_acknowledged_at DESC)
    WHERE purchase_policy_acknowledged_at IS NOT NULL;

COMMIT;
