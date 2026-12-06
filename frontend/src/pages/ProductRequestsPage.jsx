import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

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
  const [publicRequests, setPublicRequests] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Software');
  const [language, setLanguage] = useState('en');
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
      setNotice('Request submitted: ' + result.request.request_reference + '. We will review it. You are subscribed to availability updates.');
      setSubject(''); setDescription('');
      await load();
    } catch (err) { setError(err.message || 'Open your secure purchase access link to submit a request.'); }
    finally { setBusy(false); }
  }

  async function support(requestId) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await customerRequest('/' + requestId + '/support', { method: 'POST', body: JSON.stringify({}) });
      setNotice(result.alreadySupported ? 'You are already supporting this request.' : 'Your support has been recorded. You will be notified if it becomes available.');
      await load();
    } catch (err) { setError(err.message || 'Open your secure purchase access link to support a request.'); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1100, margin: '0 auto', padding: '36px 22px 80px' }}>
    <Link to="/" style={{ color: '#2458ae', fontWeight: 700 }}>← HOW TO? home</Link>
    <h1 style={{ color: '#10243e' }}>Request a tutorial or e-book</h1>
    <p style={{ color: '#65748b', lineHeight: 1.7 }}>Tell us what you would like to learn. You can keep your request private or share it with other customers. Support public requests to show interest. Your email and purchase identity are never shown publicly. Creators cannot view or manage this portal.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))', gap: 20, marginTop: 18 }}>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>Submit a request</h2>
        <form onSubmit={submit} style={{ display: 'grid', gap: 10 }}>
          <label htmlFor="request-title">What should we create?</label><input id="request-title" value={subject} onChange={e => setSubject(e.target.value)} minLength={5} maxLength={220} required placeholder="e.g. Practical React Native course"/>
          <label htmlFor="request-description">Describe the topics or outcome you need</label><textarea id="request-description" value={description} onChange={e => setDescription(e.target.value)} minLength={20} maxLength={5000} rows={5} required/>
          <label htmlFor="request-category">Category</label><input id="request-category" value={category} onChange={e => setCategory(e.target.value)} maxLength={80} required/>
          <label htmlFor="request-language">Preferred language code</label><input id="request-language" value={language} onChange={e => setLanguage(e.target.value)} maxLength={12} required/>
          <label><input type="checkbox" checked={isPublic} onChange={e => setIsPublic(e.target.checked)}/> Share this request publicly without showing my identity</label>
          <small>Availability notifications are enabled automatically. A verified purchase access session is required to submit requests.</small>
          <button type="submit" disabled={busy || subject.trim().length < 5 || description.trim().length < 20}>{busy ? 'Submitting…' : 'Submit tutorial request'}</button>
        </form>
      </section>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>My requests</h2>
        {myRequests.length ? myRequests.map(item => <article key={item.id} style={{ borderTop: '1px solid #e6ebf2', padding: '12px 0' }}>
          <strong>{item.title}</strong><p style={{ color: '#65748b', margin: '4px 0' }}>{item.request_reference} · {item.status} · {item.supporter_count} supporters</p>
          <p>{item.moderation_reason || 'Your request is being reviewed.'}</p>
        </article>) : <p style={{ color: '#65748b' }}>Open your verified purchase library to view requests submitted with that email.</p>}
      </section>
    </div>
    <section style={{ marginTop: 26 }}>
      <h2 style={{ color: '#10243e' }}>Requests from the community</h2>
      {status === 'loading' && <p role="status">Loading requests…</p>}
      {publicRequests.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,280px),1fr))', gap: 14 }}>
        {publicRequests.map(item => <article key={item.id} style={{ border: '1px solid #e6ebf2', borderRadius: 14, padding: 16 }}>
          <span style={{ color: '#65748b', fontSize: 12 }}>{item.category} · {item.requested_language.toUpperCase()}</span>
          <h3 style={{ color: '#10243e' }}>{item.title}</h3>
          <p style={{ color: '#53647a', whiteSpace: 'pre-wrap' }}>{item.description}</p>
          <p style={{ color: '#65748b' }}>{item.status.replaceAll('_', ' ')} · {item.supporter_count} supporters</p>
          {item.status === 'available' && item.linked_product_id
            ? <Link to={item.linked_product_slug ? '/products/' + item.linked_product_slug : '/catalogue'}>View the available tutorial</Link>
            : <button type="button" disabled={busy} onClick={() => support(item.id)}>Support this request</button>}
        </article>)}
      </div> : status === 'ready' ? <p>No public requests are available yet.</p> : null}
    </section>
  </main>;
}
