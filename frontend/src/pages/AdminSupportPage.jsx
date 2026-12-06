import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const STATUSES = ['open', 'in_progress', 'waiting_for_customer', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const STATUS_KEYS = { open: 'supportAdmin.open', in_progress: 'supportAdmin.inProgress', waiting_for_customer: 'supportAdmin.waiting', resolved: 'supportAdmin.resolved', closed: 'supportAdmin.closed' };
const PRIORITY_KEYS = { low: 'supportAdmin.low', normal: 'supportAdmin.normal', high: 'supportAdmin.high', urgent: 'supportAdmin.urgent' };

export default function AdminSupportPage() {
  const { t, locale } = useLanguage();
  const [tickets, setTickets] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [priority, setPriority] = useState('normal');
  const [ticketStatus, setTicketStatus] = useState('open');
  const [message, setMessage] = useState('');
  const [internalNote, setInternalNote] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPurchases, setCustomerPurchases] = useState([]);
  const [accessSessions, setAccessSessions] = useState({});
  const [accessReason, setAccessReason] = useState('');
  const [accessBusy, setAccessBusy] = useState('');
  const [notice, setNotice] = useState('');

  async function loadQueue() {
    const result = await apiRequest('/api/admin/support/tickets' + (statusFilter ? '?status=' + encodeURIComponent(statusFilter) : ''));
    setTickets(result.tickets || []);
  }

  async function loadDetail(id) {
    const result = await apiRequest('/api/admin/support/tickets/' + id);
    setDetail(result.ticket);
    setMessages(result.messages || []);
    setPriority(result.ticket.priority);
    setTicketStatus(result.ticket.status);
  }

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    apiRequest('/api/admin/support/tickets' + (statusFilter ? '?status=' + encodeURIComponent(statusFilter) : ''))
      .then(result => { if (active) setTickets(result.tickets || []); })
      .catch(err => { if (active) setError(err.message || t('supportAdmin.loadError')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter]);

  async function selectTicket(id) {
    setSelectedId(id); setBusy(true); setError(''); setNotice('');
    try { await loadDetail(id); }
    catch (err) { setError(err.message || t('supportAdmin.detailError')); }
    finally { setBusy(false); }
  }

  async function saveTicket(event) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/support/tickets/' + detail.id, {
        method: 'PATCH', body: JSON.stringify({ status: ticketStatus, priority }),
      });
      setNotice(t('supportAdmin.updated'));
      await loadDetail(detail.id); await loadQueue();
    } catch (err) { setError(err.message || t('supportAdmin.updateError')); }
    finally { setBusy(false); }
  }

  async function lookupCustomerAccess(event) {
    event.preventDefault(); setAccessBusy('lookup'); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/customer-access/purchases?email=' + encodeURIComponent(customerEmail.trim()));
      setCustomerPurchases(result.purchases || []);
      setAccessSessions({});
      if (!result.purchases?.length) setNotice(t('supportAdmin.noPurchases'));
    } catch (err) { setError(err.message || t('supportAdmin.lookupError')); }
    finally { setAccessBusy(''); }
  }

  async function loadAccessSessions(purchaseId) {
    setAccessBusy(purchaseId); setError('');
    try {
      const result = await apiRequest('/api/admin/customer-access/purchases/' + purchaseId + '/sessions');
      setAccessSessions(current => ({ ...current, [purchaseId]: result.sessions || [] }));
    } catch (err) { setError(err.message || t('supportAdmin.sessionsError')); }
    finally { setAccessBusy(''); }
  }

  async function performAccessAction(purchaseId, action) {
    const reason = accessReason.trim();
    if (reason.length < 5) { setError(t('supportAdmin.reasonError')); return; }
    setAccessBusy(purchaseId); setError(''); setNotice('');
    try {
      const result = await apiRequest('/api/admin/customer-access/purchases/' + purchaseId + '/' + action, {
        method: 'POST', body: JSON.stringify({ reason }),
      });
      setNotice(result.message || (action === 'recover' ? t('supportAdmin.accessQueued') : t('supportAdmin.sessionsRevoked')));
      if (action === 'revoke-sessions') await loadAccessSessions(purchaseId);
    } catch (err) { setError(err.message || t('supportAdmin.accessActionError')); }
    finally { setAccessBusy(''); }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/support/tickets/' + detail.id + '/messages', {
        method: 'POST', body: JSON.stringify({ message, isInternalNote: internalNote }),
      });
      setMessage(''); setNotice(internalNote ? t('supportAdmin.internalSaved') : t('supportAdmin.replySent'));
      await loadDetail(detail.id); await loadQueue();
    } catch (err) { setError(err.message || t('supportAdmin.messageError')); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '32px 20px 80px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}><Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>{t('supportAdmin.adminOverview')}</Link><LanguageSwitcher /></div>
    <h1 style={{ color: '#10243e' }}>{t('supportAdmin.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.6 }}>{t('supportAdmin.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 18, alignItems: 'start' }}>
      <section aria-label={t('supportAdmin.ticketQueue')} style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 16 }}>
        <label htmlFor="support-status-filter">{t('supportAdmin.filterStatus')}</label>
        <select id="support-status-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">{t('supportAdmin.allStatuses')}</option>{STATUSES.map(value => <option key={value} value={value}>{t(STATUS_KEYS[value] || 'supportAdmin.open')}</option>)}</select>
        {loading && <p role="status">{t('supportAdmin.loadingTickets')}</p>}
        {tickets.length ? tickets.map(item => <button key={item.id} type="button" onClick={() => selectTicket(item.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: 12, marginTop: 8, border: selectedId === item.id ? '2px solid #246bfd' : '1px solid #e6ebf2', borderRadius: 10, background: '#fff', color: '#10243e' }}>
          <strong>{item.subject}</strong><small style={{ display: 'block', color: '#65748b' }}>{item.ticket_reference} · {item.customer_email}</small>
          <small style={{ display: 'block', color: '#65748b' }}>{item.category.replaceAll('_', ' ')} · {t(PRIORITY_KEYS[item.priority] || 'supportAdmin.normal')} · {t(STATUS_KEYS[item.status] || 'supportAdmin.open')}</small>
          {item.order_reference && <small style={{ display: 'block' }}>{t('supportAdmin.order')}: {item.order_reference}</small>}
        </button>) : !loading ? <p>{t('supportAdmin.noTickets')}</p> : null}
      </section>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        {!detail ? <p>{t('supportAdmin.selectTicket')}</p> : <>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}><div><span style={{ color: '#65748b', fontSize: 12 }}>{t('supportAdmin.ticket')}</span><h2 style={{ color: '#10243e', margin: '4px 0' }}>{detail.subject}</h2><p>{detail.ticket_reference} · {detail.customer_email}</p></div><strong>{detail.category.replaceAll('_', ' ')}</strong></div>
          {detail.order_reference && <p>{t('supportAdmin.relatedOrder')}: {detail.order_reference}</p>}
          <form onSubmit={saveTicket} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'end', borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
            <label>{t('supportAdmin.status')}<select value={ticketStatus} onChange={e => setTicketStatus(e.target.value)}>{STATUSES.map(value => <option key={value} value={value}>{t(STATUS_KEYS[value] || 'supportAdmin.open')}</option>)}</select></label>
            <label>{t('supportAdmin.priority')}<select value={priority} onChange={e => setPriority(e.target.value)}>{PRIORITIES.map(value => <option key={value} value={value}>{t(PRIORITY_KEYS[value] || 'supportAdmin.normal')}</option>)}</select></label>
            <button type="submit" disabled={busy}>{t('supportAdmin.saveStatus')}</button>
          </form>
          <div style={{ display: 'grid', gap: 10, margin: '18px 0', maxHeight: 460, overflowY: 'auto' }}>
            {messages.map(item => <article key={item.id} style={{ padding: 12, borderRadius: 10, background: item.is_internal_note ? '#fff7e8' : '#f4f7fb' }}>
              <strong>{item.is_internal_note ? t('supportAdmin.internalNote') : item.sender_type === 'support' ? t('supportAdmin.supportAgent') : t('supportAdmin.customer')}</strong>
              <small style={{ display: 'block', color: '#65748b' }}>{new Date(item.created_at).toLocaleString(locale)}</small>
              <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{item.message}</p>
            </article>)}
          </div>
          <form onSubmit={sendMessage} style={{ display: 'grid', gap: 10, borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
            <label htmlFor="support-agent-message">{internalNote ? t('supportAdmin.internalNote') : t('supportAdmin.replyCustomer')}</label>
            <textarea id="support-agent-message" value={message} onChange={e => setMessage(e.target.value)} rows={4} maxLength={10000} minLength={2} required/>
            <label><input type="checkbox" checked={internalNote} onChange={e => setInternalNote(e.target.checked)}/>{t('supportAdmin.internalNoteHint')}</label>
            <button type="submit" disabled={busy || message.trim().length < 2}>{busy ? t('supportAdmin.sending') : internalNote ? t('supportAdmin.saveInternal') : t('supportAdmin.sendReply')}</button>
          </form>
        </>}
      </section>
    </div>
    <section aria-labelledby="customer-access-assistance-heading" style={{ marginTop: 24, border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
      <h2 id="customer-access-assistance-heading" style={{ color: '#10243e', marginTop: 0 }}>{t('supportAdmin.accessTitle')}</h2>
      <p style={{ color: '#65748b' }}>{t('supportAdmin.accessDescription')}</p>
      <form onSubmit={lookupCustomerAccess} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <label htmlFor="access-customer-email" style={{ position: 'absolute', left: '-9999px' }}>{t('supportAdmin.customerEmail')}</label>
        <input id="access-customer-email" type="email" value={customerEmail} onChange={e => setCustomerEmail(e.target.value)} placeholder={t('supportAdmin.customerEmailPlaceholder')} required/>
        <button type="submit" disabled={accessBusy === 'lookup'}>{accessBusy === 'lookup' ? t('supportAdmin.lookingUp') : t('supportAdmin.findPurchases')}</button>
      </form>
      <label htmlFor="access-action-reason" style={{ display: 'block', marginTop: 12 }}>{t('supportAdmin.accessReason')}</label>
      <textarea id="access-action-reason" rows={2} maxLength={1000} value={accessReason} onChange={e => setAccessReason(e.target.value)} placeholder={t('supportAdmin.accessReasonPlaceholder')}/>
      {customerPurchases.map(purchase => <article key={purchase.purchase_id} style={{ borderTop: '1px solid #e6ebf2', padding: '14px 0' }}>
        <strong>{purchase.product_title_snapshot} · {purchase.version_label_snapshot}</strong>
        <p style={{ color: '#65748b', margin: '4px 0' }}>{purchase.order_reference} · {purchase.order_status} · {t('supportAdmin.entitlement')}: {purchase.entitlement_status}</p>
        <p style={{ color: '#65748b', margin: '4px 0' }}>{purchase.customer_email} · {purchase.active_sessions} {t('supportAdmin.activeSessions')}{purchase.latest_session_expiry ? ' · ' + t('supportAdmin.expires') + ' ' + new Date(purchase.latest_session_expiry).toLocaleString(locale) : ''}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" disabled={Boolean(accessBusy)} onClick={() => loadAccessSessions(purchase.purchase_id)}>{t('supportAdmin.viewSessions')}</button>
          <button type="button" disabled={Boolean(accessBusy) || accessReason.trim().length < 5} onClick={() => performAccessAction(purchase.purchase_id, 'recover')}>{t('supportAdmin.reissueLink')}</button>
          <button type="button" disabled={Boolean(accessBusy) || accessReason.trim().length < 5} onClick={() => performAccessAction(purchase.purchase_id, 'revoke-sessions')}>{t('supportAdmin.revokeSessions')}</button>
        </div>
        {accessSessions[purchase.purchase_id] && <div style={{ marginTop: 10 }}>
          <strong>{t('supportAdmin.sessionHistory')}</strong>
          {accessSessions[purchase.purchase_id].map(session => <p key={session.id} style={{ color: '#65748b', fontSize: 13 }}>{t('supportAdmin.created')} {new Date(session.created_at).toLocaleString(locale)} · {session.revoked_at ? t('supportAdmin.revoked') + ' ' + new Date(session.revoked_at).toLocaleString(locale) : t('supportAdmin.activeUntil') + ' ' + new Date(session.expires_at).toLocaleString(locale)}</p>)}
        </div>}
      </article>)}
    </section>
  </main>;
}
