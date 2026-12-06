import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { preflightEmail } from '../lib/api';
import { formatMinorAmount } from '../lib/money';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export default function CheckoutPage() {
  const [params] = useSearchParams();
  const idempotencyKeyRef = useRef(newIdempotencyKey());
  const slug = params.get('product');
  const versionId = params.get('version');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [policyAccepted, setPolicyAccepted] = useState(false);

  useEffect(() => {
    let active = true;
    if (!slug || !versionId) {
      setStatus('error');
      setError('Choose a product and published version before checkout.');
      return () => { active = false; };
    }
    fetch(`${API_BASE_URL}/api/catalogue/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } })
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || 'The selected product is unavailable.');
        return payload;
      })
      .then(result => {
        if (!active) return;
        const version = (result.versions || []).find(item => item.id === versionId);
        if (!version) throw new Error('The selected version is no longer available. Return to the product page and choose a published version.');
        if (version.is_free) throw new Error('This product version is free and does not require paid checkout.');
        setData({ ...result, selectedVersion: version });
        setStatus('ready');
      })
      .catch(err => { if (active) { setError(err.message || 'Checkout could not be prepared.'); setStatus('error'); } });
    return () => { active = false; };
  }, [slug, versionId]);

  async function startPayment() {
    if (!order?.reference) return;
    setPaymentBusy(true);
    setPaymentError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/checkout/orders/${encodeURIComponent(order.reference)}/paystack/initialize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.success !== true) throw new Error(payload.message || 'Online payment is not enabled yet.');
      if (typeof payload.authorizationUrl !== 'string' || !payload.authorizationUrl.startsWith('https://checkout.paystack.com/')) {
        throw new Error('The payment provider returned an invalid checkout address.');
      }
      window.location.assign(payload.authorizationUrl);
    } catch (err) {
      setPaymentError(err.message || 'Payment could not be initialized. No charge has been confirmed.');
    } finally { setPaymentBusy(false); }
  }

  async function submitOrder(event) {
    event.preventDefault();
    setError('');
    if (!policyAccepted) { setError('Confirm that all purchases are final and no refunds are offered.'); return; }
    setBusy(true);
    try {
      await preflightEmail(email);
      const response = await fetch(`${API_BASE_URL}/api/checkout/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKeyRef.current, Accept: 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), productId: data.product.id, productVersionId: data.selectedVersion.id, policyAccepted }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.success !== true) throw new Error(payload.message || 'Your order could not be prepared.');
      setOrder(payload.order);
    } catch (err) {
      setError(err.message || 'Checkout could not be completed. Please try again.');
    } finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" className="checkout-page">
    <header className="creator-public-header"><Link to="/" className="workspace-brand">HOW TO<span>?</span></Link><Link to="/catalogue" className="button button-secondary">Back to catalogue</Link></header>
    <div className="checkout-content">
      <Link to={slug ? `/products/${encodeURIComponent(slug)}` : '/catalogue'} className="back-link">← Back to product</Link>
      <div className="checkout-heading"><span className="workspace-kicker">SECURE ORDER REVIEW</span><h1>Review your purchase</h1><p>Continue without creating a customer password account. Your email will be used for secure purchase access.</p></div>
      {status === 'loading' && <p role="status">Loading selected product version…</p>}
      {status === 'error' && <div className="workspace-feedback error" role="alert">{error}</div>}
      {status === 'ready' && data && !order && <div className="checkout-grid">
        <section className="workspace-panel checkout-summary">
          {data.product.cover_image_url && <img src={data.product.cover_image_url} alt={`Cover for ${data.product.title}`}/>}
          <span className="workspace-kicker">ORDER SUMMARY</span>
          <h2>{data.product.title}</h2>
          <p>{data.product.short_description || data.product.description}</p>
          <div className="workspace-data-row"><span>Selected version<small>{data.selectedVersion.version_label}</small></span><strong>{formatMinorAmount(data.selectedVersion.price_minor, data.selectedVersion.currency_code)}</strong></div>
          <div className="workspace-data-row"><span>Subtotal</span><strong>{formatMinorAmount(data.selectedVersion.price_minor, data.selectedVersion.currency_code)}</strong></div>
          <div className="workspace-data-row"><span>Processing fee</span><strong>Not applied</strong></div>
          <p className="workspace-empty">Online payment is currently disabled, so no processing fee is being added. If a customer-paid fee is approved in future, its exact amount and calculation must be shown here before payment.</p>
          <p className="checkout-policy">{data.purchasePolicy?.notice || 'All purchases are final. No refunds are offered after purchase.'}</p>
          <p className="workspace-empty">Lifetime access applies only to the exact version selected. Later major versions are separate purchases.</p>
        </section>
        <section className="workspace-panel">
          <span className="workspace-kicker">CUSTOMER DETAILS</span>
          <h2>Your access email</h2>
          {error && <p className="workspace-feedback error" role="alert">{error}</p>}
          <form className="tutorial-form" onSubmit={submitOrder}>
            <label htmlFor="checkout-email">Email address</label>
            <input id="checkout-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} placeholder="you@example.com"/>
            <p className="workspace-empty">Use an email address you can access. No password account is created. Secure purchase access will be sent after payment fulfilment is enabled and verified.</p>
            <label className="checkbox-label" htmlFor="no-refund-acknowledgement">
              <input id="no-refund-acknowledgement" type="checkbox" checked={policyAccepted} onChange={event => setPolicyAccepted(event.target.checked)} required />
              I understand that all purchases are final and no refunds are offered. I have read the <Link to="/legal/refund_policy">no-refund policy</Link>.
            </label>
            <button className="button button-primary" type="submit" disabled={busy || !policyAccepted}>{busy ? 'Preparing order…' : 'Prepare order'}</button>
          </form>
        </section>
      </div>}
      {order && <section className="workspace-panel checkout-order-created" role="status">
        <span className="workspace-kicker">ORDER PREPARED</span>
        <h2>Your order reference</h2>
        <strong className="checkout-reference">{order.reference}</strong>
        <div className="workspace-data-row"><span>Order status</span><strong>{order.status}</strong></div>
        <div className="workspace-data-row"><span>Subtotal</span><strong>{formatMinorAmount(order.subtotalMinor, order.currencyCode)}</strong></div>
        <div className="workspace-data-row"><span>Processing fee</span><strong>{formatMinorAmount(order.processingFeeMinor, order.currencyCode)}</strong></div>
        <div className="workspace-data-row"><span>Order total</span><strong>{formatMinorAmount(order.totalMinor, order.currencyCode)}</strong></div>
        <p className="workspace-empty">The amount above is the complete order total. No additional fee is added by this checkout flow.</p>
        <p className="checkout-policy">You confirmed that all purchases are final and no refunds are offered. <Link to="/legal/refund_policy">View the no-refund policy.</Link></p>
        <p>Payment remains disabled until merchant currency, fee policy, payment verification and secure access delivery are fully tested. Preparing this order did not charge you and did not grant purchase access.</p>
        {paymentError && <p className="workspace-feedback error" role="alert">{paymentError}</p>}
        <div className="tutorial-form-actions"><button type="button" className="button button-primary" onClick={startPayment} disabled={paymentBusy}>{paymentBusy ? 'Connecting securely…' : 'Proceed to secure payment'}</button><Link to={`/payment/status?reference=${encodeURIComponent(order.reference)}`} className="button button-secondary">Check order status</Link><Link to="/catalogue" className="button button-secondary">Continue exploring</Link></div>
      </section>}
    </div>
  </main>;
}
