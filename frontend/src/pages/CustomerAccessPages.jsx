import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Library, LockKeyhole, LogOut } from 'lucide-react';
import { useLanguage, LanguageSwitcher } from '../lib/LanguageContext';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

const configuredSupportEmail = String(import.meta.env.VITE_SUPPORT_EMAIL || '').trim();
const SUPPORT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuredSupportEmail) ? configuredSupportEmail : '';

function formatPurchaseAmount(purchase, locale = 'en') {
  const currency = String(purchase.currency_code || '').toUpperCase();
  const minor = Number(purchase.line_total_minor);
  if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(minor)) return 'Amount unavailable';
  try {
    const digits = new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / (10 ** digits));
  } catch {
    return 'Amount unavailable';
  }
}

function formatPurchaseDate(value, locale = 'en') {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

function accessSupportHref(purchase) {
  if (!SUPPORT_EMAIL) return '';
  const subject = `Help with HOW TO? purchase ${purchase.order_reference || ''}`;
  const body = `I need help with access to a purchase.\nOrder reference: ${purchase.order_reference || 'Unavailable'}\nProduct: ${purchase.product_title_snapshot || 'Unavailable'}\nPurchased version: ${purchase.version_label_snapshot || 'Unavailable'}`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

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
      <header className="account-header"><Link className="brand" to="/" aria-label="HOW TO? home"><span className="brand-mark">H</span><span className="brand-word">HOW TO<span>?</span></span></Link><LanguageSwitcher/></header>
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
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [status, setStatus] = useState('verifying');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token') || '';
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
  }, [navigate]);

  return (
    <AccessShell eyebrow="SECURE PURCHASE ACCESS" title={status === 'verifying' ? 'Verifying your access…' : 'We could not open this link.'}>
      {status === 'verifying' ? <p role="status">Checking your one-time purchase link securely. This should only take a moment.</p> : <>
        <p role="alert">{error}</p>
        <p>For your security, purchase links can only be used once and expire after 30 minutes. Open the newest access email for this purchase.</p>
        <p><Link to="/access/recover">Request a fresh secure access link</Link></p>
        <Link className="button button-primary" to="/catalogue">Explore the catalogue <ArrowRight size={16}/></Link>
      </>}
    </AccessShell>
  );
}


