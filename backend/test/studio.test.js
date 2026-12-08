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
