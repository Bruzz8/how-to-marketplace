BEGIN;

-- Idempotency prevents client retries from creating duplicate pending orders.
ALTER TABLE orders
    ADD COLUMN checkout_idempotency_key VARCHAR(180);

CREATE UNIQUE INDEX orders_checkout_idempotency_unique_idx
    ON orders(checkout_idempotency_key)
    WHERE checkout_idempotency_key IS NOT NULL;

COMMIT;
