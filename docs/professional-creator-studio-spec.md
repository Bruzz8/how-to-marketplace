# HOW TO? Professional Creator Studio — Product & Implementation Specification

Status: implementation plan approved for development
Branch: feature/professional-creator-studio
Product owner: YB TECH COMPANY

## Product objective

Replace the current form-oriented product creation experience with a dedicated, full-page, responsive content-production studio. The Studio must support creators and authorized company administrators creating polished digital learning products, not merely entering catalogue metadata.

The Studio is a separate route and application workspace. Dashboards only provide entry points:
- Admin dashboard: Studio
- Approved creator dashboard: Open Studio

Authorization remains enforced by the API. UI hiding is not authorization. Creator monetization remains disabled until the existing payment/payout launch decision changes; creators may prepare and save drafts in the meantime. Company products remain subject to existing company publishing permissions and policy.

## Core experience

### Studio home / project library
- New project button.
- Import existing work button.
- Drafts, recently edited, published/ready, and archived filters.
- Product cards with cover, title, format, last edited, completion/readiness state.
- Autosave state, last saved timestamp, and recovery from interrupted editing.
- Duplicate project and rename project actions.
- Mobile-first layout with accessible touch targets and keyboard support.

### Supported product formats
A single product may mix content blocks and lessons. Initial supported formats:
1. E-book / document: rich text, headings, lists, tables, links, images, captions, callouts, page breaks and embedded media.
2. Step-by-step tutorial: ordered sections/lessons with mixed text, images, video and downloadable source attachments where policy permits.
3. Video course: video lessons with title, description, captions/transcript and supplementary image/text blocks.
4. Image-led guide: galleries, annotated screenshots, captions and explanatory text.
5. Mixed learning product: any combination of the above.

### Editor canvas
- Dedicated editing page with top toolbar, left outline/lesson navigator, central canvas and contextual right-side inspector; responsive collapse on phones.
- Block insertion menu and visible + Add block controls between blocks.
- Rich text: paragraph, heading levels, bold, italic, underline, strikethrough, text alignment, lists, quote, links, tables, code/callout blocks.
- Image blocks with upload, replace, crop, rotate, resize, alignment, caption, alt text, and annotation tools (arrows, shapes, numbered markers, highlight, blur/redact).
- Placeholder blocks for image/video/table/text to plan content before assets are ready.
- Drag/reorder blocks and lessons; duplicate, delete with undo, move between lessons.
- Undo/redo, keyboard shortcuts, focus/preview modes.
- Cover designer with upload, crop, focal point, title/subtitle overlay, preview at catalogue card and product detail aspect ratios.
- Versioned autosave and manual save; never silently discard edits.
- Validation and clear publish-readiness checklist.

### Import / upload
- Local device file picker and drag-and-drop on desktop.
- Import existing PDF and DOCX documents as editable content where technically recoverable; retain original file as a protected source attachment.
- PDF import must preserve page order and images; text extraction/layout conversion limitations must be shown to the user. Scanned PDFs need OCR capability or must be imported as page images with manual editing available.
- DOCX import should preserve headings, paragraphs, lists, tables and inline images as far as possible.
- PPTX import can be a later milestone: convert slides to image/page blocks and allow additional editable text/annotations.
- Images: JPEG, PNG, WebP, with safe validation, size limits and image optimization.
- Video: MP4/WebM where supported, upload progress, resumable/retry behaviour, poster/thumbnail, captions/transcript. Use Cloudinary video resources or a replaceable media-storage adapter.
- Show upload progress, retry, cancel, file-size/type guidance and useful errors.
- Validate MIME AND file signatures server-side; enforce quotas and per-file limits. Do not trust browser-provided MIME types.

### Branding and watermark
- Use the creator's approved public work/business name (existing public_name field) as the default publisher watermark; for company-owned products use YB TECH COMPANY.
- Let the author preview placement, opacity, size and repeat/position settings, with sensible platform defaults.
- Apply watermark as a non-destructive presentation/rendering layer. Never permanently overwrite the author's editable source.
- For generated PDF/image/video derivatives, watermark processing must be server-side and tested. Buyer-facing protected viewer should also show publisher attribution.
- Do not promise that watermarking prevents screenshots or external recording.

### Preview and publishing
- Desktop/mobile preview matching the buyer experience.
- Table of contents, lesson navigation, cover and publisher attribution.
- Accessibility checks: heading order, image alt text, caption/transcript reminders, contrast and keyboard navigation.
- Publish readiness checks for required metadata, cover, usable content, price/currency and authorization.
- Publishing remains gated by current business rules: creators can save drafts but cannot sell until monetization is enabled; company product publishing uses existing admin permission and moderation requirements.
- Preserve lifetime access to purchased version and existing final-sale policy.

## Architecture and implementation principles

1. Dedicated React route and components; dashboard links only navigate to Studio.
2. Introduce a structured, versioned content document schema (JSON blocks) rather than extending a single plain text field. Define schema version and migrations/normalizers.
3. Persist product metadata, lesson/section outline, block content, media assets, import provenance and editor version safely.
4. Keep raw uploaded source files separate from editable content and rendered derivatives.
5. Media storage behind an adapter so Cloudinary can serve images/video now and another provider can be substituted later.
6. Signed, time-limited access for private source assets and protected lesson media; never expose private originals as public URLs.
7. Server-side role and ownership checks on every read/write/upload/delete operation.
8. Autosave with optimistic concurrency/version checks, idempotent uploads and recovery from partial failures.
9. Sanitise imported HTML and rich text; disallow scripts, event handlers and unsafe embeds.
10. Mobile performance: lazy-load editor tools, resize images before upload where appropriate, upload in chunks/resumable mode for large media, and avoid loading entire videos into browser memory.

