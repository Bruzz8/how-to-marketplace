import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const STATUSES = ['active', 'suspended', 'closed'];
const ROLES = ['customer_support', 'content_moderator', 'finance_admin', 'analytics_viewer'];
const STATUS_KEYS = { active: 'userAdmin.active', suspended: 'userAdmin.suspended', closed: 'userAdmin.closed' };
const ROLE_KEYS = { customer_support: 'userAdmin.customerSupport', content_moderator: 'userAdmin.contentModerator', finance_admin: 'userAdmin.financeAdmin', analytics_viewer: 'userAdmin.analyticsViewer' };

export default function AdminUsersPage() {
  const { t, locale } = useLanguage();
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
      .catch(err => { if (active) setError(err.message || t('userAdmin.loadError')); })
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
    } catch (err) { setError(err.message || t('userAdmin.detailError')); }
    finally { setBusy(false); }
  }

  async function changeStatus(event) {
    event.preventDefault(); if (!selected) return;
    if (reason.trim().length < 5) { setError(t('userAdmin.reasonError')); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/users/' + selected.id + '/status', {
        method: 'PATCH', body: JSON.stringify({ status, reason }),
      });
      setSelected(current => ({ ...current, account_status: result.user.account_status }));
      setNotice(t('userAdmin.statusUpdated'));
      await loadUsers();
    } catch (err) { setError(err.message || t('userAdmin.statusError')); }
    finally { setBusy(false); }
  }

  async function grantRole(event) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/users/' + selected.id + '/roles', { method: 'POST', body: JSON.stringify({ roleCode }) });
      setNotice(t('userAdmin.roleSaved'));
      const result = await apiRequest('/api/admin/users/' + selected.id);
      setSelected(result.user); await loadUsers();
    } catch (err) { setError(err.message || t('userAdmin.roleGrantError')); }
    finally { setBusy(false); }
  }

  async function revokeRole(role) {
    if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/users/' + selected.id + '/roles/' + role, { method: 'DELETE' });
      setNotice(t('userAdmin.roleRevoked'));
      const result = await apiRequest('/api/admin/users/' + selected.id);
      setSelected(result.user); await loadUsers();
    } catch (err) { setError(err.message || t('userAdmin.roleRevokeError')); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '34px 20px 80px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}><Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>{t('userAdmin.adminOverview')}</Link><LanguageSwitcher /></div>
    <h1 style={{ color: '#10243e' }}>{t('userAdmin.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.65 }}>{t('userAdmin.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))', gap: 18, alignItems: 'start' }}>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 16 }}>
        <form onSubmit={event => { event.preventDefault(); setQuery(search.trim()); }} style={{ display: 'grid', gap: 8 }}>
          <label htmlFor="user-search">{t('userAdmin.searchLabel')}</label><input id="user-search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('userAdmin.searchPlaceholder')}/>
          <label htmlFor="user-status-filter">{t('userAdmin.accountStatus')}</label><select id="user-status-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">{t('userAdmin.allStatuses')}</option>{STATUSES.map(value => <option key={value} value={value}>{t(STATUS_KEYS[value] || 'userAdmin.unknownStatus')}</option>)}</select>
          <button type="submit">{t('userAdmin.search')}</button>
        </form>
        {loading && <p role="status">{t('userAdmin.loading')}</p>}
        {users.map(user => <button key={user.id} type="button" onClick={() => openUser(user.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: 12, marginTop: 8, border: selected?.id === user.id ? '2px solid #246bfd' : '1px solid #e6ebf2', borderRadius: 10, background: '#fff', color: '#10243e' }}>
          <strong>{user.display_name || user.email}</strong><small style={{ display: 'block', color: '#65748b' }}>{user.email}</small>
          <small style={{ display: 'block', color: '#65748b' }}>{t(STATUS_KEYS[user.account_status] || 'userAdmin.unknownStatus')} · {user.roles.map(role => t(ROLE_KEYS[role] || 'userAdmin.unknownRole')).join(', ') || t('userAdmin.noRoles')}</small>
        </button>)}
        {!loading && !users.length && <p>{t('userAdmin.noUsers')}</p>}
      </section>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        {!selected ? <p>{t('userAdmin.selectUser')}</p> : <>
          <span style={{ color: '#65748b', fontSize: 12 }}>{t('userAdmin.accountDetail')}</span>
          <h2 style={{ color: '#10243e' }}>{selected.display_name || selected.email}</h2>
          <p>{selected.email}</p><p>{t('userAdmin.emailVerified')}: {selected.email_verified_at ? new Date(selected.email_verified_at).toLocaleString(locale) : t('userAdmin.notVerified')}</p>
          <p>{t('userAdmin.created')}: {new Date(selected.created_at).toLocaleString(locale)}</p>
          {selected.creator_profile_id && <p>{t('userAdmin.creatorProfile')}: {selected.creator_public_name} · {selected.creator_status}</p>}
          <h3>{t('userAdmin.currentRoles')}</h3>
          {selected.roles.map(role => <div key={role} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderTop: '1px solid #e6ebf2' }}>
            <strong>{t(ROLE_KEYS[role] || 'userAdmin.unknownRole')}</strong>{ROLES.includes(role) && <button type="button" disabled={busy} onClick={() => revokeRole(role)}>{t('userAdmin.revoke')}</button>}
          </div>)}
          <form onSubmit={changeStatus} style={{ display: 'grid', gap: 9, marginTop: 16, borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
            <h3>{t('userAdmin.accountStatus')}</h3>
            <label>{t('userAdmin.status')}<select value={status} onChange={e => setStatus(e.target.value)}>{STATUSES.map(value => <option key={value} value={value}>{t(STATUS_KEYS[value] || 'userAdmin.unknownStatus')}</option>)}</select></label>
            <label>{t('userAdmin.reason')}<textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={2000} minLength={5} required/></label>
            <button type="submit" disabled={busy || reason.trim().length < 5}>{t('userAdmin.saveStatus')}</button>
          </form>
          <form onSubmit={grantRole} style={{ display: 'grid', gap: 9, marginTop: 16, borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
            <h3>{t('userAdmin.grantRoleTitle')}</h3>
            <label>{t('userAdmin.role')}<select value={roleCode} onChange={e => setRoleCode(e.target.value)}>{ROLES.map(value => <option key={value} value={value}>{t(ROLE_KEYS[value] || 'userAdmin.unknownRole')}</option>)}</select></label>
            <button type="submit" disabled={busy || selected.account_status !== 'active'}>{t('userAdmin.grantRole')}</button>
          </form>
        </>}
      </section>
    </div>
  </main>;
}
