import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function CheckoutReturnPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reference = params.get('reference') || params.get('trxref') || '';
  const [status, setStatus] = useState('checking');
  const [message, setMessage] = useState('Confirming your payment securely with Paystack…');
  const [orderReference, setOrderReference] = useState('');
  const [accessReady, setAccessReady] = useState(false);

  useEffect(() => {
    let active = true;
    if (!reference) {
      setStatus('error');
      setMessage('We could not find a payment reference in this return link.');
      return () => { active = false; };
    }
    fetch(`${API_BASE_URL}/api/checkout/verify?reference=${encodeURIComponent(reference)}`, {
      headers: { Accept: 'application/json' },
    })
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || 'Payment verification is temporarily unavailable.');
        return payload;
      })
      .then(payload => {
        if (!active) return;
        if (payload.paid) {
          setOrderReference(payload.orderReference || '');
          const credential = Array.isArray(payload.buyerAccess) ? payload.buyerAccess[0]?.token : '';
          if (credential && window.sessionStorage) {
            window.sessionStorage.setItem('hto_buyer_access', credential);
            setAccessReady(true);
            navigate('/purchase-access', { replace: true });
          }
          setStatus('paid');
          setMessage(credential ? 'Your payment is confirmed. Your secure purchase access is ready.' : 'Your payment is confirmed. Your purchase is recorded, but access is still being prepared. Please contact support if this message remains.');
        } else {
          setStatus('pending');
          setMessage('Paystack has not confirmed this payment yet. Do not pay again. Refresh this page in a moment to check again.');
        }
      })
      .catch(error => {
        if (!active) return;
        setStatus('error');
        setMessage(error.message || 'We could not confirm your payment yet.');
      });
    return () => { active = false; };
  }, [reference, navigate]);

  return <main style={{ maxWidth: 680, margin: '8vh auto', padding: 24, fontFamily: 'inherit', color: '#10243e' }}>
    <div style={{ border: '1px solid #e6ebf2', borderRadius: 18, padding: 28, background: '#fff', boxShadow: '0 8px 28px rgba(16,36,62,.05)' }}>
      <div style={{ color: '#246bfd', fontWeight: 900, letterSpacing: 1.2, fontSize: 12 }}>HOW TO? · SECURE CHECKOUT</div>
      <h1 style={{ fontSize: 30, marginBottom: 10 }}>{status === 'paid' ? 'Payment confirmed' : status === 'checking' ? 'Checking your payment' : status === 'pending' ? 'Payment still processing' : 'Payment confirmation'}</h1>
      <p role="status" aria-live="polite" style={{ color: '#65748b', lineHeight: 1.7 }}>{message}</p>
      {orderReference && <p><strong>Order reference:</strong> {orderReference}</p>}
      {accessReady && <Link to="/purchase-access" style={{ display: 'inline-block', marginTop: 12, padding: '13px 18px', borderRadius: 9, background: '#246bfd', color: '#fff', fontWeight: 800, textDecoration: 'none' }}>Access your purchase</Link>}
      {status === 'paid' && <p><Link to="/purchase-recovery" style={{ color: '#2458ae', fontWeight: 700 }}>Need to recover access later? Save your order reference and use purchase recovery.</Link></p>}
      {status === 'pending' && <button type="button" onClick={() => window.location.reload()} style={{ padding: '11px 16px', border: 0, borderRadius: 9, background: '#246bfd', color: '#fff', fontWeight: 700 }}>Check again</button>}
      {status === 'error' && <button type="button" onClick={() => window.location.reload()} style={{ padding: '11px 16px', border: 0, borderRadius: 9, background: '#246bfd', color: '#fff', fontWeight: 700 }}>Retry verification</button>}
      <p style={{ marginTop: 24 }}><Link to="/catalogue" style={{ color: '#2458ae', fontWeight: 700 }}>Return to the catalogue</Link></p>
    </div>
  </main>;
}
