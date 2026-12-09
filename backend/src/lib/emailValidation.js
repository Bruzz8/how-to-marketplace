const { domainToASCII } = require('node:url');

const KNOWN_PROVIDER_TYPOS = new Map([
  ['gmailc.com', 'gmail.com'],
  ['gmai.com', 'gmail.com'],
  ['gmial.com', 'gmail.com'],
  ['gmal.com', 'gmail.com'],
  ['gmil.com', 'gmail.com'],
  ['gmaill.com', 'gmail.com'],
  ['gmail.con', 'gmail.com'],
  ['gmail.cm', 'gmail.com'],
  ['hotmial.com', 'hotmail.com'],
  ['hotmai.com', 'hotmail.com'],
  ['hotmal.com', 'hotmail.com'],
  ['hotmail.con', 'hotmail.com'],
  ['outlok.com', 'outlook.com'],
  ['outllok.com', 'outlook.com'],
  ['outlook.con', 'outlook.com'],
  ['yahho.com', 'yahoo.com'],
  ['yaho.com', 'yahoo.com'],
  ['yahooo.com', 'yahoo.com'],
  ['yahoo.con', 'yahoo.com'],
  ['iclould.com', 'icloud.com'],
  ['icloud.con', 'icloud.com'],
  ['protonmai.com', 'protonmail.com'],
]);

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

function getProviderTypoSuggestion(domain) {
  return KNOWN_PROVIDER_TYPOS.get(domain) || null;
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

function dnsNoDataError() {
  return Object.assign(new Error('No DNS records found.'), { code: 'ENODATA' });
}

async function queryDnsOverHttps(domain, type) {
  const url = new URL('https://cloudflare-dns.com/dns-query');
  url.searchParams.set('name', domain);
  url.searchParams.set('type', type);

  const response = await fetch(url, {
    headers: { accept: 'application/dns-json' },
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    throw Object.assign(new Error('DNS lookup service is temporarily unavailable.'), { code: 'EAI_AGAIN' });
  }

  const payload = await response.json();
  if (payload.Status === 3 || !Array.isArray(payload.Answer)) {
    throw dnsNoDataError();
  }
  if (payload.Status !== 0) {
    throw Object.assign(new Error('DNS lookup could not be completed.'), { code: 'EAI_AGAIN' });
  }

  return payload.Answer
    .filter(answer => Number(answer.type) === type)
    .map(answer => String(answer.data || '').trim())
    .filter(Boolean);
}

// Cloudflare Workers do not expose Node's dns resolver. DNS-over-HTTPS
// provides the MX/A/AAAA checks through the Workers-supported fetch API.
const workersDnsResolver = {
  async resolveMx(domain) {
    const records = await queryDnsOverHttps(domain, 15);
    return records.map(record => {
      const [priority, ...exchangeParts] = record.split(/\s+/);
      return { priority: Number(priority), exchange: exchangeParts.join(' ').replace(/\.$/, '') };
    }).filter(record => record.exchange);
  },
  resolve4(domain) {
    return queryDnsOverHttps(domain, 1);
  },
  resolve6(domain) {
    return queryDnsOverHttps(domain, 28);
  },
};

async function hasMailRoute(domain, resolver = workersDnsResolver) {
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

  const providerSuggestion = getProviderTypoSuggestion(parsed.domain);
  if (providerSuggestion) {
    return {
      valid: false,
      reason: 'That email provider domain looks mistyped. If you meant ' + providerSuggestion + ', correct the address and try again.',
      suggestedDomain: providerSuggestion,
    };
  }

  const extraBlockedDomains = options.extraBlockedDomains ?? process.env.DISPOSABLE_EMAIL_DOMAINS ?? '';
  if (isDisposableDomain(parsed.domain, extraBlockedDomains)) {
    return { valid: false, reason: 'Temporary or disposable email addresses are not accepted. Use a permanent email address.' };
  }

  const resolver = options.resolver || workersDnsResolver;
  const hasRoute = await hasMailRoute(parsed.domain, resolver);
  if (!hasRoute) {
    return { valid: false, reason: 'This email domain does not appear able to receive email. Check the address or use another email provider.' };
  }

  return { valid: true, email: parsed.email, domain: parsed.domain };
}

module.exports = {
  parseEmailAddress,
  isDisposableDomain,
  getProviderTypoSuggestion,
  hasMailRoute,
  validateEmailAddress,
};