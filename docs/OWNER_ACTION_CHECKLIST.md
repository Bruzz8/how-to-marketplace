# HOW TO? MARKETPLACE — OWNER ACTION CHECKLIST
Repository: Bruzz8/how-to-marketplace
Working branch: feat/advanced-catalogue-discovery
Created: 2026-12-06

## PURPOSE AND WORKING RULES
This file is the single working reference for owner-side actions needed before production deployment. Work from top to bottom. The first item is Cloudinary.

For every item:
1. The assistant explains the exact next action and guides the owner step by step.
2. The owner completes the account setup, decision, approval or configuration requested.
3. The assistant verifies the available evidence/configuration where possible.
4. Only then change the item from [NOT STARTED] to [COMPLETE] and record the date/evidence.
5. Move to the next item. Do not ask the owner to repeat information already supplied.
6. Never request passwords, secret API keys, recovery codes or private credentials in chat. Enter secrets directly into the appropriate GitHub Codespaces/repository environment or production secret manager.
7. Account creation alone does not count as complete if provider verification, required settings or credentials are still missing.
8. Keep implementation status and testing status separate. Completing an owner action does not mean the integration has passed testing.
9. Do not enable real payments, payouts or production uploads until their required implementation, testing and approvals are complete.
10. Do not modify the implementation roadmap's earlier sections as part of this owner checklist.

STATUS DEFINITIONS
- [NOT STARTED] No owner action completed yet.
- [IN PROGRESS] Owner is currently completing the action.
- [COMPLETE] Required owner action and evidence have been verified.
- [BLOCKED] A provider, legal, eligibility or external dependency prevents completion.

---

## PRIORITIZED OWNER ACTIONS

### 1. CLOUDINARY — MEDIA STORAGE ACCOUNT
Status: [NOT STARTED]
Priority: FIRST — begin here.

Why:
The platform uses Cloudinary for product cover images and media storage. Production upload functionality needs an active configured account.

Owner actions:
- Create or sign in to a Cloudinary account: https://cloudinary.com/
- Open the Cloudinary Console/dashboard.
- Locate the Cloud Name and API Key.
- Make the API Secret available for secure entry into the backend environment; do not paste it into chat.
- Confirm the account is active and that its usage limits are suitable for the intended launch.

Required backend environment variables:
- CLOUDINARY_CLOUD_NAME
- CLOUDINARY_API_KEY
- CLOUDINARY_API_SECRET

Completion evidence:
- Account exists and is accessible to the owner.
- Cloud Name and API Key are identified.
- API Secret is securely configured in the correct backend environment.
- A safe server-side connection/configuration check succeeds without exposing secrets.

Assistant follow-through:
- Guide account creation and locating the values.
- Explain exactly where to configure the values securely.
- Verify configuration and a safe upload test when the environment is available.
- Mark this item [COMPLETE] only after the required checks succeed.

### 2. RESEND — TRANSACTIONAL EMAIL DELIVERY
Status: [NOT STARTED]

Why:
Purchase/access emails, creator notifications and other transactional messages require a verified sending service and sender domain.

Owner actions:
- Create or sign in to Resend: https://resend.com/
- Add a domain that YB TECH COMPANY owns or is authorized to use.
- Complete the DNS verification records Resend provides (SPF/DKIM and any other records requested).
- Choose the approved sender address, for example sales@your-domain.
- Obtain the API key and enter it directly into the backend secret environment.

Required backend environment variables:
- RESEND_API_KEY
- EMAIL_FROM

Completion evidence:
- Domain verification succeeds in Resend.
- Sender identity is verified.
- API key is securely configured.
- A test transactional email is delivered and its delivery status is checked.

Important:
Do not invent or use an unowned domain. If no domain is available yet, mark this item [BLOCKED] or defer the domain-dependent part until the domain action.

### 3. PAYSTACK — CUSTOMER CHECKOUT MERCHANT CONFIGURATION
Status: [NOT STARTED]

Why:
The marketplace checkout integration is implemented but intentionally disabled until merchant settings, currencies, fee policy and fulfilment readiness are confirmed.

Owner actions:
- Sign in to or create the YB TECH COMPANY Paystack business account: https://paystack.com/
- Complete required business/merchant verification.
- Confirm the actual currencies enabled for this merchant account (do not rely on generic Paystack country/currency lists).
- Confirm the customer-paid processing-fee calculation or provider-quoted fee policy. Do not guess a rate.
- Obtain TEST secret credentials and webhook configuration details.
- Keep live payments disabled until the payment test plan and fulfilment sign-off are complete.