## Delivery milestones

### Milestone 0 — Foundation and route separation
- Add dedicated /studio route with role-aware entry from admin and creator dashboards.
- Build studio shell, project library, new/import project actions and responsive navigation.
- Remove embedded product-creation form from dashboards once the Studio flow is ready.
- Keep existing APIs operational during transition.

### Milestone 1 — Rich document editor
- Structured document schema and persistence API.
- Rich text editing and block insertion/reordering.
- Image upload, crop/resize, captions, placeholders and cover designer.
- Autosave, undo/redo, preview and accessibility baseline.

### Milestone 2 — Import
- PDF and DOCX import with conversion preview and import warnings.
- Preserve source files and support editing converted content.
- OCR decision/implementation for scanned PDFs.

### Milestone 3 — Video and advanced visuals
- Video upload, poster selection, captions/transcripts.
- Screenshot annotation tools: arrows, labels, highlights, shapes and redaction.
- Mixed-media lessons and galleries.

### Milestone 4 — Watermark and protected delivery
- Work-name/YB TECH COMPANY watermark settings.
- Server-side derivative generation for supported formats.
- Protected buyer viewer and secure media delivery.
- Test watermark consistency without destructive source mutation.

### Milestone 5 — Production hardening
- File scanning strategy, quotas, abuse/rate limits and storage lifecycle.
- Cross-device/mobile/desktop E2E tests, autosave/recovery tests and accessibility audit.
- Performance, security and backup/restore verification.
- Only mark COMPLETE after deployed end-to-end tests.

## Initial repository findings (main branch inspection)
- AdminDashboard currently contains inline company product metadata, cover upload and text lesson form state/handlers.
- CreatorDashboard links to the older tutorial workspace.
- Company product lesson API currently writes lesson_type='text' and stores content as plain text.
- Existing Cloudinary integration supports product cover image upload only; it is not yet a general document/video media pipeline.
- Frontend dependencies currently include React, React Router and lucide-react; no dedicated rich-text editor or document-import stack is installed yet.

## Acceptance criteria
- A creator can enter Studio from their dashboard and create a new mixed-media product on Android and desktop.
- An author can import a supported existing document, inspect conversion results, edit it, save and preview it.
- A creator can add/reorder text, image, video, table and placeholder blocks without losing work.
- Cover image can be designed/cropped and previewed in catalogue layouts.
- Publisher work name is applied as a configurable, non-destructive watermark/publisher attribution in supported buyer-facing outputs.
- Autosave survives refresh/network interruption without silent data loss.
- All files are validated server-side, stored privately where appropriate and served only through authorized access.
- Existing company/creator role boundaries, creator monetization restrictions, payment rules and catalogue behaviour remain intact.
- Mobile layout is usable on common Android phone widths and desktop browsers.
- Build, API tests, migration checks, security tests and end-to-end workflows pass before marking complete.


# Expanded requirements and single-source implementation register

This section is part of the same authoritative specification. It expands the original scope and is not an optional wish list. Every requirement must be implemented, explicitly deferred with a reason, or shown as incomplete. Do not create competing Studio checklists.

## Studio information architecture and navigation
- [ ] Dedicated full-page /studio route, separate from dashboards.
- [ ] Admin dashboard has a simple “Studio” entry button; approved creator dashboard has “Open Studio”.
- [ ] Shared editor engine with role-aware company/creator modes and strict server-side permissions.
- [ ] Dedicated Studio header, project library, editor, settings, help and exit/back navigation.
- [ ] Breadcrumbs, clear save state, unsaved-change guard and accessible keyboard navigation.
- [ ] Empty states explain how to start, import or use a template.
- [ ] First-run guided tour, contextual help, searchable shortcut reference and accessible help centre.
- [ ] Responsive layouts for small Android phones, tablets, laptops and desktop monitors.

## Project creation, organisation and reusable assets
- [ ] Start blank or from professional templates: e-book, workbook, checklist, how-to guide, photo guide, software walkthrough, course, video course, slide guide, case study, study notes, business document and printable worksheet.
- [ ] Template preview, intended audience, difficulty, language, outcomes and estimated learning time.
- [ ] Product metadata: title, subtitle, short/full description, category, tags, language, audience, prerequisites, outcomes, author/publisher, version notes and estimated duration.
- [ ] Project library search, sort, filters, folders/collections, archive, restore, duplicate, rename and delete confirmation.
- [ ] Draft, needs-attention, ready-for-review, published/locked and archived states.
- [ ] Named checkpoints, version history, compare/restore, draft recovery and autosave timestamp.
- [ ] Optional reusable brand kit: publisher name, logo, colours, fonts, heading styles and watermark defaults.
- [ ] Reusable snippets, saved blocks, reusable lesson structures and personal templates.

