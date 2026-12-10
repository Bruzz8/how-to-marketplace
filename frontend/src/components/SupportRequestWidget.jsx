import { useState } from 'react';
import { MessageCircle, Send, X, CheckCircle2 } from 'lucide-react';
import { validateEmail } from '../lib/api';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function SupportRequestWidget() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '', website: '' });

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const checkedEmail = await validateEmail(form.email);
      const response = await fetch(`${API_BASE_URL}/api/support/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...form, email: checkedEmail }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) throw new Error(payload.message || 'Your request could not be sent.');
      setReceipt(payload.request || { ticket_reference: 'Received' });
      setForm({ name: '', email: '', subject: '', message: '', website: '' });
    } catch (err) {
      setError(err.message || 'We could not send your request. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button className="request-chat-trigger" type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-controls="product-request-panel">
      {open ? <X size={19} /> : <MessageCircle size={19} />}
      <span>{open ? 'Close' : 'Request a product'}</span>
    </button>
    {open && <section className="request-chat-panel" id="product-request-panel" role="dialog" aria-modal="false" aria-labelledby="product-request-title">
      <header className="request-chat-header">
        <div><span className="request-chat-eyebrow">YOUR IDEAS MATTER</span><h2 id="product-request-title">What should we create next?</h2><p>Tell the HOW TO? team what guide, tutorial or e-book would help you.</p></div>
        <button type="button" className="request-chat-close" aria-label="Close product request" onClick={() => setOpen(false)}><X size={18}/></button>
      </header>
      {receipt ? <div className="request-chat-success" role="status"><CheckCircle2 size={26}/><h3>Request received</h3><p>Your idea has been sent privately to the HOW TO? team.</p><strong>Reference: {receipt.ticket_reference}</strong><button type="button" className="button button-secondary" onClick={() => setReceipt(null)}>Send another idea</button></div> :
        <form className="request-chat-form" onSubmit={submit}>
          {error && <p className="request-chat-error" role="alert">{error}</p>}
          <label>Your name<input value={form.name} onChange={event => update('name', event.target.value)} minLength={2} maxLength={160} autoComplete="name" required placeholder="Your name"/></label>
          <label>Email address<input type="email" value={form.email} onChange={event => update('email', event.target.value)} maxLength={254} autoComplete="email" required placeholder="you@example.com"/></label>
          <label>What would you like us to create?<input value={form.subject} onChange={event => update('subject', event.target.value)} minLength={4} maxLength={180} required placeholder="e.g. How to make a bed professionally"/></label>
          <label>Tell us a little more<textarea value={form.message} onChange={event => update('message', event.target.value)} minLength={10} maxLength={5000} rows={4} required placeholder="Describe what you would like to learn…"/></label>
          <label className="request-chat-honeypot" aria-hidden="true">Website<input tabIndex="-1" autoComplete="off" value={form.website} onChange={event => update('website', event.target.value)}/></label>
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Sending request…' : 'Send product idea'} <Send size={16}/></button>
          <small>Your request goes to HOW TO? administration, not individual creators.</small>
        </form>
      }
    </section>}
  </>;
}
