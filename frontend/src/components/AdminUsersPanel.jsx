import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, CalendarDays, CheckCircle2, Clock3, Copy, Mail, RefreshCw,
  RotateCcw, Search, ShieldAlert, ShieldCheck, Trash2, UserRound,
  UserRoundCheck, UserRoundX, Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import './AdminUsersPanel.css';

const formatDate = value => {
  if (!value) return 'No sign-in recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
};
const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase());

export default function AdminUsersPanel({ canManage }) {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [reasons, setReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (filter !== 'all') params.set('status', filter);
      const result = await apiRequest('/api/admin/users?' + params.toString());
      setUsers(result.users || []);
    } catch (err) {
      setError(err.message || 'The user directory could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [search, filter]);

  useEffect(() => { loadUsers(); }, [loadUsers]);

  const summary = useMemo(() => ({
    total: users.length,
    active: users.filter(user => user.account_status === 'active').length,
    suspended: users.filter(user => user.account_status === 'suspended').length,
    sessions: users.reduce((sum, user) => sum + Number(user.active_sessions || 0), 0),
  }), [users]);

  async function suspend(user) {
    const reason = (reasons[user.id] || '').trim();
    if (reason.length < 10) {
      setError('Enter a clear reason of at least 10 characters before suspending this account.');
      return;
    }
    if (!window.confirm('Suspend ' + user.email + '? Existing sessions will be revoked immediately.')) return;
    setBusy(user.id); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/users/' + user.id + '/suspend', {
        method: 'PATCH', body: JSON.stringify({ reason }),
      });
      setNotice(result.message || 'Account suspended.');
      setReasons(value => ({ ...value, [user.id]: '' }));
      await loadUsers();
    } catch (err) {
      setError(err.message || 'The account could not be suspended.');
    } finally { setBusy(''); }
  }

  async function restore(user) {
    if (!window.confirm('Restore ' + user.email + '? The user will need to sign in again.')) return;
    setBusy(user.id); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/users/' + user.id + '/restore', {
        method: 'PATCH', body: JSON.stringify({}),
      });
      setNotice(result.message || 'Account restored.');
      await loadUsers();
    } catch (err) {
      setError(err.message || 'The account could not be restored.');
    } finally { setBusy(''); }
  }

  async function permanentlyDelete(user) {
    const reason = (reasons[user.id] || '').trim();
    if (reason.length < 10) {
      setError('Enter a clear deletion reason of at least 10 characters.');
      return;
    }
    if (!window.confirm('PERMANENT ACTION\n\nDelete ' + user.email + ' from Neon Auth and anonymize retained platform records? This cannot be undone or restored.')) return;
    setBusy(user.id); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/users/' + user.id, {
        method: 'DELETE', body: JSON.stringify({ reason }),
      });
      setNotice(result.message || 'Account permanently deleted.');
      await loadUsers();
    } catch (err) {
      setError(err.message || 'The account could not be permanently deleted.');
    } finally { setBusy(''); }
  }

  async function copyEmail(email) {
    try {
      await navigator.clipboard.writeText(email);
      setNotice('Email address copied.');
      setError('');
    } catch {
      setError('This browser could not copy the email address. Select and copy it manually.');
    }
  }

  return (
    <section className="workspace-panel admin-users-panel" id="user-management">
      <div className="admin-users-hero">
        <div className="admin-users-hero-copy">
          <span className="workspace-kicker">IDENTITY & ACCESS CONTROL</span>
          <h2>User directory</h2>
          <p>Manage account access, review sign-in activity and protect the HOW TO? community.</p>
        </div>
        <button className="workspace-refresh admin-users-refresh" type="button" onClick={loadUsers} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'admin-users-spinning' : ''} />
          {loading ? 'Refreshing…' : 'Refresh directory'}
        </button>
      </div>

      <div className="admin-users-summary" aria-label="Directory summary">
        <div className="admin-users-stat"><span className="admin-users-stat-icon"><Users size={17}/></span><div><strong>{summary.total}</strong><small>Accounts shown</small></div></div>
        <div className="admin-users-stat"><span className="admin-users-stat-icon is-active"><UserRoundCheck size={17}/></span><div><strong>{summary.active}</strong><small>Active accounts</small></div></div>
        <div className="admin-users-stat"><span className="admin-users-stat-icon is-warning"><ShieldAlert size={17}/></span><div><strong>{summary.suspended}</strong><small>Suspended</small></div></div>
        <div className="admin-users-stat"><span className="admin-users-stat-icon is-blue"><Activity size={17}/></span><div><strong>{summary.sessions}</strong><small>Valid sessions</small></div></div>
      </div>

      <div className="admin-users-toolbar">
        <label className="admin-users-search">
          <Search size={17} aria-hidden="true"/>
          <input aria-label="Search users" value={search} onChange={event => setSearch(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') loadUsers(); }}
            placeholder="Search by name or email address"/>
        </label>
        <label className="admin-users-filter-label" htmlFor="admin-user-status">Account status</label>
        <select id="admin-user-status" className="admin-users-filter" value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="all">All accounts</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="closed">Closed / deleted</option>
          <option value="unlinked">Neon Auth only</option>
        </select>
        <button className="button button-secondary admin-users-search-button" type="button" onClick={loadUsers} disabled={loading}>Apply filters</button>
      </div>

      <div className="admin-users-directory-heading">
        <div><h3>Accounts</h3><p>Up to 200 matching accounts. Use the account controls on each card to manage access.</p></div>
        <span className="admin-users-count">{users.length} shown</span>
      </div>

      {error && <p role="alert" className="admin-users-message is-error">{error}</p>}
      {notice && <p role="status" className="admin-users-message is-success"><CheckCircle2 size={16}/>{notice}</p>}

      {loading ? (
        <div className="admin-users-empty"><span className="admin-users-loader"/><strong>Loading account directory</strong><p>Checking account records and valid Neon Auth sessions…</p></div>
      ) : users.length === 0 ? (
        <div className="admin-users-empty"><UserRound size={25}/><strong>No matching accounts</strong><p>Try a different search phrase or account status filter.</p></div>
      ) : (
        <div className="admin-users-grid">
          {users.map(user => {
            const protectedAccount = (user.roles || []).some(role =>
              ['super_admin', 'platform_admin', 'content_moderator', 'customer_support', 'finance_admin', 'analytics_viewer'].includes(role));
            const isBusy = busy === user.id;
            const status = user.account_status || 'unknown';
            return (
              <article className="admin-user-card" key={user.id}>
                <div className="admin-user-card-top">
                  <div className="admin-user-identity">
                    <span className="admin-user-avatar"><UserRound size={21}/></span>
                    <div className="admin-user-name-wrap">
                      <h4>{user.display_name || 'Unnamed user'}</h4>
                      <span className="admin-user-email">{user.email || 'Email unavailable'}</span>
                    </div>
                  </div>
                  <span className={'admin-user-status status-' + status.replace(/[^a-z0-9_-]/g, '')}>{label(status)}</span>
                </div>

                <div className="admin-user-details">
                  <div className="admin-user-detail"><span><ShieldCheck size={14}/> Access roles</span><strong>{(user.roles || []).length ? user.roles.map(label).join(', ') : 'Customer / no role'}</strong></div>
                  <div className="admin-user-detail"><span><Activity size={14}/> Sign-in activity</span><strong>{user.recently_active ? 'Recently active' : 'Not recently active'}</strong></div>
                  <div className="admin-user-detail"><span><Clock3 size={14}/> Valid sessions</span><strong>{Number(user.active_sessions || 0)}</strong></div>
                  <div className="admin-user-detail"><span><CalendarDays size={14}/> Last activity</span><strong>{formatDate(user.last_seen)}</strong></div>
                  <div className="admin-user-detail"><span><CalendarDays size={14}/> Account created</span><strong>{formatDate(user.created_at)}</strong></div>
                </div>

                <div className="admin-user-card-footer">
                  <div className="admin-user-contact">
                    <span>ACCOUNT CONTACT</span>
                    <div><Mail size={14}/><span>{user.email || 'No email recorded'}</span></div>
                    {user.email && <button type="button" className="admin-user-copy" onClick={() => copyEmail(user.email)}><Copy size={13}/> Copy email</button>}
                  </div>

                  <div className="admin-user-controls">
                    <div className="admin-user-controls-heading"><strong>Account controls</strong><span>{protectedAccount ? 'Protected account' : 'Administrator actions'}</span></div>
                    {canManage && user.id && !protectedAccount && status !== 'closed' ? (
                      <>
                        <label className="admin-user-reason-label" htmlFor={'admin-reason-' + user.id}>Reason for account action <span>Required for suspend or delete</span></label>
                        <textarea id={'admin-reason-' + user.id} rows="2" maxLength="2000"
                          aria-label={'Administrative reason for ' + user.email}
                          placeholder="Write a clear reason (minimum 10 characters)…"
                          value={reasons[user.id] || ''}
                          onChange={event => setReasons(value => ({ ...value, [user.id]: event.target.value }))}/>
                        <div className="admin-user-actions">
                          {status === 'active' ? (
                            <button className="admin-user-action action-suspend" type="button" disabled={Boolean(busy)} onClick={() => suspend(user)}>
                              <UserRoundX size={16}/><span>{isBusy ? 'Working…' : 'Suspend account'}</span>
                            </button>
                          ) : (
                            <button className="admin-user-action action-restore" type="button" disabled={Boolean(busy)} onClick={() => restore(user)}>
                              <RotateCcw size={16}/><span>{isBusy ? 'Working…' : 'Restore account'}</span>
                            </button>
                          )}
                          <button className="admin-user-action action-delete" type="button" disabled={Boolean(busy)} onClick={() => permanentlyDelete(user)}>
                            <Trash2 size={16}/><span>{isBusy ? 'Working…' : 'Delete permanently'}</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="admin-user-protected-note">
                        <ShieldCheck size={17}/>
                        <span>{protectedAccount ? 'Administrator and privileged accounts are protected from these actions.' : status === 'closed' ? 'This account is closed. Permanent deletion or restoration is not available here.' : 'No account actions are available for this record.'}</span>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="admin-users-footnote">“Recently active” means a valid Neon Auth session was refreshed within the last five minutes; it does not guarantee the browser tab is currently open. Permanent deletion removes the sign-in identity and anonymizes retained platform records. This action cannot be undone.</p>
    </section>
  );
}