## Content formats and instructional design
- [ ] One product can mix chapters, lessons, rich text, photos, screenshots, video, audio, tables, diagrams, code, quizzes and attachments.
- [ ] E-books, text tutorials, image guides, video lessons, audio lessons, courses, workbooks, checklists, templates, mixed-media manuals and reference guides.
- [ ] Nested chapter/lesson outline, drag ordering, numbering, section dividers, estimated duration and optional preview/free sample markers.
- [ ] Learning outcomes, prerequisites, glossary, references/citations, resources and end-of-course summary.
- [ ] Knowledge checks: multiple choice, true/false, short answer and reflection prompts with answer explanations (interactive delivery can be staged).
- [ ] Callout blocks: tip, warning, note, important, example, success and caution.
- [ ] Step-by-step blocks with numbered steps, expected result and troubleshooting.
- [ ] Code blocks with language selection and safe syntax highlighting.
- [ ] Accessible responsive tables, formulas/equations, special characters and math rendering.
- [ ] Safe allowlisted embeds only; never arbitrary scripts, unsafe HTML or untrusted iframes.

## Rich document editor and canvas
- [ ] Full-page editor with top toolbar, outline/lesson navigator, central canvas and contextual inspector; collapsible panels on phones.
- [ ] Rich text: paragraph, heading levels, font family/size, bold, italic, underline, strikethrough, text/highlight colour, alignment, indentation, line spacing, lists, links, quote, tables, footnotes, page breaks and callouts.
- [ ] Block insertion menu and visible plus buttons between content blocks.
- [ ] Image, video, audio, table, diagram, code, quiz, quote, attachment and placeholder blocks.
- [ ] Drag/reorder, duplicate, delete with undo, move between lessons and multi-select where appropriate.
- [ ] Undo/redo, keyboard shortcuts, focus mode, distraction-free writing and preview mode.
- [ ] Find/replace, word count, reading-time estimate, spellcheck/browser proofreading and outline navigation.
- [ ] Page/document settings: page size, margins, orientation, columns, headers/footers, page numbering and page breaks for paginated exports.
- [ ] Safe paste from Word/web with formatting cleanup; sanitize pasted HTML.
- [ ] Autosave indicator, manual save, restore, conflict detection and recovery after interruption.

## Import and local file handling
- [ ] Phone gallery/file picker, desktop file picker and drag/drop.
- [ ] PDF import with page order, text/image extraction, conversion preview and source-file preservation.
- [ ] Scanned PDF handling via OCR where available; otherwise import pages as images with manual editing and clear warnings.
- [ ] DOCX import preserving headings, paragraphs, lists, tables and inline images as far as possible.
- [ ] PPTX/slide import as slide/page blocks with editable accompanying text and annotations (later milestone only if explicitly marked deferred).
- [ ] Images: JPEG, PNG and WebP; validate file signatures, optimize, create responsive variants and enforce size limits.
- [ ] Video: MP4/WebM where supported; poster, thumbnail, upload progress, retry/resume, captions and transcript.
- [ ] Audio: supported audio formats, player, cover art, transcript and chapters.
- [ ] Upload queue with progress, cancel, retry, clear error messages, quotas and recovery after temporary network failure.
- [ ] Never trust file extension or browser MIME alone; server validates actual file signature and safe parser constraints.
- [ ] Preserve raw originals separately from editable content and generated derivatives.

## Image, screenshot, diagram and cover tools
- [ ] Image library with search, reuse, replace, rename, alt text, caption, attribution/source and focal point.
- [ ] Crop presets/free crop, aspect ratio, rotate, flip, resize, fit/fill, alignment, margins and borders.
- [ ] Annotation layer: arrows, lines, circles, rectangles, numbered pins, text labels, highlights, callouts, blur/pixelate and irreversible redaction on exported derivatives.
- [ ] Select/move/resize/reorder/lock/duplicate/delete annotation layers; undo/redo; preserve original image.
- [ ] Diagram/flowchart builder with shapes, connectors, labels, grouping and image export.
- [ ] Screenshot sequences, step markers and before/after comparisons.
- [ ] Placeholders for image, screenshot, video, audio, table, diagram and resource with descriptive prompt and dimensions.
- [ ] Cover designer: professional templates, upload, crop, focal point, title/subtitle, typography, colour palette, shapes, overlays, gradients and safe-area guides.
- [ ] Separate catalogue thumbnail, product hero and document-cover previews.
- [ ] Check cover dimensions, contrast, legibility, file size and mobile crop.
- [ ] Do not offer unlicensed stock assets; any optional stock library must include licensing/attribution checks.

## Video and audio production
- [ ] Local video upload with progress, pause/resume where supported, retry, cancel and recovery.
- [ ] Video trim in/out, poster selection, aspect ratio, playback preview, lesson chapters and metadata.
- [ ] Captions/subtitles, transcripts, transcript language and transcript editing.
- [ ] Audio upload/player, cover art, transcript and chapter markers.
- [ ] Optional voice recording only where device/browser permission is available; explicit permission and recording indicators.
- [ ] Adaptive streaming/transcoding and short-lived signed playback URLs for protected assets.
- [ ] Never load entire large video into browser memory or promise screenshot/recording prevention.

## Publisher identity, copyright and watermark
- [ ] Creator products use the approved public/work/business name; company products use YB TECH COMPANY.
- [ ] Optional publisher logo and author attribution subject to rights and moderation.
- [ ] Watermark preview and controls for text/logo, placement, size, opacity, angle, repetition and content scope.
- [ ] Non-destructive watermarking: never overwrite the editable source.
- [ ] Server-side watermark derivatives for supported PDF/image/video outputs and/or protected viewer overlay.
- [ ] Publisher attribution appears in buyer-facing reader and previews.
- [ ] Copyright notice, licence selection, attribution/source notes and author rights confirmation.
- [ ] Explain watermarking is attribution/deterrence, not foolproof DRM.