export function CustomerAccessRecoveryPage() {
  const { t } = useLanguage();
  const [email, setEmail] = useState('');
  const [orderReference, setOrderReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await customerAccessRequest('/recover', {
        method: 'POST',
        body: JSON.stringify({ email, orderReference }),
      });
      setMessage(result.message || "If those details match an active purchase, we'll email a fresh secure access link shortly.");
    } catch (requestError) {
      setError(requestError.message || 'Access recovery is temporarily unavailable. Please try again later.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessShell eyebrow="PURCHASE ACCESS RECOVERY" title="Let's get you back to learning.">
      <p className="account-lead">Enter the email address and order reference from your purchase receipt. For privacy, we'll show the same confirmation whether or not the details match an active purchase.</p>
      <form className="auth-form" onSubmit={handleSubmit}>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <label htmlFor="recovery-email">Purchase email address</label>
        <input id="recovery-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} placeholder="you@example.com" required />
        <label htmlFor="recovery-order">Order reference</label>
        <input id="recovery-order" type="text" autoComplete="off" value={orderReference} onChange={event => setOrderReference(event.target.value.toUpperCase())} maxLength={68} placeholder="HTO-…" required />
        <button className="button button-primary button-full" type="submit" disabled={busy}>{busy ? 'Checking securely…' : 'Send a fresh access link'} <ArrowRight size={16}/></button>
      </form>
      <p><Link to="/catalogue">Return to the catalogue</Link></p>
    </AccessShell>
  );
}

function PurchaseReviewForm({ purchase }) {
  const { t } = useLanguage();
  const [rating, setRating] = useState('5');
  const [title, setTitle] = useState('');
  const [reviewText, setReviewText] = useState('');
  const [review, setReview] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    customerAccessRequest('/reviews/purchases/' + encodeURIComponent(purchase.purchase_id))
      .then(result => { if (active) { setReview(result.review || null); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message); setStatus('error'); } });
    return () => { active = false; };
  }, [purchase.purchase_id]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await customerAccessRequest('/reviews/purchases/' + encodeURIComponent(purchase.purchase_id), {
        method: 'POST',
        body: JSON.stringify({ rating: Number(rating), title, reviewText }),
      });
      setReview(result.review);
    } catch (err) {
      setError(err.message || 'Your review could not be submitted.');
    } finally { setBusy(false); }
  }

  if (status === 'loading') return <p role="status">Checking review status…</p>;
  if (status === 'error') return <p role="alert">{error}</p>;
  if (review) return <div className="account-meta"><span>Review submitted · {review.rating}/5</span>{review.title && <strong>{review.title}</strong>}</div>;

  return <form onSubmit={submit} style={{ display: 'grid', gap: 9, marginTop: 16, paddingTop: 14, borderTop: '1px solid #e6ebf2' }}>
    <h3 style={{ margin: 0, color: '#10243e', fontSize: 16 }}>Rate this purchase</h3>
    <label htmlFor={'review-rating-' + purchase.purchase_id}>Your rating</label>
    <select id={'review-rating-' + purchase.purchase_id} value={rating} onChange={event => setRating(event.target.value)} required>
      <option value="5">5 · Excellent</option><option value="4">4 · Very good</option><option value="3">3 · Good</option><option value="2">2 · Fair</option><option value="1">1 · Poor</option>
    </select>
    <label htmlFor={'review-title-' + purchase.purchase_id}>Review title (optional)</label>
    <input id={'review-title-' + purchase.purchase_id} value={title} onChange={event => setTitle(event.target.value)} maxLength={180} />
    <label htmlFor={'review-text-' + purchase.purchase_id}>Your experience</label>
    <textarea id={'review-text-' + purchase.purchase_id} value={reviewText} onChange={event => setReviewText(event.target.value)} maxLength={5000} rows={3} placeholder="What did you find useful?" />
    {error && <p role="alert">{error}</p>}
    <button className="button button-secondary" type="submit" disabled={busy || (!title.trim() && !reviewText.trim())}>{busy ? 'Submitting…' : 'Submit verified-purchase review'}</button>
    <small>One review is allowed per purchase. Reviews are linked to the exact version you bought.</small>
  </form>;
}

export function CustomerLibraryPage() {
  const { t, locale } = useLanguage();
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
        {status === 'error' && <section className="account-card" role="alert"><div><h2>We couldn't load your library</h2><p>{error}</p><p>Open a recent secure access email or request a fresh link.</p><Link to="/access/recover">Recover purchase access</Link></div></section>}
        {status === 'ready' && purchases.length === 0 && <section className="empty-library"><div className="empty-library-icon"><Library size={25}/></div><h2>Your library is empty.</h2><p>When a purchase is completed, its exact version will appear here.</p><Link className="button button-primary" to="/catalogue">Discover tutorials <ArrowRight size={16}/></Link></section>}
        {status === 'ready' && purchases.length > 0 && <div className="account-grid">{purchases.map(purchase => {
          const canAccess = purchase.entitlement_status === 'active';
          const supportHref = accessSupportHref(purchase);
          return <article className="account-card" key={purchase.purchase_id}>
            <div className="account-card-icon"><BookOpen size={23}/></div>
            <div>
              <h2>{purchase.product_title_snapshot}</h2>
              <p>Purchased version: {purchase.version_label_snapshot || 'Version details unavailable'}</p>
              <div className="account-meta"><span>{canAccess ? 'Lifetime access to this exact version' : 'Access currently unavailable'}</span></div>
              <p>Order reference: <strong>{purchase.order_reference || 'Unavailable'}</strong></p>
              <p>Purchased: {formatPurchaseDate(purchase.purchased_at)} · {formatPurchaseAmount(purchase)}</p>
              {canAccess
                ? <Link className="button button-primary" to={`/library/${purchase.purchase_id}`}>Open tutorial <ArrowRight size={16}/></Link>
                : <p role="status">Your purchase is recorded, but this entitlement is not currently active.</p>}
              {canAccess && <PurchaseReviewForm purchase={purchase} />}
              {supportHref && <p><a href={supportHref}>Contact access support</a></p>}
            </div>
          </article>;
        })}</div>}
      </main>
    </div>
  );
}


