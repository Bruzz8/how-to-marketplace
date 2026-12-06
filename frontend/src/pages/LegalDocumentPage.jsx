import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const LABELS = {
  terms_of_service: 'Terms and conditions',
  privacy_policy: 'Privacy policy',
  creator_agreement: 'Creator agreement',
  content_policy: 'Content policy',
  cookie_policy: 'Cookie policy',
  refund_policy: 'No-refund policy',
};

export default function LegalDocumentPage() {
  const { documentType } = useParams();
  const [searchParams] = useSearchParams();
  const [document, setDocument] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const language = searchParams.get('language') || navigator.language || 'en';

  useEffect(() => {
    let active = true;
    setStatus('loading');
    fetch(`${API_BASE_URL}/api/legal/${encodeURIComponent(documentType)}?language=${encodeURIComponent(language)}`)
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || 'This legal document is unavailable.');
        return payload;
      })
      .then(result => { if (active) { setDocument(result.document); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message); setStatus('error'); } });
    return () => { active = false; };
  }, [documentType, language]);

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 900, margin: '0 auto', padding: '40px 22px 80px' }}>
    <Link to="/" style={{ color: '#2458ae', fontWeight: 700 }}>← HOW TO? home</Link>
    {status === 'loading' && <p role="status">Loading legal document…</p>}
    {status === 'error' && <section style={{ marginTop: 24, padding: 24, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h1>{LABELS[documentType] || 'Legal document'}</h1>
      <p role="status">{error}</p>
      <p>This document is not yet published. Please check again later or contact platform support.</p>
    </section>}
    {status === 'ready' && document && <article style={{ marginTop: 24, padding: 'clamp(20px,4vw,42px)', border: '1px solid #e6ebf2', borderRadius: 18, background: '#fff' }}>
      <span style={{ color: '#246bfd', fontSize: 12, fontWeight: 800, letterSpacing: 1 }}>YB TECH COMPANY · HOW TO?</span>
      <h1 style={{ color: '#10243e', fontSize: 'clamp(28px,4vw,40px)' }}>{document.title}</h1>
      <p style={{ color: '#65748b', fontSize: 13 }}>Version {document.version} · {document.language_code.toUpperCase()} · Published {new Date(document.published_at).toLocaleDateString()}</p>
      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#344054', lineHeight: 1.8 }}>{document.content}</div>
    </article>}
  </main>;
}
