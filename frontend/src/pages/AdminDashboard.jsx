import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, BookOpen, CreditCard, Headset, LayoutDashboard, LogOut, ShieldCheck, Users, Settings } from 'lucide-react';
import { apiRequest } from '../lib/api';
import SupportInbox from '../components/SupportInbox';
import AdminUsersPanel from '../components/AdminUsersPanel';
import { authClient } from '../lib/auth';
import { formatMinorAmount } from '../lib/money';

const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
const count = rows => (rows || []).reduce((sum, row) => sum + Number(row.count || 0), 0);


const money = formatMinorAmount;

function FinancialAnalytics({ financial, payouts }) {
  const sales = financial?.paidSales || [];
  const shares = financial?.revenueShares || [];
  const refunds = financial?.refunds || [];
  const balances = financial?.ledgerBalances || [];
  const daily = financial?.dailyFinancials || [];
  const currencies = [...new Set([
    ...sales.map(row => row.currency_code),
    ...shares.map(row => row.currency_code),
    ...refunds.map(row => row.currency_code),
    ...balances.map(row => row.currency_code),
    ...daily.map(row => row.currency_code),
  ])].sort();
  const [chartCurrency, setChartCurrency] = useState(currencies[0] || '');
  const activeCurrency = currencies.includes(chartCurrency) ? chartCurrency : (currencies[0] || '');
  const byCurrency = currency => ({
    sale: sales.find(row => row.currency_code === currency) || {},
    share: shares.find(row => row.currency_code === currency) || {},
    refund: refunds.find(row => row.currency_code === currency) || {},
    accounts: balances.filter(row => row.currency_code === currency),
  });
  const purposeLabels = {
    creator_pending: 'Creator pending', creator_available: 'Creator available',
    creator_reserved: 'Creator reserved', creator_paid: 'Creator paid',
    platform_commission: 'Platform commission', payment_clearing: 'Payment clearing',
    platform_cash: 'Platform cash', refunds: 'Refund liability', payout_clearing: 'Payout clearing',
  };
  const active = byCurrency(activeCurrency);
  const chartRows = daily.filter(row => row.currency_code === activeCurrency).sort((a,b) => String(a.day).localeCompare(String(b.day)));
  const chartSeries = [
    { key: 'gross_sales_minor', label: 'Gross sales', color: '#42a5ff' },
    { key: 'creator_share_minor', label: 'Creator earnings · 80%', color: '#20d6c2' },
    { key: 'platform_share_minor', label: 'Platform share · 20%', color: '#a78bfa' },
  ];
  const chartWidth = 920, chartHeight = 280, left = 18, right = 18, top = 22, bottom = 34;
  const plotWidth = chartWidth - left - right, plotHeight = chartHeight - top - bottom;
  const values = chartRows.flatMap(row => chartSeries.map(series => Number(row[series.key] || 0)));
  const maxValue = Math.max(1, ...values);
  const pointFor = (row, index, key) => ({
    x: left + (chartRows.length <= 1 ? plotWidth / 2 : index * plotWidth / (chartRows.length - 1)),
    y: top + plotHeight - (Number(row[key] || 0) / maxValue) * plotHeight,
  });
  const pathFor = key => chartRows.map((row,index) => {
    const point = pointFor(row,index,key);
    return (index ? 'L' : 'M') + point.x.toFixed(1) + ',' + point.y.toFixed(1);
  }).join(' ');
  const grossPath = pathFor('gross_sales_minor');
  const firstPoint = chartRows.length ? pointFor(chartRows[0],0,'gross_sales_minor') : null;
  const lastPoint = chartRows.length ? pointFor(chartRows[chartRows.length-1],chartRows.length-1,'gross_sales_minor') : null;
  const grossArea = firstPoint && lastPoint ? grossPath + ' L' + lastPoint.x + ',' + (top+plotHeight) + ' L' + firstPoint.x + ',' + (top+plotHeight) + ' Z' : '';
  const fmtAxis = value => {
    const amount = Number(value || 0) / 100;
    return amount >= 1000000 ? (amount/1000000).toFixed(1)+'m' : amount >= 1000 ? (amount/1000).toFixed(0)+'k' : amount.toFixed(0);
  };
  const formatDay = value => new Date(String(value).slice(0,10)+'T00:00:00').toLocaleDateString(undefined,{day:'numeric',month:'short'});
  return <section className="workspace-panel workspace-finance finance-premium" id="financials">
    <div className="workspace-panel-heading">
      <div><span className="workspace-kicker">FINANCE & RECONCILIATION</span><h2>Platform financial intelligence</h2><p className="finance-subtitle">A live view of collected revenue, creator earnings and platform share.</p></div>
      <span className="workspace-finance-period">Lifetime ledger · currency-isolated</span>
    </div>
    <p className="workspace-finance-intro">Each currency is reported independently. No misleading cross-currency totals or assumed exchange rates.</p>
    {currencies.length ? <>
      <div className="finance-kpi-grid">
        <article className="finance-kpi finance-kpi-primary"><span>Customer payments</span><strong>{money(active.sale.customer_paid_minor,activeCurrency)}</strong><small>{Number(active.sale.paid_order_count||0).toLocaleString()} paid orders</small></article>
        <article className="finance-kpi"><span>Gross sales</span><strong>{money(active.sale.gross_sales_minor,activeCurrency)}</strong><small>Before successful refunds</small></article>
        <article className="finance-kpi"><span>Creator earnings · 80%</span><strong>{money(active.share.creator_share_minor,activeCurrency)}</strong><small>Creator share recorded on orders</small></article>
        <article className="finance-kpi"><span>Platform share · 20%</span><strong>{money(active.share.platform_share_minor,activeCurrency)}</strong><small>Platform commission recorded</small></article>
      </div>
      <div className="finance-chart-panel">
        <div className="finance-chart-heading"><div><span className="workspace-kicker">REVENUE PERFORMANCE</span><h3>Revenue & earnings trend</h3><p>Daily posted paid-order value over the last 30 days.</p></div><label className="finance-currency-select">Currency<select value={activeCurrency} onChange={event=>setChartCurrency(event.target.value)}>{currencies.map(currency=><option key={currency} value={currency}>{currency}</option>)}</select></label></div>
        <div className="finance-chart-legend">{chartSeries.map(series=><span key={series.key}><i style={{background:series.color}}/>{series.label}</span>)}</div>
        {chartRows.length ? <div className="finance-chart-scroll"><svg className="finance-line-chart" viewBox={'0 0 '+chartWidth+' '+chartHeight} role="img" aria-label={'Thirty day revenue trend in '+activeCurrency+' showing gross sales, creator earnings and platform share'}>
          <defs><linearGradient id="financeGrossFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#42a5ff" stopOpacity=".30"/><stop offset="100%" stopColor="#42a5ff" stopOpacity="0"/></linearGradient></defs>
          {[0,1,2,3].map(tick=><g key={tick}><line x1={left} x2={chartWidth-right} y1={top+plotHeight*tick/3} y2={top+plotHeight*tick/3} className="finance-grid-line"/><text x={left} y={top+plotHeight*tick/3-6} className="finance-axis-label">{fmtAxis(maxValue*(1-tick/3))}</text></g>)}
          <path d={grossArea} fill="url(#financeGrossFill)"/>
          {chartSeries.map(series=><g key={series.key}><path d={pathFor(series.key)} fill="none" stroke={series.color} strokeWidth={series.key==='gross_sales_minor'?3.5:2.7} strokeLinecap="round" strokeLinejoin="round"/>{chartRows.map((row,index)=>{const point=pointFor(row,index,series.key);return <circle key={row.day+series.key} cx={point.x} cy={point.y} r="3.2" fill={series.color} stroke="#101c35" strokeWidth="1.5"><title>{formatDay(row.day)} · {series.label}: {money(row[series.key],activeCurrency)}</title></circle>})}</g>)}
          {chartRows.filter((row,index)=>index===0||index===chartRows.length-1||index%5===0).map(row=>{const index=chartRows.indexOf(row);const point=pointFor(row,index,'gross_sales_minor');return <text key={row.day} x={point.x} y={chartHeight-9} textAnchor={index===0?'start':index===chartRows.length-1?'end':'middle'} className="finance-axis-label">{formatDay(row.day)}</text>})}
        </svg></div> : <p className="workspace-empty">No paid revenue activity has been recorded in this 30-day period.</p>}
        <div className="finance-chart-foot"><span><i/>Actual order and order-item snapshots</span><span>Hover a plotted point for exact values</span></div>
      </div>
    </> : <p className="workspace-empty">No paid sales or financial activity have been recorded yet.</p>}
    <div className="workspace-finance-lower">
      <div><h3>Ledger balances</h3>{balances.length ? balances.map(row=><div className="workspace-data-row" key={row.currency_code+row.account_purpose}><span>{purposeLabels[row.account_purpose]||label(row.account_purpose)}<small>{row.currency_code}</small></span><strong>{money(row.balance_minor,row.currency_code)}</strong></div>) : <p className="workspace-empty">No posted ledger balances are available.</p>}</div>
      <div><h3>Payout commitments</h3>{(payouts||[]).length ? payouts.map((row,index)=><div className="workspace-data-row" key={row.status+row.currency_code+index}><span>{label(row.status)}<small>{row.count} payout(s) · {row.currency_code}</small></span><strong>{money(row.amount_minor,row.currency_code)}</strong></div>) : <p className="workspace-empty">No payout records are available.</p>}</div>
    </div>
    <div className="finance-reconciliation-grid"><div><span>Processing fees</span><strong>{money(active.sale.processing_fees_minor,activeCurrency)}</strong></div><div><span>Successful refunds</span><strong>{money(active.refund.refunded_minor,activeCurrency)}</strong></div><div><span>Refund transactions</span><strong>{Number(active.refund.successful_refund_count||0).toLocaleString()}</strong></div></div>
    <div className="workspace-table-wrap"><table className="workspace-finance-table"><thead><tr><th>Currency</th><th>Paid orders</th><th>Sales subtotal</th><th>Customer paid</th><th>Creator share</th><th>Platform share</th><th>Fees</th><th>Refunded</th></tr></thead><tbody>{currencies.map(currency=>{const row=byCurrency(currency);return <tr key={currency}><th scope="row">{currency}</th><td>{Number(row.sale.paid_order_count||0).toLocaleString()}</td><td>{money(row.sale.gross_sales_minor,currency)}</td><td>{money(row.sale.customer_paid_minor,currency)}</td><td>{money(row.share.creator_share_minor,currency)}</td><td>{money(row.share.platform_share_minor,currency)}</td><td>{money(row.sale.processing_fees_minor,currency)}</td><td>{money(row.refund.refunded_minor,currency)}</td></tr>})}</tbody></table></div>
    <p className="workspace-finance-note">Gross sales include orders later partially or fully refunded; successful refunds are shown separately. Creator/platform shares come from immutable order-item snapshots. Ledger balances include posted transactions only.</p>
  </section>;
}