## Preview, protected reader and buyer experience
- [ ] Preview exactly as buyer sees it on phone, tablet and desktop.
- [ ] Table of contents, lesson navigation, progress indicator, reading preferences, zoom, full-screen and accessible text selection policy.
- [ ] Reflowable document and page-preserving PDF modes where applicable.
- [ ] Search within purchased content, bookmarks and resume reading subject to privacy model.
- [ ] Text size, line spacing, contrast themes and reduced-motion support.
- [ ] Preview/free-sample boundaries and clear locked-content indicators.
- [ ] Protected media delivery and lifetime access to the exact purchased version.
- [ ] No ordinary downloads of protected paid content under current policy; source attachments are not automatically downloadable.
- [ ] Clear message that technical controls cannot prevent all screenshots or external recording.

## Review, collaboration and productivity
- [ ] Internal creator notes never visible to buyers.
- [ ] Block-anchored comments, resolve/reopen, review checklist and change requests (permission model required).
- [ ] Optional private draft review invitations only with explicit access permissions; drafts private by default.
- [ ] Admin moderation preview, correction requests and suspension powers continue under existing permissions.
- [ ] Audit trail for important content and permission changes.
- [ ] Offline draft queue only where safe; conflict detection and explicit resolution.
- [ ] Optional private author backup/export only if platform policy allows; buyer download policy remains separate.

## Accessibility, localisation and AI assistance
- [ ] WCAG 2.2 AA target: semantic landmarks, keyboard-only editing, visible focus, screen-reader labels, contrast, accessible dialogs and error announcements.
- [ ] Alt text, captions, transcripts, meaningful links, heading hierarchy and accessible tables.
- [ ] Localised UI/content language, Unicode, right-to-left readiness, locale-aware dates/numbers and language-specific typography.
- [ ] Reduced motion and responsive touch targets; no hover-only essential controls.
- [ ] Optional AI outline, clarity rewrite, headings, chapter summary, quiz draft, alt-text suggestion and proofreading.
- [ ] AI changes appear as suggestions/diffs; never overwrite or publish without explicit author acceptance.
- [ ] Explicit consent before sending private draft content to any external AI provider; disclose AI-generated content and author responsibility for accuracy/rights.
- [ ] AI assistance remains optional and is not required to use the Studio.

## Security, privacy and reliability
- [ ] Server-side authentication, role and ownership checks on every project/version/lesson/asset/import/export operation.
- [ ] Private storage, short-lived scoped signed URLs and no public exposure of original paid assets.
- [ ] File signature/MIME validation, extension allowlist, size quotas, archive-bomb protection and malware scanning/quarantine strategy.
- [ ] Safe parsing of PDF/DOCX/PPTX; sanitize rich text/imported HTML; block scripts, event handlers, unsafe CSS, javascript URLs and arbitrary iframes.
- [ ] Rate limits, abuse controls, audit logs, secure error handling and monitoring.
- [ ] Encryption in transit and provider-managed at-rest encryption; secrets never in browser.
- [ ] Privacy export/delete, retention and asset lifecycle policy.
- [ ] Tests for IDOR, XSS, path traversal, SSRF, upload spoofing, signed URL leakage and race conditions.
- [ ] Backups and restore tests; no silent data loss on refresh, browser close or connection failure.
- [ ] Performance budgets, lazy-loaded editor tools, image resizing, large-file handling and mobile memory tests.

## Business rules that must never regress
- [ ] Creator requires approved status before Studio authoring access.
- [ ] Creator drafts stay private and free while monetization is disabled.
- [ ] Creator pricing, publishing and sales stay blocked until creator payments/payouts are enabled.
- [ ] Company products retain existing admin permission, moderation and publication checks.
- [ ] Checkout remains restricted to company products until creator monetization is launched.
- [ ] Creator publisher identity is approved work/business name; company identity is YB TECH COMPANY.
- [ ] Account-free customer purchase and purchase-by-email retrieval remain intact.
- [ ] Lifetime access applies only to exact purchased version.
- [ ] Final-sale/no-refund policy is not contradicted by editor features.
- [ ] Existing catalogue, Paystack, email, role and financial workflows must not regress.

## Required end-to-end test matrix
- [ ] Approved creator on Android creates project, inserts text/image, saves, refreshes and reopens.
- [ ] Creator imports PDF, inspects conversion warnings and edits content.
- [ ] Creator imports DOCX and checks headings/lists/tables/images.
- [ ] Creator uploads video, selects poster and adds captions/transcript.
- [ ] Creator builds cover and checks catalogue preview.
- [ ] Creator configures watermark and verifies generated derivative and reader attribution.
- [ ] Admin creates a company product using the same editor engine.
- [ ] Unauthorised user cannot read or mutate another user's drafts or assets.
- [ ] Spoofed, oversized and malicious files are rejected safely.
- [ ] Network interruption does not silently lose edits.
- [ ] Small Android, tablet and desktop responsive tests pass.
- [ ] Accessibility, keyboard and screen-reader checks pass.
- [ ] Existing catalogue, checkout, customer access and payment regression tests pass.

## Single-source status rules
Use these exact statuses in this file:
- [INCOMPLETE] — not implemented or not verified.
- [COMPLETE — AWAITING TESTING] — implementation exists; device/production testing remains.
- [COMPLETE — TESTED] — test evidence exists for the stated scope.
- [DEFERRED — EXPLICIT] — intentionally postponed with reason, owner and revisit trigger.

Do not mark a parent milestone complete while any child requirement remains incomplete. A static mockup is not implementation. A successful frontend build is not end-to-end verification. External account creation, DNS, API keys, provider approvals, production secrets and other user-only actions must be left pending and listed for the user when they return.

