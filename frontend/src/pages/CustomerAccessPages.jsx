import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Library, LockKeyhole, LogOut } from 'lucide-react';
import { useLanguage, LanguageSwitcher } from '../lib/LanguageContext';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

const configuredSupportEmail = String(import.meta.env.VITE_SUPPORT_EMAIL || '').trim();
const SUPPORT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuredSupportEmail) ? configuredSupportEmail : '';

function formatPurchaseAmount(purchase, locale = 'en', unavailable = 'Amount unavailable') {
  const currency = String(purchase.currency_code || '').toUpperCase();
  const minor = Number(purchase.line_total_minor);
  if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(minor)) return unavailable;
  try {
    const digits = new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(minor / (10 ** digits));
  } catch {
    return 'Amount unavailable';
  }
}

function formatPurchaseDate(value, locale = 'en', timezone = 'UTC', unavailable = 'Date unavailable') {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? unavailable : date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: timezone });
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
      setError(t('access.missingToken'));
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
    <AccessShell eyebrow={t("access.secureEyebrow")} title={status === 'verifying' ? t('access.verify') : t('access.linkFailed')}>
      {status === 'verifying' ? <p role="status">{t('access.checking')}</p> : <>
        <p role="alert">{error}</p>
        <p>{t('access.oneTime')}</p>
        <p><Link to="/access/recover">{t('access.freshLink')}</Link></p>
        <Link className="button button-primary" to="/catalogue">{t('access.explore')} <ArrowRight size={16}/></Link>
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
    <AccessShell eyebrow={t('access.recoveryEyebrow')} title={t('access.recoveryTitle')}>
      <p className="account-lead">{t('access.recoveryDesc')}</p>
      <form className="auth-form" onSubmit={handleSubmit}>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <label htmlFor="recovery-email">{t('access.purchaseEmail')}</label>
        <input id="recovery-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} placeholder="you@example.com" required />
        <label htmlFor="recovery-order">{t('access.orderReference')}</label>
        <input id="recovery-order" type="text" autoComplete="off" value={orderReference} onChange={event => setOrderReference(event.target.value.toUpperCase())} maxLength={68} placeholder="HTO-…" required />
        <button className="button button-primary button-full" type="submit" disabled={busy}>{busy ? t('access.checkingSecurely') : t('access.sendFreshLink')} <ArrowRight size={16}/></button>
      </form>
      <p><Link to="/catalogue">{t('access.returnCatalogue')}</Link></p>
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

  if (status === 'loading') return <p role="status">{t('review.checking')}</p>;
  if (status === 'error') return <p role="alert">{error}</p>;
  if (review) return <div className="account-meta"><span>{t('review.submitted')} · {review.rating}/5</span>{review.title && <strong>{review.title}</strong>}</div>;

  return <form onSubmit={submit} style={{ display: 'grid', gap: 9, marginTop: 16, paddingTop: 14, borderTop: '1px solid #e6ebf2' }}>
    <h3 style={{ margin: 0, color: '#10243e', fontSize: 16 }}>{t('review.rate')}</h3>
    <label htmlFor={'review-rating-' + purchase.purchase_id}>{t('review.rating')}</label>
    <select id={'review-rating-' + purchase.purchase_id} value={rating} onChange={event => setRating(event.target.value)} required>
      <option value="5">5 · {t('review.excellent')}</option><option value="4">4 · {t('review.veryGood')}</option><option value="3">3 · {t('review.good')}</option><option value="2">2 · {t('review.fair')}</option><option value="1">1 · {t('review.poor')}</option>
    </select>
    <label htmlFor={'review-title-' + purchase.purchase_id}>{t('review.title')}</label>
    <input id={'review-title-' + purchase.purchase_id} value={title} onChange={event => setTitle(event.target.value)} maxLength={180} />
    <label htmlFor={'review-text-' + purchase.purchase_id}>{t('review.experience')}</label>
    <textarea id={'review-text-' + purchase.purchase_id} value={reviewText} onChange={event => setReviewText(event.target.value)} maxLength={5000} rows={3} placeholder={t('review.placeholder')} />
    {error && <p role="alert">{error}</p>}
    <button className="button button-secondary" type="submit" disabled={busy || (!title.trim() && !reviewText.trim())}>{busy ? t('review.submitting') : t('review.submit')}</button>
    <small>{t('review.onePerPurchase')}</small>
  </form>;
}

