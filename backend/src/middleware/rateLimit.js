const crypto = require('node:crypto');

function createRateLimiter({
  pool,
  scope,
  windowMs,
  maxRequests,
  keyGenerator = req => req.ip || req.socket?.remoteAddress || 'unknown',
  hashSecret = process.env.RATE_LIMIT_HASH_SECRET || process.env.DATABASE_URL,
}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('A PostgreSQL pool is required for rate limiting.');
  }
  if (!/^[a-z0-9:_-]{1,80}$/i.test(scope || '')) {
    throw new TypeError('A valid rate-limit scope is required.');
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1000) {
    throw new TypeError('windowMs must be an integer of at least 1000.');
  }
  if (!Number.isSafeInteger(maxRequests) || maxRequests < 1) {
    throw new TypeError('maxRequests must be a positive integer.');
  }

  if (typeof hashSecret !== 'string' || hashSecret.length < 16) {
    throw new Error('RATE_LIMIT_HASH_SECRET or DATABASE_URL must provide a stable secret of at least 16 characters.');
  }

  let requestsSinceCleanup = 0;

  return async function rateLimitMiddleware(req, res, next) {
    let identifier;
    try {
      identifier = String(keyGenerator(req) || 'unknown').slice(0, 512);
    } catch {
      identifier = 'unknown';
    }

    // Persist only a one-way digest; never store raw IP addresses or user identifiers.
    const identifierHash = crypto
      .createHmac('sha256', hashSecret)
      .update(identifier)
      .digest('hex');

    try {
      const result = await pool.query(
        `INSERT INTO public.api_rate_limit_counters
           (scope, identifier_hash, window_started_at, request_count, updated_at)
         VALUES ($1, $2, NOW(), 1, NOW())
         ON CONFLICT (scope, identifier_hash)
         DO UPDATE SET
           window_started_at = CASE
             WHEN public.api_rate_limit_counters.window_started_at
                    <= NOW() - ($3::bigint * INTERVAL '1 millisecond')
             THEN NOW()
             ELSE public.api_rate_limit_counters.window_started_at
           END,
           request_count = CASE
             WHEN public.api_rate_limit_counters.window_started_at
                    <= NOW() - ($3::bigint * INTERVAL '1 millisecond')
             THEN 1
             ELSE public.api_rate_limit_counters.request_count + 1
           END,
           updated_at = NOW()
         RETURNING request_count,
           GREATEST(0, CEIL(EXTRACT(EPOCH FROM (
             window_started_at + ($3::bigint * INTERVAL '1 millisecond') - NOW()
           )))::integer) AS retry_after_seconds`,
        [scope, identifierHash, windowMs]
      );

      requestsSinceCleanup += 1;
      if (requestsSinceCleanup >= 1000) {
        requestsSinceCleanup = 0;
        pool.query("DELETE FROM public.api_rate_limit_counters WHERE updated_at < NOW() - INTERVAL '24 hours'")
          .catch(error => console.error('Rate-limit counter cleanup failed:', error.message));
      }

      const count = Number(result.rows?.[0]?.request_count);
      const retryAfter = Number(result.rows?.[0]?.retry_after_seconds) || 1;
      const remaining = Math.max(0, maxRequests - count);

      res.set('RateLimit-Limit', String(maxRequests));
      res.set('RateLimit-Remaining', String(remaining));
      res.set('RateLimit-Policy', `${maxRequests};w=${Math.ceil(windowMs / 1000)}`);

      if (count > maxRequests) {
        res.set('Retry-After', String(retryAfter));
        return res.status(429).json({
          success: false,
          message: 'Too many requests. Please try again later.',
          retryAfterSeconds: retryAfter,
        });
      }

      return next();
    } catch (error) {
      // Fail closed: a database failure must not silently disable abuse protection.
      console.error('API rate limiter unavailable:', error.message);
      return res.status(503).json({
        success: false,
        message: 'This service is temporarily unavailable. Please try again.',
      });
    }
  };
}

module.exports = { createRateLimiter };
