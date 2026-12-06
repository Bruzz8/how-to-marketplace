import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Library, LockKeyhole, LogOut } from 'lucide-react';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

async function customerAccessRequest(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}/api/customer-access${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let payload = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { /* handled as a safe API error below */ }
  if (!response.ok) throw new Error(payload.message || 'Customer access is temporarily unavailable.');
  return payload;
}

function AccessShell({ eyebrow, title, children }) {
  return (
    <div className="account-page">
      <header className="account-header"><Link className="brand" to="/" aria-label="HOW TO? home"><span className="brand-mark">H</span><span className="brand-word">HOW TO<span>?</span></span></Link></header>
      <main id="main-content" tabIndex="-1" className="account-content">
        <div className="account-card-icon"><LockKeyhole size={23}/></div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {children}
      </main>
    </div>
  );
}

export function CustomerAccessPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState('verifying');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const token = params.get('token') || '';
    if (!token) {
      setStatus('invalid');
      setError('This access link is missing its secure token. Open the latest access email you received.');
      return () => { active = false; };
    }
    customerAccessRequest('/exchange', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }).then(() => {
      if (active) navigate('/library', { replace: true });
    }).catch(err => {
      if (!active) return;
      setError(err.message || 'We could not verify this access link.');
      setStatus('invalid');
    });
    return () => { active = false; };
  }, [navigate, params]);

  return (
    <AccessShell eyebrow="SECURE PURCHASE ACCESS" title={status === 'verifying' ? 'Verifying your access…' : 'We could not open this link.'}>
      {status === 'verifying' ? <p role="status">Checking your one-time purchase link securely. This should only take a moment.</p> : <>
        <p role="alert">{error}</p>
        <p>For your security, purchase links can only be used once and expire after 30 minutes. Open the newest access email for this purchase.</p>
        <Link className="button button-primary" to="/catalogue">Explore the catalogue <ArrowRight size={16}/></Link>
      </>}
    </AccessShell>
  );
}

export function CustomerLibraryPage() {
  const [purchases, setPurchases] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    customerAccessRequest('/library')
      .then(result => {
        if (!active) return;
        setPurchases(Array.isArray(result.purchases) ? result.purchases : []);
        setStatus('ready');
      })
      .catch(err => {
        if (!active) return;
        setError(err.message || 'We could not load your learning library.');
        setStatus('error');
      });
    return () => { active = false; };
  }, []);

  async function signOut() {
    try { await customerAccessRequest('/sign-out', { method: 'POST' }); } catch (_) { /* cookie expires independently */ }
    navigate('/', { replace: true });
  }

  return (
    <div className="account-page">
      <header className="account-header">
        <Link className="brand" to="/" aria-label="HOW TO? home"><span className="brand-mark">H</span><span className="brand-word">HOW TO<span>?</span></span></Link>
        <button className="button button-secondary signout-button" type="button" onClick={signOut}><LogOut size={16}/> Sign out</button>
      </header>
      <main id="main-content" tabIndex="-1" className="account-content">
        <div className="eyebrow">YOUR LEARNING LIBRARY</div>
        <h1>Knowledge you've unlocked.</h1>
        <p className="account-lead">Your purchases and the exact versions you own.</p>
        {status === 'loading' && <p role="status">Loading your purchases…</p>}
        {status === 'error' && <section className="account-card" role="alert"><div><h2>We couldn't load your library</h2><p>{error}</p><p>Open a recent secure access email to start a new session.</p></div></section>}
        {status === 'ready' && purchases.length === 0 && <section className="empty-library"><div className="empty-library-icon"><Library size={25}/></div><h2>Your library is empty.</h2><p>When a purchase is completed, its exact version will appear here.</p><Link className="button button-primary" to="/catalogue">Discover tutorials <ArrowRight size={16}/></Link></section>}
        {status === 'ready' && purchases.length > 0 && <div className="account-grid">{purchases.map(purchase => <article className="account-card" key={purchase.purchase_id}><div className="account-card-icon"><BookOpen size={23}/></div><div><h2>{purchase.product_title_snapshot}</h2><p>Purchased version: {purchase.version_label_snapshot || 'Version details unavailable'}</p><div className="account-meta"><span>Lifetime access to this version</span></div></div></article>)}</div>}
      </main>
    </div>
  );
}
