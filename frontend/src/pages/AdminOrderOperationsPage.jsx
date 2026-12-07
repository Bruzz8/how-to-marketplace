import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { formatMinorAmount } from '../lib/money';
import { LanguageSwitcher, useLanguage } from '../lib/LanguageContext';

const STATUSES = ['pending', 'paid', 'failed', 'cancelled'];
const STATUS_KEYS = { pending: 'orderOps.pending', paid: 'orderOps.paid', failed: 'orderOps.failed', cancelled: 'orderOps.cancelled', successful: 'orderOps.successful', active: 'orderOps.active', revoked: 'orderOps.revoked', expired: 'orderOps.expired', processing: 'orderOps.processing', initiated: 'orderOps.initiated', reversed: 'orderOps.reversed', received: 'orderOps.received', processed: 'orderOps.processed', ignored: 'orderOps.ignored', retrying: 'orderOps.retrying' };

export default function AdminOrderOperationsPage() {
  const { t, locale } = useLanguage();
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
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}><Link to="/admin" style={{ color: '#2458ae', fontWeight: 700 }}>{t('orderOps.adminOverview')}</Link><LanguageSwitcher /></div>
    <h1 style={{ color: '#10243e' }}>{t('orderOps.title')}</h1>
    <p style={{ color: '#65748b', lineHeight: 1.6 }}>{t('orderOps.description')}</p>
    {error && <p role="alert" style={{ color: '#9b2525' }}>{error}</p>}
    <section style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 14 }}>
      <form onSubmit={submitSearch} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label htmlFor="order-search" style={{ position: 'absolute', left: '-9999px' }}>{t('orderOps.searchLabel')}</label>
        <input id="order-search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('orderOps.searchPlaceholder')}/>
        <select aria-label={t('orderOps.filterStatus')} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">{t('orderOps.allStatuses')}</option>{STATUSES.map(value => <option key={value} value={value}>{t(STATUS_KEYS[value] || 'orderOps.unknownStatus')}</option>)}</select>
        <button type="submit">{t('orderOps.search')}</button>
      </form>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 16, alignItems: 'start' }}>
        <section aria-labelledby="admin-order-list-heading" style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 14, overflowX: 'auto' }}>
          <h2 id="admin-order-list-heading" style={{ color: '#10243e', marginTop: 0 }}>{t('orderOps.orders')} <small>({pagination.total})</small></h2>
          {loading && <p role="status">{t('orderOps.loading')}</p>}
          {orders.length ? <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 500 }}>
            <caption className="sr-only">{t('orderOps.orders')}</caption><thead><tr><th scope="col" align="left">{t('orderOps.order')}</th><th scope="col" align="left">{t('orderOps.customer')}</th><th scope="col" align="left">{t('orderOps.total')}</th><th scope="col" align="left">{t('orderOps.status')}</th></tr></thead>
            <tbody>{orders.map(order => <tr key={order.id} style={{ borderTop: '1px solid #e6ebf2' }}>
              <td style={{ padding: '10px 6px' }}><button type="button" onClick={() => openOrder(order.id)} style={{ border: 0, background: 'none', color: '#2458ae', fontWeight: 700, textAlign: 'left' }}>{order.order_reference}</button><small style={{ display: 'block', color: '#65748b' }}>{order.product_titles || '—'}</small></td>
              <td>{order.customer_email}</td>
              <td>{formatMinorAmount(order.total_minor, order.currency_code)}</td>
              <td>{t(STATUS_KEYS[order.status] || 'orderOps.unknownStatus')}<small style={{ display: 'block', color: '#65748b' }}>{t(STATUS_KEYS[order.payment_status] || 'orderOps.noPayment')}</small></td>
            </tr>)}</tbody>
          </table> : !loading && <p>{t('orderOps.noOrders')}</p>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <button type="button" disabled={page <= 1 || loading} onClick={() => setPage(value => value - 1)}>{t('orderOps.previous')}</button>
            <small>{t('orderOps.page')} {page} · {pagination.total} {t('orderOps.orderCount')}</small>
            <button type="button" disabled={loading || page * pagination.pageSize >= pagination.total} onClick={() => setPage(value => value + 1)}>{t('orderOps.next')}</button>
          </div>
        </section>
        <section aria-label={t('orderOps.orderDetail')} aria-busy={busy} aria-live="polite" style={{ border: '1px solid #e6ebf2', borderRadius: 16, padding: 18 }}>
          {!detail ? <p>{busy ? t('orderOps.loadingDetails') : t('orderOps.selectOrder')}</p> : <>
            <span style={{ color: '#65748b', fontSize: 12 }}>{t('orderOps.orderDetail')}</span>
            <h2 style={{ color: '#10243e', margin: '4px 0' }}>{detail.order.order_reference}</h2>
            <p>{detail.order.customer_email} · {t(STATUS_KEYS[detail.order.status] || 'orderOps.unknownStatus')}</p>
            <strong style={{ fontSize: 22 }}>{formatMinorAmount(detail.order.total_minor, detail.order.currency_code)}</strong>
            <p style={{ color: '#65748b' }}>{t('orderOps.subtotal')} {formatMinorAmount(detail.order.subtotal_minor, detail.order.currency_code)} · {t('orderOps.processingFee')} {formatMinorAmount(detail.order.processing_fee_minor, detail.order.currency_code)}</p>
            <h3>{t('orderOps.items')}</h3>{detail.items.map(item => <p key={item.id}>{item.product_title_snapshot} · {item.version_label_snapshot} · {formatMinorAmount(item.line_total_minor, item.currency_code)}</p>)}
            <h3>{t('orderOps.payments')}</h3>{detail.payments.map(payment => <article key={payment.id} style={{ borderTop: '1px solid #e6ebf2', padding: '8px 0' }}>
              <strong>{payment.provider} · {t(STATUS_KEYS[payment.status] || 'orderOps.unknownStatus')}</strong><p>{payment.provider_reference}</p><p>{formatMinorAmount(payment.amount_minor, payment.currency_code)}</p>
              {payment.failure_reason && <p role="alert">{payment.failure_reason}</p>}
              <small>{payment.verified_at ? t('orderOps.verified') + ' ' + new Date(payment.verified_at).toLocaleString(locale) : t('orderOps.notVerified')}</small>
            </article>)}
            <h3>{t('orderOps.purchaseAccess')}</h3>{detail.entitlements.map(item => <p key={item.id}>{t(STATUS_KEYS[item.entitlement_status] || 'orderOps.unknownStatus')} · {t('orderOps.granted')} {new Date(item.granted_at).toLocaleString(locale)}</p>)}
            <h3>{t('orderOps.webhookEvents')}</h3>{detail.paymentEvents.map((event, index) => <p key={event.event_type + index}>{event.event_type} · {t(STATUS_KEYS[event.processing_status] || 'orderOps.unknownStatus')} · {t('orderOps.attempts')} {event.processing_attempts}{event.last_error ? ' · ' + event.last_error : ''}</p>)}
            <p style={{ color: '#65748b', fontSize: 12 }}>{t('orderOps.policyAcknowledgement')}: {detail.order.purchase_policy_version || t('orderOps.legacyOrder')} · {detail.order.purchase_policy_acknowledged_at ? new Date(detail.order.purchase_policy_acknowledged_at).toLocaleString(locale) : t('orderOps.notRecorded')}</p>
          </>}
        </section>
      </div>
    </section>
  </main>;
}
