# Internationalization and localization foundation

## Supported interface languages

The initial interface languages are:

- English (`en`) — default.
- Kiswahili (`sw`) — translated core customer and account journeys.

The language selector is available on the public header, authentication screens, catalogue, checkout, customer access/library, notification centre, and admin/creator workspace navigation. Untranslated copy falls back to English. Do not expose a language in the interface selector until its user-facing translations have been reviewed and added.

The locale registry is intentionally broader than the UI selector. Migration 042 seeds common global content languages (including French, Spanish, Portuguese, German, Arabic, Hindi, Chinese, Japanese, Italian, Dutch, Turkish, Russian, Indonesian, Bengali and Urdu) so product language metadata is not limited to the two initial interface languages. Creator onboarding/profile and creator/company product authoring now select from the active locale registry using native language names. The catalogue exposes the same registry for language filters. Product language metadata identifies the original content language; product titles/descriptions/lessons are still displayed in their authored language. The platform does not claim to automatically translate user-created tutorials, and an editor for separately reviewed product translations is still outstanding.

## Account preferences

Migration 042 adds:

- `app_users.preferred_language`, defaulting to `en` and referencing `supported_locales`.
- `app_users.timezone`, storing an IANA time-zone identifier when the user selects an interface language while signed in.

The authenticated `/api/preferences` endpoint reads and updates the saved language and time zone. The API rejects inactive/unknown locale codes and invalid IANA time zones. Signed-out choices are stored on the current device; signed-in choices are also saved to the account.

## Formatting and currency boundaries

The catalogue and checkout use the selected interface locale with `Intl.NumberFormat` and the existing ISO currency precision rules. Customer purchase dates, notification timestamps and creator dashboard update times use the selected locale and saved time zone.

Locale-aware formatting is not currency conversion. The same numeric amount remains in its original currency. No exchange rate, cross-currency total or converted checkout amount is inferred by this feature. Live exchange-rate sourcing and customer currency selection remain separate backlog items.

## Translation quality and remaining scope

English and Kiswahili dictionaries are maintained in `frontend/src/lib/i18n.js`. The frontend build runs `scripts/i18n-check.mjs`, which scans literal translation-key calls and fails if either supported interface language is missing a used key.

This is a foundation, not a claim that every screen has been fully translated. Remaining work includes complete translation of all admin/creator workspace content, support and legal pages, review by a fluent Kiswahili editor, RTL layout verification before enabling Arabic as an interface language, and browser/device testing with both locales. Keep the language-selector and translated-interface checklist item incomplete until that coverage and QA are complete.

## Verification

Automated checks cover preference API validation, supported-locale/time-zone persistence, migration application, and presence of every literal UI translation key in both supported interface languages. Production account persistence and visual language QA still require a live database and real browser/device verification.
