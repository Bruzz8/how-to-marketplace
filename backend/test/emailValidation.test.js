const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  parseEmailAddress,
  isDisposableDomain,
  hasMailRoute,
  validateEmailAddress,
} = require('../src/lib/emailValidation');

test('parses and normalizes a normal email address', () => {
  assert.deepEqual(parseEmailAddress('  Person+course@Example.COM '), {
    email: 'person+course@example.com',
    domain: 'example.com',
  });
});

test('rejects malformed email addresses', () => {
  for (const email of [
    '',
    'person',
    'person@@example.com',
    'person@',
    'person@example',
    'person name@example.com',
    '.person@example.com',
    'person..name@example.com',
    'person@example..com',
    'person@-example.com',
    'person@example-.com',
  ]) {
    assert.equal(parseEmailAddress(email), null, email);
  }
});

test('blocks common disposable domains and their subdomains', () => {
  assert.equal(isDisposableDomain('mailinator.com'), true);
  assert.equal(isDisposableDomain('sub.yopmail.com'), true);
  assert.equal(isDisposableDomain('company.com'), false);
  assert.equal(isDisposableDomain('custom-temp.example', 'custom-temp.example'), true);
});

test('accepts domains with MX records', async () => {
  const resolver = {
    resolveMx: async () => [{ priority: 10, exchange: 'mx.example.com' }],
  };
  assert.equal(await hasMailRoute('example.com', resolver), true);
});

test('accepts implicit MX domains with A or AAAA records', async () => {
  const resolver = {
    resolveMx: async () => { throw Object.assign(new Error('no MX'), { code: 'ENODATA' }); },
    resolve4: async () => ['192.0.2.1'],
    resolve6: async () => [],
  };
  assert.equal(await hasMailRoute('example.com', resolver), true);
});

test('rejects domains with no MX, A, or AAAA records', async () => {
  const noRecords = async () => { throw Object.assign(new Error('no records'), { code: 'ENODATA' }); };
  const resolver = { resolveMx: noRecords, resolve4: noRecords, resolve6: noRecords };
  assert.equal(await hasMailRoute('example.com', resolver), false);
});

test('rejects malformed, disposable, and non-mail domains', async () => {
  const resolver = {
    resolveMx: async () => [{ priority: 10, exchange: 'mx.example.com' }],
    resolve4: async () => [],
    resolve6: async () => [],
  };
  assert.equal((await validateEmailAddress('bad address', { resolver })).valid, false);
  assert.equal((await validateEmailAddress('person@mailinator.com', { resolver })).valid, false);

  const noMail = async () => { throw Object.assign(new Error('no records'), { code: 'ENODATA' }); };
  const noMailResolver = { resolveMx: noMail, resolve4: noMail, resolve6: noMail };
  assert.equal((await validateEmailAddress('person@example.com', { resolver: noMailResolver })).valid, false);
});

test('accepts a valid custom-domain email when DNS advertises mail delivery', async () => {
  const resolver = {
    resolveMx: async () => [{ priority: 10, exchange: 'mx.company.example' }],
  };
  const result = await validateEmailAddress('Person@Company.Example', { resolver });
  assert.equal(result.valid, true);
  assert.equal(result.email, 'person@company.example');
});

test('rejects common misspellings of major email provider domains before DNS acceptance', async () => {
  const resolver = {
    resolveMx: async () => [{ priority: 10, exchange: 'mx.example.com' }],
  };

  const typo = await validateEmailAddress('person@gmailc.com', { resolver });
  assert.equal(typo.valid, false);
  assert.match(typo.reason, /gmail\.com/);
  assert.equal(typo.suggestedDomain, 'gmail.com');

  assert.equal((await validateEmailAddress('person@outlok.com', { resolver })).valid, false);
  assert.equal((await validateEmailAddress('person@gmail.com', { resolver })).valid, true);
  assert.equal((await validateEmailAddress('person@company.example', { resolver })).valid, true);
});
