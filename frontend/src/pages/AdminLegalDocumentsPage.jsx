import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const TYPES = [
  ['terms_of_service', 'legalAdmin.typeTerms'],
  ['privacy_policy', 'legalAdmin.typePrivacy'],
  ['creator_agreement', 'legalAdmin.typeCreatorAgreement'],
  ['content_policy', 'legalAdmin.typeContentPolicy'],
  ['cookie_policy', 'legalAdmin.typeCookiePolicy'],
  ['refund_policy', 'legalAdmin.typeNoRefund'],
];

export default function AdminLegalDocumentsPage() {
  const { t } = useLanguage();
  const [documents, setDocuments] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [documentStatus, setDocumentStatus] = useState('');
  const [form, setForm] = useState({ documentType: 'terms_of_service', version: '1.0', languageCode: 'en', title: '', content: '' });
  const [status, setStatus] = useState('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    try {
      const result = await apiRequest('/api/legal/admin/documents');
      setDocuments(result.documents || []);
      setStatus('ready');
    } catch (err) {
      setError(err.message || t('legalAdmin.loadError'));
      setStatus('error');
    }
  }

  useEffect(() => { load(); }, []);

  function startNew() {
    setSelectedId('');
    setDocumentStatus('');
    setForm({ documentType: 'terms_of_service', version: '1.0', languageCode: 'en', title: '', content: '' });
    setError('');
    setNotice('');
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const result = selectedId
        ? await apiRequest('/api/legal/admin/documents/' + selectedId, { method: 'PATCH', body: JSON.stringify({ title: form.title, content: form.content }) })
        : await apiRequest('/api/legal/admin/documents', { method: 'POST', body: JSON.stringify(form) });
      setSelectedId(result.document.id);
      setDocumentStatus(result.document.status);
      setNotice(t('legalAdmin.draftSaved'));
      await load();
    } catch (err) { setError(err.message || t('legalAdmin.saveError')); }
    finally { setBusy(false); }
  }

  async function publish() {
    if (!selectedId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/legal/admin/documents/' + selectedId + '/publish', { method: 'POST' });
      setDocumentStatus(result.document.status);
      setNotice(t('legalAdmin.publishedNotice'));
      await load();
    } catch (err) { setError(err.message || t('legalAdmin.publishError')); }
    finally { setBusy(false); }
  }

  async function edit(documentId) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/legal/admin/documents/' + documentId);
      const item = result.document;
      setSelectedId(item.id);
      setDocumentStatus(item.status);
      setForm({ documentType: item.document_type, version: item.version, languageCode: item.language_code, title: item.title, content: item.content });
    } catch (err) {
      setError(err.message || t('legalAdmin.editError'));
    } finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1120, margin: '0 auto', padding: '36px 22px 80px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}><Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>{t('legalAdmin.adminOverview')}</Link><LanguageSwitcher /></div>
    <h1 style={{ color: '#10243e' }}>{t('legalAdmin.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>{t('legalAdmin.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))', gap: 20 }}>
      <section aria-labelledby="legal-drafts-heading" style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}><h2 id="legal-drafts-heading" style={{ color: '#10243e', marginTop: 0 }}>{t('legalAdmin.drafts')}</h2><button type="button" onClick={startNew}>{t('legalAdmin.newDraft')}</button></div>
        {status === 'loading' && <p role="status">{t('legalAdmin.loading')}</p>}
        {documents.length ? documents.map(document => <article key={document.id} style={{ borderTop: '1px solid #e6ebf2', padding: '12px 0' }}>
          <strong>{document.title}</strong><p style={{ margin: '4px 0', color: '#65748b' }}>{document.document_type} · {document.version} · {document.language_code} · {document.status}</p>
          {document.status === 'draft' && <button type="button" onClick={() => edit(document.id)} disabled={busy}>{t('legalAdmin.selectDraft')}</button>}
        </article>) : status === 'ready' ? <p>{t('legalAdmin.noDrafts')}</p> : null}
      </section>
      <form aria-labelledby="legal-editor-heading" onSubmit={save} style={{ display: 'grid', gap: 10, border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <h2 id="legal-editor-heading" style={{ color: '#10243e', marginTop: 0 }}>{selectedId ? t('legalAdmin.editDraft') : t('legalAdmin.createVersion')}</h2>
        <label>{t('legalAdmin.documentType')}<select value={form.documentType} onChange={e => setForm(current => ({ ...current, documentType: e.target.value }))} disabled={Boolean(selectedId)}>{TYPES.map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}</select></label>
        <label>{t('legalAdmin.version')}<input value={form.version} onChange={e => setForm(current => ({ ...current, version: e.target.value }))} maxLength={40} required disabled={Boolean(selectedId)}/></label>
        <label>{t('legalAdmin.languageCode')}<input value={form.languageCode} onChange={e => setForm(current => ({ ...current, languageCode: e.target.value }))} maxLength={12} required disabled={Boolean(selectedId)}/></label>
        <label>{t('legalAdmin.publicTitle')}<input value={form.title} onChange={e => setForm(current => ({ ...current, title: e.target.value }))} maxLength={220} required/></label>
        <label>{t('legalAdmin.approvedText')}<textarea value={form.content} onChange={e => setForm(current => ({ ...current, content: e.target.value }))} rows={14} minLength={50} maxLength={100000} required/></label>
        <button type="submit" disabled={busy || form.content.trim().length < 50}>{busy ? t('legalAdmin.saving') : selectedId ? t('legalAdmin.saveDraft') : t('legalAdmin.createDraft')}</button>
        {selectedId && documentStatus === 'draft' && <button type="button" disabled={busy || form.content.trim().length < 50} onClick={publish}>{t('legalAdmin.publishVersion')}</button>}
        <small>{t('legalAdmin.publishNote')}</small>
      </form>
    </div>
  </main>;
}
