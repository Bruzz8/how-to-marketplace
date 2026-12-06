import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const CATEGORIES = [
  ['general', 'support.general'], ['payment', 'support.payment'], ['billing_question', 'support.billingQuestion'],
  ['purchase_access', 'support.purchaseAccess'], ['purchase_dispute', 'support.purchaseDispute'],
  ['tutorial_content', 'support.tutorialContent'], ['creator_account', 'support.creatorAccount'],
  ['technical_issue', 'support.technicalIssue'], ['other', 'support.other'],
];
const STATUS_KEYS = { open: 'support.ticketOpen', in_progress: 'support.ticketInProgress', waiting_for_customer: 'support.ticketWaiting', resolved: 'support.ticketResolved', closed: 'support.ticketClosed' };
const PRIORITY_KEYS = { low: 'support.priorityLow', normal: 'support.priorityNormal', high: 'support.priorityHigh', urgent: 'support.priorityUrgent' };

async function customerRequest(path, options = {}) {
  const response = await fetch('/api/customer-access/support' + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'Support request failed.');
  return payload;
}

export default function SupportPage() {
  const { t, locale } = useLanguage();
  const { reference } = useParams();
  const [tickets, setTickets] = useState([]);
  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('general');
  const [orderReference, setOrderReference] = useState('');
  const [initialMessage, setInitialMessage] = useState('');
  const [reply, setReply] = useState('');

  async function load() {
    try {
      if (reference) {
        const result = await customerRequest('/tickets/' + encodeURIComponent(reference));
        setTicket(result.ticket); setMessages(result.messages || []);
      } else {
        const result = await customerRequest('/tickets');
        setTickets(result.tickets || []);
      }
      setStatus('ready'); setError('');
    } catch (err) { setError(err.message); setStatus(err.message.includes('verified') || err.message.includes('access link') ? 'signed-out' : 'error'); }
  }

  useEffect(() => { let active = true; load().then(() => { if (!active) return; }); return () => { active = false; }; }, [reference]);

  async function createTicket(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const result = await customerRequest('/tickets', {
        method: 'POST',
        body: JSON.stringify({ subject, category, orderReference: orderReference.trim() || undefined, message: initialMessage }),
      });
      setNotice(t('support.ticketCreated') + ' ' + result.ticket.ticket_reference);
      setSubject(''); setOrderReference(''); setInitialMessage('');
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function sendReply(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await customerRequest('/tickets/' + encodeURIComponent(reference) + '/messages', {
        method: 'POST', body: JSON.stringify({ message: reply }),
      });
      setReply(''); setNotice(t('support.messageSent')); await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 980, margin: '0 auto', padding: '36px 22px 80px' }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><Link to="/" style={{ color: '#2458ae', fontWeight: 700 }}>{t('support.home')}</Link><LanguageSwitcher /></div>
      <Link to="/library" style={{ color: '#2458ae' }}>{t('support.library')}</Link>
    </header>
    <h1 style={{ color: '#10243e' }}>{t('support.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.7 }}>{t('support.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {status === 'loading' && <p role="status">{t('support.loading')}</p>}
    {status === 'signed-out' && <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 22 }}>
      <h2>{t('support.verifyEmail')}</h2><p>{t('support.verifyDescription')}</p><Link to="/access" className="button button-primary">{t('support.openAccess')}</Link>
    </section>}
    {reference && ticket && status === 'ready' && <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 22, marginTop: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><h2>{ticket.subject}</h2><strong>{ticket.ticket_reference} · {t(STATUS_KEYS[ticket.status] || 'support.ticketOpen')}</strong></div>
      <p style={{ color: '#65748b' }}>{ticket.category.replaceAll('_', ' ')} · {t('support.created')} {new Date(ticket.created_at).toLocaleString(locale)}</p>
      <div style={{ display: 'grid', gap: 12, margin: '20px 0' }}>
        {messages.map((message, index) => <article key={message.created_at + index} style={{ padding: 14, borderRadius: 12, background: message.sender_type === 'support' ? '#f2f6fc' : '#f7f9fc' }}>
          <strong>{message.sender_type === 'support' ? t('support.brandSupport') : t('support.you')}</strong><small style={{ display: 'block', color: '#65748b' }}>{new Date(message.created_at).toLocaleString(locale)}</small>
          <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{message.message}</p>
        </article>)}
      </div>
      {ticket.status !== 'closed' ? <form onSubmit={sendReply} style={{ display: 'grid', gap: 10 }}>
        <label htmlFor="support-reply">{t('support.yourReply')}</label><textarea id="support-reply" value={reply} onChange={e => setReply(e.target.value)} minLength={2} maxLength={10000} rows={4} required/>
        <button type="submit" disabled={busy || reply.trim().length < 2}>{busy ? t('support.sending') : t('support.sendReply')}</button>
      </form> : <p>{t('support.closedTicket')}</p>}
      <p><Link to="/support">{t('support.allTickets')}</Link></p>
    </section>}
    {!reference && status === 'ready' && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 20, marginTop: 18 }}>
      <section aria-label={t('support.createTicket')} style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>{t('support.createTicket')}</h2>
        <form onSubmit={createTicket} style={{ display: 'grid', gap: 10 }}>
          <label htmlFor="support-subject">{t('support.subject')}</label><input id="support-subject" value={subject} onChange={e => setSubject(e.target.value)} minLength={3} maxLength={220} required/>
          <label htmlFor="support-category">{t('support.category')}</label><select id="support-category" value={category} onChange={e => setCategory(e.target.value)}>{CATEGORIES.map(([value,label]) => <option key={value} value={value}>{t(label)}</option>)}</select>
          <label htmlFor="support-order">{t('support.orderReference')}</label><input id="support-order" value={orderReference} onChange={e => setOrderReference(e.target.value)} maxLength={80} placeholder={t('support.supportOrderPlaceholder')}/>
          <label htmlFor="support-message">{t('support.describe')}</label><textarea id="support-message" value={initialMessage} onChange={e => setInitialMessage(e.target.value)} minLength={10} maxLength={10000} rows={5} required/>
          <button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create ticket'}</button>
        </form>
      </section>
      <section aria-label={t('support.yourTickets')} style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>{t('support.yourTickets')}</h2>
        {tickets.length ? tickets.map(item => <article key={item.id} style={{ borderTop: '1px solid #e6ebf2', padding: '12px 0' }}>
          <Link to={'/support/' + item.ticket_reference} style={{ color: '#2458ae', fontWeight: 700 }}>{item.subject}</Link>
          <p style={{ color: '#65748b', margin: '4px 0' }}>{item.ticket_reference} · {t(STATUS_KEYS[item.status] || 'support.ticketOpen')} · {t(PRIORITY_KEYS[item.priority] || 'support.priorityNormal')}</p>
          {item.latest_message && <p style={{ margin: 0 }}>{item.latest_message}</p>}
        </article>) : <p style={{ color: '#65748b' }}>{t('support.noTickets')}</p>}
      </section>
    </div>}
  </main>;
}
