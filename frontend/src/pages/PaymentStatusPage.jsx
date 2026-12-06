import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock3, CircleAlert, RefreshCw, ShieldCheck } from 'lucide-react';
import { formatMinorAmount } from '../lib/money';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function PaymentStatusPage() {
  const { t } = useLanguage();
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
        throw new Error(payload.message || t('paymentStatus.statusUnavailable'));
      }
      setOrder(payload.order);
      setChecked(true);
    } catch (err) {
      setOrder(null);
      setError(err.message || t('paymentStatus.temporaryUnavailable'));
      setChecked(true);
    } finally {
      setLoading(false);
    }
  }, [reference, email, t]);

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

  const paymentStatusLabel = order ? ({ pending: t('paymentStatus.statePending'), successful: t('paymentStatus.stateSuccessful'), paid: t('paymentStatus.statePaid'), failed: t('paymentStatus.stateFailed'), abandoned: t('paymentStatus.stateAbandoned'), cancelled: t('paymentStatus.stateCancelled') }[String(order.paymentStatus || '').toLowerCase()] || order.paymentStatus) : '';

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
        <LanguageSwitcher/><Link to="/catalogue" className="button button-secondary">{t('paymentStatus.backCatalogue')}</Link>
      </header>
      <div className="payment-status-content">
        <Link to="/catalogue" className="back-link">{t('paymentStatus.backLearning')}</Link>
        <section className="payment-status-card">
          <span className="workspace-kicker">{t('paymentStatus.secureLabel')}</span>
          <div className={`payment-status-icon payment-status-${state}`} aria-hidden="true">
            {state === 'paid' ? <CheckCircle2 size={30}/> : state === 'pending' ? <Clock3 size={30}/> : <CircleAlert size={30}/>}
          </div>
          <h1>{state === 'paid' ? t('paymentStatus.paymentConfirmed') : state === 'failed' ? t('paymentStatus.paymentFailed') : state === 'cancelled' ? t('paymentStatus.checkoutIncomplete') : t('paymentStatus.checkStatus')}</h1>
          <p className="payment-status-intro">
            {state === 'paid'
              ? t('paymentStatus.paidIntro')
              : state === 'failed'
                ? t('paymentStatus.failedIntro')
                : state === 'cancelled'
                  ? t('paymentStatus.cancelledIntro')
                  : t('paymentStatus.unknownIntro')}
          </p>

          <form className="payment-status-form" onSubmit={submit}>
            <label htmlFor="payment-order-reference">{t('paymentStatus.orderReference')}</label>
            <input id="payment-order-reference" value={reference} onChange={event => setReference(event.target.value)} required maxLength={100} autoComplete="off" placeholder={t('paymentStatus.orderReferencePlaceholder')}/>
            <label htmlFor="payment-customer-email">{t('paymentStatus.checkoutEmail')}</label>
            <input id="payment-customer-email" type="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} autoComplete="email" placeholder={t('paymentStatus.emailPlaceholder')}/>
            {error && <p className="workspace-feedback error" role="alert">{error}</p>}
            <button className="button button-primary" type="submit" disabled={loading || !reference.trim() || !email.trim()}>
              {loading ? t('paymentStatus.checking') : checked ? t('paymentStatus.refreshStatus') : t('paymentStatus.checkPayment')}
              <RefreshCw size={16}/>
            </button>
          </form>

          {order && <div className="payment-status-result" aria-live="polite">
            <div className="workspace-data-row"><span>{t('paymentStatus.orderReference')}</span><strong>{order.reference}</strong></div>
            <div className="workspace-data-row"><span>{t('paymentStatus.paymentStatus')}</span><strong>{paymentStatusLabel}</strong></div>
            <div className="workspace-data-row"><span>{t('paymentStatus.orderTotal')}</span><strong>{formatMinorAmount(order.totalMinor, order.currencyCode)}</strong></div>
            {state === 'paid'
              ? <p className="payment-status-note"><ShieldCheck size={17}/> {t('paymentStatus.paidNote')}</p>
              : state === 'pending'
                ? <p className="payment-status-note"><Clock3 size={17}/> {t('paymentStatus.pendingNote')}</p>
                : <p className="payment-status-note">{t('paymentStatus.otherNote')}</p>}
          </div>}

          <p className="payment-status-footnote">{t('paymentStatus.footnote')}</p>
        </section>
      </div>
    </main>
  );
}