function Metric({ icon: Icon, title, value, detail }) {
  return <article className="workspace-metric"><span className="workspace-metric-icon"><Icon size={19}/></span><div><span>{title}</span><strong>{value}</strong><small>{detail}</small></div></article>;
}

function OrderLookup() {
  const [reference, setReference] = useState('');
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function searchOrder(event) {
    event.preventDefault();
    const exactReference = reference.trim().toUpperCase();
    if (!exactReference) {
      setMessage('Enter the customer’s complete order number.');
      setResult(null);
      return;
    }
    setBusy(true);
    setMessage('');
    setResult(null);
    try {
      const response = await apiRequest('/api/admin/orders/lookup/' + encodeURIComponent(exactReference));
      setResult(response);
    } catch (error) {
      setMessage(error.message || 'The order could not be found.');
    } finally {
      setBusy(false);
    }
  }

  return <article className="workspace-panel" id="order-lookup">
    <div className="workspace-panel-heading"><div><span className="workspace-kicker">CUSTOMER SUPPORT</span><h2>Find a purchase by order number</h2><p>Enter the exact HTO order number supplied by the customer.</p></div></div>
    <form className="workspace-order-lookup-form" onSubmit={searchOrder}>
      <label className="workspace-kicker" htmlFor="admin-order-reference">Order number</label>
      <div className="workspace-review-actions">
        <input id="admin-order-reference" type="text" value={reference} onChange={event => setReference(event.target.value.toUpperCase())} placeholder="HTO-…" autoComplete="off" spellCheck="false" maxLength="36" required />
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Searching…' : 'Find order'}</button>
      </div>
    </form>
    {message && <p className="workspace-empty" role="alert">{message}</p>}
    {result && <div className="workspace-order-lookup-result" aria-live="polite">
      <div className="workspace-data-row"><span><strong>{result.order.order_reference}</strong><small>{new Date(result.order.created_at).toLocaleString()}</small></span><strong>{label(result.order.status)}</strong></div>
      <div className="workspace-order-facts">
        <div><span>Customer email</span><strong>{result.order.customer_email}</strong></div>
        <div><span>Order total</span><strong>{money(result.order.total_minor, result.order.currency_code)}</strong></div>
        <div><span>Subtotal</span><strong>{money(result.order.subtotal_minor, result.order.currency_code)}</strong></div>
        <div><span>Processing fee</span><strong>{money(result.order.processing_fee_minor, result.order.currency_code)}</strong></div>
      </div>
      <h3>What the customer purchased</h3>
      {result.items.length ? result.items.map(item => <div className="workspace-application" key={item.id}>
        <div className="workspace-data-row"><span><strong>{item.product_title_snapshot || 'Product title unavailable'}</strong><small>Version {item.version_label_snapshot || 'Not recorded'} · {label(item.owner_type_snapshot)} product</small></span><strong>{money(item.line_total_minor, item.currency_code)}</strong></div>
        <div className="workspace-order-facts">
          <div><span>Quantity</span><strong>{item.quantity}</strong></div>
          <div><span>Unit price</span><strong>{money(item.unit_price_minor, item.currency_code)}</strong></div>
          <div><span>Access status</span><strong>{label(item.entitlement_status)}</strong></div>
          {item.entitlement_created_at && <div><span>Access created</span><strong>{new Date(item.entitlement_created_at).toLocaleString()}</strong></div>}
        </div>
      </div>) : <p className="workspace-empty">No product items are attached to this order.</p>}
      <h3>Payment record</h3>
      {result.payments.length ? result.payments.map((payment,index) => <div className="workspace-data-row" key={payment.provider_reference || payment.provider + index}><span><strong>{label(payment.provider)} · {label(payment.status)}</strong><small>{payment.provider_reference || 'No provider reference'} · {new Date(payment.created_at).toLocaleString()}</small></span><strong>{money(payment.amount_minor, payment.currency_code)}</strong></div>) : <p className="workspace-empty">No payment record is attached to this order.</p>}
      <p className="workspace-finance-note">This is a read-only support lookup. It identifies the exact purchased version and access record; it does not automatically refund, replace or revoke access.</p>
    </div>}
  </article>;
}

