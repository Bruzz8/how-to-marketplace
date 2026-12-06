import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

const KEY = 'howto_cookie_consent_v1';
const VERSION = '1.0';
const INITIAL = { essential: true, analytics: false, personalization: false, optionalCookies: false, marketing_email: false, marketing_sms: false };

export default function PrivacyControlsPage() {
  const [choices, setChoices] = useState(INITIAL);
  const [consentHistory, setConsentHistory] = useState([]);
  const [requestType, setRequestType] = useState('access');
  const [description, setDescription] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved?.version === VERSION) setChoices(current => ({ ...current, ...saved.choices, essential: true }));
    } catch { /* ignore invalid local preferences */ }
    let active = true;
    async function loadConsents() {
      try {
        const result = await apiRequest('/api/privacy/consents');
        if (active) setConsentHistory(result.consents || []);
      } catch {
        try {
          const response = await fetch('/api/customer-access/privacy/consents', { credentials: 'include' });
          const result = await response.json().catch(() => ({}));
          if (response.ok && active) setConsentHistory(result.consents || []);
        } catch { /* preferences can still be managed locally */ }
      }
    }
    loadConsents();
    return () => { active = false; };
  }, []);

  async function saveChoices(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const local = {
        version: VERSION,
        choices: { ...choices, essential: true },
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(KEY, JSON.stringify(local));
      const records = [
        ['analytics', choices.analytics],
        ['personalization', choices.personalization],
        ['optional_cookies', choices.optionalCookies],
        ['marketing_email', choices.marketing_email],
        ['marketing_sms', choices.marketing_sms],
      ];
      let customerSession = true;
      for (const [consentType, isGranted] of records) {
        const response = await fetch('/api/customer-access/privacy/consents', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ consentType, isGranted, consentVersion: VERSION, collectionMethod: 'customer_settings' }),
        });
        if (response.status === 401) { customerSession = false; break; }
        if (!response.ok) throw new Error('A privacy preference could not be recorded.');
      }
      if (!customerSession) {
        for (const [consentType, isGranted] of records) {
          await apiRequest('/api/privacy/consents', {
            method: 'POST',
            body: JSON.stringify({ consentType, isGranted, consentVersion: VERSION, collectionMethod: 'account_settings' }),
          });
        }
      }
      setNotice('Your privacy preferences have been saved. Optional technologies remain disabled unless you enabled them.');
      const result = customerSession
        ? await fetch('/api/customer-access/privacy/consents', { credentials: 'include' }).then(r => r.json())
        : await apiRequest('/api/privacy/consents');
      setConsentHistory(result.consents || []);
    } catch (err) {
      setError(err.message || 'Your privacy preferences could not be saved.');
    } finally { setBusy(false); }
  }

  async function submitRequest(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    const body = JSON.stringify({ requestType, description });
    try {
      let response = await fetch('/api/customer-access/privacy/requests', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body,
      });
      let result = await response.json().catch(() => ({}));
      if (response.status === 401) {
        result = await apiRequest('/api/privacy/requests', { method: 'POST', body });
      } else if (!response.ok) throw new Error(result.message || 'The privacy request could not be submitted.');
      setNotice(result.message || `Request received. Reference: ${result.request?.request_reference || 'pending'}`);
      setDescription('');
    } catch (err) {
      setError(err.message || 'A verified customer session or signed-in account is required.');
    } finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 900, margin: '0 auto', padding: '36px 22px 80px' }}>
    <Link to="/" style={{ color: '#2458ae', fontWeight: 700 }}>← HOW TO? home</Link>
    <h1 style={{ color: '#10243e' }}>Privacy controls</h1>
    <p style={{ color: '#65748b', lineHeight: 1.7 }}>Essential storage is always active for security and core functions. Optional preferences are off by default and can be changed at any time. Consent choices are recorded as new events so previous choices remain auditable.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <form onSubmit={saveChoices} style={{ display: 'grid', gap: 12, padding: 22, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h2 style={{ color: '#10243e', marginTop: 0 }}>Consent preferences</h2>
      <label><input type="checkbox" checked disabled/> Essential storage (always active)</label>
      <label><input type="checkbox" checked={Boolean(choices.analytics)} onChange={e => setChoices(current => ({ ...current, analytics: e.target.checked }))}/> Analytics</label>
      <label><input type="checkbox" checked={Boolean(choices.personalization)} onChange={e => setChoices(current => ({ ...current, personalization: e.target.checked }))}/> Personalization</label>
      <label><input type="checkbox" checked={Boolean(choices.optionalCookies)} onChange={e => setChoices(current => ({ ...current, optionalCookies: e.target.checked }))}/> Optional cookies and similar technologies</label>
      <label><input type="checkbox" checked={Boolean(choices.marketing_email)} onChange={e => setChoices(current => ({ ...current, marketing_email: e.target.checked }))}/> Marketing email</label>
      <label><input type="checkbox" checked={Boolean(choices.marketing_sms)} onChange={e => setChoices(current => ({ ...current, marketing_sms: e.target.checked }))}/> Marketing SMS</label>
      <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save privacy choices'}</button>
    </form>
    <section style={{ marginTop: 22, padding: 22, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h2 style={{ color: '#10243e' }}>Recorded consent history</h2>
      {consentHistory.length ? consentHistory.map(item => <div key={item.consent_type} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderTop: '1px solid #e6ebf2', padding: '10px 0' }}><span>{item.consent_type.replaceAll('_', ' ')}</span><strong>{item.is_granted ? 'Granted' : 'Not granted'} · {new Date(item.recorded_at).toLocaleString()}</strong></div>) : <p style={{ color: '#65748b' }}>Sign in or open a verified purchase access session to load server-recorded preferences. Browser cookie choices can still be managed above.</p>}
    </section>
    <form onSubmit={submitRequest} style={{ display: 'grid', gap: 10, marginTop: 22, padding: 22, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h2 style={{ color: '#10243e', marginTop: 0 }}>Make a privacy request</h2>
      <p style={{ color: '#65748b' }}>You can request access, correction, deletion, portability, restriction or object to certain processing. We verify identity and review applicable legal retention obligations before taking action; submission does not instantly delete records.</p>
      <label>Request type<select value={requestType} onChange={e => setRequestType(e.target.value)}>{[['access','Access my data'],['correction','Correct my data'],['deletion','Request deletion'],['portability','Data portability'],['restriction','Restrict processing'],['objection','Object to processing'],['other','Other privacy request']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Details (optional)<textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={4000} rows={4} placeholder="Describe the records or processing concerned." /></label>
      <button type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit privacy request'}</button>
    </form>
    <p style={{ marginTop: 20 }}><Link to="/legal/privacy_policy">Read the published privacy policy</Link></p>
  </main>;
}
