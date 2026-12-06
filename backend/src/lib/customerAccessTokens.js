const crypto = require('node:crypto');

function getSecret(secret = process.env.ACCESS_TOKEN_SECRET) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('ACCESS_TOKEN_SECRET must contain at least 32 characters.');
  }
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

function hashAccessToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex');
}

function createOneTimeAccessToken(secret) {
  const token = crypto.randomBytes(32).toString('base64url');
  const key = getSecret(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const encryptedToken = [iv, cipher.getAuthTag(), ciphertext]
    .map(part => part.toString('base64url')).join('.');
  return { token, tokenHash: hashAccessToken(token), encryptedToken };
}

function decryptAccessToken(encryptedToken, secret) {
  const parts = String(encryptedToken || '').split('.');
  if (parts.length !== 3) throw new Error('Stored access link payload is invalid.');
  const [iv, authTag, ciphertext] = parts.map(part => Buffer.from(part, 'base64url'));
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length !== 43) {
    throw new Error('Stored access link payload is invalid.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', getSecret(secret), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function createSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

module.exports = { hashAccessToken, createOneTimeAccessToken, decryptAccessToken, createSessionToken };