## Implementation sequence
1. Dedicated Studio route, access guard, project library and role-aware entry points.
2. Versioned structured content schema and persistence APIs.
3. Rich editor, outline, blocks, formatting, autosave, undo/redo and recovery.
4. Image pipeline, image annotation tools and cover designer.
5. PDF/DOCX import and conversion preview; OCR for scanned documents.
6. Video/audio upload, poster, trim, captions and transcripts.
7. Publisher identity, watermark derivatives and protected buyer reader.
8. Review/collaboration and optional consent-based AI.
9. Security, accessibility, performance, regression and end-to-end testing.

Every milestone must include code, automated tests, build validation, security review and truthful status updates in this same reference file.


## Current implementation status — 9 December 2026

This status snapshot reflects commits on the dedicated development branch. It is not a claim of production deployment.

- [COMPLETE — AWAITING TESTING] Master Studio product requirements and single-source checklist expanded to include document editing, templates, import formats, image/screenshot editing, video/audio, covers, publisher identity/watermarks, protected reader, review/collaboration, accessibility, localisation, optional AI, security, privacy, reliability and regression requirements.
- [COMPLETE — AWAITING TESTING] Migration 017 adds versioned JSON document storage to lessons, version-level Studio settings, and a private studio asset registry.
- [COMPLETE — AWAITING TESTING] Backend Studio API added for loading editable drafts, creating lessons, saving structured documents, reordering lessons and saving limited project settings. Access is checked against approved creator ownership or company-admin permission.
- [COMPLETE — AWAITING TESTING] Legacy plain-text lesson content is converted to paragraph blocks when opened in Studio so existing creator content is not silently hidden.
- [COMPLETE — AWAITING TESTING] Dedicated frontend /studio route and initial project library/editor implemented with rich-text formatting, headings, lists, links, quotes, tables, horizontal rules, image/video placeholders, autosave, manual save, section navigation and cover upload.
- [COMPLETE — AWAITING TESTING] Creator and company admin dashboards now have dedicated Studio entry buttons.
- [INCOMPLETE] PDF/DOCX/PPTX import and OCR.
- [INCOMPLETE] General image/video/audio asset upload and editing pipeline; only the existing cover-image upload is currently connected.
- [INCOMPLETE] Crop/resize/rotate and annotation/redaction tools.
- [INCOMPLETE] Cover design canvas beyond cover upload.
- [INCOMPLETE] Configurable publisher watermark and server-side derivative rendering.
- [INCOMPLETE] Buyer preview/protected reader and content delivery changes.
- [INCOMPLETE] Version history, named checkpoints, project folders/templates, collaboration/comments, knowledge-check delivery and optional AI assistance.
- [INCOMPLETE] Full security, accessibility, mobile/desktop and end-to-end verification.
- [INCOMPLETE] Run database migration 017 against the configured Neon database and verify schema.
- [INCOMPLETE] Deploy the branch only after review and successful CI; do not deploy unfinished Studio work to production.

### User-only actions intentionally skipped
No account creation, API key, DNS, payment-provider, Cloudinary or Brevo configuration is required to continue local Studio code development. If later work requires a new paid provider, new secret, account approval or production change, leave it pending and ask the user only when they return.


### Additional implementation completed in the current development pass
- [COMPLETE — AWAITING TESTING] Rich-text controls now include font family, font size, text colour, highlight, left/centre/right/justified alignment, bold, italic, underline, strike, headings, lists, quotes, links and tables.
- [COMPLETE — AWAITING TESTING] Product title, short description and full description can be edited in the Studio inspector and saved through an ownership-checked API.
- [COMPLETE — AWAITING TESTING] Publisher watermark preferences (enabled state, opacity and placement) can be saved against the draft version. Actual server-side rendering is still incomplete.
- [COMPLETE — AWAITING TESTING] Live word count and estimated reading time are shown for the active section.
- [COMPLETE — AWAITING TESTING] Unsaved-change browser warning and save-before-switch behaviour are implemented.
- [COMPLETE — AWAITING TESTING] Structured-document validator checks supported nodes/marks, depth, node count, payload size, safe hyperlink protocols, approved Cloudinary image host and safe typography values.
- [COMPLETE — AWAITING TESTING] Section creation and reordering use draft-version checks/locking to reduce concurrent publication/edit collisions.
- [COMPLETE — AWAITING TESTING] Backend unit tests cover valid documents, invalid roots/nodes, deep nesting, node limits, oversized payloads, unsafe links/images and safe typography.

### CI evidence and known repository-wide blockers
- Cloudflare Worker validation passed on development-branch commits d5c061f and 65d0f05 (backend syntax check and Worker bundle dry run).
- Frontend production build passed on commit 2ad50da with the initial rich-editor dependencies and editor UI.
- Backend migration preflight passed and the Studio unit tests passed in the observed run.
- Full backend test job still fails on pre-existing repository gaps unrelated to the Studio tests: missing frontend/src/lib/i18n.js, missing backend/src/lib/weeklyPayouts, and existing creator payout/Paystack transfer/platform-settings test modules. Do not describe the complete backend suite as passing.
- Newer changes after the above successful checks still require a fresh final CI run. This branch remains a draft PR and is not merged or deployed.



