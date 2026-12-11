BEGIN;
ALTER TABLE product_versions
  ADD COLUMN IF NOT EXISTS product_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;
UPDATE product_versions pv
SET product_snapshot = jsonb_build_object(
  'title', p.title,
  'shortDescription', p.short_description,
  'description', p.description,
  'languageCode', p.language_code,
  'coverImageKey', p.cover_image_key,
  'categories', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug)
                     ORDER BY c.display_order, c.name)
    FROM product_categories pc JOIN categories c ON c.id=pc.category_id
    WHERE pc.product_id=p.id
  ), '[]'::jsonb)
)
FROM products p
WHERE pv.product_id=p.id AND pv.product_snapshot='{}'::jsonb;
COMMIT;
