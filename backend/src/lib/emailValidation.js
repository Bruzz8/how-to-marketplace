const dns = require('node:dns').promises;
const { domainToASCII } = require('node:url');

const DEFAULT_DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '1secmail.com',
  '1secmail.net',
  '1secmail.org',
  '20minutemail.com',
  '33mail.com',
  'burnermail.io',
  'crazymailing.com',
  'discard.email',
  'disposablemail.com',
  'dispostable.com',
  'fakeinbox.com',
  'emailfake.com',
  'emailondeck.com',
  'getairmail.com',
  'getnada.com',
  'guerrillamail.com',
  'guerrillamailblock.com',
  'inboxkitten.com',
  'maildrop.cc',
  'mail.gw',
  'mail.tm',
  'mailcatch.com',
  'mailsac.com',
  'mailpoof.com',
  'mailinator.com',
  'mailnesia.com',
  'mintemail.com',
  'minuteinbox.com',
  'moakt.com',
  'mohmal.com',
  'mytemp.email',
  'mytrashmail.com',
  'sharklasers.com',
  'tempmail.com',
  'tempmail.net',
  'tempmail.plus',
  'tempmailo.com',
  'tempail.com',
  'tempinbox.com',
  'tempr.email',
  'temp-mail.org',
  'throwawaymail.com',
  'tmpmail.com',
  'tmpmail.net',
  'tmpmail.org',
  'trashmail.com',
  'trash-mail.com',
  'dropmail.me',
  'emailtemporanea.net',
  'yopmail.com',
]);

function parseEmailAddress(value) {
  if (typeof value !== 'string') return null;

  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || /\s/.test(email)) return null;

  const at = email.lastIndexOf('@');
  if (at < 1 || at !== email.indexOf('@')) return null;

  const local = email.slice(0, at);
  const rawDomain = email.slice(at + 1);
  if (
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !/^[a-z0-9.!#$%&'*+/=?^`{|}~-]+$/i.test(local)
  ) return null;

  const domain = domainToASCII(rawDomain);
  if (!domain || domain.length > 253 || !domain.includes('.')) return null;

  const labels = domain.split('.');
  if (labels.some(label =>
    !label ||
    label.length > 63 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
  )) return null;

  return { email, domain };
}

function isDisposableDomain(domain, extraDomains = '') {
  const blocked = new Set(DEFAULT_DISPOSABLE_DOMAINS);
  for (const entry of String(extraDomains).split(',')) {
    const normalized = domainToASCII(entry.trim().toLowerCase());
    if (normalized) blocked.add(normalized);
  }

  return [...blocked].some(blockedDomain =>
    domain === blockedDomain || domain.endsWith(`.${blockedDomain}`)
  );
}

async function hasMailRoute(domain, resolver = dns) {
  try {
    const records = await resolver.resolveMx(domain);
    return Array.isArray(records) && records.some(record => record.exchange && record.exchange !== '.');
  } catch (error) {
    if (!['ENODATA', 'ENOTFOUND'].includes(error.code)) throw error;
  }

  // RFC 5321 permits implicit MX when a domain has no MX record but has
  // address records. Accept that configuration rather than rejecting it.
  for (const method of ['resolve4', 'resolve6']) {
    try {
      const records = await resolver[method](domain);
      if (Array.isArray(records) && records.length > 0) return true;
    } catch (error) {
      if (!['ENODATA', 'ENOTFOUND'].includes(error.code)) throw error;
    }
  }

  return false;
}

async function validateEmailAddress(value, options = {}) {
  const parsed = parseEmailAddress(value);
  if (!parsed) {
    return { valid: false, reason: 'Enter a valid email address, such as name@example.com.' };
  }

  const extraBlockedDomains = options.extraBlockedDomains ?? process.env.DISPOSABLE_EMAIL_DOMAINS ?? '';
  if (isDisposableDomain(parsed.domain, extraBlockedDomains)) {
    return { valid: false, reason: 'Temporary or disposable email addresses are not accepted. Use a permanent email address.' };
  }

  const resolver = options.resolver || dns;
  const hasRoute = await hasMailRoute(parsed.domain, resolver);
  if (!hasRoute) {
    return { valid: false, reason: 'This email domain does not appear able to receive email. Check the address or use another email provider.' };
  }

  return { valid: true, email: parsed.email, domain: parsed.domain };
}

module.exports = {
  parseEmailAddress,
  isDisposableDomain,
  hasMailRoute,
  validateEmailAddress,
};
