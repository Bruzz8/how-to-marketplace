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

  useEffect(() => {
    let active = true;
    apiRequest('/api/admin/overview')
      .then(result => { if (active) { setData(result); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message); setStatus(err.status === 403 ? 'forbidden' : 'error'); } });
    return () => { active = false; };
  }, []);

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
    <aside className="workspace-sidebar"><Link className="workspace-brand" to="/">HOW TO<span>?</span></Link><span className="workspace-kicker">ADMINISTRATION</span><nav><a className="active" href="#overview"><LayoutDashboard size={17}/> Overview</a>{permissions.includes('creators.review') && <a href="#creators"><Users size={17}/> Creators</a>}{permissions.includes('products.moderate') && <a href="#products"><BookOpen size={17}/> Content review</a>}{permissions.includes('orders.read') && <a href="#orders"><CreditCard size={17}/> Orders</a>}{canSeeSupport && <a href="#support"><Headset size={17}/> Support</a>}{canSeeAudit && <a href="#audit"><Activity size={17}/> Audit trail</a>}</nav><button onClick={signOut} className="workspace-logout"><LogOut size={16}/> Sign out</button></aside>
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
