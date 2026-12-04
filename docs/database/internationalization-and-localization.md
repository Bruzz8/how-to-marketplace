# Internationalization and Localization

## 1. Purpose

HOW TO? is designed for customers and creators across multiple countries.

The platform must support international users without assuming that every user lives in Kenya or uses KES.

## 2. Languages

The platform should support multiple interface languages.

Initial default language:

- English (en)

The architecture should allow additional languages without redesigning the application.

Requirements:

- Centralized translation resources.
- Language selection.
- Browser language detection where appropriate.
- Localized dates and numbers.
- Translation-ready product categories and interface labels.
- Accessible language selectors.

Product tutorial content should retain its original language unless a translated version is explicitly published.

## 3. Countries and Locations

The platform should maintain structured country information.

Recommended data:

- Country name.
- ISO 3166-1 alpha-2 code.
- ISO 3166-1 alpha-3 code where useful.
- Supported status.
- Default timezone where applicable.

Do not hardcode Kenya as the only country.

Creators may register from supported countries, subject to verification and payout eligibility.

## 4. Currencies

Currencies must use ISO 4217 currency codes.

Examples include:

- KES
- USD
- EUR
- GBP
- NGN
- ZAR

Currency display must respect locale formatting and the correct number of decimal places.

Store monetary amounts as integer minor units.

Never use floating-point arithmetic for financial calculations.

## 5. Display Currency and Checkout Currency

The storefront may display estimated local-currency prices based on the visitor's selected or detected location.

However:

- Display currency does not guarantee checkout support.
- Checkout must use a currency supported by the configured payment provider and merchant account.
- The customer must see the actual checkout currency before paying.
- Conversion estimates must be clearly identified.
- Exchange rates must have a source and timestamp.
- Historical purchases must preserve their original transaction currency and amount.

## 6. International Payment Readiness

Payment capabilities must be configurable according to provider and merchant eligibility.

The platform should support:

- Provider-supported currencies.
- Country-specific payment methods.
- Payment method availability checks.
- Provider-specific transaction requirements.
- Clear unsupported-country or unsupported-currency messages.

Paystack is the initial preferred payment provider, but its actual enabled capabilities must be verified before production implementation.

## 7. Timezones and Dates

Store system timestamps consistently in UTC.

Use the user's selected or detected timezone for presentation.

Support:

- Localized dates.
- Localized times.
- Timezone-aware payout schedules.
- Clear reporting date boundaries.
- Correct handling of daylight-saving changes.

Never assume all creators share one timezone.

## 8. International Creator Operations

Creator onboarding and payout eligibility must account for country-specific requirements.

Store appropriate creator country information.

Payment destination details must be handled securely.

Payout availability, supported currencies and verification requirements must be configurable according to the payment provider and applicable rules.

Do not promise withdrawals in unsupported countries or currencies.

## 9. Address and Contact Information

The platform should support international address formats.

Avoid requiring every country to use the same postal-code format.

Phone numbers should use internationally compatible formatting.

Country codes should be stored separately from phone numbers where appropriate.

Collect only information necessary for the relevant operation.

## 10. Localized Storefront Experience

The storefront should support:

- Localized currency display.
- Language selection.
- Country-aware payment information.
- Localized dates.
- International product discovery.
- Clear pricing and checkout disclosures.

Location detection should be optional and should not prevent users from choosing another country or currency.

## 11. Recommended Data Structures

Potential supporting tables:

- countries
- supported_currencies
- exchange_rates
- supported_payment_methods
- locale_preferences

Use reference tables where they improve consistency.

Avoid duplicating information that is already reliably maintained by the application or payment provider.

## 12. International Compliance and Privacy

The platform must account for applicable privacy, consumer protection, tax and financial requirements.

Country-specific obligations should be reviewed before launching in each market.

Do not assume one country's legal requirements automatically apply everywhere.

## 13. Architectural Principles

- No Kenya-only assumptions.
- Use standardized country and currency codes.
- Separate display currency from transaction currency.
- Preserve historical transaction values.
- Use timezone-aware date handling.
- Keep payment eligibility configurable.
- Design translations into the application from the beginning.
- Collect only necessary personal information.