export default function AdminDashboard() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [applications, setApplications] = useState([]);
  const [reviewNotes, setReviewNotes] = useState({});
  const [reviewBusy, setReviewBusy] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [productApplications, setProductApplications] = useState([]);
  const [productReviewNotes, setProductReviewNotes] = useState({});
  const [productReviewBusy, setProductReviewBusy] = useState('');
  const [productReviewError, setProductReviewError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    if (refreshKey > 0) setRefreshing(true);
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
        if (result.permissions?.includes('products.moderate')) {
          try {
            const queue = await apiRequest('/api/admin/products/queue');
            if (active) setProductApplications(queue.products || []);
          } catch (err) {
            if (active) setProductReviewError(err.message || 'Submitted tutorials could not be loaded.');
          }
        }
      })
      .catch(err => { if (active) { setError(err.message); setStatus(err.status === 403 ? 'forbidden' : 'error'); } })
      .finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [refreshKey]);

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


  async function reviewProduct(productId, decision) {
    const notes = (productReviewNotes[productId] || '').trim();
    if (decision === 'rejected' && notes.length < 5) {
      setProductReviewError('Add clear feedback of at least 5 characters before returning a tutorial.');
      return;
    }

    setProductReviewError('');
    setProductReviewBusy(productId);
    try {
      await apiRequest(`/api/admin/products/${productId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, notes }),
      });
      setProductApplications(current => current.filter(item => item.id !== productId));
      setProductReviewNotes(current => ({ ...current, [productId]: '' }));
    } catch (err) {
      setProductReviewError(err.message || 'The tutorial review could not be completed.');
    } finally {
      setProductReviewBusy('');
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
  const canSeeCreatorMetrics = permissions.includes('creators.review') || permissions.includes('analytics.platform.read');
  const canSeeProductMetrics = permissions.includes('products.moderate') || permissions.includes('analytics.platform.read');
  const canSeeOrders = permissions.includes('orders.read') || permissions.includes('analytics.platform.read');
  const canSeeFinance = permissions.includes('finance.read');
  const canSeePayments = permissions.includes('payments.read') || canSeeFinance;
  const canSeeSupport = permissions.includes('support.manage');
  const canSeeAudit = permissions.includes('audit.read');

  return <div className="workspace-shell">
    <aside className="workspace-sidebar"><Link className="workspace-brand" to="/" aria-label="HOW TO? home"><img src="/logo-light.svg" alt="HOW TO? — Learn, Create, Earn" /></Link><span className="workspace-kicker">ADMINISTRATION</span><nav><a className="active" href="#overview"><LayoutDashboard size={17}/> Overview</a>{permissions.includes('users.read') && <a href="#user-management"><Users size={17}/> User accounts</a>}{permissions.includes('creators.review') && <a href="#creator-review"><Users size={17}/> Creators</a>}{permissions.includes('products.moderate') && <a href="#product-review"><BookOpen size={17}/> Content review</a>}{permissions.includes('orders.read') && <a href="#orders"><CreditCard size={17}/> Orders</a>}{permissions.includes('orders.read') && <a href="#order-lookup"><Headset size={17}/> Order lookup</a>}{canSeeFinance && <a href="#financials"><CreditCard size={17}/> Finance</a>}{canSeeSupport && <a href="#support-inbox"><Headset size={17}/> Product requests</a>}{canSeeAudit && <a href="#audit"><Activity size={17}/> Audit trail</a>}{permissions.includes('platform.settings.manage') && <Link to="/admin/settings"><Settings size={17}/> Social media settings</Link>}<Link to="/studio"><BookOpen size={17}/> Creator Studio</Link></nav><button onClick={signOut} className="workspace-logout"><LogOut size={16}/> Sign out</button></aside>
    <main className="workspace-main" id="overview">
      <header className="workspace-topbar"><div><span className="workspace-kicker">PLATFORM OPERATIONS</span><h1>Admin overview</h1><p>Database-backed operational data from HOW TO?</p>{data.generatedAt && <small className="workspace-updated">Last updated {new Date(data.generatedAt).toLocaleString()}</small>}</div><div className="workspace-topbar-actions">{permissions.includes('company_products.manage') && <Link className="button button-primary" to="/studio">Open Studio</Link>}<span className="workspace-live">Database-backed</span><button className="workspace-refresh" type="button" onClick={() => setRefreshKey(value => value + 1)} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh data'}</button></div></header>
      <section className="workspace-metrics">
        {canSeeCreatorMetrics && <Metric icon={Users} title="Creator accounts" value={count(metrics.creators)} detail="Across all application statuses"/>}
        {canSeeProductMetrics && <Metric icon={BookOpen} title="Tutorial products" value={count(metrics.products)} detail="Across moderation and publishing"/>}
        {canSeeOrders && <Metric icon={CreditCard} title="Orders" value={count(metrics.orders)} detail="Across all order statuses"/>}
        {canSeeSupport && <Metric icon={Headset} title="Support tickets" value={count(metrics.supportTickets)} detail="Across all ticket statuses"/>}
      </section>
      {canSeeFinance && <FinancialAnalytics financial={metrics.financial} payouts={metrics.payouts} />}
      {permissions.includes('users.read') && <AdminUsersPanel canManage={permissions.includes('users.manage')} />}
      <section className="workspace-grid">
        {canSeeCreatorMetrics &&         <article className="workspace-panel" id="creators"><div className="workspace-panel-heading"><div><span className="workspace-kicker">CREATOR OPERATIONS</span><h2>Creator applications</h2></div></div>{(metrics.creators || []).length ? metrics.creators.map(row => <div className="workspace-data-row" key={row.status}><span>{label(row.status)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">No creator records yet.</p>}</article>}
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
        {permissions.includes('products.moderate') && <article className="workspace-panel" id="product-review">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">CONTENT REVIEW</span><h2>Submitted tutorials</h2></div><strong>{productApplications.length} awaiting review</strong></div>
          {productReviewError && <p className="workspace-empty" role="alert">{productReviewError}</p>}
          {productApplications.length ? productApplications.map(product => <div className="workspace-application" key={product.id}>
            <div className="workspace-data-row"><span><strong>{product.title}</strong><small>{product.creator_name} · {product.creator_email}</small></span><small>{product.lesson_count} lessons</small></div>
            {product.short_description && <p>{product.short_description}</p>}
            {product.description && <details><summary>Read full description</summary><p>{product.description}</p></details>}
            <small className="workspace-muted">Version {product.major_version}.{product.minor_version}.{product.patch_version} · Submitted {product.submitted_at ? new Date(product.submitted_at).toLocaleString() : 'date unavailable'}</small>
            <label className="workspace-kicker" htmlFor={`product-review-note-${product.id}`}>Review feedback</label>
            <textarea id={`product-review-note-${product.id}`} rows="2" maxLength="2000" value={productReviewNotes[product.id] || ''} onChange={event => setProductReviewNotes(current => ({ ...current, [product.id]: event.target.value }))} placeholder="Required when returning a tutorial for changes." />
            <div className="workspace-review-actions">
              <button className="button button-primary" disabled={Boolean(productReviewBusy)} onClick={() => reviewProduct(product.id, 'approved')}>{productReviewBusy === product.id ? 'Saving…' : 'Approve tutorial'}</button>
              <button className="button button-secondary" disabled={Boolean(productReviewBusy)} onClick={() => reviewProduct(product.id, 'rejected')}>Return for changes</button>
            </div>
          </div>) : <p className="workspace-empty">No tutorials are currently awaiting moderation.</p>}
        </article>}
        {canSeeProductMetrics && <article className="workspace-panel" id="products"><div className="workspace-panel-heading"><div><span className="workspace-kicker">CATALOGUE HEALTH</span><h2>Content moderation</h2></div></div>{(metrics.products || []).length ? metrics.products.map((row,i) => <div className="workspace-data-row" key={row.moderation_status + row.publication_status + i}><span>{label(row.moderation_status)} · {label(row.publication_status)}</span><strong>{row.count}</strong></div>) : <p className="workspace-empty">No products have been submitted yet.</p>}</article>}
        {canSeePayments && <article className="workspace-panel"><div className="workspace-panel-heading"><div><span className="workspace-kicker">PAYMENT OPERATIONS</span><h2>Payment activity</h2></div></div>{(metrics.payments || []).length ? metrics.payments.map((row,i) => <div className="workspace-data-row" key={row.status + row.currency_code + i}><span>{label(row.status)} · {row.currency_code}</span><strong>{row.count} · {money(row.amount_minor, row.currency_code)}</strong></div>) : <p className="workspace-empty">No payment records yet.</p>}</article>}
        
        {permissions.includes('orders.read') && <OrderLookup/>}
        {canSeeSupport && <SupportInbox/>}
        {permissions.includes('orders.read') && <article className="workspace-panel" id="orders"><div className="workspace-panel-heading"><div><span className="workspace-kicker">COMMERCE</span><h2>Recent orders</h2></div></div>{(data.recentOrders || []).length ? data.recentOrders.map(order => <div className="workspace-data-row" key={order.id}><span><strong>{order.order_reference}</strong><small>{order.customer_email} · {label(order.status)}</small></span><strong>{order.currency_code} {money(order.total_minor, order.currency_code)}</strong></div>) : <p className="workspace-empty">No orders have been placed yet.</p>}</article>}
        {canSeeAudit && <article className="workspace-panel" id="audit"><div className="workspace-panel-heading"><div><span className="workspace-kicker">GOVERNANCE</span><h2>Recent audit activity</h2></div></div>{(data.recentAuditEvents || []).length ? data.recentAuditEvents.map(event => <div className="workspace-data-row" key={event.id}><span><strong>{label(event.action)}</strong><small>{event.actor_name || 'System'} · {event.entity_type}</small></span><small>{new Date(event.created_at).toLocaleString()}</small></div>) : <p className="workspace-empty">No audit events recorded yet.</p>}</article>}
      </section>
      <p className="workspace-footnote">Sensitive actions such as refunds, payout approvals and account suspensions will require dedicated permission checks, audit records and approval controls before execution.</p>
    </main>
  </div>;
}