### Latest Studio implementation additions
- [COMPLETE — AWAITING TESTING] New-project setup lets the author choose e-book/document, step-by-step tutorial, video course, image guide or mixed-media format; the choice is stored in draft version settings.
- [COMPLETE — AWAITING TESTING] Studio outline has up/down section reordering controls connected to the ownership-checked reorder endpoint.
- [COMPLETE — AWAITING TESTING] Product metadata editor supports editable title, short description and full description.
- [COMPLETE — AWAITING TESTING] Draft writes are guarded against concurrent publication; section creation/reordering lock the draft version and document/metadata updates re-check draft status.
- [INCOMPLETE] The full media import/upload/processing pipeline is not yet implemented. Do not let the UI claim PDF/Word/video/photo imports are already available.
- [INCOMPLETE] Image/video blocks currently have placeholders only; no actual private lesson-media upload or protected buyer delivery yet.
- [INCOMPLETE] The watermark controls save preferences only; no watermarked buyer file or reader overlay is generated yet.


### Latest verification snapshot
- Frontend production build: PASSED on commit 6db30d74 (dedicated Studio route, project library, editor, project metadata and section controls included).
- Backend migration preflight: PASSED on the development branch; migration 017 is structurally sequenced and transaction-wrapped.
- Studio-specific backend tests: PASSED in the latest observed backend test run (all ten Studio document-validation tests).
- Cloudflare Worker syntax/bundle validation: PASSED on commit 7e28621, which includes the Studio backend route and project-format settings.
- Full backend suite: BLOCKED by pre-existing missing application modules and dependent tests listed above; no claim of full suite success.
- Current development branch includes additional validator hardening after the last successful Worker bundle check; a fresh validation is running/required before merge.


- Cloudflare Worker validation on commit 1a91a25: PASSED, including backend JavaScript syntax, Worker bundle dry-run and the workflow's backend unit-test step.
- Pull-request quality workflow on commit 6db30d7: frontend production build PASSED; backend full-suite job FAILED only on existing unrelated missing modules/test dependencies. Studio-specific tests and migration preflight passed within that job.


## Private lesson-media upload milestone — 2026-12-09

- [COMPLETE — AWAITING TESTING] Added authenticated Cloudinary storage for creator/admin Studio lesson images and videos (JPEG, PNG, WebP, MP4, WebM); uploaded assets use Cloudinary `authenticated` asset type rather than public delivery.
- [COMPLETE — AWAITING TESTING] Added server-side file-signature checks, 25 MB request limit, filename sanitization, SHA-256 checksum, product-draft ownership/role checks, and asset metadata persistence in `studio_assets`.
- [COMPLETE — AWAITING TESTING] API deliberately returns no public media URL. The response explicitly indicates that buyer delivery is pending until the purchase-authorized reader is implemented.
- [INCOMPLETE] Studio UI upload controls and insertion into lesson content are not yet connected.
- [INCOMPLETE] Authenticated media deletion/cleanup on failed database persistence is not yet implemented; orphaned private Cloudinary assets require a cleanup workflow.
- [INCOMPLETE] Buyer purchase/version authorization and signed/private delivery endpoint remain required before any uploaded asset can be served to customers.
- [INCOMPLETE] PDF/DOCX import, malware scanning, crop/annotation, and actual watermark rendering remain outstanding.

Safety note: no asset URL or signed delivery token is returned from the upload endpoint. Do not enable public delivery or expose Cloudinary credentials in frontend code.

- [COMPLETE — AWAITING TESTING] Added a per-user upload guardrail (maximum 30 assets and 500 MB per rolling hour) and best-effort Cloudinary cleanup if database persistence fails.
- [INCOMPLETE] Quota values need product-owner review before launch; no global storage billing/retention dashboard is connected yet.


### Verification update — 2026-12-09
- [COMPLETE — AWAITING TESTING] GitHub Actions Worker validation passed for the private-media upload implementation: backend syntax checks passed; 33 targeted backend tests passed (0 failed), including the new Studio media-signature checks; Cloudflare Worker bundle dry-run succeeded.
- [INCOMPLETE] This CI run did not apply migration 017 to Neon, execute live Cloudinary uploads, or test signed media delivery. No deployment occurred.
- [INCOMPLETE] Full repository backend suite and full Studio browser E2E tests remain outstanding.


## Upload allowance increase — 2026-12-09
- [COMPLETE — AWAITING TESTING] Increased per-user rolling-hour quota from 30 to 100 uploaded assets.
- [COMPLETE — AWAITING TESTING] Increased per-user rolling-hour aggregate storage allowance from 500 MB to 2 GB.
- [COMPLETE — AWAITING TESTING] New Studio uploads use direct browser-to-Cloudinary chunking and bypass Cloudflare Worker request-body/memory limits. New-upload policy: images up to 15 MB and MP4/WebM videos up to 500 MB. The legacy small-file endpoint remains capped at 25 MB.
- [COMPLETE — AWAITING TESTING] New Studio media authorization enforces 15 MB image and 500 MB MP4/WebM video limits. [INCOMPLETE] PDF/DOCX import and its 50 MB file limit remain unimplemented.
- [INCOMPLETE] The 2 GB hourly allowance is a per-user upload quota, not a Cloudinary storage plan guarantee; Cloudinary account storage, bandwidth and transformation limits still apply.


