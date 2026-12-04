# HOW TO? — Identity, Roles and Creator Profiles

## 1. USERS

Purpose: Represent authenticated platform users.

Proposed columns:

| Column | PostgreSQL type | Purpose |
|---|---|---|
| id | UUID | Primary key |
| auth_subject | TEXT | Unique identity from authentication provider |
| email | TEXT | Normalized email address |
| email_verified_at | TIMESTAMPTZ | Email verification timestamp |
| account_status | TEXT | active, suspended, disabled |
| created_at | TIMESTAMPTZ | Creation time |
| updated_at | TIMESTAMPTZ | Last update |

Rules:
- Use UUID primary keys.
- Authentication secrets must never be stored in this table.
- auth_subject must be unique.
- Email must be normalized consistently.
- Enforce uniqueness for normalized email addresses.
- Suspended accounts must not access protected creator or admin operations.

## 2. ROLES

Purpose: Define available application roles.

Initial roles:
- admin
- creator

Proposed columns:
- id UUID PRIMARY KEY
- name TEXT UNIQUE NOT NULL
- description TEXT
- created_at TIMESTAMPTZ

Roles must be controlled by trusted server-side processes.

## 3. USER_ROLES

Purpose: Connect users to roles.

Proposed columns:
- user_id UUID REFERENCES users(id)
- role_id UUID REFERENCES roles(id)
- assigned_at TIMESTAMPTZ
- assigned_by UUID REFERENCES users(id), nullable for system assignments

Constraints:
- Composite primary key (user_id, role_id).
- Prevent duplicate role assignments.
- Role assignment and removal must be auditable.
- Users must never grant themselves administrative privileges.

## 4. CREATOR_PROFILES

Purpose: Store professional creator information.

Proposed columns:
- id UUID PRIMARY KEY
- user_id UUID UNIQUE REFERENCES users(id)
- display_name TEXT NOT NULL
- biography TEXT
- country_code CHAR(2)
- preferred_currency CHAR(3)
- approval_status TEXT
- creator_status TEXT
- submitted_at TIMESTAMPTZ
- approved_at TIMESTAMPTZ
- approved_by UUID REFERENCES users(id)
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Approval states:
- draft
- pending
- approved
- rejected
- suspended

Creator account states:
- active
- inactive
- suspended

Rules:
- One creator profile per user.
- Only approved creators can publish products.
- Approval changes must be recorded.
- A suspended creator cannot publish or receive new sales.
- Existing financial obligations remain traceable.

## 5. CREATOR_DOCUMENTS

Purpose: Store private creator verification and compliance documents.

Proposed columns:
- id UUID PRIMARY KEY
- creator_id UUID REFERENCES creator_profiles(id)
- document_type TEXT NOT NULL
- storage_key TEXT NOT NULL
- original_filename TEXT
- review_status TEXT
- reviewed_by UUID REFERENCES users(id)
- reviewed_at TIMESTAMPTZ
- created_at TIMESTAMPTZ

Rules:
- Store files in private storage.
- Store storage identifiers, not public file URLs.
- Restrict document access to authorized administrators.
- Define retention and deletion policies.
- Avoid storing unnecessary identity information.
- Never expose document links in public creator profiles.

## 6. SECURITY REQUIREMENTS

- Use backend role-based authorization.
- Never trust role values supplied by the frontend.
- Protect account suspension and role-management endpoints.
- Record administrator actions in audit logs.
- Apply rate limits to authentication and verification workflows.
- Use secure session or token validation.
- Never store plaintext passwords when using an external authentication provider.

## 7. OPEN IMPLEMENTATION DECISIONS

Before SQL implementation:
- Confirm authentication provider integration.
- Confirm whether the provider supplies stable user identifiers.
- Finalize creator approval transitions.
- Define country and currency reference tables.
- Define document retention policies.
- Define administrator permission granularity.

## 8. STATUS

Logical schema proposed.
SQL migration not yet implemented.
Constraints, indexes and migration tests remain to be finalized.
