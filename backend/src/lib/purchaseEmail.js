const ADMIN_PURCHASE_EMAIL = 'ybhowto@gmail.com';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function formatMoney(amountMinor, currencyCode) {
  const amount = Number(amountMinor);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error('Purchase email contains an invalid monetary amount.');
  }
  const fractionDigits = new Intl.NumberFormat('en', { style: 'currency', currency: currencyCode }).resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency: currencyCode,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(amount / (10 ** fractionDigits));
}

function buildPurchaseEmail(order) {
  if (!order || !Array.isArray(order.items) || order.items.length === 0) {
    throw new Error('A purchase email requires at least one order item.');
  }

  const currency = order.currency_code;
  const items = order.items.map(item => {
    const owner = item.owner_type_snapshot === 'company'
      ? 'YB TECH COMPANY'
      : 'Creator marketplace';
    return {
      title: item.product_title_snapshot,
      version: item.version_label_snapshot || 'Version not recorded',
      owner,
      amount: formatMoney(item.line_total_minor, item.currency_code || currency),
    };
  });

  const itemRows = items.map(item => `
    <tr>
      <td style="padding:14px 0;border-bottom:1px solid #e5eaf1">
        <strong>${escapeHtml(item.title)}</strong><br>
        <span style="color:#667085;font-size:13px">${escapeHtml(item.version)} · ${escapeHtml(item.owner)}</span>
      </td>
      <td align="right" valign="top" style="padding:14px 0;border-bottom:1px solid #e5eaf1;white-space:nowrap">
        <strong>${escapeHtml(item.amount)}</strong>
      </td>
    </tr>`).join('');

  const customer = escapeHtml(order.customer_name || 'Not provided');
  const customerEmail = escapeHtml(order.customer_email);
  const paidAt = escapeHtml(new Date(order.verified_at).toISOString().replace('T', ' ').replace('Z', ' UTC'));
  const reference = escapeHtml(order.order_reference);
  const paymentReference = escapeHtml(order.provider_reference);
  const paymentProvider = escapeHtml(order.provider);
  const total = escapeHtml(formatMoney(order.total_minor, currency));

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#172b4d">
  <div style="max-width:640px;margin:32px auto;padding:0 16px">
    <div style="background:#10243e;padding:24px 28px;border-radius:14px 14px 0 0;color:#fff">
      <div style="font-size:22px;font-weight:700">HOW TO?</div>
      <div style="font-size:12px;letter-spacing:1.5px;color:#b8c9e3;margin-top:6px">YB TECH COMPANY · SALES NOTIFICATION</div>
    </div>
    <main style="background:#fff;padding:28px;border:1px solid #e5eaf1;border-top:0">
      <div style="display:inline-block;background:#e9f8ef;color:#167447;padding:7px 11px;border-radius:20px;font-size:12px;font-weight:700">PAYMENT VERIFIED</div>
      <h1 style="font-size:25px;margin:18px 0 8px">You have a new sale</h1>
      <p style="color:#667085;margin:0 0 24px">A customer has successfully purchased from the HOW TO? marketplace.</p>
      <table role="presentation" style="width:100%;border-collapse:collapse">${itemRows}</table>
      <div style="background:#f7f9fc;border-radius:10px;padding:18px;margin-top:20px">
        <div style="color:#667085;font-size:13px">Total received by the platform</div>
        <div style="font-size:26px;font-weight:700;margin-top:5px">${total}</div>
      </div>
      <h2 style="font-size:16px;margin:26px 0 12px">Customer and payment details</h2>
      <table role="presentation" style="width:100%;font-size:14px">
        <tr><td style="padding:7px 0;color:#667085">Customer</td><td align="right">${customer}</td></tr>
        <tr><td style="padding:7px 0;color:#667085">Email</td><td align="right">${customerEmail}</td></tr>
        <tr><td style="padding:7px 0;color:#667085">Order reference</td><td align="right">${reference}</td></tr>
        <tr><td style="padding:7px 0;color:#667085">Payment provider</td><td align="right">${paymentProvider}</td></tr>
        <tr><td style="padding:7px 0;color:#667085">Payment reference</td><td align="right">${paymentReference}</td></tr>
        <tr><td style="padding:7px 0;color:#667085">Verified at</td><td align="right">${paidAt}</td></tr>
      </table>
    </main>
    <footer style="padding:18px;text-align:center;color:#7b8798;font-size:12px">Automated sales notification from HOW TO? · YB TECH COMPANY</footer>
  </div>
</body></html>`;

  const text = [
    'HOW TO? — NEW VERIFIED SALE',
    ...items.map(item => `${item.title} (${item.version}) — ${item.owner} — ${item.amount}`),
    `Total: ${total}`,
    `Customer: ${order.customer_name || 'Not provided'} <${order.customer_email}>`,
    `Order: ${order.order_reference}`,
    `Payment: ${order.provider} / ${order.provider_reference}`,
    `Verified: ${paidAt}`,
  ].join('\n');

  return {
    to: ADMIN_PURCHASE_EMAIL,
    subject: `New HOW TO? sale · ${order.order_reference}`,
    html,
    text,
  };
}

async function sendTransactionalEmail(message, options = {}) {
  const apiKey = options.apiKey || process.env.RESEND_API_KEY;
  const from = options.from || process.env.EMAIL_FROM;
  const fetcher = options.fetcher || fetch;
  if (!apiKey || !from) {
    throw new Error('Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM.');
  }

  const response = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ from, to: [message.to], subject: message.subject, html: message.html, text: message.text }),
    signal: AbortSignal.timeout(15000),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`Transactional email provider rejected the message (HTTP ${response.status}).`);
    error.providerStatus = response.status;
    error.retryable = response.status === 408 || response.status === 429 || response.status >= 500;
    throw error;
  }
  if (typeof result.id !== 'string' || !result.id.trim()) {
    const error = new Error('Transactional email provider returned no message reference.');
    error.retryable = true;
    throw error;
  }
  return result.id;
}

module.exports = {
  ADMIN_PURCHASE_EMAIL,
  buildPurchaseEmail,
  sendTransactionalEmail,
};