### Chunked upload engineering notes
- Cloudinary REST chunk uploads use `Content-Range` and `X-Unique-Upload-Id`; 6 MiB chunks exceed Cloudinary's documented 5 MB minimum for non-final chunks. Cloudinary documents chunked upload as required for API files over 100 MB.
- Upload authorization signs the exact public ID, timestamp, overwrite=false and type=authenticated parameters. Only the scoped signature and public API key are returned to the browser; the API secret remains server-side.
- Each session is tied to the creator/admin, product draft version and optional lesson. Completion is accepted only once and only after checking Cloudinary's final response signature, resource type, authenticated type and exact byte count.
- A signature refresh endpoint supports long uploads without changing the unique chunk-upload ID; failed/cancelled uploads can close their pending session and release reserved hourly quota. Failed sessions expire after the session window; automated cleanup of their database rows and any orphaned Cloudinary partial assets is still required.
- The 500 MB ceiling is an application ceiling, not a guarantee from the Cloudinary account plan. Cloudinary states that total upload-size limits depend on the plan and account configuration. Verify the account's upload limit in the Cloudinary Console before production launch.


- [COMPLETE — AWAITING TESTING] Added an asset-to-upload-session unique reference so completion retries are idempotent.
- [COMPLETE — AWAITING TESTING] Added Cloudinary response-format verification (JPEG/PNG/WebP for images; MP4/WebM for videos).

- [COMPLETE — AWAITING TESTING] Added an authenticated cancellation endpoint; the frontend releases the pending upload reservation when a chunked upload is cancelled or fails.


### CI evidence — direct chunked upload implementation
- [COMPLETE — TESTED] GitHub Actions run 48255968296 (commit 3b43b0ff37f9266dbde5d41608f3006d1a29bb58): frontend production build passed; backend syntax checks passed; targeted API unit tests passed; Cloudflare Worker dry-run bundle passed. No deployment was performed.
- [INCOMPLETE] The broader pull-request backend contract suite still fails on repository files/modules missing independently of this Studio work: `creatorPayouts`, `creatorPaystackPayouts`, `paystackTransferWebhookProcessor`, `weeklyPayouts`, and `database/migrations/039_platform_settings.sql`. These need separate repository repair before the entire PR suite can be green.
- [INCOMPLETE] No live Cloudinary upload test has yet verified a 500 MB asset, browser CORS from the production domain, or the Cloudinary account's current upload-size entitlement.


## Storage architecture decision — 2026-12-09

**Decision:** Cloudflare R2 is the permanent primary object-storage provider for new Creator Studio source media. Cloudinary is deferred for Studio media storage and transformation; existing Cloudinary-backed assets must remain readable during any later migration and must not be deleted automatically.

### R2 implementation plan
- [COMPLETE — AWAITING TESTING] Added the private `STUDIO_MEDIA` R2 bucket binding declaration to `backend/wrangler.toml`, targeting bucket `how-to-private-media`.
- [COMPLETE — AWAITING TESTING] Exposed the Worker R2 binding to server-side application code without serializing it into environment variables or exposing credentials to the browser.
- [COMPLETE — AWAITING TESTING] Added migration 018 to make R2 the default provider for newly registered Studio assets and add R2 multipart upload session fields.
- [INCOMPLETE] User must create the R2 bucket `how-to-private-media` in the existing Cloudflare account before a Worker deployment can resolve the binding.
- [INCOMPLETE] Replace the Studio Cloudinary authorization/refresh/cancel/completion flow with authenticated R2 multipart create/upload-part/complete/abort operations using the private Worker binding.
- [INCOMPLETE] Change the Studio browser uploader to send resumable 6–8 MiB parts to the authenticated backend; each request remains comfortably below the Worker request-body limit. The Worker must validate session ownership, part number, expected file size, content type and draft version on every request.
- [INCOMPLETE] Verify final R2 object size, metadata and checksum before marking an asset ready; never trust browser-reported size or MIME type alone.
- [INCOMPLETE] Implement private buyer delivery only after a paid order is verified against the exact purchased product version. Do not expose public bucket URLs or return long-lived object access.
- [INCOMPLETE] Add R2 lifecycle cleanup for abandoned multipart sessions, rejected uploads, deleted drafts and orphaned objects; retain auditability and do not delete source originals without an explicit retention rule.
- [INCOMPLETE] Add upload quotas, file-type allowlists, content-signature inspection, malware scanning/quarantine strategy, and storage-usage monitoring.
- [INCOMPLETE] Decide whether existing product cover images stay on Cloudinary temporarily or migrate to R2; do not break catalogue images during the transition.
- [INCOMPLETE] Run migration 018 against Neon only after the R2 API code and migration preflight are ready.
- [INCOMPLETE] Validate R2 bucket binding in the Worker preview, run frontend/backend tests, then perform a small live upload and download test before merging or production deployment.

### Initial R2 media policy
- Storage is for original files and protected delivery only. Image/video transformations, compression, transcoding, OCR, document conversion and watermark rendering are separate processing features and are not implied by R2 storage.
- Do not adopt Cloudinary's 10 MB image / 100 MB video transformation limits as R2 object-storage limits. R2 supports single objects up to 5 TiB and multipart uploads up to 5 TiB, subject to Cloudflare account, application quota, Worker, browser and product safety controls.
- Initial application caps will be selected and enforced by the HOW TO? backend after the R2 upload pipeline is complete. Do not advertise unlimited uploads.
- R2 Standard currently includes 10 GB-month storage, 1 million Class A operations and 10 million Class B operations monthly; storage and operations above the free allowance are billable. Egress is free. Pricing may change; verify the current Cloudflare pricing page before launch.
- Private access must use backend authorization and short-lived delivery mechanisms. A presigned URL is a bearer credential for its validity window; use short expiry and do not store or log it.