export function CustomerLibraryPage() {
  const { t, locale, timezone } = useLanguage();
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
        <LanguageSwitcher/><button className="button button-secondary signout-button" type="button" onClick={signOut}><LogOut size={16}/> {t('library.signOut')}</button>
      </header>
      <main id="main-content" tabIndex="-1" className="account-content">
        <div className="eyebrow">{t('library.eyebrow')}</div>
        <h1>{t('library.title')}</h1>
        <p className="account-lead">{t('library.subtitle')}</p>
        {status === 'loading' && <p role="status">{t('library.loading')}</p>}
        {status === 'error' && <section className="account-card" role="alert"><div><h2>{t('library.loadError')}</h2><p>{error}</p><p>{t('library.openEmail')}</p><Link to="/access/recover">{t('library.recover')}</Link></div></section>}
        {status === 'ready' && purchases.length === 0 && <section className="empty-library"><div className="empty-library-icon"><Library size={25}/></div><h2>{t('library.emptyTitle')}</h2><p>{t('library.emptyDesc')}</p><Link className="button button-primary" to="/catalogue">{t('library.discover')} <ArrowRight size={16}/></Link></section>}
        {status === 'ready' && purchases.length > 0 && <div className="account-grid">{purchases.map(purchase => {
          const canAccess = purchase.entitlement_status === 'active';
          const supportHref = accessSupportHref(purchase);
          return <article className="account-card" key={purchase.purchase_id}>
            <div className="account-card-icon"><BookOpen size={23}/></div>
            <div>
              <h2>{purchase.product_title_snapshot}</h2>
              <p>{t('library.purchasedVersion')} {purchase.version_label_snapshot || t('library.versionUnavailable')}</p>
              <div className="account-meta"><span>{canAccess ? t('library.lifetime') : t('library.unavailable')}</span></div>
              <p>{t('access.orderReference')}: <strong>{purchase.order_reference || 'Unavailable'}</strong></p>
              <p>{t('library.purchased')} {formatPurchaseDate(purchase.purchased_at, locale, timezone, t('library.dateUnavailable'))} · {formatPurchaseAmount(purchase, locale, t('library.amountUnavailable'))}</p>
              {canAccess
                ? <Link className="button button-primary" to={`/library/${purchase.purchase_id}`}>{t('library.openTutorial')} <ArrowRight size={16}/></Link>
                : <p role="status">{t('library.inactive')}</p>}
              {canAccess && <PurchaseReviewForm purchase={purchase} />}
              {supportHref && <p><a href={supportHref}>{t('library.contactSupport')}</a></p>}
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
        <LanguageSwitcher/><Link className="button button-secondary" to="/library"><Library size={16}/> {t('library.myLibrary')}</Link>
      </header>
      <main id="main-content" tabIndex="-1" className="account-content">
        <div className="eyebrow">{t('library.readerEyebrow')}</div>
        {status === 'loading' && <p role="status">{t('library.loadingTutorial')}</p>}
        {status === 'error' && <section className="account-card" role="alert"><div><h1>{t('library.openError')}</h1><p>{error}</p><Link to="/library">{t('library.return')}</Link></div></section>}
        {status === 'ready' && <>
          <h1>{product?.title || t('library.yourTutorial')}</h1>
          <p className="account-lead">{t('library.purchasedVersion')} {product?.version || t('library.versionUnavailable')}. {t('library.exactVersion')}</p>
          <p className="account-meta" role="note">{t('library.onPlatform')}</p>
          {lessons.length === 0 ? <section className="empty-library"><div className="empty-library-icon"><BookOpen size={25}/></div><h2>{t('library.lessonsPreparing')}</h2><p>{t('library.noLessons')}</p></section> : <div className="account-grid">
            {lessons.map((lesson, index) => <article className="account-card" key={lesson.id}>
              <div className="account-card-icon"><BookOpen size={22}/></div>
              <div>
                <div className="eyebrow">LESSON {lesson.display_order || index + 1}</div>
                <h2>{lesson.title}</h2>
                {lesson.estimated_minutes > 0 && <p>{lesson.estimated_minutes} {t('library.minRead')}</p>}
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
