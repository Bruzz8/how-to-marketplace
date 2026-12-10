import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { validateEmail } from '../lib/api';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function PurchaseRecoveryPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [orderReference, setOrderReference] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('request');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function requestCode(event) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const checkedEmail = await validateEmail(email);
      const response = await fetch(`${API_BASE_URL}/api/access/recover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: checkedEmail, orderReference: orderReference.trim() }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'We could not start purchase recovery.');
      setEmail(checkedEmail);
      setStep('verify');
      setMessage(payload.message || 'If those details match an eligible purchase, a verification code has been sent.');
    } catch (err) { setError(err.message || 'Purchase recovery is temporarily unavailable.'); }
    finally { setBusy(false); }
  }

  async function verifyCode(event) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/access/recover/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), orderReference: orderReference.trim(), code: code.trim() }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'That verification code could not be accepted.');
      const token = payload.buyerAccess?.[0]?.token;
      if (!token) throw new Error('Your purchase was verified, but access could not be prepared. Please contact support.');
      window.sessionStorage.setItem('hto_buyer_access', token);
      navigate('/purchase-access', { replace: true });
    } catch (err) { setError(err.message || 'Purchase recovery verification failed.'); }
    finally { setBusy(false); }
  }

  return (
    <main style={{ maxWidth: 560, margin: '8vh auto', padding: 24, color: '#10243e', fontFamily: 'inherit' }}>
      <Link to="/catalogue" style={{ color: '#2458ae', fontWeight: 700 }}>← Catalogue</Link>
      <section style={{ marginTop: 28, padding: 28, border: '1px solid #e6ebf2', borderRadius: 18, background: '#fff' }}>
        <div style={{ color: '#246bfd', fontWeight: 900, letterSpacing: 1.2, fontSize: 12 }}>HOW TO? · PURCHASE RECOVERY</div>
        <h1>Recover your purchase</h1>
        <p style={{ color: '#65748b', lineHeight: 1.7 }}>Enter the purchase email and order reference from your receipt. We will send a one-time code to that email before restoring access. No customer account is required.</p>
        {message && <p role="status" style={{ color: '#176b48' }}>{message}</p>}
        {error && <p role="alert" style={{ color: '#8a2525' }}>{error}</p>}
        {step === 'request' ? (
          <form onSubmit={requestCode} style={{ display: 'grid', gap: 12 }}>
            <label htmlFor="recovery-email">Purchase email</label>
            <input id="recovery-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} style={{ padding: 12, border: '1px solid #ccd5e2', borderRadius: 8 }} />
            <label htmlFor="recovery-reference">Order reference</label>
            <input id="recovery-reference" value={orderReference} onChange={event => setOrderReference(event.target.value.toUpperCase())} placeholder="HTO-…" required maxLength={36} style={{ padding: 12, border: '1px solid #ccd5e2', borderRadius: 8 }} />
            <button type="submit" disabled={busy} style={{ padding: 13, border: 0, borderRadius: 9, background: '#246bfd', color: '#fff', fontWeight: 800 }}>{busy ? 'Sending verification code…' : 'Send verification code'}</button>
          </form>
        ) : (
          <form onSubmit={verifyCode} style={{ display: 'grid', gap: 12 }}>
            <label htmlFor="recovery-code">Six-digit email verification code</label>
            <input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" required minLength={6} maxLength={6} style={{ padding: 12, border: '1px solid #ccd5e2', borderRadius: 8, letterSpacing: 5, fontSize: 20 }} />
            <button type="submit" disabled={busy || code.length !== 6} style={{ padding: 13, border: 0, borderRadius: 9, background: '#246bfd', color: '#fff', fontWeight: 800 }}>{busy ? 'Verifying…' : 'Verify and open my purchase'}</button>
            <button type="button" disabled={busy} onClick={() => { setStep('request'); setCode(''); setMessage(''); setError(''); }} style={{ padding: 10, border: '1px solid #ccd5e2', borderRadius: 9, background: '#fff', color: '#2458ae', fontWeight: 700 }}>Use different purchase details</button>
          </form>
        )}
        <p style={{ color: '#65748b', fontSize: 12, lineHeight: 1.6, marginBottom: 0 }}>Codes expire after 10 minutes, work once only, and are limited to five recovery requests per hour. Never share your code with anyone.</p>
      </section>
    </main>
  );
}
