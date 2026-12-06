BEGIN;

ALTER TABLE exchange_rates
  ADD COLUMN IF NOT EXISTS source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO currencies (currency_code, currency_name, decimal_places, is_active)
VALUES
  ('USD', 'US Dollar', 2, TRUE),
  ('EUR', 'Euro', 2, TRUE),
  ('GBP', 'British Pound', 2, TRUE),
  ('KES', 'Kenyan Shilling', 2, TRUE),
  ('UGX', 'Ugandan Shilling', 0, TRUE),
  ('TZS', 'Tanzanian Shilling', 2, TRUE),
  ('RWF', 'Rwandan Franc', 0, TRUE),
  ('NGN', 'Nigerian Naira', 2, TRUE),
  ('GHS', 'Ghanaian Cedi', 2, TRUE),
  ('ZAR', 'South African Rand', 2, TRUE),
  ('XOF', 'West African CFA Franc', 0, TRUE),
  ('XAF', 'Central African CFA Franc', 0, TRUE),
  ('EGP', 'Egyptian Pound', 2, TRUE),
  ('MAD', 'Moroccan Dirham', 2, TRUE),
  ('MUR', 'Mauritian Rupee', 2, TRUE),
  ('ETB', 'Ethiopian Birr', 2, TRUE),
  ('BWP', 'Botswana Pula', 2, TRUE),
  ('NAD', 'Namibian Dollar', 2, TRUE),
  ('ZMW', 'Zambian Kwacha', 2, TRUE),
  ('MWK', 'Malawian Kwacha', 2, TRUE),
  ('MZN', 'Mozambican Metical', 2, TRUE),
  ('AOA', 'Angolan Kwanza', 2, TRUE),
  ('GMD', 'Gambian Dalasi', 2, TRUE),
  ('SLE', 'Sierra Leonean Leone', 2, TRUE),
  ('SOS', 'Somali Shilling', 2, TRUE),
  ('CDF', 'Congolese Franc', 2, TRUE),
  ('BIF', 'Burundian Franc', 0, TRUE),
  ('DJF', 'Djiboutian Franc', 0, TRUE),
  ('GNF', 'Guinean Franc', 0, TRUE),
  ('KMF', 'Comorian Franc', 0, TRUE),
  ('MRU', 'Mauritanian Ouguiya', 2, TRUE),
  ('SCR', 'Seychellois Rupee', 2, TRUE),
  ('STN', 'Sao Tome and Principe Dobra', 2, TRUE),
  ('SSP', 'South Sudanese Pound', 2, TRUE),
  ('AUD', 'Australian Dollar', 2, TRUE),
  ('NZD', 'New Zealand Dollar', 2, TRUE),
  ('CAD', 'Canadian Dollar', 2, TRUE),
  ('CHF', 'Swiss Franc', 2, TRUE),
  ('JPY', 'Japanese Yen', 0, TRUE),
  ('CNY', 'Chinese Yuan', 2, TRUE),
  ('INR', 'Indian Rupee', 2, TRUE),
  ('SGD', 'Singapore Dollar', 2, TRUE),
  ('HKD', 'Hong Kong Dollar', 2, TRUE),
  ('AED', 'United Arab Emirates Dirham', 2, TRUE),
  ('SAR', 'Saudi Riyal', 2, TRUE),
  ('QAR', 'Qatari Riyal', 2, TRUE),
  ('KWD', 'Kuwaiti Dinar', 3, TRUE),
  ('BHD', 'Bahraini Dinar', 3, TRUE),
  ('OMR', 'Omani Rial', 3, TRUE),
  ('JOD', 'Jordanian Dinar', 3, TRUE),
  ('ILS', 'Israeli New Shekel', 2, TRUE),
  ('TRY', 'Turkish Lira', 2, TRUE),
  ('BRL', 'Brazilian Real', 2, TRUE),
  ('MXN', 'Mexican Peso', 2, TRUE),
  ('ARS', 'Argentine Peso', 2, TRUE),
  ('CLP', 'Chilean Peso', 0, TRUE),
  ('COP', 'Colombian Peso', 2, TRUE),
  ('PEN', 'Peruvian Sol', 2, TRUE),
  ('IDR', 'Indonesian Rupiah', 2, TRUE),
  ('MYR', 'Malaysian Ringgit', 2, TRUE),
  ('THB', 'Thai Baht', 2, TRUE),
  ('PHP', 'Philippine Peso', 2, TRUE),
  ('KRW', 'South Korean Won', 0, TRUE),
  ('PKR', 'Pakistani Rupee', 2, TRUE),
  ('BDT', 'Bangladeshi Taka', 2, TRUE),
  ('LKR', 'Sri Lankan Rupee', 2, TRUE),
  ('NPR', 'Nepalese Rupee', 2, TRUE),
  ('RUB', 'Russian Ruble', 2, TRUE),
  ('PLN', 'Polish Zloty', 2, TRUE),
  ('CZK', 'Czech Koruna', 2, TRUE),
  ('HUF', 'Hungarian Forint', 2, TRUE),
  ('RON', 'Romanian Leu', 2, TRUE),
  ('SEK', 'Swedish Krona', 2, TRUE),
  ('NOK', 'Norwegian Krone', 2, TRUE),
  ('DKK', 'Danish Krone', 2, TRUE),
  ('ISK', 'Icelandic Krona', 0, TRUE)
ON CONFLICT (currency_code) DO UPDATE
SET currency_name = EXCLUDED.currency_name,
    decimal_places = EXCLUDED.decimal_places,
    is_active = TRUE;

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS preferred_currency CHAR(3)
    REFERENCES currencies(currency_code) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS exchange_rates_latest_quote_idx
  ON exchange_rates (quote_currency, effective_at DESC, fetched_at DESC);

COMMIT;
