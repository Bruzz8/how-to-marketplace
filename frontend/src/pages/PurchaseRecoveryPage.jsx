import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { validateEmail } from '../lib/api';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function PurchaseRecoveryPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [orderReference, setOrderReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function recover(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const checkedEmail = await validateEmail(email);
      const response = await fetch(`${API_BASE_URL}/api/access/recover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: checkedEmail, orderReference: orderReference.trim() }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'We could not recover this purchase.');
      const token = payload.buyerAccess?.[0]?.token;
      if (!token) throw new Error('No active purchase access was returned. Please contact support.');
      window.sessionStorage.setItem('hto_buyer_access', token);
      navigate('/purchase-access', { replace: true });
    } catch (err) {
      setError(err.message || 'Purchase recovery is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 560, margin: '8vh auto', padding: 24, color: '#10243e', fontFamily: 'inherit' }}>
      <Link to="/catalogue" style={{ color: '#2458ae', fontWeight: 700 }}>← Catalogue</Link>
      <section style={{ marginTop: 28, padding: 28, border: '1px solid #e6ebf2', borderRadius: 18, background: '#fff' }}>
        <div style={{ color: '#246bfd', fontWeight: 900, letterSpacing: 1.2, fontSize: 12 }}>HOW TO? · PURCHASE RECOVERY</div>
        <h1>Recover your purchase</h1>
        <p style={{ color: '#65748b', lineHeight: 1.7 }}>Enter the email address used at checkout and the order reference shown on your payment confirmation. No customer account is required.</p>
        {error && <p role="alert" style={{ color: '#8a2525' }}>{error}</p>}
        <form onSubmit={recover} style={{ display: 'grid', gap: 12 }}>
          <label htmlFor="recovery-email">Purchase email</label>
          <input id="recovery-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} style={{ padding: 12, border: '1px solid #ccd5e2', borderRadius: 8 }} />
          <label htmlFor="recovery-reference">Order reference</label>
          <input id="recovery-reference" value={orderReference} onChange={event => setOrderReference(event.target.value.toUpperCase())} placeholder="HTO-…" required maxLength={36} style={{ padding: 12, border: '1px solid #ccd5e2', borderRadius: 8 }} />
          <button type="submit" disabled={busy} style={{ padding: 13, border: 0, borderRadius: 9, background: '#246bfd', color: '#fff', fontWeight: 800 }}>{busy ? 'Recovering access…' : 'Recover my purchase'}</button>
        </form>
      </section>
    </main>
  );
}
