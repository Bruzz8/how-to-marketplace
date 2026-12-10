import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

function DocumentNode({ node }) {
  if (!node || typeof node !== 'object') return null;
  const children = Array.isArray(node.content) ? node.content.map((child, index) => <DocumentNode key={index} node={child} />) : null;
  if (node.type === 'text') return <>{node.text || ''}</>;
  if (node.type === 'heading') {
    const level = Math.min(3, Math.max(1, Number(node.attrs?.level) || 2));
    const Tag = `h${level}`;
    return <Tag>{children}</Tag>;
  }
  if (node.type === 'bulletList') return <ul>{children}</ul>;
  if (node.type === 'orderedList') return <ol>{children}</ol>;
  if (node.type === 'listItem') return <li>{children}</li>;
  if (node.type === 'blockquote') return <blockquote>{children}</blockquote>;
  if (node.type === 'horizontalRule') return <hr />;
  if (node.type === 'hardBreak') return <br />;
  if (node.type === 'image') return null;
  if (node.type === 'doc') return <>{children}</>;
  if (node.type === 'paragraph') return <p>{children}</p>;
  return <>{children}</>;
}

export default function BuyerAccessPage() {
  const [content, setContent] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [downloading, setDownloading] = useState('');
  const [previewing, setPreviewing] = useState('');
  const [preview, setPreview] = useState(null);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewMessage, setReviewMessage] = useState('');

  const token = window.sessionStorage?.getItem('hto_buyer_access') || '';

  useEffect(() => {
    let active = true;
    async function load() {
      if (!token) {
        setError('This browser session does not contain your purchase access link. Use your order reference and purchase email to recover access.');
        setBusy(false);
        return;
      }
      try {
        const response = await fetch(`${API_BASE_URL}/api/access/content`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || 'We could not open your purchase.');
        if (active) setContent(payload);
      } catch (err) {
        if (active) setError(err.message || 'Purchase content could not be loaded.');
      } finally {
        if (active) setBusy(false);
      }
    }
    load();
    return () => { active = false; };
  }, [token]);

  async function viewProduct(product) {
    setPreviewing(product.id);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/access/products/${product.id}/preview`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.message || 'This file cannot be previewed in the browser. You can still download it.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      setPreview(current => {
        if (current?.url) URL.revokeObjectURL(current.url);
        return { url, title: product.title, contentType: blob.type || product.contentType || '' };
      });
    } catch (err) {
      setError(err.message || 'Preview could not be opened. Please try downloading the file.');
    } finally {
      setPreviewing('');
    }
  }

  function closePreview() {
    setPreview(current => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return null;
    });
  }

  async function submitPurchaseReview(event) {
    event.preventDefault();
    if (!reviewRating || !reviewText.trim()) {
      setReviewMessage('Please select your star rating and write a short review.');
      return;
    }
    setReviewBusy(true);
    setReviewMessage('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/access/review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ rating: reviewRating, title: reviewTitle.trim(), reviewText: reviewText.trim() }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'Your review could not be submitted.');
      setContent(current => current ? { ...current, purchase: { ...current.purchase, review: payload.review } } : current);
      setReviewMessage(payload.message || 'Thank you for reviewing your purchase.');
      setReviewText('');
      setReviewTitle('');
    } catch (err) {
      setReviewMessage(err.message || 'Your review could not be submitted. Please try again.');
    } finally {
      setReviewBusy(false);
    }
  }

  async function downloadProduct(product) {
    setDownloading(product.id);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}${product.downloadEndpoint}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.message || 'The purchased product could not be downloaded.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = product.title || 'HOW-TO-product';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message || 'Download failed. Please try again.');
    } finally {
      setDownloading('');
    }
  }

  return (
    <main style={{ maxWidth: 920, margin: '5vh auto', padding: 24, color: '#10243e', fontFamily: 'inherit' }}>
      <Link to="/catalogue" style={{ color: '#2458ae', fontWeight: 700 }}>← Catalogue</Link>
      <header style={{ margin: '24px 0' }}>
        <div style={{ color: '#246bfd', fontSize: 12, fontWeight: 900, letterSpacing: 1.2 }}>HOW TO? · YOUR PURCHASE</div>
        <h1 style={{ marginBottom: 8 }}>Your learning library</h1>
        {content?.purchase && <p>{content.purchase.productTitle} · Version {content.purchase.versionLabel || 'purchased'}</p>}
        {content?.purchase?.productDescription && <section aria-labelledby="purchased-product-description-heading" style={{ marginTop: 16, padding: '18px 20px', border: '1px solid #dce6f2', borderRadius: 14, background: '#f8fbff' }}>
          <h2 id="purchased-product-description-heading" style={{ margin: '0 0 8px', color: '#10243e', fontSize: 20 }}>Product description</h2>
          <p style={{ margin: 0, color: '#52627a', lineHeight: 1.75, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{content.purchase.productDescription}</p>
        </section>}
        <p style={{ color: '#65748b', lineHeight: 1.6 }}>Your purchase gives you lifetime access to the exact product version you bought. Download your product to keep it for future use, or watch tutorial videos online.</p>
      </header>
      {busy && <p role="status">Opening your purchased content…</p>}
      {error && <div role="alert" style={{ padding: 14, border: '1px solid #e7b4b4', borderRadius: 10, color: '#8a2525' }}>{error}<p><Link to="/purchase-recovery">Recover access with your order reference</Link></p></div>}
      {preview && <div role="dialog" aria-modal="true" aria-label={`Preview: ${preview.title}`} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,18,34,.78)', display: 'flex', flexDirection: 'column', padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, color: '#fff', padding: '4px 0 12px' }}>
          <strong>{preview.title}</strong>
          <button type="button" onClick={closePreview} style={{ padding: '9px 14px', border: 0, borderRadius: 8, background: '#fff', color: '#10243e', fontWeight: 800 }}>Close preview ✕</button>
        </div>
        {preview.contentType.toLowerCase().includes('pdf') ? (
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'grid', placeItems: 'center', gap: 16, padding: 24, borderRadius: 10, background: '#fff', textAlign: 'center' }}>
            <div>
              <h2 style={{ color: '#10243e' }}>Your document is ready</h2>
              <p style={{ color: '#52627a', lineHeight: 1.6 }}>For reliable viewing on Android and other mobile browsers, open the PDF in the browser's document viewer.</p>
              <a href={preview.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', padding: '13px 20px', borderRadius: 9, background: '#246bfd', color: '#fff', fontWeight: 800, textDecoration: 'none' }}>Open document</a>
            </div>
          </div>
        ) : preview.contentType.toLowerCase().startsWith('image/') ? (
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'grid', placeItems: 'center', borderRadius: 10, background: '#fff' }}>
            <img src={preview.url} alt={preview.title} style={{ display: 'block', maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          </div>
        ) : (
          <iframe title={`Preview of ${preview.title}`} src={preview.url} style={{ width: '100%', flex: 1, minHeight: 0, border: 0, borderRadius: 10, background: '#fff' }} />
        )}
      </div>}
      {content && <>
        {content.products?.length > 0 && <section style={{ marginBottom: 28 }}>
          <h2>Your purchased product files</h2>
          {content.products.map(product => <article key={product.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, padding: 16, border: '1px solid #e6ebf2', borderRadius: 12, marginBottom: 10, flexWrap: 'wrap' }}>
            <div><strong>{product.title}</strong><p style={{ margin: '5px 0 0', color: '#65748b' }}>{product.kind === 'video' ? 'Tutorial video · Download or watch online below' : 'Included in your lifetime purchase'}</p></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {product.kind !== 'video' && <button type="button" disabled={Boolean(previewing)} onClick={() => viewProduct(product)} aria-label={`View ${product.title} online`} title="View online" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '11px 15px', border: '1px solid #cbd7e8', borderRadius: 8, background: '#fff', color: '#2458ae', fontWeight: 800 }}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
                {previewing === product.id ? 'Opening…' : 'View online'}
              </button>}
              <button type="button" disabled={Boolean(downloading)} onClick={() => downloadProduct(product)} style={{ padding: '11px 15px', border: 0, borderRadius: 8, background: '#246bfd', color: '#fff', fontWeight: 800 }}>{downloading === product.id ? 'Preparing download…' : 'Download Product'}</button>
            </div>
          </article>)}
        </section>}
        {content.purchase && <section aria-labelledby="purchase-review-heading" style={{ margin: '0 0 28px', padding: 'clamp(18px,4vw,28px)', border: '1px solid #dce6f2', borderRadius: 16, background: '#f8fbff' }}>
          <div style={{ color: '#246bfd', fontSize: 11, fontWeight: 900, letterSpacing: 1.1 }}>YOUR VERIFIED PURCHASE</div>
          <h2 id="purchase-review-heading" style={{ margin: '7px 0 5px', color: '#10243e' }}>How was your purchase?</h2>
          <p style={{ color: '#65748b', lineHeight: 1.6, marginTop: 0 }}>Share your experience with other customers. Your purchase details are already attached securely.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 10, margin: '14px 0 18px' }}>
            <label style={{ display: 'grid', gap: 5, color: '#65748b', fontSize: 12, fontWeight: 700 }}>Purchase email
              <input aria-label="Purchase email automatically attached" readOnly value={content.purchase.customerEmail || ''} style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', padding: 11, border: '1px solid #d8e1ed', borderRadius: 9, background: '#eef3f9', color: '#34445d' }}/>
            </label>
            <label style={{ display: 'grid', gap: 5, color: '#65748b', fontSize: 12, fontWeight: 700 }}>Order reference
              <input aria-label="Order reference automatically attached" readOnly value={content.purchase.orderReference || ''} style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', padding: 11, border: '1px solid #d8e1ed', borderRadius: 9, background: '#eef3f9', color: '#34445d' }}/>
            </label>
          </div>
          {content.purchase.review ? <div role="status" style={{ padding: 16, borderRadius: 12, background: '#eaf7ef', border: '1px solid #b8e2c7' }}>
            <strong style={{ color: '#17643b' }}>Thank you. Your review has been submitted.</strong>
            <div aria-label={`${content.purchase.review.rating} out of 5 stars`} style={{ color: '#ed8b16', fontSize: 24, letterSpacing: 2, margin: '6px 0' }}>{'★'.repeat(content.purchase.review.rating)}{'☆'.repeat(5-content.purchase.review.rating)}</div>
            {content.purchase.review.title && <strong>{content.purchase.review.title}</strong>}
            <p style={{ margin: '6px 0 0', color: '#34445d', lineHeight: 1.6 }}>{content.purchase.review.reviewText}</p>
          </div> : <form onSubmit={submitPurchaseReview} style={{ display: 'grid', gap: 13 }}>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ color: '#34445d', fontWeight: 800, fontSize: 13, marginBottom: 8 }}>Your rating</legend>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }} role="group" aria-label="Choose a rating from one to five stars">
                {[1,2,3,4,5].map(value => <button key={value} type="button" onClick={() => setReviewRating(value)} aria-label={`${value} out of 5 stars`} aria-pressed={reviewRating === value} style={{ border: 0, background: 'transparent', padding: '2px 3px', color: value <= reviewRating ? '#ed8b16' : '#cbd2dc', fontSize: 34, lineHeight: 1, cursor: 'pointer' }}>★</button>)}
              </div>
            </fieldset>
            <label style={{ display: 'grid', gap: 6, color: '#34445d', fontSize: 12, fontWeight: 750 }}>Review title (optional)
              <input maxLength={180} value={reviewTitle} onChange={event => setReviewTitle(event.target.value)} placeholder="Summarise your experience" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', padding: 11, border: '1px solid #d8e1ed', borderRadius: 9, font: 'inherit' }}/>
            </label>
            <label style={{ display: 'grid', gap: 6, color: '#34445d', fontSize: 12, fontWeight: 750 }}>Your review
              <textarea required rows={4} maxLength={3000} value={reviewText} onChange={event => setReviewText(event.target.value)} placeholder="Tell other customers what you thought about this product…" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', padding: 11, border: '1px solid #d8e1ed', borderRadius: 9, font: 'inherit', resize: 'vertical' }}/>
            </label>
            {reviewMessage && <p role="status" style={{ margin: 0, color: '#2458ae', fontSize: 13 }}>{reviewMessage}</p>}
            <button type="submit" disabled={reviewBusy || !reviewRating || !reviewText.trim()} style={{ minHeight: 46, padding: '0 18px', border: 0, borderRadius: 9, background: '#16834a', color: '#fff', fontWeight: 800, cursor: 'pointer', opacity: reviewBusy || !reviewRating || !reviewText.trim() ? .6 : 1 }}>{reviewBusy ? 'Submitting your review…' : 'Submit review'}</button>
            <small style={{ color: '#65748b' }}>One verified review is allowed per purchase. Your order details are verified automatically and are not editable here.</small>
          </form>}
        </section>}
        {content.videos?.length > 0 && <section style={{ marginBottom: 28 }}>
          <h2>Watch tutorials online</h2>
          {content.videos.map(video => <article key={video.id} style={{ padding: 16, border: '1px solid #e6ebf2', borderRadius: 12, marginBottom: 12 }}>
            <h3>{video.title}</h3>
            <video controls playsInline preload="metadata" src={video.playbackUrl} style={{ width: '100%', maxHeight: 520, background: '#101827', borderRadius: 8 }} />
            <p style={{ color: '#65748b', fontSize: 13 }}>Online playback is available alongside your download. Reload this page to refresh its secure playback link.</p>
          </article>)}
        </section>}
        {content.lessons?.length > 0 && <section>
          <h2>Lessons</h2>
          {content.lessons.map(lesson => <article key={lesson.id} style={{ padding: 18, border: '1px solid #e6ebf2', borderRadius: 12, marginBottom: 12 }}>
            <h3>{lesson.title}</h3>
            {lesson.introduction && <p>{lesson.introduction}</p>}
            {lesson.content_document && <DocumentNode node={lesson.content_document} />}
          </article>)}
        </section>}
        {!content.products?.length && !content.videos?.length && !content.lessons?.length && <p>This purchased version does not contain published product content yet. Please contact support.</p>}
      </>}
    </main>
  );
}
