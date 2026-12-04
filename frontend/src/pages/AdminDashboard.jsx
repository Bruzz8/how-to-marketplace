import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Activity, BookOpen, CreditCard, Headset, LayoutDashboard, LogOut, ShieldCheck, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { authClient } from '../lib/auth';

const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
const count = rows => (rows || []).reduce((sum, row) => sum + Number(row.count || 0), 0);

function Metric({ icon: Icon, title, value, detail }) {
  return <article className="workspace-metric"><span className="workspace-metric-icon"><Icon size={19}/></span><div><span>{title}</span><strong>{value}</strong><small>{detail}</small></div></article>;
}

export default function AdminDashboard() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [applications, setApplications] = useState([]);
  const [reviewNotes, setReviewNotes] = useState({});
  const [reviewBusy, setReviewBusy] = useState('');
  const [reviewError, setReviewError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/api/admin/overview')
      .then(async result => {
        if (!active) return;
        setData(result);
        setStatus('ready');
        if (result.permissions?.includes('creators.review')) {
          try {
            const queue = await apiRequest('/api/admin/creators/applications');
            if (active) setApplications(queue.applications || []);
          } catch (err) {
            if (active) setReviewError(err.message || 'Creator applications could not be loaded.');
          }
        }
      })
      .catch(err => { if (active) { setError(err.message); setStatus(err.status === 403 ? 'forbidden' : 'error'); } });
    return () => { active = false; };
  }, []);

  async function reviewApplication(applicationId, decision) {
    const reason = (reviewNotes[applicationId] || '').trim();
    if (decision === 'rejected' && reason.length < 5) {
      setReviewError('Add a clear rejection reason of at least 5 characters before rejecting.');
      return;
    }

    setReviewError('');
    setReviewBusy(applicationId);
    try {
      const result = await apiRequest(`/api/admin/creators/applications/${applicationId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reason }),
      });
      setApplications(current => current.map(item =>
        item.id === applicationId ? { ...item, status: result.application.status } : item
      ));
      setReviewNotes(current => ({ ...current, [applicationId]: '' }));
    } catch (err) {
      setReviewError(err.message || 'The application could not be reviewed.');
    } finally {
      setReviewBusy('');
    }
  }

  async function signOut() {
    await authClient?.signOut();
    window.location.assign('/');
  }

  if (status === 'loading') return <div className="workspace-loading">Loading secure administration workspace…</div>;
  if (status === 'forbidden') return <main className="workspace-message"><ShieldCheck size={32}/><h1>Administrator access required</h1><p>This account does not have an administrative role. Access is granted by an authorized platform administrator.</p><Link to="/">Return to HOW TO?</Link></main>;
  if (status === 'error') return <main className="workspace-message"><h1>Admin workspace unavailable</h1><p>{error}</p><button className="button button-primary" onClick={() => window.location.reload()}>Try again</button></main>;

  const metrics = data.metrics || {};
  const permissions = data.permissions || [];
  const canSeeFinance = permissions.includes('finance.read') || permissions.includes('payments.read');
  const canSeeSupport = permissions.includes('support.manage');
  const canSeeAudit = permissions.includes('audit.read');

  return <div className="workspace-shell">
    <aside className="workspace-sidebar"><Link className="workspace-brand" to="/">HOW TO<span>?</span></Link><span className="workspace-kicker">ADMINISTRATION</span><nav><a className="active" href="#overview"><LayoutDashboard size={17}/> Overview</a>{permissions.includes('creators.review') && <a href="#creator-review"><Users size={17}/> Creators</a>}{permissions.includes('products.moderate') && <a href="#products"><BookOpen size={17}/> Content review</a>}{permissions.includes('orders.read') && <a href="#orders"><CreditCard size={17}/> Orders</a>}{canSeeSupport && <a href="#support"><Headset size={17}/> Support</a>}{canSeeAudit && <a href="#audit"><Activity size={17}/> Audit trail</a>}</nav><button onClick={signOut} className="workspace-logout"><LogOut size={16}/> Sign out</button></aside>
    <main className="workspace-main" id="overview">
      <header className="workspace-topbar"><div><span className="workspace-kicker">PLATFORM OPERATIONS</span><h1>Admin overview</h1><p>Live operational data from the HOW TO? database.</p></div><span className="workspace-live">Database-backed</span></header>
      <section className="workspace-metrics">
        <Metric icon={Users} title="Creator accounts" value={count(metrics.creators)} detail="Across all application statuses"/>
        <Metric icon={BookOpen} title="Tutorial products" value={count(metrics.products)} detail="Across moderation and publishing"/>
        <Metric icon={CreditCard} title="Orders" value={count(metrics.orders)} detail="Across all order statuses"/>
        {canSeeSupport && <Metric icon={Headset} title="Support tickets" value={count(metrics.supportTickets)} detail="Across all ticket statuses"/>}
      </section>
      <section className="workspace-grid">
        <article className="workspace-panel" id="creators"><div className="workspace-panel-heading"><div><span className="workspace-kicker">CREATOR OPERATIONS</span><h2>Creator applications</h2></div></div>{(metrics.creators || []).length ? metrics.creators.map(row => <div className="workspace-data-row" key={row.status}><span>{label(row.status)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">No creator records yet.</p>}</article>
        {permissions.includes('creators.review') && <article className="workspace-panel" id="creator-review">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">REVIEW WORKFLOW</span><h2>Applications awaiting review</h2></div><strong>{applications.filter(item => item.status === 'pending').length} pending</strong></div>
          {reviewError && <p className="workspace-empty" role="alert">{reviewError}</p>}
          {applications.filter(item => item.status === 'pending').length === 0
            ? <p className="workspace-empty">There are no creator applications awaiting review.</p>
            : applications.filter(item => item.status === 'pending').map(application => <div className="workspace-application" key={application.id}>
              <div className="workspace-data-row"><span><strong>{application.public_name}</strong><small>{application.email} · {application.country_code || 'Country not provided'}</small></span><small>{new Date(application.created_at).toLocaleDateString()}</small></div>
              {application.biography && <p>{application.biography}</p>}
              <label className="workspace-kicker" htmlFor={`review-note-${application.id}`}>Review note / rejection reason</label>
              <textarea id={`review-note-${application.id}`} rows="2" maxLength="2000" value={reviewNotes[application.id] || ''} onChange={event => setReviewNotes(current => ({ ...current, [application.id]: event.target.value }))} placeholder="Required when rejecting an application." />
              <div className="workspace-review-actions">
                <button className="button button-primary" disabled={Boolean(reviewBusy)} onClick={() => reviewApplication(application.id, 'approved')}>{reviewBusy === application.id ? 'Saving…' : 'Approve creator'}</button>
                <button className="button button-secondary" disabled={Boolean(reviewBusy)} onClick={() => reviewApplication(application.id, 'rejected')}>Reject application</button>
              </div>
            </div>)}
        </article>}
        <article className="workspace-panel" id="products"><div className="workspace-panel-heading"><div><span className="workspace-kicker">CATALOGUE HEALTH</span><h2>Content moderation</h2></div></div>{(metrics.products || []).length ? metrics.products.map((row,i) => <div className="workspace-data-row" key={row.moderation_status + row.publication_status + i}><span>{label(row.moderation_status)} · {label(row.publication_status)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">No products have been submitted yet.</p>}</article>
        {canSeeFinance && <article className="workspace-panel"><div className="workspace-panel-heading"><div><span className="workspace-kicker">FINANCIAL OPERATIONS</span><h2>Payment activity</h2></div></div>{(metrics.payments || []).length ? metrics.payments.map((row,i) => <div className="workspace-data-row" key={row.status + row.currency_code + i}><span>{label(row.status)} · {row.currency_code}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">No payment records yet.</p>}</article>}
        {canSeeFinance && <article className="workspace-panel"><div className="workspace-panel-heading"><div><span className="workspace-kicker">CREATOR FINANCES</span><h2>Payout queue</h2></div></div>{(metrics.payouts || []).length ? metrics.payouts.map((row,i) => <div className="workspace-data-row" key={row.status + row.currency_code + i}><span>{label(row.status)} · {row.currency_code}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">No payout records yet.</p>}</article>}
        {canSeeSupport && <article className="workspace-panel" id="support"><div className="workspace-panel-heading"><div><span className="workspace-kicker">CUSTOMER CARE</span><h2>Support workload</h2></div></div>{(metrics.supportTickets || []).length ? metrics.supportTickets.map((row,i) => <div className="workspace-data-row" key={row.status + row.priority + i}><span>{label(row.status)} · {label(row.priority)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">No support tickets yet.</p>}</article>}
        {permissions.includes('orders.read') && <article className="workspace-panel" id="orders"><div className="workspace-panel-heading"><div><span className="workspace-kicker">COMMERCE</span><h2>Recent orders</h2></div></div>{(data.recentOrders || []).length ? data.recentOrders.map(order => <div className="workspace-data-row" key={order.id}><span><strong>{order.order_reference}</strong><small>{order.customer_email} · {label(order.status)}</small></span><strong>{order.currency_code} {(Number(order.total_minor)/100).toFixed(2)}</strong></div>) : <p className="workspace-empty">No orders have been placed yet.</p>}</article>}
        {canSeeAudit && <article className="workspace-panel" id="audit"><div className="workspace-panel-heading"><div><span className="workspace-kicker">GOVERNANCE</span><h2>Recent audit activity</h2></div></div>{(data.recentAuditEvents || []).length ? data.recentAuditEvents.map(event => <div className="workspace-data-row" key={event.id}><span><strong>{label(event.action)}</strong><small>{event.actor_name || 'System'} · {event.entity_type}</small></span><small>{new Date(event.created_at).toLocaleString()}</small></div>) : <p className="workspace-empty">No audit events recorded yet.</p>}</article>}
      </section>
      <p className="workspace-footnote">Sensitive actions such as refunds, payout approvals and account suspensions will require dedicated permission checks, audit records and approval controls before execution.</p>
    </main>
  </div>;
}
