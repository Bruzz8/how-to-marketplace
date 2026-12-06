import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

const TYPES = [
  ['terms_of_service', 'Terms and conditions'],
  ['privacy_policy', 'Privacy policy'],
  ['creator_agreement', 'Creator agreement'],
  ['content_policy', 'Content policy'],
  ['cookie_policy', 'Cookie policy'],
  ['refund_policy', 'No-refund policy'],
];

export default function AdminLegalDocumentsPage() {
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
      setError(err.message || 'Legal documents could not be loaded.');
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
      setNotice('Draft saved. It is not public until an authorized administrator publishes it.');
      await load();
    } catch (err) { setError(err.message || 'The legal document draft could not be saved.'); }
    finally { setBusy(false); }
  }

  async function publish() {
    if (!selectedId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/legal/admin/documents/' + selectedId + '/publish', { method: 'POST' });
      setDocumentStatus(result.document.status);
      setNotice('Legal document published. The previous published version for this language is now superseded.');
      await load();
    } catch (err) { setError(err.message || 'The legal document could not be published.'); }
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
      setError(err.message || 'The legal document draft could not be loaded.');
    } finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1120, margin: '0 auto', padding: '36px 22px 80px' }}>
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <h1 style={{ color: '#10243e' }}>Legal documents</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>Create versioned drafts and publish approved legal text. Never publish placeholder wording or text that has not received the required owner/legal review.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))', gap: 20 }}>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}><h2 style={{ color: '#10243e', marginTop: 0 }}>Document drafts</h2><button type="button" onClick={startNew}>New draft</button></div>
        {status === 'loading' && <p role="status">Loading…</p>}
        {documents.length ? documents.map(document => <article key={document.id} style={{ borderTop: '1px solid #e6ebf2', padding: '12px 0' }}>
          <strong>{document.title}</strong><p style={{ margin: '4px 0', color: '#65748b' }}>{document.document_type} · {document.version} · {document.language_code} · {document.status}</p>
          {document.status === 'draft' && <button type="button" onClick={() => edit(document.id)} disabled={busy}>Select draft</button>}
        </article>) : status === 'ready' ? <p>No legal documents have been drafted yet.</p> : null}
      </section>
      <form onSubmit={save} style={{ display: 'grid', gap: 10, border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>{selectedId ? 'Edit draft' : 'Create a new version'}</h2>
        <label>Document type<select value={form.documentType} onChange={e => setForm(current => ({ ...current, documentType: e.target.value }))} disabled={Boolean(selectedId)}>{TYPES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        <label>Version<input value={form.version} onChange={e => setForm(current => ({ ...current, version: e.target.value }))} maxLength={40} required disabled={Boolean(selectedId)}/></label>
        <label>Language code<input value={form.languageCode} onChange={e => setForm(current => ({ ...current, languageCode: e.target.value }))} maxLength={12} required disabled={Boolean(selectedId)}/></label>
        <label>Public title<input value={form.title} onChange={e => setForm(current => ({ ...current, title: e.target.value }))} maxLength={220} required/></label>
        <label>Complete approved document text<textarea value={form.content} onChange={e => setForm(current => ({ ...current, content: e.target.value }))} rows={14} minLength={50} maxLength={100000} required/></label>
        <button type="submit" disabled={busy || form.content.trim().length < 50}>{busy ? 'Saving…' : selectedId ? 'Save draft' : 'Create draft'}</button>
        {selectedId && documentStatus === 'draft' && <button type="button" disabled={busy || form.content.trim().length < 50} onClick={publish}>Publish approved version</button>}
        <small>Publishing supersedes the previous published version in the same language. Published text is immutable; create a new version for changes.</small>
      </form>
    </div>
  </main>;
}
