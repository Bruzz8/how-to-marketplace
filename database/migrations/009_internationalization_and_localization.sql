
BEGIN;

-- ==========================================
-- 1. COUNTRIES
-- ==========================================

CREATE TABLE countries (
    country_code CHAR(2) PRIMARY KEY,
    country_name VARCHAR(120) NOT NULL,
    official_name VARCHAR(180),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT country_code_format CHECK (
        country_code ~ '^[A-Z]{2}$'
    )
);

CREATE INDEX countries_active_idx
    ON countries(is_active);


-- ==========================================
-- 2. CURRENCIES
-- ==========================================

CREATE TABLE currencies (
    currency_code CHAR(3) PRIMARY KEY,
    currency_name VARCHAR(100) NOT NULL,
    symbol VARCHAR(12),

    decimal_places SMALLINT NOT NULL DEFAULT 2
        CHECK (decimal_places BETWEEN 0 AND 4),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT currency_code_format CHECK (
        currency_code ~ '^[A-Z]{3}$'
    )
);

CREATE INDEX currencies_active_idx
    ON currencies(is_active);


-- ==========================================
-- 3. SUPPORTED LANGUAGES AND LOCALES
-- ==========================================

CREATE TABLE supported_locales (
    locale_code VARCHAR(12) PRIMARY KEY,
    language_name VARCHAR(100) NOT NULL,
    native_name VARCHAR(100),
    is_rtl BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX supported_locales_active_idx
    ON supported_locales(is_active);


-- ==========================================
-- 4. EXCHANGE RATE HISTORY
-- ==========================================

CREATE TABLE exchange_rates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    base_currency CHAR(3) NOT NULL
        REFERENCES currencies(currency_code)
        ON DELETE RESTRICT,

    quote_currency CHAR(3) NOT NULL
        REFERENCES currencies(currency_code)
        ON DELETE RESTRICT,

    exchange_rate NUMERIC(24, 12) NOT NULL
        CHECK (exchange_rate > 0),

    source VARCHAR(100) NOT NULL,
    effective_at TIMESTAMPTZ NOT NULL,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT exchange_rate_currencies_differ CHECK (
        base_currency <> quote_currency
    ),

    UNIQUE (base_currency, quote_currency, effective_at)
);

CREATE INDEX exchange_rates_lookup_idx
    ON exchange_rates (
        base_currency,
        quote_currency,
        effective_at DESC
    );


-- ==========================================
-- 5. COUNTRY PREFERRED CURRENCIES
-- ==========================================

CREATE TABLE country_currencies (
    country_code CHAR(2) NOT NULL
        REFERENCES countries(country_code)
        ON DELETE RESTRICT,

    currency_code CHAR(3) NOT NULL
        REFERENCES currencies(currency_code)
        ON DELETE RESTRICT,

    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (country_code, currency_code)
);

CREATE UNIQUE INDEX country_primary_currency_unique
    ON country_currencies(country_code)
    WHERE is_primary = TRUE;


-- ==========================================
-- 6. COUNTRY SUPPORTED LOCALES
-- ==========================================

CREATE TABLE country_locales (
    country_code CHAR(2) NOT NULL
        REFERENCES countries(country_code)
        ON DELETE RESTRICT,

    locale_code VARCHAR(12) NOT NULL
        REFERENCES supported_locales(locale_code)
        ON DELETE RESTRICT,

    is_default BOOLEAN NOT NULL DEFAULT FALSE,

    PRIMARY KEY (country_code, locale_code)
);

CREATE UNIQUE INDEX country_default_locale_unique
    ON country_locales(country_code)
    WHERE is_default = TRUE;


-- ==========================================
-- 7. LOCALIZED PLATFORM CONTENT
-- ==========================================

CREATE TABLE localized_content (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    content_key VARCHAR(180) NOT NULL,

    locale_code VARCHAR(12) NOT NULL
        REFERENCES supported_locales(locale_code)
        ON DELETE RESTRICT,

    content_value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (content_key, locale_code)
);

CREATE INDEX localized_content_locale_idx
    ON localized_content(locale_code);


-- ==========================================
-- 8. CONNECT EXISTING COUNTRY REFERENCES
-- ==========================================

ALTER TABLE creator_profiles
    ADD CONSTRAINT creator_country_fk
    FOREIGN KEY (country_code)
    REFERENCES countries(country_code)
    ON DELETE RESTRICT;

ALTER TABLE analytics_events
    ADD CONSTRAINT analytics_country_fk
    FOREIGN KEY (country_code)
    REFERENCES countries(country_code)
    ON DELETE RESTRICT;


-- ==========================================
-- 9. CONNECT EXISTING LANGUAGE REFERENCES
-- ==========================================

-- products.language_code exists in the existing schema.
-- creator_profiles.language_code does not exist and is
-- therefore intentionally not referenced here.

ALTER TABLE products
    ADD CONSTRAINT product_locale_fk
    FOREIGN KEY (language_code)
    REFERENCES supported_locales(locale_code)
    ON DELETE RESTRICT;


-- ==========================================
-- 10. CONNECT VERIFIED CURRENCY REFERENCES
-- ==========================================

ALTER TABLE product_versions
    ADD CONSTRAINT product_version_currency_fk
    FOREIGN KEY (currency_code)
    REFERENCES currencies(currency_code)
    ON DELETE RESTRICT;

ALTER TABLE orders
    ADD CONSTRAINT order_currency_fk
    FOREIGN KEY (currency_code)
    REFERENCES currencies(currency_code)
    ON DELETE RESTRICT;

ALTER TABLE order_items
    ADD CONSTRAINT order_item_currency_fk
    FOREIGN KEY (currency_code)
    REFERENCES currencies(currency_code)
    ON DELETE RESTRICT;

ALTER TABLE payments
    ADD CONSTRAINT payment_currency_fk
    FOREIGN KEY (currency_code)
    REFERENCES currencies(currency_code)
    ON DELETE RESTRICT;

ALTER TABLE refunds
    ADD CONSTRAINT refund_currency_fk
    FOREIGN KEY (currency_code)
    REFERENCES currencies(currency_code)
    ON DELETE RESTRICT;

ALTER TABLE payouts
    ADD CONSTRAINT payout_currency_fk
    FOREIGN KEY (currency_code)
    REFERENCES currencies(currency_code)
    ON DELETE RESTRICT;

ALTER TABLE payout_batches
    ADD CONSTRAINT payout_batch_currency_fk
    FOREIGN KEY (currency_code)
    REFERENCES currencies(currency_code)
    ON DELETE RESTRICT;

COMMIT;
