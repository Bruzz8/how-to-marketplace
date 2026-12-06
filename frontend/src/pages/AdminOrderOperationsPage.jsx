import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { formatMinorAmount } from '../lib/money';

const STATUSES = ['pending', 'paid', 'failed', 'cancelled'];

export default function AdminOrderOperationsPage() {
  const [orders, setOrders] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 25, total: 0 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    apiRequest('/api/admin/order-operations?page=' + page + '&pageSize=25&status=' + encodeURIComponent(status) + '&search=' + encodeURIComponent(query))
      .then(result => { if (active) { setOrders(result.orders || []); setPagination(result.pagination || { page, pageSize: 25, total: 0 }); } })
      .catch(err => { if (active) setError(err.message || 'Order operations could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, status, query]);

  async function openOrder(id) {
    setSelectedId(id); setBusy(true); setError('');
    try {
      const result = await apiRequest('/api/admin/order-operations/' + id);
      setDetail(result);
    } catch (err) { setError(err.message || 'Order details could not be loaded.'); }
    finally { setBusy(false); }
  }

  function submitSearch(event) {
    event.preventDefault();
    setPage(1);
    setQuery(search.trim());
  }

  return <main id="main-content" tabIndex="-1" style={{ maxWidth: 1320, margin: '0 auto', padding: '32px 20px 80px' }}>
    <Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>← Admin overview</Link>
    <h1 style={{ color: '#10243e' }}>Order and payment operations</h1>
    <p style={{ color: '#65748b', lineHeight: 1.6 }}>Read-only operational view of order totals, payment verification, webhook processing and delivered purchase entitlements. Financial records are not edited from this screen.</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    <section style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 14 }}>
      <form onSubmit={submitSearch} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label htmlFor="order-search" style={{ position: 'absolute', left: '-9999px' }}>Search order reference, customer email or product</label>
        <input id="order-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Order reference, email or product"/>
        <select aria-label="Filter orders by status" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{STATUSES.map(value => <option key={value} value={value}>{value}</option>)}</select>
        <button type="submit">Search orders</button>
      </form>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 16, alignItems: 'start' }}>
        <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 14, overflowX: 'auto' }}>
          <h2 style={{ color: '#10243e', marginTop: 0 }}>Orders <small>({pagination.total})</small></h2>
          {loading && <p role="status">Loading orders…</p>}
          {orders.length ? <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 500 }}>
            <thead><tr><th align="left">Order</th><th align="left">Customer</th><th align="left">Total</th><th align="left">Status</th></tr></thead>
            <tbody>{orders.map(order => <tr key={order.id} style={{ borderTop: '1px solid #e6ebf2' }}>
              <td style={{ padding: '10px 6px' }}><button type="button" onClick={() => openOrder(order.id)} style={{ border: 0, background: 'none', color: '#2458ae', fontWeight: 700, textAlign: 'left' }}>{order.order_reference}</button><small style={{ display: 'block', color: '#65748b' }}>{order.product_titles || '—'}</small></td>
              <td>{order.customer_email}</td>
              <td>{formatMinorAmount(order.total_minor, order.currency_code)}</td>
              <td>{order.status}<small style={{ display: 'block', color: '#65748b' }}>{order.payment_status || 'No payment'}</small></td>
            </tr>)}</tbody>
          </table> : !loading && <p>No orders match this filter.</p>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <button type="button" disabled={page <= 1 || loading} onClick={() => setPage(value => value - 1)}>Previous</button>
            <small>Page {page} · {pagination.total} orders</small>
            <button type="button" disabled={loading || page * pagination.pageSize >= pagination.total} onClick={() => setPage(value => value + 1)}>Next</button>
          </div>
        </section>
        <section style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
          {!detail ? <p>{busy ? 'Loading order details…' : 'Select an order to inspect its payment and entitlement records.'}</p> : <>
            <span style={{ color: '#65748b', fontSize: 12 }}>ORDER DETAIL</span>
            <h2 style={{ color: '#10243e', margin: '4px 0' }}>{detail.order.order_reference}</h2>
            <p>{detail.order.customer_email} · {detail.order.status}</p>
            <strong style={{ fontSize: 22 }}>{formatMinorAmount(detail.order.total_minor, detail.order.currency_code)}</strong>
            <p style={{ color: '#65748b' }}>Subtotal {formatMinorAmount(detail.order.subtotal_minor, detail.order.currency_code)} · Processing fee {formatMinorAmount(detail.order.processing_fee_minor, detail.order.currency_code)}</p>
            <h3>Items</h3>{detail.items.map(item => <p key={item.id}>{item.product_title_snapshot} · {item.version_label_snapshot} · {formatMinorAmount(item.line_total_minor, item.currency_code)}</p>)}
            <h3>Payments</h3>{detail.payments.map(payment => <article key={payment.id} style={{ borderTop: '1px solid #e6ebf2', padding: '8px 0' }}>
              <strong>{payment.provider} · {payment.status}</strong><p>{payment.provider_reference}</p><p>{formatMinorAmount(payment.amount_minor, payment.currency_code)}</p>
              {payment.failure_reason && <p role="alert">{payment.failure_reason}</p>}
              <small>{payment.verified_at ? 'Verified ' + new Date(payment.verified_at).toLocaleString() : 'Not verified'}</small>
            </article>)}
            <h3>Purchase access</h3>{detail.entitlements.map(item => <p key={item.id}>{item.entitlement_status} · granted {new Date(item.granted_at).toLocaleString()}</p>)}
            <h3>Payment webhook events</h3>{detail.paymentEvents.map((event, index) => <p key={event.event_type + index}>{event.event_type} · {event.processing_status} · attempts {event.processing_attempts}{event.last_error ? ' · ' + event.last_error : ''}</p>)}
            <p style={{ color: '#65748b', fontSize: 12 }}>Policy acknowledgement: {detail.order.purchase_policy_version || 'Legacy order'} · {detail.order.purchase_policy_acknowledged_at ? new Date(detail.order.purchase_policy_acknowledged_at).toLocaleString() : 'Not recorded'}</p>
          </>}
        </section>
      </div>
    </section>
  </main>;
}
