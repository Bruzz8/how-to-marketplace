import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bell, Check, CheckCheck, Inbox, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher } from '../lib/LanguageContext';

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function safeActionPath(value) {
  const path = String(value || '').trim();
  return path.startsWith('/') && !path.startsWith('//') ? path : '';
}

export default function NotificationCenterPage() {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, hasMore: false });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');

  const loadNotifications = useCallback(async (requestedPage = 1) => {
    setError('');
    setRefreshing(true);
    try {
      const result = await apiRequest('/api/notifications?page=' + requestedPage + '&pageSize=20');
      setNotifications(Array.isArray(result.notifications) ? result.notifications : []);
      setUnreadCount(Number(result.unreadCount || 0));
      setPagination(result.pagination || { page: requestedPage, pageSize: 20, total: 0, hasMore: false });
    } catch (err) {
      setError(err.message || 'Your notifications could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { loadNotifications(page); }, [loadNotifications, page]);

  async function markRead(notification) {
    if (notification.read_at || busyId) return;
    setBusyId(notification.id);
    setError('');
    try {
      await apiRequest('/api/notifications/' + notification.id + '/read', { method: 'PATCH' });
      setNotifications(current => current.map(item => item.id === notification.id
        ? { ...item, read_at: new Date().toISOString() }
        : item));
      setUnreadCount(current => Math.max(0, current - 1));
    } catch (err) {
      setError(err.message || 'This notification could not be marked as read.');
    } finally {
      setBusyId('');
    }
  }

  async function markAllRead() {
    if (!unreadCount || markingAll) return;
    setMarkingAll(true);
    setError('');
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      const readAt = new Date().toISOString();
      setNotifications(current => current.map(item => item.read_at ? item : { ...item, read_at: readAt }));
      setUnreadCount(0);
    } catch (err) {
      setError(err.message || 'Your notifications could not be marked as read.');
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="notification-page">
      <header className="notification-page-header">
        <Link className="brand" to="/" aria-label="HOW TO? home"><span className="brand-mark">H</span><span className="brand-word">HOW TO<span>?</span></span></Link>
        <div className="notification-header-actions"><LanguageSwitcher/><Link className="notification-account-link" to="/account">My account</Link></div>
      </header>
      <main id="main-content" tabIndex="-1" className="notification-main">
        <Link className="notification-back" to="/account"><ArrowLeft size={16}/> Back to account</Link>
        <div className="notification-heading">
          <div>
            <span className="workspace-kicker">YOUR ACCOUNT</span>
            <h1>Notifications</h1>
            <p>Important updates about your creator account, sales, payouts and platform activity.</p>
          </div>
          <div className="notification-count" aria-live="polite">
            <strong>{unreadCount}</strong>
            <span>unread</span>
          </div>
        </div>
        <section className="notification-panel" aria-label="Your notifications">
          <div className="notification-toolbar">
            <div><strong>Recent activity</strong><span>{pagination.total} total</span></div>
            <div className="notification-toolbar-actions">
              <button className="notification-action" type="button" onClick={() => loadNotifications(page)} disabled={refreshing}>
                <RefreshCw size={15}/> {refreshing ? 'Refreshing' : 'Refresh'}
              </button>
              <button className="notification-action notification-action-primary" type="button" onClick={markAllRead} disabled={!unreadCount || markingAll}>
                <CheckCheck size={15}/> {markingAll ? 'Updating' : 'Mark all read'}
              </button>
            </div>
          </div>
          {error && <p className="notification-error" role="alert">{error}{/access token|sign in|authentication/i.test(error) ? <> <Link to="/sign-in">Sign in again</Link>.</> : null}</p>}
          {loading ? (
            <div className="notification-state" role="status"><span className="loader"/><p>Loading your notifications…</p></div>
          ) : notifications.length === 0 ? (
            <div className="notification-state"><span className="notification-empty-icon"><Inbox size={27}/></span><h2>You’re all caught up</h2><p>New account and platform updates will appear here.</p></div>
          ) : (
            <ul className="notification-list">
              {notifications.map(notification => {
                const actionPath = safeActionPath(notification.action_url);
                return (
                  <li key={notification.id} className={'notification-item' + (notification.read_at ? ' is-read' : ' is-unread')}>
                    <span className="notification-item-icon"><Bell size={17}/></span>
                    <div className="notification-item-content">
                      <div className="notification-item-topline">
                        <strong>{notification.title}</strong>
                        {!notification.read_at && <span className="notification-unread-label">New</span>}
                      </div>
                      <p>{notification.message}</p>
                      <time dateTime={notification.created_at}>{formatDate(notification.created_at)}</time>
                      {actionPath && <Link className="notification-open-link" to={actionPath}>Open update <ArrowLeft size={13}/></Link>}
                    </div>
                    {!notification.read_at && <button className="notification-read-button" type="button" onClick={() => markRead(notification)} disabled={busyId === notification.id} aria-label={'Mark as read: ' + notification.title} title="Mark as read">{busyId === notification.id ? '…' : <Check size={16}/>}</button>}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="notification-pagination">
            <span>Page {pagination.page || page} · {pagination.total || 0} notifications</span>
            <div>
              <button type="button" className="notification-action" disabled={page <= 1 || refreshing} onClick={() => setPage(value => Math.max(1, value - 1))}>Previous</button>
              <button type="button" className="notification-action" disabled={!pagination.hasMore || refreshing} onClick={() => setPage(value => value + 1)}>Next</button>
            </div>
          </div>
        </section>
        <p className="notification-footnote">Email delivery is managed separately. Reading an in-app notification does not cancel or change a payout, purchase or other account activity.</p>
      </main>
    </div>
  );
}
