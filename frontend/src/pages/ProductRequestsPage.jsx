import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

async function publicRequest(path, options = {}) {
  const response = await fetch('/api/product-requests' + path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'Product request operation failed.');
  return payload;
}
async function customerRequest(path, options = {}) {
  const response = await fetch('/api/customer-access/product-requests' + path, {
    credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'A verified purchase session is required.');
  return payload;
}

export default function ProductRequestsPage() {
  const { t } = useLanguage();
  const [publicRequests, setPublicRequests] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Software');
  const [language, setLanguage] = useState('en');
  const [languageOptions, setLanguageOptions] = useState([]);
  const [isPublic, setIsPublic] = useState(true);
  const [status, setStatus] = useState('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    try {
      const result = await publicRequest('/public');
      setPublicRequests(result.requests || []);
      try {
        const languageResponse = await fetch('/api/catalogue/languages');
        if (languageResponse.ok) {
          const languageResult = await languageResponse.json();
          setLanguageOptions(languageResult.languages || []);
        }
      } catch { /* Keep the safe English fallback if language metadata is unavailable. */ }
      try {
        const mine = await customerRequest('/mine');
        setMyRequests(mine.requests || []);
      } catch { setMyRequests([]); }
      setStatus('ready');
    } catch (err) { setError(err.message); setStatus('error'); }
  }

  useEffect(() => { let active = true; load().then(() => { if (!active) return; }); return () => { active = false; }; }, []);

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const result = await customerRequest('/', {
        method: 'POST',
        body: JSON.stringify({ title: subject, description, category, language, isPublic }),
      });
      setNotice(t('productRequests.requestSubmitted').replace('{reference}', String(result.request.request_reference || '')));
      setSubject(''); setDescription('');
      await load();
    } catch (err) { setError(err.message || t('productRequests.verifiedAccessRequired')); }
    finally { setBusy(false); }
  }

  async function support(requestId) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await customerRequest('/' + requestId + '/support', { method: 'POST', body: JSON.stringify({}) });
      setNotice(result.alreadySupported ? t('productRequests.alreadySupported') : t('productRequests.supportRecorded'));
      await load();
    } catch (err) { setError(err.message || t('productRequests.verifiedAccessRequired')); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1100, margin: '0 auto', padding: '36px 22px 80px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}><Link to="/" style={{ color: '#2458ae', fontWeight: 700 }}>{t('productRequests.home')}</Link><LanguageSwitcher/></div>
    <h1 style={{ color: '#10243e' }}>{t('productRequests.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.7 }}>{t('productRequests.intro')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))', gap: 20, marginTop: 18 }}>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>{t('productRequests.submitTitle')}</h2>
        <form onSubmit={submit} style={{ display: 'grid', gap: 10 }}>
          <label htmlFor="request-title">{t('productRequests.whatCreate')}</label><input id="request-title" value={subject} onChange={e => setSubject(e.target.value)} minLength={5} maxLength={220} required placeholder={t('productRequests.titlePlaceholder')}/>
          <label htmlFor="request-description">{t('productRequests.describeNeed')}</label><textarea id="request-description" value={description} onChange={e => setDescription(e.target.value)} minLength={20} maxLength={5000} rows={5} required/>
          <label htmlFor="request-category">{t('productRequests.category')}</label><input id="request-category" value={category} onChange={e => setCategory(e.target.value)} maxLength={80} required/>
          <label htmlFor="request-language">{t('productRequests.preferredLanguage')}</label><select id="request-language" value={language} onChange={e => setLanguage(e.target.value)} required>{languageOptions.length ? languageOptions.map(option => <option key={option.locale_code} value={option.locale_code}>{option.native_name} · {option.language_name}</option>) : <option value="en">English</option>}</select>
          <label><input type="checkbox" checked={isPublic} onChange={e => setIsPublic(e.target.checked)}/> {t('productRequests.publicShare')}</label>
          <small>{t('productRequests.availabilityNotice')}</small>
          <button type="submit" disabled={busy || subject.trim().length < 5 || description.trim().length < 20}>{busy ? t('productRequests.submitting') : t('productRequests.submitButton')}</button>
        </form>
      </section>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>{t('productRequests.myRequests')}</h2>
        {myRequests.length ? myRequests.map(item => <article key={item.id} style={{ borderTop: '1px solid #e6ebf2', padding: '12px 0' }}>
          <strong>{item.title}</strong><p style={{ color: '#65748b', margin: '4px 0' }}>{item.request_reference} · {t(({ submitted: 'productRequests.statusSubmitted', under_review: 'productRequests.statusUnderReview', planned: 'productRequests.statusPlanned', in_progress: 'productRequests.statusInProgress', available: 'productRequests.statusAvailable', declined: 'productRequests.statusDeclined', archived: 'productRequests.statusArchived' })[item.status] || 'productRequests.statusSubmitted')} · {item.supporter_count} {t('productRequests.supporters')}</p>
          <p>{item.moderation_reason || t('productRequests.beingReviewed')}</p>
        </article>) : <p style={{ color: '#65748b' }}>{t('productRequests.libraryHint')}</p>}
      </section>
    </div>
    <section style={{ marginTop: 26 }}>
      <h2 style={{ color: '#10243e' }}>{t('productRequests.communityRequests')}</h2>
      {status === 'loading' && <p role="status">{t('productRequests.loading')}</p>}
      {publicRequests.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,280px),1fr))', gap: 14 }}>
        {publicRequests.map(item => <article key={item.id} style={{ border: '1px solid #e6ebf2', borderRadius: 14, padding: 16 }}>
          <span style={{ color: '#65748b', fontSize: 12 }}>{item.category} · {item.requested_language.toUpperCase()}</span>
          <h3 style={{ color: '#10243e' }}>{item.title}</h3>
          <p style={{ color: '#53647a', whiteSpace: 'pre-wrap' }}>{item.description}</p>
          <p style={{ color: '#65748b' }}>{t(({ submitted: 'productRequests.statusSubmitted', under_review: 'productRequests.statusUnderReview', planned: 'productRequests.statusPlanned', in_progress: 'productRequests.statusInProgress', available: 'productRequests.statusAvailable', declined: 'productRequests.statusDeclined', archived: 'productRequests.statusArchived' })[item.status] || 'productRequests.statusSubmitted')} · {item.supporter_count} {t('productRequests.supporters')}</p>
          {item.status === 'available' && item.linked_product_id
            ? <Link to={item.linked_product_slug ? '/products/' + item.linked_product_slug : '/catalogue'} >{t('productRequests.viewAvailable')}</Link>
            : <button type="button" disabled={busy} onClick={() => support(item.id)} >{t('productRequests.supportRequest')}</button>}
        </article>)}
      </div> : status === 'ready' ? <p>{t('productRequests.noPublic')}</p> : null}
    </section>
  </main>;
}