export function CustomerReaderPage() {
  const { t } = useLanguage();
  const { purchaseId } = useParams();
  const [product, setProduct] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    customerAccessRequest(`/library/${encodeURIComponent(purchaseId || '')}/lessons`)
      .then(result => {
        if (!active) return;
        setProduct(result.product || null);
        setLessons(Array.isArray(result.lessons) ? result.lessons : []);
        setStatus('ready');
      })
      .catch(err => {
        if (!active) return;
        setError(err.message || 'We could not open this tutorial.');
        setStatus('error');
      });
    return () => { active = false; };
  }, [purchaseId]);

  return (
    <div className="account-page">
      <header className="account-header">
        <Link className="brand" to="/library" aria-label="Return to learning library"><span className="brand-mark">H</span><span className="brand-word">HOW TO<span>?</span></span></Link>
        <Link className="button button-secondary" to="/library"><Library size={16}/> My library</Link>
      </header>
      <main id="main-content" tabIndex="-1" className="account-content">
        <div className="eyebrow">YOUR PURCHASED TUTORIAL</div>
        {status === 'loading' && <p role="status">Loading your tutorial…</p>}
        {status === 'error' && <section className="account-card" role="alert"><div><h1>We couldn't open this tutorial</h1><p>{error}</p><Link to="/library">Return to your library</Link></div></section>}
        {status === 'ready' && <>
          <h1>{product?.title || 'Your tutorial'}</h1>
          <p className="account-lead">Purchased version: {product?.version || 'Version details unavailable'}. Your access is limited to this exact version.</p>
          <p className="account-meta" role="note">Learning materials are provided for on-platform viewing. Browser and device features such as screenshots or screen recording cannot be completely prevented.</p>
          {lessons.length === 0 ? <section className="empty-library"><div className="empty-library-icon"><BookOpen size={25}/></div><h2>Lessons are being prepared.</h2><p>This purchased version does not have published lessons available yet.</p></section> : <div className="account-grid">
            {lessons.map((lesson, index) => <article className="account-card" key={lesson.id}>
              <div className="account-card-icon"><BookOpen size={22}/></div>
              <div>
                <div className="eyebrow">LESSON {lesson.display_order || index + 1}</div>
                <h2>{lesson.title}</h2>
                {lesson.estimated_minutes > 0 && <p>{lesson.estimated_minutes} min read</p>}
                {lesson.introduction && <p>{lesson.introduction}</p>}
                {lesson.content && <div className="reader-content" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.75 }}>{lesson.content}</div>}
                {Array.isArray(lesson.media) && lesson.media.length > 0 && <div className="lesson-media-list">
                  {lesson.media.map(media => {
                    const mediaUrl = `${API_BASE_URL}/api/customer-access/library/${encodeURIComponent(purchaseId)}/media/${encodeURIComponent(media.id)}`;
                    if (media.type === 'image') return <figure key={media.id}><img src={mediaUrl} crossOrigin="use-credentials" loading="lazy" alt={media.caption || media.filename || 'Lesson illustration'} style={{ display: 'block', maxWidth: '100%', height: 'auto', borderRadius: 12 }} />{media.caption && <figcaption>{media.caption}</figcaption>}</figure>;
                    if (media.type === 'video') return <figure key={media.id}><video src={mediaUrl} crossOrigin="use-credentials" controls preload="metadata" playsInline style={{ width: '100%', borderRadius: 12 }} aria-label={media.caption || media.filename || 'Lesson video'} />{media.caption && <figcaption>{media.caption}</figcaption>}</figure>;
                    return <p key={media.id}><a href={mediaUrl} target="_blank" rel="noopener noreferrer">{media.caption || media.filename || 'Open learning document'} (opens securely)</a></p>;
                  })}
                </div>}
              </div>
            </article>)}
          </div>}
        </>}
      </main>
    </div>
  );
}
