import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bell, Check, CheckCheck, Inbox, {t('notifications.refresh')}Cw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

function formatDate(value, locale = 'en', timezone = 'UTC') {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timezone,
  }).format(date);
}

function safeActionPath(value) {
  const path = String(value || '').trim();
  return path.startsWith('/') && !path.startsWith('//') ? path : '';
}

export default function NotificationCenterPage() {
  const { t, locale, timezone } = useLanguage();
  const [notifications, set{t('notifications.title')}] = useState([]);
  const [{t('notifications.unread')}Count, setUnreadCount] = useState(0);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, {t('notifications.total')}: 0, hasMore: false });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, set{t('notifications.refreshing')}] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');

  const load{t('notifications.title')} = useCallback(async (requestedPage = 1) => {
    setError('');
    set{t('notifications.refreshing')}(true);
    try {
      const result = await apiRequest('/api/notifications?page=' + requestedPage + '&pageSize=20');
      set{t('notifications.title')}(Array.isArray(result.notifications) ? result.notifications : []);
      setUnreadCount(Number(result.{t('notifications.unread')}Count || 0));
      setPagination(result.pagination || { page: requestedPage, pageSize: 20, {t('notifications.total')}: 0, hasMore: false });
    } catch (err) {
      setError(err.message || 'Your notifications could not be loaded.');
    } finally {
      setLoading(false);
      set{t('notifications.refreshing')}(false);
    }
  }, []);

  useEffect(() => { load{t('notifications.title')}(page); }, [load{t('notifications.title')}, page]);

  async function markRead(notification) {
    if (notification.read_at || busyId) return;
    setBusyId(notification.id);
    setError('');
    try {
      await apiRequest('/api/notifications/' + notification.id + '/read', { method: 'PATCH' });
      set{t('notifications.title')}(current => current.map(item => item.id === notification.id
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
    if (!{t('notifications.unread')}Count || markingAll) return;
    setMarkingAll(true);
    setError('');
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      const readAt = new Date().toISOString();
      set{t('notifications.title')}(current => current.map(item => item.read_at ? item : { ...item, read_at: readAt }));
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
        <div className="notification-header-actions"><LanguageSwitcher/><Link className="notification-account-link" to="/account">{t('nav.myAccount')}</Link></div>
      </header>
      <main id="main-content" tabIndex="-1" className="notification-main">
        <Link className="notification-back" to="/account"><ArrowLeft size={16}/> {t('notifications.backAccount')}</Link>
        <div className="notification-heading">
          <div>
            <span className="workspace-kicker">{t('notifications.eyebrow')}</span>
            <h1>{t('notifications.title')}</h1>
            <p>{t('notifications.subtitle')}</p>
          </div>
          <div className="notification-count" aria-live="polite">
            <strong>{{t('notifications.unread')}Count}</strong>
            <span>{t('notifications.unread')}</span>
          </div>
        </div>
        <section className="notification-panel" aria-label="Your notifications">
          <div className="notification-toolbar">
            <div><strong>{t('notifications.recent')}</strong><span>{pagination.total} {t('notifications.total')}</span></div>
            <div className="notification-toolbar-actions">
              <button className="notification-action" type="button" onClick={() => load{t('notifications.title')}(page)} disabled={refreshing}>
                <RefreshCw size={15}/> {refreshing ? t('notifications.refreshing') : t('notifications.refresh')}
              </button>
              <button className="notification-action notification-action-primary" type="button" onClick={markAllRead} disabled={!{t('notifications.unread')}Count || markingAll}>
                <CheckCheck size={15}/> {markingAll ? t('notifications.updating') : t('notifications.markAll')}
              </button>
            </div>
          </div>
          {error && <p className="notification-error" role="alert">{error}{/access token|sign in|authentication/i.test(error) ? <> <Link to="/sign-in">Sign in again</Link>.</> : null}</p>}
          {loading ? (
            <div className="notification-state" role="status"><span className="loader"/><p>{t('notifications.loading')}</p></div>
          ) : notifications.length === 0 ? (
            <div className="notification-state"><span className="notification-empty-icon"><Inbox size={27}/></span><h2>{t('notifications.emptyTitle')}</h2><p>{t('notifications.emptyDesc')}</p></div>
          ) : (
            <ul className="notification-list">
              {notifications.map(notification => {
                const actionPath = safeActionPath(notification.action_url);
                return (
                  <li key={notification.id} className={'notification-item' + (notification.read_at ? ' is-read' : ' is-{t('notifications.unread')}')}>
                    <span className="notification-item-icon"><Bell size={17}/></span>
                    <div className="notification-item-content">
                      <div className="notification-item-topline">
                        <strong>{notification.title}</strong>
                        {!notification.read_at && <span className="notification-{t('notifications.unread')}-label">{t('notifications.new')}</span>}
                      </div>
                      <p>{notification.message}</p>
                      <time dateTime={notification.created_at}>{formatDate(notification.created_at, locale, timezone)}</time>
                      {actionPath && <Link className="notification-open-link" to={actionPath}>{t('notifications.open')} <ArrowLeft size={13}/></Link>}
                    </div>
                    {!notification.read_at && <button className="notification-read-button" type="button" onClick={() => markRead(notification)} disabled={busyId === notification.id} aria-label={'Mark as read: ' + notification.title} title="Mark as read">{busyId === notification.id ? '…' : <Check size={16}/>}</button>}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="notification-pagination">
            <span>{t('notifications.page')} {pagination.page || page} · {pagination.total || 0} {t('notifications.items')}</span>
            <div>
              <button type="button" className="notification-action" disabled={page <= 1 || refreshing} onClick={() => setPage(value => Math.max(1, value - 1))}>{t('notifications.previous')}</button>
              <button type="button" className="notification-action" disabled={!pagination.hasMore || refreshing} onClick={() => setPage(value => value + 1)}>{t('notifications.next')}</button>
            </div>
          </div>
        </section>
        <p className="notification-footnote">{t('notifications.footnote')}</p>
      </main>
    </div>
  );
}
