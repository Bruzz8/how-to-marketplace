BEGIN;

-- A creator's saved draft is not yet a moderation submission.
-- Keep draft content separate from items that are actually awaiting review.
ALTER TABLE products
    DROP CONSTRAINT products_moderation_status_check;

ALTER TABLE products
    ALTER COLUMN moderation_status SET DEFAULT 'draft';

ALTER TABLE products
    ADD CONSTRAINT products_moderation_status_check
    CHECK (moderation_status IN (
        'draft',
        'pending',
        'approved',
        'rejected',
        'suspended'
    ));

-- Correct existing creator drafts that were previously marked pending
-- immediately on creation, before their author submitted any content.
UPDATE products p
SET moderation_status = 'draft',
    updated_at = NOW()
WHERE p.owner_type = 'creator'
  AND p.moderation_status = 'pending'
  AND p.publication_status = 'draft'
  AND NOT EXISTS (
      SELECT 1
      FROM product_versions pv
      WHERE pv.product_id = p.id
        AND pv.status IN ('submitted', 'approved', 'published')
  );

COMMIT;
