import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const STATUSES = ['submitted', 'under_review', 'planned', 'in_progress', 'available', 'declined', 'archived'];
const PRIORITIES = ['low', 'normal', 'high'];
const STATUS_KEYS = { submitted: 'productModeration.submitted', under_review: 'productModeration.underReview', planned: 'productModeration.planned', in_progress: 'productModeration.inProgress', available: 'productModeration.available', declined: 'productModeration.declined', archived: 'productModeration.archived' };
const PRIORITY_KEYS = { low: 'productModeration.low', normal: 'productModeration.normal', high: 'productModeration.high' };

export default function AdminProductRequestsPage() {
  const { t } = useLanguage();
  const [requests, setRequests] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({ status: 'under_review', priority: 'normal', isPublic: false, linkedProductId: '', reason: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    const result = await apiRequest('/api/admin/product-requests' + (statusFilter ? '?status=' + encodeURIComponent(statusFilter) : ''));
    setRequests(result.requests || []);
  }

  useEffect(() => {
    let active = true; setLoading(true); setError('');
    apiRequest('/api/admin/product-requests' + (statusFilter ? '?status=' + encodeURIComponent(statusFilter) : ''))
      .then(result => { if (active) setRequests(result.requests || []); })
      .catch(err => { if (active) setError(err.message || t('productModeration.loadError')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter]);

  function selectRequest(item) {
    setSelected(item);
    setForm({ status: item.status === 'submitted' ? 'under_review' : item.status, priority: item.priority, isPublic: item.is_public, linkedProductId: item.linked_product_id || '', reason: item.moderation_reason || '' });
    setError(''); setNotice('');
  }

  async function save(event) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/product-requests/' + selected.id, {
        method: 'PATCH',
        body: JSON.stringify({ ...form, linkedProductId: form.linkedProductId.trim() || undefined }),
      });
      setNotice(t('productModeration.saved'));
      setSelected(null);
      await load();
    } catch (err) { setError(err.message || t('productModeration.saveError')); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '34px 20px 80px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}><Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>{t('productModeration.adminOverview')}</Link><LanguageSwitcher /></div>
    <h1 style={{ color: '#10243e' }}>{t('productModeration.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>{t('productModeration.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 18, alignItems: 'start' }}>
      <section aria-label={t('productModeration.requestQueue')} style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 16 }}>
        <label htmlFor="request-status-filter">{t('productModeration.filter')}</label>
        <select id="request-status-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">{t('productModeration.allStatuses')}</option>{STATUSES.map(value => <option key={value} value={value}>{t(STATUS_KEYS[value] || 'productModeration.unknownStatus')}</option>)}</select>
        {loading && <p role="status">{t('productModeration.loading')}</p>}
        {requests.length ? requests.map(item => <button type="button" key={item.id} onClick={() => selectRequest(item)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: 12, marginTop: 8, border: selected?.id === item.id ? '2px solid #246bfd' : '1px solid #e6ebf2', borderRadius: 10, background: '#fff', color: '#10243e' }}>
          <strong>{item.title}</strong><small style={{ display: 'block', color: '#65748b' }}>{item.request_reference} · {item.customer_email}</small>
          <small style={{ display: 'block', color: '#65748b' }}>{t(STATUS_KEYS[item.status] || 'productModeration.unknownStatus')} · {t(PRIORITY_KEYS[item.priority] || 'productModeration.normal')} · {item.supporter_count} {t('productModeration.supporters')}</small>
        </button>) : !loading ? <p>{t('productModeration.noRequests')}</p> : null}
      </section>
      <section aria-label={t('productModeration.moderationPanel')} style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        {!selected ? <p>{t('productModeration.selectRequest')}</p> : <>
          <span style={{ color: '#65748b', fontSize: 12 }}>{t('productModeration.request')} {selected.request_reference}</span>
          <h2 style={{ color: '#10243e' }}>{selected.title}</h2>
          <p>{selected.description}</p>
          <p style={{ color: '#65748b' }}>{selected.customer_email} · {selected.category} · {selected.requested_language} · {selected.supporter_count} {t('productModeration.supporters')}</p>
          <form onSubmit={save} style={{ display: 'grid', gap: 10 }}>
            <label>{t('productModeration.status')}<select value={form.status} onChange={e => setForm(current => ({ ...current, status: e.target.value }))}>{STATUSES.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label>
            <label>{t('productModeration.priority')}<select value={t(PRIORITY_KEYS[form.priority] || 'productModeration.normal')} onChange={e => setForm(current => ({ ...current, priority: e.target.value }))}>{PRIORITIES.map(value => <option key={value} value={value}>{t(STATUS_KEYS[value] || 'productModeration.unknownStatus')}</option>)}</select></label>
            <label><input type="checkbox" checked={form.isPublic} onChange={e => setForm(current => ({ ...current, isPublic: e.target.checked }))}/> Publish request in the customer community portal</label>
            <label>{t('productModeration.linkedProduct')}<input value={form.linkedProductId} onChange={e => setForm(current => ({ ...current, linkedProductId: e.target.value }))} placeholder={t('productModeration.productPlaceholder')}/></label>
            <label>{t('productModeration.reason')}<textarea value={form.reason} onChange={e => setForm(current => ({ ...current, reason: e.target.value }))} rows={3} maxLength={2000} minLength={5} required/></label>
            <button type="submit" disabled={busy || form.reason.trim().length < 5 || (form.status === 'available' && !form.linkedProductId.trim())}>{busy ? 'Saving…' : 'Save moderation decision'}</button>
          </form>
        </>}
      </section>
    </div>
  </main>;
}
