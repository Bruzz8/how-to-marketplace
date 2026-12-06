import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

const STATUSES = ['active', 'suspended', 'closed'];
const ROLES = ['customer_support', 'content_moderator', 'finance_admin', 'analytics_viewer'];

export default function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [status, setStatus] = useState('active');
  const [reason, setReason] = useState('');
  const [roleCode, setRoleCode] = useState('customer_support');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadUsers() {
    const params = new URLSearchParams({ search: query, status: statusFilter, page: '1', pageSize: '50' });
    const result = await apiRequest('/api/admin/users?' + params.toString());
    setUsers(result.users || []);
  }

  useEffect(() => {
    let active = true; setLoading(true); setError('');
    const params = new URLSearchParams({ search: query, status: statusFilter, page: '1', pageSize: '50' });
    apiRequest('/api/admin/users?' + params.toString())
      .then(result => { if (active) setUsers(result.users || []); })
      .catch(err => { if (active) setError(err.message || 'User records could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, statusFilter]);

  async function openUser(id) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/users/' + id);
      setSelected(result.user);
      setStatus(result.user.account_status);
      setReason('');
    } catch (err) { setError(err.message || 'User detail could not be loaded.'); }
    finally { setBusy(false); }
  }

  async function changeStatus(event) {
    event.preventDefault(); if (!selected) return;
    if (reason.trim().length < 5) { setError('Provide a reason of at least 5 characters.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/users/' + selected.id + '/status', {
        method: 'PATCH', body: JSON.stringify({ status, reason }),
      });
      setSelected(current => ({ ...current, account_status: result.user.account_status }));
      setNotice('User account status updated.');
      await loadUsers();
    } catch (err) { setError(err.message || 'Account status could not be changed.'); }
    finally { setBusy(false); }
  }

  async function grantRole(event) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/users/' + selected.id + '/roles', { method: 'POST', body: JSON.stringify({ roleCode }) });
      setNotice('Role assignment saved.');
      const result = await apiRequest('/api/admin/users/' + selected.id);
      setSelected(result.user); await loadUsers();
    } catch (err) { setError(err.message || 'Role could not be assigned.'); }
    finally { setBusy(false); }
  }

  async function revokeRole(role) {
    if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/users/' + selected.id + '/roles/' + role, { method: 'DELETE' });
      setNotice('Role assignment revoked.');
      const result = await apiRequest('/api/admin/users/' + selected.id);
      setSelected(result.user); await loadUsers();
    } catch (err) { setError(err.message || 'Role could not be revoked.'); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '34px 20px 80px' }}>
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <h1 style={{ color: '#10243e' }}>User and account administration</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>Manage verified Neon Auth application accounts, operational roles and account status. Creator roles are assigned only through approved creator onboarding. Owner-level roles cannot be granted or revoked here. Suspended/closed app accounts are rejected by authentication middleware on subsequent requests.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))', gap: 18, alignItems: 'start' }}>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 16 }}>
        <form onSubmit={event => { event.preventDefault(); setQuery(search.trim()); }} style={{ display: 'grid', gap: 8 }}>
          <label htmlFor="user-search">Search email or display name</label><input id="user-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search users"/>
          <label htmlFor="user-status-filter">Account status</label><select id="user-status-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">All statuses</option>{STATUSES.map(value => <option key={value} value={value}>{value}</option>)}</select>
          <button type="submit">Search users</button>
        </form>
        {loading && <p role="status">Loading users…</p>}
        {users.map(user => <button key={user.id} type="button" onClick={() => openUser(user.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: 12, marginTop: 8, border: selected?.id === user.id ? '2px solid #246bfd' : '1px solid #e6ebf2', borderRadius: 10, background: '#fff', color: '#10243e' }}>
          <strong>{user.display_name || user.email}</strong><small style={{ display: 'block', color: '#65748b' }}>{user.email}</small>
          <small style={{ display: 'block', color: '#65748b' }}>{user.account_status} · {user.roles.join(', ') || 'No roles'}</small>
        </button>)}
        {!loading && !users.length && <p>No users match this filter.</p>}
      </section>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        {!selected ? <p>Select an account to review its status and roles.</p> : <>
          <span style={{ color: '#65748b', fontSize: 12 }}>ACCOUNT DETAIL</span>
          <h2 style={{ color: '#10243e' }}>{selected.display_name || selected.email}</h2>
          <p>{selected.email}</p><p>Email verified: {selected.email_verified_at ? new Date(selected.email_verified_at).toLocaleString() : 'Not verified'}</p>
          <p>Created: {new Date(selected.created_at).toLocaleString()}</p>
          {selected.creator_profile_id && <p>Creator profile: {selected.creator_public_name} · {selected.creator_status}</p>}
          <h3>Current roles</h3>
          {selected.roles.map(role => <div key={role} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderTop: '1px solid #e6ebf2' }}>
            <strong>{role}</strong>{ROLES.includes(role) && <button type="button" disabled={busy} onClick={() => revokeRole(role)}>Revoke</button>}
          </div>)}
          <form onSubmit={changeStatus} style={{ display: 'grid', gap: 9, marginTop: 16, borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
            <h3>Account status</h3>
            <label>Status<select value={status} onChange={e => setStatus(e.target.value)}>{STATUSES.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
            <label>Reason<textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={2000} minLength={5} required/></label>
            <button type="submit" disabled={busy || reason.trim().length < 5}>Save account status</button>
          </form>
          <form onSubmit={grantRole} style={{ display: 'grid', gap: 9, marginTop: 16, borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
            <h3>Grant operational role</h3>
            <label>Role<select value={roleCode} onChange={e => setRoleCode(e.target.value)}>{ROLES.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
            <button type="submit" disabled={busy || selected.account_status !== 'active'}>Grant role (super admin only)</button>
          </form>
        </>}
      </section>
    </div>
  </main>;
}
