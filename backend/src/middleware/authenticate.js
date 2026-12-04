const { createRemoteJWKSet, jwtVerify } = require('jose');
const { pool } = require('../config/database');

let remoteJwks;
let configuredJwksUrl;
let configuredIssuer;

function getAuthConfiguration() {
  const baseUrlValue = process.env.NEON_AUTH_BASE_URL;
  const jwksUrlValue = process.env.NEON_AUTH_JWKS_URL;

  if (!baseUrlValue || !jwksUrlValue) {
    throw new Error('NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL must be configured.');
  }

  const baseUrl = new URL(baseUrlValue);
  const jwksUrl = new URL(jwksUrlValue);

  if (baseUrl.protocol !== 'https:' || jwksUrl.protocol !== 'https:') {
    throw new Error('Neon Auth URLs must use HTTPS.');
  }

  // Managed Neon Auth documents the issuer as the origin of its base URL.
  const issuer = baseUrl.origin;

  if (
    configuredJwksUrl !== jwksUrl.href ||
    configuredIssuer !== issuer ||
    !remoteJwks
  ) {
    remoteJwks = createRemoteJWKSet(jwksUrl);
    configuredJwksUrl = jwksUrl.href;
    configuredIssuer = issuer;
  }

  return { jwks: remoteJwks, issuer };
}

async function verifyAccessToken(token) {
  const { jwks, issuer } = getAuthConfiguration();

  const { payload } = await jwtVerify(token, jwks, {
    algorithms: ['EdDSA'],
    issuer,
    clockTolerance: 5,
  });

  if (
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    typeof payload.exp !== 'number'
  ) {
    throw new Error('JWT is missing required identity or expiry claims.');
  }

  return payload;
}

function unauthorized(res, message = 'Authentication is required.') {
  return res.status(401).json({ success: false, message });
}

async function authenticate(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer\\s+([^\\s]+)$/i);

  if (!match) {
    return unauthorized(res);
  }

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: 'Authentication database is not configured.',
    });
  }

  let claims;

  try {
    claims = await verifyAccessToken(match[1]);
  } catch (error) {
    console.warn('Access token verification rejected:', error.message);
    return unauthorized(res, 'The access token is invalid or expired.');
  }

  try {
    // Neon Managed Auth is the identity source. Email verification is
    // checked against Neon Auth's own user record, not client input.
    const identityResult = await pool.query(
      `SELECT id, email, name, "emailVerified"
       FROM neon_auth."user"
       WHERE id = $1
       LIMIT 1`,
      [claims.sub]
    );

    if (
      identityResult.rowCount !== 1 ||
      identityResult.rows[0].emailVerified !== true
    ) {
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

    // New users receive only the customer role. Elevated roles must be
    // granted through trusted administrative workflows.
    await pool.query(
      `INSERT INTO user_role_assignments (user_id, role_id)
       SELECT $1, r.id
       FROM roles r
       WHERE r.code = 'customer'
       ON CONFLICT (user_id, role_id)
       WHERE revoked_at IS NULL
       DO NOTHING`,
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
    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'This email is already linked to another account. Contact support.',
      });
    }

    console.error('Authentication database operation failed:', error.message);
    return res.status(503).json({
      success: false,
      message: 'Authentication is temporarily unavailable. Please try again.',
    });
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
