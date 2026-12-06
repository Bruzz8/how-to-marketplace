import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

const STATUSES = ['open', 'in_progress', 'waiting_for_customer', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

export default function AdminSupportPage() {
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
      .catch(err => { if (active) setError(err.message || 'Support queue could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter]);

  async function selectTicket(id) {
    setSelectedId(id); setBusy(true); setError(''); setNotice('');
    try { await loadDetail(id); }
    catch (err) { setError(err.message || 'Ticket detail could not be loaded.'); }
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
      setNotice('Ticket status and priority updated.');
      await loadDetail(detail.id); await loadQueue();
    } catch (err) { setError(err.message || 'Ticket could not be updated.'); }
    finally { setBusy(false); }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/support/tickets/' + detail.id + '/messages', {
        method: 'POST', body: JSON.stringify({ message, isInternalNote: internalNote }),
      });
      setMessage(''); setNotice(internalNote ? 'Internal note saved.' : 'Reply sent to customer.');
      await loadDetail(detail.id); await loadQueue();
    } catch (err) { setError(err.message || 'Message could not be sent.'); }
    finally { setBusy(false); }
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '32px 20px 80px' }}>
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <h1 style={{ color: '#10243e' }}>Customer support and disputes</h1>
    <p style={{ color: '#65748b', lineHeight: 1.6 }}>Manage complaints, purchase questions and dispute conversations. This workflow does not offer or process refunds. Internal notes are never shown to customers.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 18, alignItems: 'start' }}>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 16 }}>
        <label htmlFor="support-status-filter">Filter by status</label>
        <select id="support-status-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">All open and closed</option>{STATUSES.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select>
        {loading && <p role="status">Loading tickets…</p>}
        {tickets.length ? tickets.map(item => <button key={item.id} type="button" onClick={() => selectTicket(item.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: 12, marginTop: 8, border: selectedId === item.id ? '2px solid #246bfd' : '1px solid #e6ebf2', borderRadius: 10, background: '#fff', color: '#10243e' }}>
          <strong>{item.subject}</strong><small style={{ display: 'block', color: '#65748b' }}>{item.ticket_reference} · {item.customer_email}</small>
          <small style={{ display: 'block', color: '#65748b' }}>{item.category.replaceAll('_', ' ')} · {item.priority} · {item.status}</small>
          {item.order_reference && <small style={{ display: 'block' }}>Order: {item.order_reference}</small>}
        </button>) : !loading ? <p>No tickets match this filter.</p> : null}
      </section>
      <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 20 }}>
        {!detail ? <p>Select a ticket to review its conversation.</p> : <>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}><div><span style={{ color: '#65748b', fontSize: 12 }}>SUPPORT TICKET</span><h2 style={{ color: '#10243e', margin: '4px 0' }}>{detail.subject}</h2><p>{detail.ticket_reference} · {detail.customer_email}</p></div><strong>{detail.category.replaceAll('_', ' ')}</strong></div>
          {detail.order_reference && <p>Related order: {detail.order_reference}</p>}
          <form onSubmit={saveTicket} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'end', borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
            <label>Status<select value={ticketStatus} onChange={e => setTicketStatus(e.target.value)}>{STATUSES.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label>
            <label>Priority<select value={priority} onChange={e => setPriority(e.target.value)}>{PRIORITIES.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
            <button type="submit" disabled={busy}>Save status</button>
          </form>
          <div style={{ display: 'grid', gap: 10, margin: '18px 0', maxHeight: 460, overflowY: 'auto' }}>
            {messages.map(item => <article key={item.id} style={{ padding: 12, borderRadius: 10, background: item.is_internal_note ? '#fff7e8' : '#f4f7fb' }}>
              <strong>{item.is_internal_note ? 'Internal note' : item.sender_type === 'support' ? 'Support agent' : 'Customer'}</strong>
              <small style={{ display: 'block', color: '#65748b' }}>{new Date(item.created_at).toLocaleString()}</small>
              <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{item.message}</p>
            </article>)}
          </div>
          <form onSubmit={sendMessage} style={{ display: 'grid', gap: 10, borderTop: '1px solid #e6ebf2', paddingTop: 14 }}>
            <label htmlFor="support-agent-message">{internalNote ? 'Internal note' : 'Reply to customer'}</label>
            <textarea id="support-agent-message" value={message} onChange={e => setMessage(e.target.value)} rows={4} maxLength={10000} minLength={2} required/>
            <label><input type="checkbox" checked={internalNote} onChange={e => setInternalNote(e.target.checked)}/> Save as internal note (not visible to customer)</label>
            <button type="submit" disabled={busy || message.trim().length < 2}>{busy ? 'Sending…' : internalNote ? 'Save internal note' : 'Send customer reply'}</button>
          </form>
        </>}
      </section>
    </div>
  </main>;
}
