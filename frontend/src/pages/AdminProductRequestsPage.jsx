import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

const STATUSES = ['submitted', 'under_review', 'planned', 'in_progress', 'available', 'declined', 'archived'];
const PRIORITIES = ['low', 'normal', 'high'];

export default function AdminProductRequestsPage() {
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
      .catch(err => { if (active) setError(err.message || 'Product requests could not be loaded.'); })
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
      setNotice('Request moderation status saved.');
      setSelected(null);
      await load();
    } catch (err) { setError(err.message || 'Product request could not be updated.'); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '34px 20px 80px' }}>
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <h1 style={{ color: '#10243e' }}>Customer product requests</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>Review private customer submissions, approve public requests, prioritize demand and link completed requests to published products. Customer identity is visible only to authorized administrators; creators have no access to this queue or its API.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 18, alignItems: 'start' }}>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 16 }}>
        <label htmlFor="request-status-filter">Filter requests</label>
        <select id="request-status-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">All statuses</option>{STATUSES.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select>
        {loading && <p role="status">Loading requests…</p>}
        {requests.length ? requests.map(item => <button type="button" key={item.id} onClick={() => selectRequest(item)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: 12, marginTop: 8, border: selected?.id === item.id ? '2px solid #246bfd' : '1px solid #e6ebf2', borderRadius: 10, background: '#fff', color: '#10243e' }}>
          <strong>{item.title}</strong><small style={{ display: 'block', color: '#65748b' }}>{item.request_reference} · {item.customer_email}</small>
          <small style={{ display: 'block', color: '#65748b' }}>{item.status} · {item.priority} · {item.supporter_count} supporters</small>
        </button>) : !loading ? <p>No requests match this filter.</p> : null}
      </section>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        {!selected ? <p>Select a customer request to moderate.</p> : <>
          <span style={{ color: '#65748b', fontSize: 12 }}>REQUEST {selected.request_reference}</span>
          <h2 style={{ color: '#10243e' }}>{selected.title}</h2>
          <p>{selected.description}</p>
          <p style={{ color: '#65748b' }}>{selected.customer_email} · {selected.category} · {selected.requested_language} · {selected.supporter_count} supporters</p>
          <form onSubmit={save} style={{ display: 'grid', gap: 10 }}>
            <label>Status<select value={form.status} onChange={e => setForm(current => ({ ...current, status: e.target.value }))}>{STATUSES.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label>
            <label>Priority<select value={form.priority} onChange={e => setForm(current => ({ ...current, priority: e.target.value }))}>{PRIORITIES.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
            <label><input type="checkbox" checked={form.isPublic} onChange={e => setForm(current => ({ ...current, isPublic: e.target.checked }))}/> Publish request in the customer community portal</label>
            <label>Linked published product ID (required when status is available)<input value={form.linkedProductId} onChange={e => setForm(current => ({ ...current, linkedProductId: e.target.value }))} placeholder="Product UUID"/></label>
            <label>Moderation / decision reason<textarea value={form.reason} onChange={e => setForm(current => ({ ...current, reason: e.target.value }))} rows={3} maxLength={2000} minLength={5} required/></label>
            <button type="submit" disabled={busy || form.reason.trim().length < 5 || (form.status === 'available' && !form.linkedProductId.trim())}>{busy ? 'Saving…' : 'Save moderation decision'}</button>
          </form>
        </>}
      </section>
    </div>
  </main>;
}
