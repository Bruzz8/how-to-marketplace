export function formatMinorAmount(minor, currency, locale) {
  if (!/^[A-Z]{3}$/.test(String(currency || ''))) return '—';

  let amount;
  try {
    amount = BigInt(minor ?? 0);
  } catch {
    return '—';
  }

  try {
    const currencyOptions = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
    }).resolvedOptions();
    const digits = currencyOptions.maximumFractionDigits;
    const negative = amount < 0n;
    const absolute = negative ? -amount : amount;
    const scale = 10n ** BigInt(digits);
    const whole = absolute / scale;
    const fraction = (absolute % scale).toString().padStart(digits, '0');
    const parts = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).formatToParts(whole);

    if (digits > 0) {
      const lastInteger = parts.map(part => part.type).lastIndexOf('integer');
      const decimal = new Intl.NumberFormat(locale)
        .formatToParts(1.1)
        .find(part => part.type === 'decimal')?.value || '.';
      parts.splice(
        lastInteger + 1,
        0,
        { type: 'decimal', value: decimal },
        { type: 'fraction', value: fraction },
      );
    }

    const sign = negative
      ? new Intl.NumberFormat(locale).formatToParts(-1).find(part => part.type === 'minusSign')?.value || '-'
      : '';
    return `${sign}${parts.map(part => part.value).join('')}`;
  } catch {
    return '—';
  }
}


export function parseMajorToMinor(value, currency) {
  const input = String(value ?? '').trim();
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(input) || !/^[A-Z]{3}$/.test(String(currency || '')) || String(currency).toUpperCase() === 'XXX') {
    return null;
  }
  try {
    const digits = new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
    const [wholeText, fractionText = ''] = input.split('.');
    if (fractionText.length > digits) return null;
    const scale = 10n ** BigInt(digits);
    const whole = BigInt(wholeText);
    const fraction = BigInt((fractionText + '0'.repeat(digits)).slice(0, digits) || '0');
    return (whole * scale + fraction).toString();
  } catch {
    return null;
  }
}
