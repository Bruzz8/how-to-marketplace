# HOW TO? — Catalogue and Learning Content Design

## 1. CATEGORIES

Purpose: Organize tutorials into searchable subject areas.

Proposed columns:
- id UUID PRIMARY KEY
- name TEXT NOT NULL
- slug TEXT UNIQUE NOT NULL
- description TEXT
- parent_id UUID REFERENCES categories(id)
- is_active BOOLEAN NOT NULL DEFAULT TRUE
- display_order INTEGER NOT NULL DEFAULT 0
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Rules:
- Support parent and child categories.
- Prevent circular category relationships.
- Inactive categories must not appear in new-product submissions.
- Category slugs must be unique.

## 2. PRODUCTS

Purpose: Represent the permanent identity of a tutorial being sold.

Proposed columns:
- id UUID PRIMARY KEY
- owner_type TEXT NOT NULL
- creator_profile_id UUID REFERENCES creator_profiles(id), nullable
- category_id UUID REFERENCES categories(id)
- title TEXT NOT NULL
- slug TEXT NOT NULL
- short_description TEXT
- cover_storage_key TEXT
- pricing_type TEXT NOT NULL
- price_amount_minor BIGINT
- currency_code CHAR(3)
- publication_status TEXT NOT NULL
- moderation_status TEXT NOT NULL
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Ownership:
- company: owned by YB TECH COMPANY.
- creator: owned by an approved creator.

Rules:
- Company products must not require a creator profile.
- Creator products must reference their owning creator.
- Enforce ownership consistency with database constraints.
- Price must be non-negative.
- Free products must not have a payable price.
- Paid products must have a valid price and currency.
- Product ownership must not be silently reassigned.
- Enforce unique slugs using an appropriate uniqueness strategy.

Pricing types:
- free
- paid

Publication states:
- draft
- scheduled
- published
- unpublished
- archived

Moderation states:
- draft — saved by its owner and not yet submitted for review
- pending — submitted and awaiting moderator review
- approved
- rejected
- suspended

A saved creator draft must not enter the moderation queue until the creator explicitly submits it. Approval does not publish the product; publication is a separate controlled action.

## 3. PRODUCT_VERSIONS

Purpose: Preserve historical revisions of tutorial content.

Proposed columns:
- id UUID PRIMARY KEY
- product_id UUID REFERENCES products(id)
- version_number INTEGER NOT NULL
- version_label TEXT
- change_summary TEXT
- version_status TEXT NOT NULL
- created_at TIMESTAMPTZ
- published_at TIMESTAMPTZ
- created_by UUID REFERENCES users(id)

Rules:
- Version numbers must be unique per product.
- Published versions must be immutable.
- Editing published content creates a new version.
- Only one version can be designated as the current published version.
- Historical versions must remain traceable.
- Draft versions must not be visible to customers.

Version states:
- draft
- review
- published
- superseded
- rejected

## 4. LESSONS

Purpose: Store ordered learning units within a product version.

Proposed columns:
- id UUID PRIMARY KEY
- product_version_id UUID REFERENCES product_versions(id)
- title TEXT NOT NULL
- slug TEXT NOT NULL
- lesson_type TEXT NOT NULL
- content_json JSONB
- display_order INTEGER NOT NULL
- estimated_minutes INTEGER
- is_preview BOOLEAN NOT NULL DEFAULT FALSE
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Lesson types:
- text
- video
- mixed

Rules:
- Lesson order must be unique within its product version.
- Lessons must belong to a specific version.
- Preview lessons can be displayed publicly.
- Private lesson content requires entitlement checks.
- Content structure must be validated server-side.

## 5. LESSON_MEDIA

Purpose: Connect lessons to privately stored media.

Proposed columns:
- id UUID PRIMARY KEY
- lesson_id UUID REFERENCES lessons(id)
- media_type TEXT NOT NULL
- storage_key TEXT NOT NULL
- original_filename TEXT
- mime_type TEXT
- file_size_bytes BIGINT
- duration_seconds INTEGER
- display_order INTEGER NOT NULL DEFAULT 0
- processing_status TEXT
- created_at TIMESTAMPTZ

Media types:
- image
- video
- document
- audio

Rules:
- Use private storage for protected media.
- Never expose permanent public storage URLs.
- Validate MIME type and actual file contents.
- Apply file-size and upload limits.
- Process media before publication.
- Authorize every protected media request.
- Use short-lived signed delivery URLs where appropriate.
- Do not promise absolute screenshot or recording prevention.

## 6. VERSION AND PURCHASE POLICY

The product is the permanent catalogue identity.

Each purchase records:
- Product identity.
- Product title snapshot.
- Product version available at purchase.
- Price and currency snapshot.
- Creator ownership snapshot where applicable.

The lifetime entitlement belongs to the product.

The precise policy for access to future versions must be finalized:
- Include all future versions automatically, or
- Preserve the purchased version and offer later major versions separately.

This decision must be disclosed clearly to customers before purchase.

## 7. SEARCH AND DISCOVERY

The catalogue should eventually support:
- Category filtering.
- Search by title and description.
- Creator filtering.
- Country and language metadata.
- Price filtering.
- New releases.
- Best sellers.
- Ratings and reviews.
- Featured products.

Discovery rankings must use real platform data.

## 8. SECURITY AND QUALITY

- Validate all content on the backend.
- Restrict creator access to their own products.
- Restrict publishing to authorized users.
- Keep private media protected.
- Audit moderation and publication changes.
- Use database indexes for search and filtering.
- Avoid deleting historical versions referenced by purchases.

## 9. STATUS

Logical catalogue design documented.
SQL implementation not yet started.
Detailed constraints, indexes, media delivery and migration
requirements remain to be finalized.
