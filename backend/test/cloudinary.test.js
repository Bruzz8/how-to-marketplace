const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { authenticatedLessonMediaUrl } = require('../src/lib/cloudinary');

test('authenticated lesson media URL is signed server-side for the exact stored asset', () => {
  const previous = {
    cloud: process.env.CLOUDINARY_CLOUD_NAME,
    key: process.env.CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET,
  };
  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-cloudinary-secret';
  try {
    const publicId = 'how-to/products/123e4567-e89b-42d3-a456-426614174000/lessons/123e4567-e89b-42d3-a456-426614174001/document/asset-0123456789abcdef01234567';
    const url = authenticatedLessonMediaUrl(publicId, 'document', 'application/pdf');
    const signature = crypto.createHash('sha1').update(publicId + '.pdf' + 'test-cloudinary-secret').digest('base64url').slice(0, 8);
    assert.equal(url, `https://res.cloudinary.com/test-cloud/raw/authenticated/s--${signature}--/${publicId}.pdf`);
    assert.doesNotMatch(url, /test-cloudinary-secret/);
  } finally {
    if (previous.cloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME; else process.env.CLOUDINARY_CLOUD_NAME = previous.cloud;
    if (previous.key === undefined) delete process.env.CLOUDINARY_API_KEY; else process.env.CLOUDINARY_API_KEY = previous.key;
    if (previous.secret === undefined) delete process.env.CLOUDINARY_API_SECRET; else process.env.CLOUDINARY_API_SECRET = previous.secret;
  }
});

test('authenticated lesson media URL rejects malformed or untrusted storage keys', () => {
  assert.throws(() => authenticatedLessonMediaUrl('https://attacker.example/file.pdf', 'document', 'application/pdf'));
  assert.throws(() => authenticatedLessonMediaUrl('how-to/products/invalid/asset', 'document', 'application/pdf'));
});
