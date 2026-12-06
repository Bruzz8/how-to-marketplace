BEGIN;

ALTER TABLE support_tickets
    DROP CONSTRAINT IF EXISTS support_tickets_category_check;

ALTER TABLE support_tickets
    ADD CONSTRAINT support_tickets_category_check
    CHECK (category IN (
        'general',
        'payment',
        'billing_question',
        'purchase_access',
        'purchase_dispute',
        'tutorial_content',
        'creator_account',
        'technical_issue',
        'other'
    ));

COMMIT;
