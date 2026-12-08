import { useEffect, useMemo, useState } from 'react';
import { Inbox, RefreshCw, Send, MessageSquareText } from 'lucide-react';
import { apiRequest } from '../lib/api';

const statusLabel = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());

export default function SupportInbox() {
  const [tickets, setTickets] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [conversation, setConversation] = useState(null);
  const [reply, setReply] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadTickets(preferredId = selectedId) {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest('/api/support/admin/tickets');
      const next = result.tickets || [];
      setTickets(next);
      const activeId = next.some(ticket => ticket.id === preferredId) ? preferredId : (next[0]?.id || '');
      setSelectedId(activeId);
      if (activeId) {
        const detail = await apiRequest(`/api/support/admin/tickets/${activeId}`);
        setConversation(detail);
      } else {
        setConversation(null);
      }
    } catch (err) {
      setError(err.message || 'The product request inbox could not be loaded.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadTickets(''); }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return tickets;
    return tickets.filter(ticket => [ticket.ticket_reference, ticket.customer_name, ticket.customer_email, ticket.subject, ticket.latest_message].some(value => String(value || '').toLowerCase().includes(term)));
  }, [tickets, search]);

  async function openTicket(id) {
    setSelectedId(id);
    setNotice('');
    setError('');
    try {
      const detail = await apiRequest(`/api/support/admin/tickets/${id}`);
      setConversation(detail);
    } catch (err) {
      setError(err.message || 'This request could not be opened.');
    }
  }

  async function sendReply(event) {
    event.preventDefault();
    if (!selectedId || reply.trim().length < 2) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/support/admin/tickets/${selectedId}/replies`, {
        method: 'POST',
        body: JSON.stringify({ message: reply.trim() }),
      });
      setReply('');
      setNotice('Reply saved to the administrative conversation.');
      await loadTickets(selectedId);
    } catch (err) {
      setError(err.message || 'Your reply could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(status) {
    if (!selectedId) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/support/admin/tickets/${selectedId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNotice(`Request marked ${statusLabel(status).toLowerCase()}.`);
      await loadTickets(selectedId);
    } catch (err) {
      setError(err.message || 'The request status could not be changed.');
    } finally {
      setBusy(false);
    }
  }

  const ticket = conversation?.ticket;
  const messages = conversation?.messages || [];
  const openCount = tickets.filter(item => ['open', 'in_progress'].includes(item.status)).length;

  return <section className="workspace-panel request-inbox" id="support-inbox">
    <div className="workspace-panel-heading">
      <div><span className="workspace-kicker">VOICE OF THE CUSTOMER</span><h2>Product request inbox</h2><p>Private customer ideas delivered to YB TECH COMPANY administration.</p></div>
      <div className="request-inbox-heading-actions"><span className="request-inbox-count">{openCount} open</span><button type="button" className="workspace-refresh" onClick={() => loadTickets()} disabled={loading}><RefreshCw size={14}/> Refresh</button></div>
    </div>
    {error && <p className="workspace-feedback error" role="alert">{error}</p>}
    {notice && <p className="workspace-feedback success" role="status">{notice}</p>}
    {loading && !tickets.length ? <p className="workspace-empty">Loading customer requests…</p> :
      <div className="request-inbox-layout">
        <aside className="request-inbox-list" aria-label="Customer product requests">
          <label className="request-inbox-search">Search requests<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Name, email or topic"/></label>
          {filtered.length ? filtered.map(item => <button type="button" key={item.id} onClick={() => openTicket(item.id)} className={`request-inbox-item ${selectedId === item.id ? 'selected' : ''}`}>
            <span className="request-inbox-item-top"><strong>{item.subject}</strong><small>{statusLabel(item.status)}</small></span>
            <span>{item.customer_name || 'Customer'} · {item.customer_email}</span>
            <small>{item.ticket_reference} · {new Date(item.created_at).toLocaleDateString()}</small>
            <p>{item.latest_message || 'No message preview available.'}</p>
          </button>) : <p className="workspace-empty">No product requests match this search.</p>}
        </aside>
        <div className="request-inbox-thread">
          {ticket ? <>
            <div className="request-thread-header">
              <div><span className="workspace-kicker">{ticket.ticket_reference}</span><h3>{ticket.subject}</h3><p>{ticket.customer_name} · <a href={`mailto:${ticket.customer_email}`}>{ticket.customer_email}</a></p></div>
              <select aria-label="Request status" value={ticket.status} disabled={busy} onChange={event => changeStatus(event.target.value)}>
                {['open','in_progress','waiting_for_customer','resolved','closed'].map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}
              </select>
            </div>
            <div className="request-thread-messages">
              {messages.map(message => <article key={message.id} className={`request-thread-message ${message.sender_type === 'support' ? 'from-support' : 'from-customer'}`}>
                <div><strong>{message.is_internal_note ? 'Private admin note' : (message.sender_type === 'support' ? 'HOW TO? team' : (ticket.customer_name || 'Customer'))}</strong><time>{new Date(message.created_at).toLocaleString()}</time></div>
                <p>{message.message}</p>
              </article>)}
            </div>
            <form className="request-thread-reply" onSubmit={sendReply}>
              <label htmlFor="request-admin-reply">Private internal note</label>
              <textarea id="request-admin-reply" rows={3} value={reply} onChange={event => setReply(event.target.value)} maxLength={5000} placeholder="Add a private note for the HOW TO? admin team… "/>
              <button className="button button-primary" type="submit" disabled={busy || reply.trim().length < 2}>{busy ? 'Saving…' : 'Save internal note'} <Send size={15}/></button>
              <small>Notes are visible only to authorized HOW TO? administrators. They are not sent to customers or creators.</small>
            </form>
          </> : <div className="request-inbox-empty"><Inbox size={28}/><h3>Select a product request</h3><p>Customer ideas and follow-up messages will appear here. Creators cannot access this inbox.</p></div>}
        </div>
      </div>
    }
  </section>;
}
