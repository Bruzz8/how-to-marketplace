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
