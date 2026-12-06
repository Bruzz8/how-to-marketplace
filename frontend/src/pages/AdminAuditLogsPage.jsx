import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

export default function AdminAuditLogsPage() {
  const { t, locale } = useLanguage();
  const [events, setEvents] = useState([]);
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [actorId, setActorId] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ action: '', entityType: '', actorId: '', search: '' });
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 25, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    const params = new URLSearchParams({ page: String(page), pageSize: '25', ...query });
    apiRequest('/api/admin/audit-logs?' + params.toString())
      .then(result => { if (active) { setEvents(result.events || []); setPagination(result.pagination || { page, pageSize: 25, total: 0 }); } })
      .catch(err => { if (active) setError(err.message || 'Audit history could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, query]);

  function submit(event) {
    event.preventDefault();
    setPage(1);
    setQuery({ action: action.trim(), entityType: entityType.trim(), actorId: actorId.trim(), search: search.trim() });
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1200, margin: '0 auto', padding: '34px 20px 80px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}><Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>{t('audit.adminOverview')}</Link><LanguageSwitcher /></div>
    <h1 style={{ color: '#10243e' }}>{t('audit.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>{t('audit.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,200px),1fr))', gap: 10, marginBottom: 18 }}>
      <label>{t('audit.action')}<input value={action} onChange={e => setAction(e.target.value)} placeholder={{t('audit.actionPlaceholder')}}/></label>
      <label>{t('audit.entityType')}<input value={entityType} onChange={e => setEntityType(e.target.value)} placeholder={{t('audit.entityPlaceholder')}}/></label>
      <label>{t('audit.actorUserId')}<input value={actorId} onChange={e => setActorId(e.target.value)} placeholder={{t('audit.actorPlaceholder')}}/></label>
      <label>{t('audit.searchLabel')}<input value={search} onChange={e => setSearch(e.target.value)} placeholder={{t('audit.searchPlaceholder')}}/></label>
      <button type="submit">{t('audit.filter')}</button>
    </form>
    <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, overflowX: 'auto', padding: 14 }}>
      <h2 style={{ color: '#10243e', marginTop: 0 }}>{t('audit.events')} · {pagination.total}</h2>
      {loading && <p role="status">{t('audit.loading')}</p>}
      {events.length ? <table style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse' }}>
        <thead><tr><th scope="col" align="left">{t('audit.time')}</th><th scope="col" align="left">{t('audit.actor')}</th><th scope="col" align="left">{t('audit.action')}</th><th scope="col" align="left">{t('audit.target')}</th><th scope="col" align="left">{t('audit.descriptionColumn')}</th></tr></thead>
        <tbody>{events.map(event => <tr key={event.id} style={{ borderTop: '1px solid #e6ebf2' }}>
          <td style={{ padding: 10, whiteSpace: 'nowrap' }}>{new Date(event.created_at).toLocaleString(locale)}</td>
          <td>{event.actor_name || event.actor_type}{event.actor_user_id && <small style={{ display: 'block', color: '#65748b' }}>{event.actor_user_id}</small>}</td>
          <td><strong>{event.action}</strong></td>
          <td>{event.entity_type}<small style={{ display: 'block', color: '#65748b' }}>{event.entity_id || '—'}</small></td>
          <td>{event.description || '—'}</td>
        </tr>)}</tbody>
      </table> : !loading && <p>{t('audit.empty')}</p>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
        <button type="button" disabled={page <= 1 || loading} onClick={() => setPage(value => value - 1)}>{t('audit.previous')}</button>
        <small>{t('audit.page')} {page} · {pagination.total} {t('audit.eventsCount')}</small>
        <button type="button" disabled={loading || page * pagination.pageSize >= pagination.total} onClick={() => setPage(value => value + 1)}>{t('audit.next')}</button>
      </div>
    </section>
  </main>;
}