Required backend environment variables (test configuration first):
- PAYSTACK_SECRET_KEY
- PAYSTACK_WEBHOOK_SECRET
- PAYSTACK_CALLBACK_URL
- PAYSTACK_SUPPORTED_CURRENCIES
- PAYMENTS_ENABLED=false until explicitly approved
- PAYMENT_FEE_POLICY_CONFIRMED=false until the fee policy is approved

Completion evidence:
- Merchant verification state and enabled currencies are confirmed.
- Processing-fee policy is explicitly approved and documented.
- Test credentials are securely configured.
- Test webhook/callback configuration is confirmed.
- Sandbox/test checkout can be exercised without enabling live charges.

### 4. PAYSTACK TRANSFERS — CREATOR PAYOUT ELIGIBILITY
Status: [NOT STARTED]

Why:
Creator payout orchestration is implemented behind safety guards. YB TECH COMPANY must confirm eligibility for Paystack Transfers before recipient onboarding or live transfers.

Owner actions:
- Ask Paystack to confirm that this merchant account is eligible for Transfers.
- Confirm the initial payout scope: Kenya, KES and supported mobile-money destinations.
- Complete any business verification, supporting documents and approvals Paystack requires.
- Confirm any additional supported countries, currencies or payout rails before requesting their enablement.
- Do not enable live transfers at this stage.

Relevant backend environment flags remain disabled until approved:
- PAYSTACK_PAYOUTS_ENABLED=false
- PAYSTACK_PAYOUT_TRANSFERS_ENABLED=false
- PAYSTACK_PAYOUT_LIVE_ENABLED=false
- PAYOUT_SCHEDULER_ENABLED=false

Completion evidence:
- Written/provider-dashboard confirmation of Transfers eligibility.
- Initial Kenya/KES payout scope confirmed.
- Required merchant onboarding approved.
- Test-mode configuration is ready, with live transfer flags still disabled until testing and authorization.

### 5. CREATOR IDENTITY VERIFICATION — SELECT A KYC PROVIDER
Status: [NOT STARTED]

Why:
The creator application review workflow is not a substitute for verified identity checks. The business must choose a provider and approve applicable KYC requirements before collecting identity documents.

Owner actions:
- Compare providers that support Kenya and the jurisdictions in which the marketplace will operate.
- Confirm document types, liveness/verification capabilities, pricing, data retention, privacy/security terms and API availability.
- Select a provider and approve the jurisdictions and checks required.
- Do not collect identity documents through an unapproved provider or ad hoc email.

Completion evidence:
- Provider selected.
- Coverage, costs and required checks documented.
- Business approval recorded.
- Provider account/API onboarding completed only if required for the chosen integration.

Assistant follow-through:
- Prepare a provider comparison before the owner commits to a paid service.
- Check that the choice fits the platform's international scope and privacy obligations.

### 6. LEGAL DOCUMENTS — OWNER/LEGAL REVIEW AND PUBLICATION
Status: [NOT STARTED]

Why:
The legal workflows and publication controls exist, but the business must approve the actual legal text before production use.

Owner actions:
- Obtain appropriate legal review for the jurisdictions in which the marketplace will operate.
- Approve final Terms and Conditions.
- Approve final Privacy Policy, lawful bases, retention periods, cross-border transfers and consent language.
- Approve the Creator Agreement, including content rights, warranties, permitted use, payout and tax disclosures.
- Approve the no-refund policy wording (all purchases remain final; do not introduce a refund workflow).
- Approve copyright/takedown/counter-notice wording and operational response process.
- Publish the approved versions through Admin → Legal documents.

Completion evidence:
- Each document is approved by the owner and, where appropriate, legal counsel.
- Correct approved versions are published in the admin legal-document area.
- Public pages display the approved published versions.
- No placeholder or unpublished legal notice is mistaken for final approval.

### 7. CLAMAV — PRIVATE MALWARE SCANNER SERVICE
Status: [NOT STARTED]

Why:
The upload pipeline supports malware scanning and fails closed when scanning is required, but production needs a reachable private ClamAV daemon.

Owner actions:
- Choose a server/container environment on a private network accessible to the backend.
- Deploy and maintain ClamAV/clamd.
- Configure clamd StreamMaxLength and MaxFileSize to at least 110M and MaxScanSize to at least 120M for supported 100 MB video uploads.
- Do not expose the scanner port to the public internet.
- Provide the private hostname and port through the secure backend environment.

