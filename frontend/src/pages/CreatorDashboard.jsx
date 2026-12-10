import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { Activity, BookOpen, CircleDollarSign, Clock3, LogOut, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { authClient } from '../lib/auth';
import { formatMinorAmount } from '../lib/money';

const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());

export default function CreatorDashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const [showMonetizationNotice, setShowMonetizationNotice] = useState(Boolean(location.state?.showMonetizationNotice));
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    if (refreshKey > 0) setRefreshing(true);
    apiRequest('/api/creators/dashboard')
      .then(result => { if (active) { setData(result); setStatus('ready'); } })
      .catch(err => { if (active) { setError(err.message); setStatus(err.status === 403 ? 'forbidden' : 'error'); } })
      .finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [refreshKey]);

  async function signOut() {
    await authClient?.signOut();
    window.location.assign('/');
  }

  if (status === 'loading') return <div className="workspace-loading">Preparing your creator workspace…</div>;
  if (status === 'forbidden') return <main className="workspace-message"><ShieldCheck size={32}/><h1>Creator access required</h1><p>Sign in with an approved creator account or submit a creator application first.</p><Link to="/creator/onboarding">Apply to become a creator</Link></main>;
  if (status === 'error') return <main className="workspace-message"><h1>Creator workspace unavailable</h1><p>{error}</p><button className="button button-primary" onClick={() => window.location.reload()}>Try again</button></main>;

  const creator = data.creator;
  const metrics = data.metrics || {};
  return <div className="workspace-shell">
    <aside className="workspace-sidebar"><Link className="workspace-brand" to="/"><img src="/brand/how-to-logo.webp" alt="" aria-hidden="true" /><span>HOW TO<span>?</span></span></Link><span className="workspace-kicker">CREATOR STUDIO</span><nav><a className="active" href="#overview"><Activity size={17}/> Overview</a><a href="#products"><BookOpen size={17}/> My tutorials</a><a href="#earnings"><CircleDollarSign size={17}/> Earnings</a><a href="#payouts"><Clock3 size={17}/> Payout history</a></nav><button onClick={signOut} className="workspace-logout"><LogOut size={16}/> Sign out</button></aside>
    <main className="workspace-main" id="overview">
      <header className="workspace-topbar"><div><span className="workspace-kicker">CREATOR STUDIO</span><h1>Welcome, {creator.public_name}</h1><p>Your content, performance and creator finances in one place.</p>{data.generatedAt && <small className="workspace-updated">Last updated {new Date(data.generatedAt).toLocaleString()}</small>}</div><div className="workspace-topbar-actions"><span className={'workspace-status status-' + creator.status}>{label(creator.status)}</span><button className="workspace-refresh" type="button" onClick={() => setRefreshKey(value => value + 1)} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh data'}</button></div></header>
      <div className="workspace-notice"><ShieldCheck size={18}/><div><strong>Creator monetization is coming soon.</strong><p>Your application status is {label(creator.status).toLowerCase()}. Once your creator application is approved, you can prepare products and save drafts. Publishing and sales will remain disabled until creator payments and payouts are ready. We will notify you when monetization launches.</p></div></div>
      {showMonetizationNotice && <div className="creator-monetization-modal" role="dialog" aria-modal="true" aria-labelledby="creator-monetization-title"><div className="creator-monetization-modal-card"><span className="workspace-kicker">CREATOR PROGRAMME UPDATE</span><h2 id="creator-monetization-title">Creator monetization is coming soon!</h2><p>You can register and prepare your products, upload content and save drafts. Publishing and earning from creator products will be enabled once our creator payment and payout system is ready. We will notify you when it launches.</p><button className="button button-primary" type="button" onClick={() => { setShowMonetizationNotice(false); navigate(location.pathname, { replace: true, state: {} }); }}>Continue to Creator Studio</button></div></div>}
      <section className="workspace-grid">
        <article className="workspace-panel" id="products"><span className="workspace-kicker">YOUR CATALOGUE</span><h2>Tutorials</h2>{(metrics.products || []).length ? metrics.products.map((row,i)=><div className="workspace-data-row" key={row.moderation_status + row.publication_status + i}><span>{label(row.moderation_status)} · {label(row.publication_status)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">Create tutorials, organise lessons and prepare your learning content.</p>}{creator.status === 'approved' ? <Link className="button button-primary" to="/studio">Open Studio</Link> : <p className="workspace-empty">The tutorial workspace will unlock after your creator application is approved.</p>}</article>
        <article className="workspace-panel" id="earnings"><span className="workspace-kicker">SALES PERFORMANCE</span><h2>Gross creator sales</h2>{(metrics.sales || []).length ? metrics.sales.map(row=><div className="workspace-data-row" key={row.currency_code}><span>{row.items_sold} gross item sales · {row.currency_code}</span><strong>{formatMinorAmount(row.creator_share_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">No paid sales have been recorded yet.</p>}</article>
        <article className="workspace-panel"><span className="workspace-kicker">LEDGER BALANCES</span><h2>Earnings by currency</h2>{(metrics.balances || []).length ? metrics.balances.map(row=><div className="workspace-data-row" key={row.currency_code + row.account_purpose}><span>{label(row.account_purpose)} · {row.currency_code}</span><strong>{formatMinorAmount(row.balance_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">Balances will appear when verified sales are posted to your financial ledger.</p>}</article>
        <article className="workspace-panel" id="payouts"><span className="workspace-kicker">PAYOUT HISTORY</span><h2>Withdrawals and weekly payouts</h2>{(metrics.payouts || []).length ? metrics.payouts.map((row,i)=><div className="workspace-data-row" key={row.currency_code + row.status + row.request_type + i}><span>{label(row.request_type)} · {label(row.status)} · {row.currency_code}</span><strong>{row.count} · {formatMinorAmount(row.amount_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">No payout requests yet. Available earnings and minimum payout rules will be checked by the server when withdrawals are enabled.</p>}</article>
      </section>
      <p className="workspace-footnote">Gross sales include orders later partially or fully refunded; successful refunds are reflected separately in the financial ledger. Currency totals are kept separate and are never combined into misleading cross-currency figures.</p>
    </main>
  </div>;
}
