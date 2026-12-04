const crypto = require('node:crypto');
const { pool } = require('../config/database');

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
let jwksCache = null;
let jwksFetchedAt = 0;

function unauthorized(res, message = 'Authentication is required.') {
  return res.status(401).json({ success: false, message });
}

function getJwksUrl() {
  const value = process.env.NEON_AUTH_JWKS_URL;

  if (!value) {
    throw new Error('NEON_AUTH_JWKS_URL is not configured.');
  }

  const url = new URL(value);

  if (url.protocol !== 'https:') {
    throw new Error('NEON_AUTH_JWKS_URL must use HTTPS.');
  }

  return url;
}

async function getJwks() {
  if (jwksCache && Date.now() - jwksFetchedAt < JWKS_CACHE_TTL_MS) {
    return jwksCache;
  }

  const response = await fetch(getJwksUrl(), {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    throw new Error(`Neon Auth JWKS request failed: ${response.status}`);
  }

  const body = await response.json();

  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new Error('Neon Auth returned an invalid JWKS document.');
  }

  jwksCache = body.keys;
  jwksFetchedAt = Date.now();

  return jwksCache;
}

function decodeJwtPart(value) {
  return JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
}

async function verifyAccessToken(token) {
  const parts = token.split('.');

  if (parts.length !== 3) {
    throw new Error('Malformed bearer token.');
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeJwtPart(encodedHeader);
  const claims = decodeJwtPart(encodedPayload);

  if (header.alg !== 'EdDSA' || typeof header.kid !== 'string') {
    throw new Error('Unsupported JWT signing algorithm or key identifier.');
  }

  const keys = await getJwks();
  const jwk = keys.find(key => key.kid === header.kid && key.kty === 'OKP' && key.crv === 'Ed25519');

  if (!jwk) {
    jwksCache = null;
    throw new Error('The JWT signing key was not found.');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`);
  const signature = Buffer.from(encodedSignature, 'base64url');

  if (!crypto.verify(null, signingInput, publicKey, signature)) {
    throw new Error('Invalid JWT signature.');
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    typeof claims.exp !== 'number' ||
    claims.exp <= now ||
    (typeof claims.nbf === 'number' && claims.nbf > now)
  ) {
    throw new Error('JWT claims are invalid or expired.');
  }

  return claims;
}

async function authenticate(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return unauthorized(res);
  }

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: 'Authentication service is not configured.',
    });
  }

  try {
    const claims = await verifyAccessToken(match[1]);

    // Neon Managed Auth is the identity source. Read the user record
    // from its schema so email verification is not inferred from
    // unverified client input or an optional JWT claim.
    const identityResult = await pool.query(
      `SELECT id, email, name, "emailVerified"
       FROM neon_auth."user"
       WHERE id = $1
       LIMIT 1`,
      [claims.sub]
    );

    if (identityResult.rowCount !== 1 || identityResult.rows[0].emailVerified !== true) {
      return unauthorized(res, 'A verified Neon Auth account is required.');
    }

    const identity = identityResult.rows[0];

    const userResult = await pool.query(
      `INSERT INTO app_users (auth_subject, email, display_name, email_verified_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (auth_subject)
       DO UPDATE SET
         email = EXCLUDED.email,
         display_name = COALESCE(EXCLUDED.display_name, app_users.display_name),
         email_verified_at = COALESCE(app_users.email_verified_at, NOW()),
         updated_at = NOW()
       WHERE LOWER(app_users.email) = LOWER(EXCLUDED.email)
       RETURNING id, email, display_name, account_status`,
      [claims.sub, identity.email, identity.name || null]
    );

    if (userResult.rowCount !== 1) {
      return res.status(409).json({
        success: false,
        message: 'This email is already linked to another account. Contact support.',
      });
    }

    const user = userResult.rows[0];

    if (user.account_status !== 'active') {
      return res.status(403).json({
        success: false,
        message: 'This account is not currently active.',
      });
    }

    // Every new account starts as a customer. Elevated roles are granted
    // only by trusted administrative workflows, never by JWT/client data.
    await pool.query(
      `INSERT INTO user_role_assignments (user_id, role_id)
       SELECT $1, r.id
       FROM roles r
       WHERE r.code = 'customer'
         AND NOT EXISTS (
           SELECT 1
           FROM user_role_assignments ura
           WHERE ura.user_id = $1
             AND ura.role_id = r.id
             AND ura.revoked_at IS NULL
         )`,
      [user.id]
    );

    const accessResult = await pool.query(
      `SELECT
         COALESCE(
           ARRAY_AGG(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL),
           ARRAY[]::VARCHAR[]
         ) AS roles,
         COALESCE(
           ARRAY_AGG(DISTINCT p.code) FILTER (WHERE p.code IS NOT NULL),
           ARRAY[]::VARCHAR[]
         ) AS permissions
       FROM user_role_assignments ura
       JOIN roles r ON r.id = ura.role_id
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
       WHERE ura.user_id = $1
         AND ura.revoked_at IS NULL`,
      [user.id]
    );

    req.user = {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      roles: accessResult.rows[0].roles,
      permissions: accessResult.rows[0].permissions,
    };

    req.auth = { subject: claims.sub };
    return next();
  } catch (error) {
    console.error('Authentication failed:', error.message);
    return unauthorized(res, 'The access token is invalid or could not be verified.');
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return unauthorized(res);
    }

    if (!allowedRoles.some(role => req.user.roles.includes(role))) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to access this resource.',
      });
    }

    return next();
  };
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) {
      return unauthorized(res);
    }

    if (!req.user.permissions.includes(permission)) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to perform this action.',
      });
    }

    return next();
  };
}

module.exports = { authenticate, requireRole, requirePermission };
