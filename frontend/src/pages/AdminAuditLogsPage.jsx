import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

export default function AdminAuditLogsPage() {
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
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <h1 style={{ color: '#10243e' }}>Immutable admin audit trail</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>Sensitive administrative, moderation, finance, access and support actions are recorded with actor, action, target and timestamp. Audit records are append-only and cannot be edited or deleted. Raw before/after payloads are intentionally not exposed in this general viewer.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,200px),1fr))', gap: 10, marginBottom: 18 }}>
      <label>Action<input value={action} onChange={e => setAction(e.target.value)} placeholder="e.g. payout.approved"/></label>
      <label>Entity type<input value={entityType} onChange={e => setEntityType(e.target.value)} placeholder="e.g. payout"/></label>
      <label>Actor user ID<input value={actorId} onChange={e => setActorId(e.target.value)} placeholder="UUID"/></label>
      <label>Search description / entity ID<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search audit text"/></label>
      <button type="submit">Filter audit events</button>
    </form>
    <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, overflowX: 'auto', padding: 14 }}>
      <h2 style={{ color: '#10243e', marginTop: 0 }}>Audit events · {pagination.total}</h2>
      {loading && <p role="status">Loading audit history…</p>}
      {events.length ? <table style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse' }}>
        <thead><tr><th align="left">Time</th><th align="left">Actor</th><th align="left">Action</th><th align="left">Target</th><th align="left">Description</th></tr></thead>
        <tbody>{events.map(event => <tr key={event.id} style={{ borderTop: '1px solid #e6ebf2' }}>
          <td style={{ padding: 10, whiteSpace: 'nowrap' }}>{new Date(event.created_at).toLocaleString()}</td>
          <td>{event.actor_name || event.actor_type}{event.actor_user_id && <small style={{ display: 'block', color: '#65748b' }}>{event.actor_user_id}</small>}</td>
          <td><strong>{event.action}</strong></td>
          <td>{event.entity_type}<small style={{ display: 'block', color: '#65748b' }}>{event.entity_id || '—'}</small></td>
          <td>{event.description || '—'}</td>
        </tr>)}</tbody>
      </table> : !loading && <p>No audit events match the selected filters.</p>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
        <button type="button" disabled={page <= 1 || loading} onClick={() => setPage(value => value - 1)}>Previous</button>
        <small>Page {page} · {pagination.total} events</small>
        <button type="button" disabled={loading || page * pagination.pageSize >= pagination.total} onClick={() => setPage(value => value + 1)}>Next</button>
      </div>
    </section>
  </main>;
}