### Cloudinary transition rule
- Cloudinary Studio upload code remains in the branch only until the R2 replacement is implemented and tested. New Studio uploads must not be switched to R2 until the bucket binding, multipart endpoints, browser flow, integrity checks and protected delivery are verified together.
- Existing Cloudinary assets must not be deleted or made inaccessible as part of this change. Migration of existing cover images and Studio assets is a separate, tested operation.


## Backblaze B2 storage migration — 2026-12-09

**Provider decision:** Backblaze B2 replaces the earlier planned Cloudflare R2 destination for new Creator Studio source media. The production bucket is private: `how-to-private-media`, region `us-east-005`, S3-compatible endpoint `https://s3.us-east-005.backblazeb2.com`. Credentials are configured as Cloudflare Worker secrets and must never be placed in source control or sent to the browser.

- [COMPLETE — AWAITING TESTING] Added a server-side B2 S3 client adapter with multipart initiation, presigned part URLs, multipart completion/abort, object metadata inspection, short-lived private read URL and object deletion helpers.
- [COMPLETE — AWAITING TESTING] Worker runtime now maps `B2_APPLICATION_KEY_ID`, `B2_APPLICATION_KEY` and `B2_BUCKET_NAME` from encrypted Worker secrets into the server runtime.
- [COMPLETE — AWAITING TESTING] Removed the unused Cloudflare R2 bucket binding from the Worker configuration.
- [COMPLETE — AWAITING TESTING] Added migration 019 to set the default Studio storage provider to `backblaze_b2` and add B2 multipart session metadata.
- [COMPLETE — AWAITING TESTING] Replaced the Studio chunked-upload authorization, part-signing, completion and cancellation routes with owner-checked Backblaze B2 multipart operations. Upload sessions are bound to the product draft, lesson, creator/admin and expected file size.
- [COMPLETE — AWAITING TESTING] Replaced the browser's Cloudinary chunk uploader with direct B2 presigned multipart PUTs, per-part ETag capture, retry handling, progress reporting and cancellation.
- [INCOMPLETE] Add/verify B2 bucket CORS for the production origin and development preview origins, allowing only the required browser methods and exposing ETag.
- [INCOMPLETE] Regenerate and commit `backend/package-lock.json` for the AWS SDK dependencies before using `npm ci`.
- [INCOMPLETE] Add automated tests for B2 configuration, multipart authorization, part ordering, integrity checks, abort handling and private delivery.
- [INCOMPLETE] Apply migration 019 to Neon in a controlled environment and verify schema.
- [INCOMPLETE] Run frontend build, backend tests and Cloudflare Worker dry-run with the AWS SDK; then perform a small live private upload/head/download/cleanup test against B2.
- [INCOMPLETE] Implement buyer delivery authorization against paid order and exact purchased version before any B2 object is served to customers. Do not expose public bucket URLs or long-lived signed URLs.
- [INCOMPLETE] Existing Cloudinary cover images and assets must remain readable; migration/deletion is a separate operation and is not part of this provider switch.

**Safety:** The presence of Worker secrets does not mean the B2 upload path is active. Do not deploy this branch or advertise B2 uploads until the incomplete route, browser, CORS, lockfile and verification work is complete. The B2 bucket must remain private.

### B2 multipart integration implementation update — 2026-12-09
- [COMPLETE — AWAITING TESTING] Creator Studio backend now initiates private B2 multipart uploads and persists the B2 object key/upload ID against the authenticated user's editable draft session.
- [COMPLETE — AWAITING TESTING] Added per-part presigned URL endpoint with server-side draft ownership, session expiry and part-count checks. The browser never receives B2 application credentials.
- [COMPLETE — AWAITING TESTING] Browser now uploads file slices directly to B2 using presigned PUTs, records ETags, retries transient failures, reports progress and requests server-side multipart completion.
- [COMPLETE — AWAITING TESTING] Completion verifies the ordered contiguous part receipts, confirms final object size and declared content type, reads the first bytes from the private object and checks the actual media signature before registering the asset.
- [COMPLETE — AWAITING TESTING] Cancellation aborts the B2 multipart upload and expires the associated session. Existing Cloudinary-backed records and cover images are not deleted or rewritten.
- [INCOMPLETE] B2 browser CORS is not yet verified for https://ybhowto.bbroot.com; ETag must be exposed to browser JavaScript. Configure only the required origins/methods/headers after confirming B2 CORS support and the correct policy.
- [INCOMPLETE] Regenerate and commit backend/package-lock.json for the AWS SDK dependencies before running npm ci in CI/production.
- [INCOMPLETE] Add automated B2 route/adapter tests and run a fresh frontend build, backend tests and Cloudflare Worker bundle dry-run.
- [INCOMPLETE] Apply migration 019 to Neon in a controlled environment and verify the new session columns/index/default.
- [INCOMPLETE] Run a real small-file upload, multi-part video upload, cancellation, private object inspection and cleanup against the private B2 bucket.
- [INCOMPLETE] Upload completion currently registers a private asset but does not yet insert a media block into the lesson document or provide buyer playback/display. Protected buyer delivery must remain disabled until paid-order and exact-version authorization is implemented.
- [INCOMPLETE] Cover-image upload still uses the existing Cloudinary cover endpoint; preserve current catalogue cover images while a separate compatible B2 cover workflow is implemented and tested.
- [INCOMPLETE] PDF/DOCX import, full editor image insertion/cropping/annotation, rendered watermark, professional templates and buyer preview/reader remain outstanding.

Safety: this code has not yet passed fresh CI or a live B2 upload test. Keep PR #14 in draft and do not deploy this unfinished work.
