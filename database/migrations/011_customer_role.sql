BEGIN;

-- Customers are first-class application users. They receive no
-- administrative permissions; customer capabilities are enforced
-- by ownership checks in application services.
INSERT INTO roles (code, description)
VALUES (
    'customer',
    'Customer account for purchasing and accessing learning content'
)
ON CONFLICT (code) DO NOTHING;

COMMIT;
