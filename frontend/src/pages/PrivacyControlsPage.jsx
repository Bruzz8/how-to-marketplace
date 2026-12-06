import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LanguageSwitcher, TimezoneSwitcher, useLanguage } from '../lib/LanguageContext';
import { apiRequest } from '../lib/api';

const KEY = 'howto_cookie_consent_v1';
const VERSION = '1.0';
const INITIAL = { essential: true, analytics: false, personalization: false, optionalCookies: false, marketing_email: false, marketing_sms: false };
const REQUEST_TYPES = [['access', 'privacy.requestAccess'], ['correction', 'privacy.requestCorrection'], ['deletion', 'privacy.requestDeletion'], ['portability', 'privacy.requestPortability'], ['restriction', 'privacy.requestRestriction'], ['objection', 'privacy.requestObjection'], ['other', 'privacy.requestOther']];
const CONSENT_LABELS = { analytics: 'privacy.analytics', personalization: 'privacy.personalization', optional_cookies: 'privacy.optionalCookies', marketing_email: 'privacy.marketingEmail', marketing_sms: 'privacy.marketingSms' };

export default function PrivacyControlsPage() {
  const { t, locale } = useLanguage();
  const [choices, setChoices] = useState(INITIAL);
  const [consentHistory, setConsentHistory] = useState([]);
  const [requestHistory, setRequestHistory] = useState([]);
  const [requestType, setRequestType] = useState('access');
  const [description, setDescription] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadRequestHistory() {
    try {
      let response = await fetch('/api/customer-access/privacy/requests', { credentials: 'include' });
      let result = await response.json().catch(() => ({}));
      if (response.status === 401) result = await apiRequest('/api/privacy/requests');
      else if (!response.ok) throw new Error(result.message || t('privacy.requestError'));
      setRequestHistory(result.requests || []);
    } catch {
      setRequestHistory([]);
    }
  }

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
    loadRequestHistory();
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
        if (!response.ok) throw new Error(t('privacy.recordError'));
      }
      if (!customerSession) {
        for (const [consentType, isGranted] of records) {
          await apiRequest('/api/privacy/consents', {
            method: 'POST',
            body: JSON.stringify({ consentType, isGranted, consentVersion: VERSION, collectionMethod: 'account_settings' }),
          });
        }
      }
      setNotice(t('privacy.savedNotice'));
      const result = customerSession
        ? await fetch('/api/customer-access/privacy/consents', { credentials: 'include' }).then(r => r.json())
        : await apiRequest('/api/privacy/consents');
      setConsentHistory(result.consents || []);
    } catch (err) {
      setError(err.message || t('privacy.saveError'));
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
      } else if (!response.ok) throw new Error(result.message || t('privacy.requestError'));
      setNotice(result.message || t('privacy.requestReceived') + ' ' + (result.request?.request_reference || t('privacy.pending')));
      setDescription('');
      await loadRequestHistory();
    } catch (err) {
      setError(err.message || t('privacy.identityRequired'));
    } finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 900, margin: '0 auto', padding: '36px 22px 80px' }}>
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}><Link to="/" style={{ color: '#2458ae', fontWeight: 700 }}>{t('privacy.home')}</Link><LanguageSwitcher /><TimezoneSwitcher /></div>
    <h1 style={{ color: '#10243e' }}>{t('privacy.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.7 }}>{t('privacy.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <form aria-labelledby="consent-preferences-heading" onSubmit={saveChoices} style={{ display: 'grid', gap: 12, padding: 22, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h2 id="consent-preferences-heading" style={{ color: '#10243e', marginTop: 0 }}>{t('privacy.consentPreferences')}</h2>
      <label><input type="checkbox" checked disabled/>{t('privacy.essential')}</label>
      <label><input type="checkbox" checked={Boolean(choices.analytics)} onChange={e => setChoices(current => ({ ...current, analytics: e.target.checked }))}/>{t('privacy.analytics')}</label>
      <label><input type="checkbox" checked={Boolean(choices.personalization)} onChange={e => setChoices(current => ({ ...current, personalization: e.target.checked }))}/>{t('privacy.personalization')}</label>
      <label><input type="checkbox" checked={Boolean(choices.optionalCookies)} onChange={e => setChoices(current => ({ ...current, optionalCookies: e.target.checked }))}/>{t('privacy.optionalCookies')}</label>
      <label><input type="checkbox" checked={Boolean(choices.marketing_email)} onChange={e => setChoices(current => ({ ...current, marketing_email: e.target.checked }))}/>{t('privacy.marketingEmail')}</label>
      <label><input type="checkbox" checked={Boolean(choices.marketing_sms)} onChange={e => setChoices(current => ({ ...current, marketing_sms: e.target.checked }))}/>{t('privacy.marketingSms')}</label>
      <button type="submit" disabled={busy}>{busy ? t('privacy.saving') : t('privacy.saveChoices')}</button>
    </form>
    <section aria-labelledby="consent-history-heading" style={{ marginTop: 22, padding: 22, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h2 id="consent-history-heading" style={{ color: '#10243e' }}>{t('privacy.history')}</h2>
      {consentHistory.length ? consentHistory.map(item => <div key={item.consent_type} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderTop: '1px solid #e6ebf2', padding: '10px 0' }}><span>{t(CONSENT_LABELS[item.consent_type] || 'privacy.otherConsent')}</span><strong>{item.is_granted ? t('privacy.granted') : t('privacy.notGranted')} · {new Date(item.recorded_at).toLocaleString(locale)}</strong></div>) : <p style={{ color: '#65748b' }}>{t('privacy.historyEmpty')}</p>}
    </section>
    <section aria-labelledby="privacy-request-history-heading" style={{ marginTop: 22, padding: 22, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h2 id="privacy-request-history-heading" style={{ color: '#10243e' }}>{t('privacy.requestHistory')}</h2>
      {requestHistory.length ? requestHistory.map(item => <article key={item.request_reference} style={{ borderTop: '1px solid #e6ebf2', padding: '12px 0', display: 'grid', gap: 5 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <strong>{item.request_reference}</strong>
          <span>{t(({ received: 'privacy.statusReceived', identity_verification: 'privacy.statusVerification', in_progress: 'privacy.statusInProgress', completed: 'privacy.statusCompleted', rejected: 'privacy.statusRejected', cancelled: 'privacy.statusCancelled' })[item.status] || 'privacy.statusReceived')}</span>
        </div>
        <span>{t(({ access: 'privacy.requestAccess', correction: 'privacy.requestCorrection', deletion: 'privacy.requestDeletion', portability: 'privacy.requestPortability', restriction: 'privacy.requestRestriction', objection: 'privacy.requestObjection', other: 'privacy.requestOther' })[item.request_type] || 'privacy.requestOther')}</span>
        <small style={{ color: '#65748b' }}>{new Date(item.received_at).toLocaleString(locale)}</small>
        {item.resolution_notes && <p style={{ margin: 0, color: '#43536a' }}>{item.resolution_notes}</p>}
      </article>) : <p style={{ color: '#65748b' }}>{t('privacy.noRequests')}</p>}
    </section>
    <form aria-labelledby="privacy-request-heading" onSubmit={submitRequest} style={{ display: 'grid', gap: 10, marginTop: 22, padding: 22, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h2 id="privacy-request-heading" style={{ color: '#10243e', marginTop: 0 }}>{t('privacy.requestTitle')}</h2>
      <p style={{ color: '#65748b' }}>{t('privacy.requestDescription')}</p>
      <label>{t('privacy.requestType')}<select value={requestType} onChange={e => setRequestType(e.target.value)}>{REQUEST_TYPES.map(([value,key]) => <option key={value} value={value}>{t(key)}</option>)}</select></label>
      <label>{t('privacy.details')}<textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={4000} rows={4} placeholder={t('privacy.privacyDescriptionPlaceholder')} /></label>
      <button type="submit" disabled={busy}>{busy ? t('privacy.submitting') : t('privacy.submitRequest')}</button>
    </form>
    <p style={{ marginTop: 20 }}><Link to="/legal/privacy_policy">{t('privacy.readPolicy')}</Link></p>
  </main>;
}
