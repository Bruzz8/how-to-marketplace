BEGIN;

-- Buyer credentials are bearer secrets: only SHA-256 digests are stored.
-- Existing access_tokens already binds each credential to one immutable purchase.
CREATE INDEX IF NOT EXISTS access_tokens_active_lookup_idx
  ON access_tokens(token_hash)
  WHERE revoked_at IS NULL;

-- Prevent unbounded duplicate credentials for a purchase while allowing
-- deliberate credential rotation after revocation.
CREATE INDEX IF NOT EXISTS purchases_active_access_idx
  ON purchases(id)
  WHERE entitlement_status = 'active';

COMMIT;
