import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const STATUSES = ['received', 'identity_verification', 'in_progress', 'completed', 'rejected', 'cancelled'];
const NEXT_STATUSES = ['identity_verification', 'in_progress', 'completed', 'rejected', 'cancelled'];
const STATUS_KEYS = { received: 'privacy.statusReceived', identity_verification: 'privacy.statusVerification', in_progress: 'privacy.statusInProgress', completed: 'privacy.statusCompleted', rejected: 'privacy.statusRejected', cancelled: 'privacy.statusCancelled' };
const TYPE_KEYS = { access: 'privacy.requestAccess', correction: 'privacy.requestCorrection', deletion: 'privacy.requestDeletion', portability: 'privacy.requestPortability', restriction: 'privacy.requestRestriction', objection: 'privacy.requestObjection', other: 'privacy.requestOther' };
const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase());

export default function AdminPrivacyRequestsPage() {
  const { t, locale } = useLanguage();
  const [requests, setRequests] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [nextStatus, setNextStatus] = useState('identity_verification');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selected = requests.find(item => item.id === selectedId) || null;

  async function loadQueue() {
    const query = statusFilter ? '?status=' + encodeURIComponent(statusFilter) : '';
    const result = await apiRequest('/api/admin/privacy/requests' + query);
    setRequests(result.requests || []);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const query = statusFilter ? '?status=' + encodeURIComponent(statusFilter) : '';
    apiRequest('/api/admin/privacy/requests' + query)
      .then(result => { if (active) setRequests(result.requests || []); })
      .catch(err => { if (active) setError(err.message || t('privacyAdmin.loadError')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter]);

  function selectRequest(item) {
    setSelectedId(item.id);
    setNextStatus(item.status === 'received' ? 'identity_verification' : 'in_progress');
    setResolutionNotes(item.resolution_notes || '');
    setNotice('');
    setError('');
  }

  async function updateRequest(event) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/privacy/requests/' + selected.id, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, resolutionNotes }),
      });
      setRequests(current => current.map(item => item.id === selected.id ? { ...item, ...result.request } : item));
      setNotice(t('privacyAdmin.updated'));
      await loadQueue();
    } catch (err) {
      setError(err.message || t('privacyAdmin.updateError'));
    } finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '32px 20px 80px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
      <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>{t('privacyAdmin.adminOverview')}</Link>
      <LanguageSwitcher />
    </div>
    <h1 style={{ color: '#10243e' }}>{t('privacyAdmin.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.6 }}>{t('privacyAdmin.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 18, alignItems: 'start' }}>
      <section aria-label={t('privacyAdmin.queue')} style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 16 }}>
        <label htmlFor="privacy-status-filter">{t('privacyAdmin.filter')}</label>
        <select id="privacy-status-filter" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
          <option value="">{t('privacyAdmin.allStatuses')}</option>
          {STATUSES.map(value => <option key={value} value={value}>{t(STATUS_KEYS[value] || 'privacy.statusReceived')}</option>)}
        </select>
        {loading && <p role="status">{t('privacyAdmin.loading')}</p>}
        {requests.length ? requests.map(item => <button key={item.id} type="button" onClick={() => selectRequest(item)} aria-pressed={selectedId === item.id}
          style={{ display: 'block', width: '100%', textAlign: 'left', padding: 12, marginTop: 8, border: selectedId === item.id ? '2px solid #246bfd' : '1px solid #e6ebf2', borderRadius: 10, background: '#fff', color: '#10243e' }}>
          <strong>{item.request_type.replaceAll('_', ' ')}</strong>
          <small style={{ display: 'block', color: '#65748b' }}>{item.request_reference} · {item.requester_email}</small>
          <small style={{ display: 'block', color: '#65748b' }}>{t(STATUS_KEYS[item.status] || 'privacy.statusReceived')} · {new Date(item.received_at).toLocaleString(locale)}</small>
        </button>) : !loading ? <p>{t('privacyAdmin.empty')}</p> : null}
      </section>
      <section aria-label={t('privacyAdmin.detail')} style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        {!selected ? <p>{t('privacyAdmin.select')}</p> : <>
          <span style={{ color: '#65748b', fontSize: 12 }}>{selected.request_reference}</span>
          <h2 style={{ color: '#10243e', margin: '4px 0' }}>{t(TYPE_KEYS[selected.request_type] || 'privacy.requestOther')}</h2>
          <p>{selected.requester_email}</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{selected.description || t('privacyAdmin.noDetails')}</p>
          <p style={{ color: '#65748b' }}>{t('privacyAdmin.received')}: {new Date(selected.received_at).toLocaleString(locale)}</p>
          {selected.status === 'completed' || selected.status === 'rejected' || selected.status === 'cancelled'
            ? <p><strong>{t(STATUS_KEYS[selected.status] || 'privacy.statusReceived')}</strong>{selected.resolution_notes ? ': ' + selected.resolution_notes : ''}</p>
            : <form onSubmit={updateRequest} style={{ display: 'grid', gap: 10, borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
              <label htmlFor="privacy-next-status">{t('privacyAdmin.nextStatus')}</label>
              <select id="privacy-next-status" value={nextStatus} onChange={event => setNextStatus(event.target.value)}>
                {NEXT_STATUSES.map(value => <option key={value} value={value}>{label(value)}</option>)}
              </select>
              <label htmlFor="privacy-resolution-notes">{t('privacyAdmin.resolutionNotes')}</label>
              <textarea id="privacy-resolution-notes" rows={4} maxLength={2000} value={resolutionNotes} onChange={event => setResolutionNotes(event.target.value)} />
              <p style={{ color: '#65748b', fontSize: 13 }}>{t('privacyAdmin.retentionNote')}</p>
              <button type="submit" disabled={busy || (['completed', 'rejected'].includes(nextStatus) && resolutionNotes.trim().length < 5)}>{busy ? t('privacyAdmin.saving') : t('privacyAdmin.save')}</button>
            </form>}
        </>}
      </section>
    </div>
  </main>;
}
