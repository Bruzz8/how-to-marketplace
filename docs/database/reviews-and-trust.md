# HOW TO? — Reviews, Ratings and Marketplace Trust

## 1. PRODUCT_REVIEWS

Purpose: Store verified customer feedback.

Proposed columns:
- id UUID PRIMARY KEY
- purchase_id UUID REFERENCES purchases(id)
- product_id UUID REFERENCES products(id)
- product_version_id UUID REFERENCES product_versions(id)
- customer_email TEXT NOT NULL
- rating SMALLINT NOT NULL
- review_title TEXT
- review_body TEXT
- review_status TEXT NOT NULL
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Rules:
- Ratings must be between 1 and 5.
- Reviews require a valid verified purchase.
- A customer may submit one review per purchased edition.
- Review ownership must be validated on the backend.
- Customers may edit their own reviews under controlled rules.
- Creators cannot secretly edit or delete customer reviews.
- Moderation actions must be recorded.
- Ratings must use eligible published reviews only.

Review states:
- pending
- published
- hidden
- rejected
- removed

## 2. REVIEW_REPORTS

Purpose: Allow customers and authorized users to report reviews.

Proposed columns:
- id UUID PRIMARY KEY
- review_id UUID REFERENCES product_reviews(id)
- reporter_user_id UUID REFERENCES users(id)
- reporter_email TEXT
- reason TEXT NOT NULL
- description TEXT
- report_status TEXT NOT NULL
- created_at TIMESTAMPTZ
- resolved_at TIMESTAMPTZ
- resolved_by UUID REFERENCES users(id)

Rules:
- Reports must have a defined reason.
- Prevent repeated abusive reporting.
- Reports must be reviewed fairly.
- Reporting must not automatically remove a review.
- Resolution decisions must be auditable.

## 3. CONTENT_REPORTS

Purpose: Report problematic tutorials, creators or marketplace content.

Proposed columns:
- id UUID PRIMARY KEY
- product_id UUID REFERENCES products(id)
- product_version_id UUID REFERENCES product_versions(id)
- reporter_user_id UUID REFERENCES users(id)
- reporter_email TEXT
- reason TEXT NOT NULL
- description TEXT
- report_status TEXT NOT NULL
- created_at TIMESTAMPTZ
- resolved_at TIMESTAMPTZ
- resolved_by UUID REFERENCES users(id)

Possible reasons:
- copyright infringement
- misleading information
- harmful or unsafe instructions
- spam
- inappropriate content
- fraud
- other

Rules:
- Reports must be investigated.
- Serious reports may trigger temporary review restrictions.
- Content must not be removed without a traceable decision.
- Legal takedown requests must follow applicable procedures.

## 4. MODERATION_ACTIONS

Purpose: Preserve a history of moderation decisions.

Proposed columns:
- id UUID PRIMARY KEY
- administrator_id UUID REFERENCES users(id)
- target_type TEXT NOT NULL
- target_id UUID NOT NULL
- action_type TEXT NOT NULL
- reason TEXT NOT NULL
- previous_status TEXT
- new_status TEXT
- created_at TIMESTAMPTZ

Rules:
- Only authorized administrators can perform moderation.
- Every action requires a recorded reason.
- Moderation history must be auditable.
- Unauthorized users cannot alter moderation records.

## 5. RATING CALCULATION

- Calculate average ratings from eligible published reviews.
- Display review counts alongside average ratings.
- Do not invent or manually enter ratings.
- Define how withdrawn, hidden and removed reviews affect calculations.
- Avoid misleading rankings when review counts are very small.

## 6. CREATOR REPUTATION

Future reputation metrics may include:
- Average verified product rating.
- Number of verified reviews.
- Published product count.
- Content quality history.
- Moderation history.
- Customer satisfaction trends.

Reputation must be based on legitimate records.
Do not expose private moderation or identity documents publicly.

## 7. MARKETPLACE TRUST

- Display clear product descriptions and previews.
- Clearly identify company-owned and independent creator content.
- Provide reporting mechanisms.
- Publish transparent refund and content policies.
- Protect customers and creators from harassment and fraud.
- Provide an appeal process for significant moderation decisions.

## 8. STATUS

Logical reviews and trust design documented.
SQL implementation not yet started.
Moderation permissions, report workflows and review eligibility
constraints must be finalized before implementation.
