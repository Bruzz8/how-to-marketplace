const test = require('node:test');
const assert = require('node:assert/strict');
const b2 = require('../src/lib/b2Storage');

test('Filebase object keys encode reserved characters without changing path separators', () => {
  assert.equal(b2.encodeKey('studio/a+b/file name?.pdf'), 'studio/a%2Bb/file%20name%3F.pdf');
});

test('Filebase XML parser extracts and decodes values', () => {
  assert.equal(b2.xmlValue('<UploadId>part&amp;session</UploadId>', 'UploadId'), 'part&session');
  assert.equal(b2.xmlValue('<Error><Code>NoSuchUpload</Code></Error>', 'Code'), 'NoSuchUpload');
  assert.equal(b2.xmlValue('<Root></Root>', 'UploadId'), null);
});

test('Filebase storage reports missing credentials clearly', () => {
  const previous = {
    FILEBASE_APPLICATION_KEY_ID: process.env.FILEBASE_APPLICATION_KEY_ID,
    FILEBASE_APPLICATION_KEY: process.env.FILEBASE_APPLICATION_KEY,
    FILEBASE_BUCKET_NAME: process.env.FILEBASE_BUCKET_NAME,
  };
  delete process.env.FILEBASE_APPLICATION_KEY_ID;
  delete process.env.FILEBASE_APPLICATION_KEY;
  delete process.env.FILEBASE_BUCKET_NAME;
  try {
    assert.throws(() => b2.configuration(), error => error.code === 'STORAGE_NOT_CONFIGURED');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Filebase part signing rejects invalid multipart part numbers', async () => {
  await assert.rejects(
    b2.presignUploadPart({ key: 'studio/p/u/file.pdf', uploadId: 'upload', partNumber: 0 }),
    /Invalid multipart part number/
  );
});

test('Filebase creates a signed multipart part URL without contacting the storage service', async () => {
  const previous = {
    FILEBASE_APPLICATION_KEY_ID: process.env.FILEBASE_APPLICATION_KEY_ID,
    FILEBASE_APPLICATION_KEY: process.env.FILEBASE_APPLICATION_KEY,
    FILEBASE_BUCKET_NAME: process.env.FILEBASE_BUCKET_NAME,
  };
  process.env.FILEBASE_APPLICATION_KEY_ID = 'test-access-key';
  process.env.FILEBASE_APPLICATION_KEY = 'test-secret-key';
  process.env.FILEBASE_BUCKET_NAME = 'test-bucket';
  try {
    const signedUrl = await b2.presignUploadPart({
      key: 'studio/product/upload/lesson.pdf',
      uploadId: 'multipart-session',
      partNumber: 1,
      expiresIn: 600,
    });
    const url = new URL(signedUrl);
    assert.equal(url.searchParams.get('partNumber'), '1');
    assert.equal(url.searchParams.get('uploadId'), 'multipart-session');
    assert.equal(url.searchParams.get('X-Amz-Expires'), '600');
    assert.equal(url.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
    assert.ok(url.searchParams.get('X-Amz-Signature'));
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
