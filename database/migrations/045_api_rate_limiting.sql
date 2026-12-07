BEGIN;

CREATE TABLE IF NOT EXISTS public.api_rate_limit_counters (
  scope VARCHAR(80) NOT NULL,
  identifier_hash CHAR(64) NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (scope, identifier_hash)
);

CREATE INDEX IF NOT EXISTS api_rate_limit_counters_updated_at_idx
  ON public.api_rate_limit_counters (updated_at);

COMMIT;
