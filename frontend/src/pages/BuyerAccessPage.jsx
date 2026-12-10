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