Required backend environment variables:
- CLAMAV_HOST
- CLAMAV_PORT (normally 3310)
- CLAMAV_TIMEOUT_MS (currently documented as 10000)

Completion evidence:
- Backend can reach the scanner over the private network.
- A known clean test file scans successfully.
- A safe antivirus test signature is detected in a controlled test environment.
- Scanner outage/timeout fails closed.
- Maximum supported upload size is accepted by the scanner configuration.

### 8. NEON — VERIFY EXISTING DATABASE/AUTH PRODUCTION ACCESS
Status: [NOT STARTED — VERIFY EXISTING ACCOUNT; DO NOT CREATE A DUPLICATE]

Why:
Neon database and Neon Auth are already integrated. This is a verification/configuration task, not an instruction to create a second account.

Owner actions:
- Confirm the owner can access the existing Neon project and correct production branch.
- Confirm the production database connection string and Neon Auth endpoint/JWKS values are available.
- Confirm backups/branching/restore options and retention for the selected plan.
- Do not send database passwords or connection strings in chat; configure them only in the secret environment.

Relevant variables:
- DATABASE_URL
- NEON_AUTH_BASE_URL
- NEON_AUTH_JWKS_URL
- VITE_NEON_AUTH_URL (public frontend endpoint, not a secret)

Completion evidence:
- Correct existing project/branch is identified.
- Backend and frontend environments point to the intended environment.
- Database connectivity and auth issuer/JWKS checks succeed.
- Backup/restore plan is documented and verified separately under deployment readiness.

### 9. PRODUCTION HOSTING — SELECT DEPLOYMENT ENVIRONMENTS
Status: [NOT STARTED — DO NOT PURCHASE BEFORE COST/REQUIREMENT REVIEW]

Why:
The application needs stable frontend/backend hosting and background worker execution for production.

Owner actions:
- Agree on hosting based on reliability, security, region, expected usage and total cost.
- Confirm support for Node.js backend, frontend static hosting, persistent environment variables, background workers/cron, private ClamAV connectivity and PostgreSQL networking.
- Confirm deployment and rollback approach.
- Avoid unnecessary paid subscriptions or infrastructure before the cost review.

Completion evidence:
- Hosting provider and services selected.
- Required runtime/network capabilities confirmed.
- Production and staging environments provisioned only when the deployment phase is ready.

### 10. DOMAIN AND DNS — PUBLIC WEBSITE/EMAIL DOMAIN
Status: [NOT STARTED — CAN BE DEFERRED UNTIL DOMAIN DECISION]

Why:
A production domain is needed for the public storefront, canonical URLs, secure callbacks and verified email sending.

Owner actions:
- Decide the final public domain/hostname.
- Register or use a domain already owned by YB TECH COMPANY.
- Configure DNS for the selected hosting provider.
- Configure HTTPS/TLS.
- Add required email sender DNS records for Resend.
- Set the production frontend canonical URL and backend callback/origin values.

Completion evidence:
- Owner controls the domain.
- DNS records resolve correctly.
- HTTPS works.
- Frontend canonical URL, backend origin/callback and email sender domain agree with the final domain configuration.

---

## FINAL DEPLOYMENT SIGN-OFF — DO NOT MARK COMPLETE EARLY

After all owner actions above are resolved, perform a separate deployment-readiness review. This checklist does not replace the implementation and testing trackers.

The final review must confirm:
- All required owner actions are [COMPLETE] or explicitly documented as not applicable/deferred with an approved reason.
- All secrets are configured in the correct environment and are not committed to Git.
- Payment checkout remains disabled until end-to-end payment fulfilment tests and merchant sign-off pass.
- Creator transfers and payout scheduler remain disabled until eligibility, test verification and finance authorization pass.
- Uploads remain fail-closed until private ClamAV and Cloudinary tests pass.
- Approved legal documents are published.
- Database backups and a restore drill are verified.
- Production monitoring, alerts and error tracking are operational.
- Critical customer, creator and admin browser journeys pass.
- Mobile, tablet and desktop checks pass.
- Security, privacy, authorization and internationalization tests pass.
- Production deployment, HTTPS, domain, callbacks, email and rollback are verified.

## CHANGE LOG
- 2026-12-06: Created the owner action checklist. Cloudinary is the first action by explicit owner instruction. All items begin [NOT STARTED]; none are claimed complete.
