import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock3, CircleAlert, RefreshCw, ShieldCheck } from 'lucide-react';
import { formatMinorAmount } from '../lib/money';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function PaymentStatusPage() {
  const [params] = useSearchParams();
  const [reference, setReference] = useState(params.get('reference') || params.get('trxref') || '');
  const [email, setEmail] = useState('');
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState(false);

  const refreshStatus = useCallback(async () => {
    if (!reference.trim() || !email.trim()) return;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/checkout/orders/${encodeURIComponent(reference.trim())}/status`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ email: email.trim().toLowerCase() }),
        }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.success !== true) {
        throw new Error(payload.message || 'We could not retrieve this order status.');
      }
      setOrder(payload.order);
      setChecked(true);
    } catch (err) {
      setOrder(null);
      setError(err.message || 'Order status is temporarily unavailable.');
      setChecked(true);
    } finally {
      setLoading(false);
    }
  }, [reference, email]);

  useEffect(() => {
    if (!order || !email || !reference || !['pending'].includes(order.status)) return undefined;
    const timer = window.setTimeout(() => { refreshStatus(); }, 6000);
    return () => window.clearTimeout(timer);
  }, [order, email, reference, refreshStatus]);

  async function submit(event) {
    event.preventDefault();
    setOrder(null);
    await refreshStatus();
  }

  const state = order?.status === 'paid'
    ? 'paid'
    : order?.paymentStatus === 'failed' || order?.status === 'failed'
      ? 'failed'
      : order?.paymentStatus === 'abandoned' || order?.status === 'cancelled'
        ? 'cancelled'
        : order ? 'pending' : 'unknown';

  return (
    <main id="main-content" tabIndex="-1" className="payment-status-page">
      <header className="creator-public-header">
        <Link to="/" className="workspace-brand">HOW TO<span>?</span></Link>
        <Link to="/catalogue" className="button button-secondary">Back to catalogue</Link>
      </header>
      <div className="payment-status-content">
        <Link to="/catalogue" className="back-link">← Back to learning catalogue</Link>
        <section className="payment-status-card">
          <span className="workspace-kicker">SECURE PAYMENT STATUS</span>
          <div className={`payment-status-icon payment-status-${state}`} aria-hidden="true">
            {state === 'paid' ? <CheckCircle2 size={30}/> : state === 'pending' ? <Clock3 size={30}/> : <CircleAlert size={30}/>}
          </div>
          <h1>{state === 'paid' ? 'Payment confirmed' : state === 'failed' ? 'Payment was not successful' : state === 'cancelled' ? 'Checkout was not completed' : 'Check your payment status'}</h1>
          <p className="payment-status-intro">
            {state === 'paid'
              ? 'The payment provider has confirmed your payment. Your secure purchase-access email is being processed.'
              : state === 'failed'
                ? 'The provider confirmed that this payment did not succeed. No purchase access has been granted.'
                : state === 'cancelled'
                  ? 'This checkout was marked as abandoned. No purchase access has been granted.'
                  : 'A return from the payment provider does not itself confirm payment. Enter the email used at checkout so we can retrieve the verified order status.'}
          </p>

          <form className="payment-status-form" onSubmit={submit}>
            <label htmlFor="payment-order-reference">Order reference</label>
            <input id="payment-order-reference" value={reference} onChange={event => setReference(event.target.value)} required maxLength={100} autoComplete="off" placeholder="Your order reference"/>
            <label htmlFor="payment-customer-email">Checkout email</label>
            <input id="payment-customer-email" type="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} autoComplete="email" placeholder="you@example.com"/>
            {error && <p className="workspace-feedback error" role="alert">{error}</p>}
            <button className="button button-primary" type="submit" disabled={loading || !reference.trim() || !email.trim()}>
              {loading ? 'Checking securely…' : checked ? 'Refresh payment status' : 'Check payment status'}
              <RefreshCw size={16}/>
            </button>
          </form>

          {order && <div className="payment-status-result" aria-live="polite">
            <div className="workspace-data-row"><span>Order reference</span><strong>{order.reference}</strong></div>
            <div className="workspace-data-row"><span>Payment status</span><strong>{order.paymentStatus}</strong></div>
            <div className="workspace-data-row"><span>Order total</span><strong>{formatMinorAmount(order.totalMinor, order.currencyCode)}</strong></div>
            {state === 'paid'
              ? <p className="payment-status-note"><ShieldCheck size={17}/> Check your inbox for the secure access email. If it does not arrive, contact support with your order reference.</p>
              : state === 'pending'
                ? <p className="payment-status-note"><Clock3 size={17}/> We are still waiting for verified provider confirmation. This page checks again automatically. Please do not pay a second time while this order is pending.</p>
                : <p className="payment-status-note">If you believe this result is incorrect, contact support with your order reference before starting another checkout.</p>}
          </div>}

          <p className="payment-status-footnote">Payment status is retrieved from our order records. A provider redirect or browser message alone is never treated as proof of payment.</p>
        </section>
      </div>
    </main>
  );
}
