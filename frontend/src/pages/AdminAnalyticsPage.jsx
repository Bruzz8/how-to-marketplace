import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { formatMinorAmount } from '../lib/money';

function Metric({ label, value }) {
  return <article style={{ border: '1px solid #e6ebf2', borderRadius: 14, padding: 16, background: '#fff' }}>
    <span style={{ color: '#65748b', fontSize: 13 }}>{label}</span>
    <strong style={{ display: 'block', color: '#10243e', fontSize: 28, marginTop: 6 }}>{Number(value || 0).toLocaleString()}</strong>
  </article>;
}

export default function AdminAnalyticsPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    apiRequest('/api/admin/analytics/platform?days=' + days)
      .then(result => { if (active) setData(result); })
      .catch(err => { if (active) setError(err.message || 'Platform analytics could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [days]);

  const peakOrders = useMemo(() => Math.max(1, ...(data?.dailyPaidOrders || []).map(row => Number(row.paid_orders || 0))), [data]);
  const peakCustomers = useMemo(() => Math.max(1, ...(data?.newCustomers || []).map(row => Number(row.new_customers || 0))), [data]);

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1280, margin: '0 auto', padding: '34px 20px 80px' }}>
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <div><h1 style={{ color: '#10243e', marginBottom: 4 }}>Platform analytics</h1><p style={{ color: '#65748b' }}>Live aggregates from platform records. Monetary values are separated by currency.</p></div>
      <label>Reporting period<select value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last 365 days</option></select></label>
    </div>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    {loading && <p role="status">Refreshing platform analytics…</p>}
    {data && <>
      <p style={{ color: '#65748b', fontSize: 12 }}>Generated {new Date(data.generatedAt).toLocaleString()} · {data.periodDays}-day reporting period</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', gap: 12 }}>
        <Metric label="Registered accounts" value={data.totals.total_users}/>
        <Metric label="Approved creators" value={data.totals.approved_creators}/>
        <Metric label="Published products" value={data.totals.published_products}/>
        <Metric label="All orders" value={data.totals.total_orders}/>
        <Metric label="Paid orders" value={data.totals.paid_orders}/>
        <Metric label="Active entitlements" value={data.totals.active_entitlements}/>
      </div>
      <section style={{ marginTop: 20, border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>Paid sales by currency</h2>
        <p style={{ color: '#65748b' }}>{data.currencyNote}</p>
        {data.revenueByCurrency.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,240px),1fr))', gap: 12 }}>
          {data.revenueByCurrency.map(row => <article key={row.currency_code} style={{ background: '#f7f9fc', borderRadius: 12, padding: 16 }}>
            <strong style={{ color: '#10243e', fontSize: 18 }}>{row.currency_code}</strong>
            <strong style={{ display: 'block', fontSize: 24, marginTop: 8 }}>{formatMinorAmount(row.customer_paid_minor, row.currency_code)}</strong>
            <p style={{ color: '#65748b', marginBottom: 0 }}>{row.paid_orders} paid orders · subtotal {formatMinorAmount(row.sales_subtotal_minor, row.currency_code)} · fees {formatMinorAmount(row.processing_fees_minor, row.currency_code)}</p>
          </article>)}
        </div> : <p>No paid sales in this reporting period.</p>}
      </section>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,360px),1fr))', gap: 18, marginTop: 20 }}>
        <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
          <h2 style={{ color: '#10243e', marginTop: 0 }}>Daily paid orders</h2>
          <div role="img" aria-label="Daily paid order counts" style={{ display: 'flex', alignItems: 'end', gap: 3, height: 160, overflowX: 'auto', borderBottom: '1px solid #cbd5e1', paddingTop: 10 }}>
            {data.dailyPaidOrders.map(row => <div key={row.day} title={row.day + ': ' + row.paid_orders + ' paid orders'} style={{ flex: '1 0 6px', minWidth: 4, height: Math.max(3, Number(row.paid_orders || 0) / peakOrders * 100) + '%', background: '#246bfd', borderRadius: '3px 3px 0 0' }}/>)}
          </div>
          <p style={{ color: '#65748b', fontSize: 12 }}>Bars represent actual paid order counts per calendar day.</p>
        </section>
        <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
          <h2 style={{ color: '#10243e', marginTop: 0 }}>New purchasing customers</h2>
          <div role="img" aria-label="New customers by first paid order" style={{ display: 'flex', alignItems: 'end', gap: 3, height: 160, overflowX: 'auto', borderBottom: '1px solid #cbd5e1', paddingTop: 10 }}>
            {data.newCustomers.map(row => <div key={row.day} title={row.day + ': ' + row.new_customers + ' new customers'} style={{ flex: '1 0 6px', minWidth: 4, height: Math.max(3, Number(row.new_customers || 0) / peakCustomers * 100) + '%', background: '#0d9488', borderRadius: '3px 3px 0 0' }}/>)}
          </div>
          <p style={{ color: '#65748b', fontSize: 12 }}>Customers are counted on their first successfully paid order.</p>
        </section>
      </div>
      <section style={{ marginTop: 20, border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>Top products by paid sales</h2>
        {data.topProducts.length ? <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 620, borderCollapse: 'collapse' }}>
          <thead><tr><th align="left">Product</th><th align="left">Version</th><th align="left">Currency</th><th align="right">Paid orders</th><th align="right">Sales</th></tr></thead>
          <tbody>{data.topProducts.map((row, i) => <tr key={row.product_id + row.currency_code} style={{ borderTop: '1px solid #e6ebf2' }}>
            <td style={{ padding: 10 }}>{row.product_title_snapshot}</td><td>{row.version_label_snapshot || '—'}</td><td>{row.currency_code}</td><td align="right">{row.paid_orders}</td><td align="right">{formatMinorAmount(row.sales_minor, row.currency_code)}</td>
          </tr>)}</tbody>
        </table></div> : <p>No product sales recorded in this period.</p>}
      </section>
      <section style={{ marginTop: 20, border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
        <h2 style={{ color: '#10243e', marginTop: 0 }}>Payment processing health</h2>
        {data.paymentHealth.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 10 }}>
          {data.paymentHealth.map(row => <article key={row.currency_code + row.status} style={{ background: '#f7f9fc', padding: 12, borderRadius: 10 }}>
            <strong>{row.currency_code} · {row.status}</strong><p>{row.payment_count} payment(s)</p><p>{formatMinorAmount(row.amount_minor, row.currency_code)}</p>
          </article>)}
        </div> : <p>No payment records in this period.</p>}
      </section>
    </>}
  </main>;
}
