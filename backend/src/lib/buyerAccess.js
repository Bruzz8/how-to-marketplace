'use strict';

const crypto = require('node:crypto');

const TOKEN_BYTES = 32;

function createBuyerToken() {
  const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
  return { token, tokenHash: hashBuyerToken(token) };
}

function hashBuyerToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    throw new TypeError('A valid buyer access token is required.');
  }
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function readBearerToken(header) {
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer ([A-Za-z0-9_-]{40,60})$/);
  return match ? match[1] : null;
}

async function issuePurchaseTokens(database, orderReference, email = null) {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    const purchases = await client.query(
      `SELECT pu.id AS purchase_id
       FROM purchases pu
       JOIN order_items oi ON oi.id = pu.order_item_id
       JOIN orders o ON o.id = oi.order_id
       WHERE o.order_reference = $1
         AND ($2::text IS NULL OR LOWER(o.customer_email) = LOWER($2))
         AND o.status = 'paid'
         AND pu.entitlement_status = 'active'
         AND (
           o.total_minor = 0
           OR EXISTS (
             SELECT 1 FROM payments verified_payment
             WHERE verified_payment.order_id = o.id
               AND verified_payment.status = 'successful'
               AND verified_payment.verified_at IS NOT NULL
           )
         )
       FOR UPDATE OF pu`,
      [orderReference, email || null]
    );
    const issued = [];
    for (const purchase of purchases.rows) {
      const credential = createBuyerToken();
      await client.query(
        `INSERT INTO access_tokens (purchase_id, token_hash)
         VALUES ($1, $2)`,
        [purchase.purchase_id, credential.tokenHash]
      );
      issued.push({ purchaseId: purchase.purchase_id, token: credential.token });
    }
    await client.query('COMMIT');
    return issued;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function findActivePurchase(database, token) {
  const tokenHash = hashBuyerToken(token);
  const result = await database.query(
    `SELECT pu.id AS purchase_id, pu.customer_email, pu.product_id,
            pu.product_version_id, pu.entitlement_status,
            pv.version_label, p.title AS product_title, p.slug AS product_slug,
            p.description AS product_description, o.order_reference
     FROM access_tokens at
     JOIN purchases pu ON pu.id = at.purchase_id
     JOIN order_items oi ON oi.id = pu.order_item_id
     JOIN orders o ON o.id = oi.order_id
     JOIN product_versions pv ON pv.id = pu.product_version_id
     JOIN products p ON p.id = pu.product_id
     WHERE at.token_hash = $1
       AND at.revoked_at IS NULL
       AND (at.expires_at IS NULL OR at.expires_at > NOW())
       AND pu.entitlement_status = 'active'
     LIMIT 1`,
    [tokenHash]
  );
  if (!result.rowCount) return null;
  await database.query(
    'UPDATE access_tokens SET last_used_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL',
    [tokenHash]
  );
  return result.rows[0];
}

module.exports = {
  TOKEN_BYTES,
  createBuyerToken,
  hashBuyerToken,
  readBearerToken,
  issuePurchaseTokens,
  findActivePurchase,
};
