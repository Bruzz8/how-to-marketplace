import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const LABELS = {
  terms_of_service: 'legalPage.terms',
  privacy_policy: 'legalPage.privacy',
  creator_agreement: 'legalPage.creatorAgreement',
  content_policy: 'legalPage.contentPolicy',
  cookie_policy: 'legalPage.cookiePolicy',
  refund_policy: 'legalPage.noRefund',
};

export default function LegalDocumentPage() {
  const { t, locale } = useLanguage();
  const { documentType } = useParams();
  const [searchParams] = useSearchParams();
  const [document, setDocument] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const language = searchParams.get('language') || locale;

  useEffect(() => {
    let active = true;
    setStatus('loading');
    fetch(`${API_BASE_URL}/api/legal/${encodeURIComponent(documentType)}?language=${encodeURIComponent(language)}`)
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || t('legalPage.unavailable'));
        return payload;
      })
      .then(result => { if (active) { setDocument(result.document); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message); setStatus('error'); } });
    return () => { active = false; };
  }, [documentType, language]);

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 900, margin: '0 auto', padding: '40px 22px 80px' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><Link to="/" style={{ color: '#2458ae', fontWeight: 700 }}>{t('legalPage.home')}</Link><LanguageSwitcher /></div>
    {status === 'loading' && <p role="status">{t('legalPage.loading')}</p>}
    {status === 'error' && <section style={{ marginTop: 24, padding: 24, border: '1px solid #e6ebf2', borderRadius: 16 }}>
      <h1>{t(LABELS[documentType] || 'legalPage.document')}</h1>
      <p role="status">{error}</p>
      <p>{t('legalPage.notPublished')}</p>
    </section>}
    {status === 'ready' && document && <article aria-labelledby="published-legal-document-title" style={{ marginTop: 24, padding: 'clamp(20px,4vw,42px)', border: '1px solid #e6ebf2', borderRadius: 18, background: '#fff' }}>
      <span style={{ color: '#246bfd', fontSize: 12, fontWeight: 800, letterSpacing: 1 }}>YB TECH COMPANY · HOW TO?</span>
      <h1 id="published-legal-document-title" style={{ color: '#10243e', fontSize: 'clamp(28px,4vw,40px)' }}>{document.title}</h1>
      <p style={{ color: '#65748b', fontSize: 13 }}>{t('legalPage.version')} {document.version} · {document.language_code.toUpperCase()} · {t('legalPage.published')} {new Date(document.published_at).toLocaleDateString(locale)}</p>
      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#344054', lineHeight: 1.8 }}>{document.content}</div>
    </article>}
  </main>;
}
