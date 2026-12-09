const test = require('node:test');
const assert = require('node:assert/strict');
const studioRouter = require('../src/routes/studio');

const validateDocument = studioRouter.validateDocument;

test('Studio accepts a valid structured rich-text document', () => {
  const document = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'A useful guide' }] },
      { type: 'paragraph', content: [
        { type: 'text', text: 'Important ', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'details.' },
      ] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Step one' }] }] }] },
    ],
  };
  assert.equal(validateDocument(document), null);
});

test('Studio rejects an invalid document root', () => {
  assert.match(validateDocument({ type: 'html', content: [] }), /document root/);
});

test('Studio rejects unsupported node types and executable content nodes', () => {
  const document = { type: 'doc', content: [{ type: 'script', attrs: { src: 'https://attacker.invalid/x.js' } }] };
  assert.match(validateDocument(document), /unsupported/);
});

test('Studio rejects deeply nested documents', () => {
  let node = { type: 'paragraph' };
  for (let index = 0; index < 40; index += 1) node = { type: 'blockquote', content: [node] };
  assert.match(validateDocument({ type: 'doc', content: [node] }), /unsupported/);
});

test('Studio rejects documents exceeding the node limit', () => {
  const document = { type: 'doc', content: Array.from({ length: 5001 }, () => ({ type: 'paragraph' })) };
  assert.match(validateDocument(document), /unsupported/);
});

test('Studio rejects oversized document payloads', () => {
  const document = { type: 'doc', content: Array.from({ length: 6 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(190_000) }] })) };
  assert.match(validateDocument(document), /too large/);
});

test('Studio rejects unsafe javascript links in document marks', () => {
  const document = { type: 'doc', content: [{ type: 'paragraph', content: [{
    type: 'text', text: 'unsafe', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
  }] }] };
  assert.match(validateDocument(document), /unsupported/);
});

test('Studio rejects external image URLs outside the approved media host', () => {
  const document = { type: 'doc', content: [{ type: 'image', attrs: { src: 'https://example.invalid/tracker.png' } }] };
  assert.match(validateDocument(document), /unsupported/);
});

test('Studio accepts supported typography marks', () => {
  const document = { type: 'doc', content: [{ type: 'paragraph', content: [{
    type: 'text', text: 'Styled text', marks: [{ type: 'textStyle', attrs: { fontFamily: 'Georgia', fontSize: '18px', color: '#123456' } }],
  }] }] };
  assert.equal(validateDocument(document), null);
});

test('Studio rejects unsafe font-family values', () => {
  const document = { type: 'doc', content: [{ type: 'paragraph', content: [{
    type: 'text', text: 'Unsafe style', marks: [{ type: 'textStyle', attrs: { fontFamily: 'url(https://tracker.invalid)' } }],
  }] }] };
  assert.match(validateDocument(document), /unsupported/);
});

test('Studio media detector accepts JPEG, PNG, WebP, MP4 and WebM signatures', () => {
  const samples = [
    ['image/jpeg', Buffer.from([0xff,0xd8,0xff,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00])],
    ['image/png', Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0])],
    ['image/webp', Buffer.from('RIFF0000WEBP')],
    ['video/mp4', Buffer.from('0000ftypisom')],
    ['video/webm', Buffer.from([0x1a,0x45,0xdf,0xa3,0,0,0,0,0,0,0,0])],
  ];
  for (const [type, bytes] of samples) {
    assert.equal(studioRouter.detectStudioMedia(bytes, type)?.type, type);
  }
});

test('Studio media detector accepts genuine PDF eBook signatures', () => {
  const pdf = Buffer.from('%PDF-1.7\\n1 0 obj\\n', 'ascii');
  assert.equal(studioRouter.detectStudioMedia(pdf, 'application/pdf')?.kind, 'document');
  assert.equal(studioRouter.detectStudioMedia(Buffer.from('not-a-pdf-file'), 'application/pdf'), null);
});

test('Studio media detector rejects mismatched and untrusted MIME declarations', () => {
  const jpeg = Buffer.from([0xff,0xd8,0xff,0,0,0,0,0,0,0,0,0]);
  assert.equal(studioRouter.detectStudioMedia(jpeg, 'image/png'), null);
  assert.equal(studioRouter.detectStudioMedia(jpeg, 'image/svg+xml'), null);
  assert.equal(studioRouter.detectStudioMedia(Buffer.from('<svg></svg>'), 'image/svg+xml'), null);
});

test('Cloudinary Studio chunk authorization is scoped to authenticated private assets', () => {
  const cloudinary = require('../src/lib/cloudinary');
  const previous = {
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  };
  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-secret';
  try {
    const auth = cloudinary.createStudioChunkedUploadAuthorization('11111111-1111-4111-8111-111111111111', 'video');
    assert.equal(auth.resourceType, 'video');
    assert.equal(auth.assetType, 'authenticated');
    assert.match(auth.uploadUrl, /\/video\/upload$/);
    assert.equal(typeof auth.signature, 'string');
    const result = {
      public_id: auth.publicId, resource_type: 'video', type: 'authenticated',
      bytes: 1024, format: 'mp4', version: 123456, signature: require('node:crypto').createHash('sha1')
        .update('public_id=' + auth.publicId + '&version=123456' + 'test-secret').digest('hex'),
    };
    assert.equal(cloudinary.verifyCloudinaryUploadResponse(result, auth.publicId, 'video', 1024), true);
    assert.equal(cloudinary.verifyCloudinaryUploadResponse({ ...result, type: 'upload' }, auth.publicId, 'video', 1024), false);
    assert.equal(cloudinary.verifyCloudinaryUploadResponse({ ...result, bytes: 1023 }, auth.publicId, 'video', 1024), false);
  } finally {
    for (const key of Object.keys(previous)) {
      if (previous[key] == null) delete process.env[key]; else process.env[key] = previous[key];
    }
  }
});
