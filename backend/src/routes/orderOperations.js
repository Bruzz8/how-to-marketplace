const express = require('express');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ORDER_STATUSES = new Set(['pending', 'paid', 'failed', 'cancelled', 'partially_refunded', 'refunded']);
const ADMIN_ROLES = ['super_admin', 'platform_admin', 'finance_admin', 'customer_support'];

function createOrderOperationsRouter(pool) {
  const router = express.Router();
  router.use(authenticate, requireRole(...ADMIN_ROLES), requirePermission('orders.read'));

  router.get('/', async (req, res) => {
    if (req.query.status !== undefined && (typeof req.query.status !== 'string' || !ORDER_STATUSES.has(req.query.status))) return res.status(400).json({ success: false, message: 'Choose a valid order status.' });
    if (req.query.search !== undefined && (typeof req.query.search !== 'string' || req.query.search.length > 180)) return res.status(400).json({ success: false, message: 'Order search filter is invalid.' });
    if (![ [req.query.page, 1, 100000], [req.query.pageSize, 10, 100] ].every(([value, min, max]) => value === undefined || (typeof value === 'string' && /^\\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= min && Number(value) <= max))) return res.status(400).json({ success: false, message: 'Order pagination values are invalid.' });
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
    const pageSize = Math.max(10, Math.min(100, Number.parseInt(req.query.pageSize, 10) || 25));
    const offset = (page - 1) * pageSize;
    try {
      const result = await pool.query(
        `SELECT o.id, o.order_reference, o.customer_email, o.currency_code,
                o.subtotal_minor, o.processing_fee_minor, o.total_minor, o.status,
                o.purchase_policy_version, o.purchase_policy_acknowledged_at,
                o.created_at, o.updated_at,
                COUNT(*) OVER()::int AS total_count,
                MAX(p.status) AS payment_status, MAX(p.provider) AS payment_provider,
                MAX(p.verified_at) AS payment_verified_at,
                STRING_AGG(DISTINCT oi.product_title_snapshot, ', ') AS product_titles,
                COUNT(DISTINCT pu.id)::int AS entitlement_count
         FROM orders o
         LEFT JOIN payments p ON p.order_id = o.id
         LEFT JOIN order_items oi ON oi.order_id = o.id
         LEFT JOIN purchases pu ON pu.order_item_id = oi.id
         WHERE ($1 = '' OR o.status = $1)
           AND ($2 = '' OR o.order_reference ILIKE '%' || $2 || '%'
                OR o.customer_email ILIKE '%' || $2 || '%'
                OR oi.product_title_snapshot ILIKE '%' || $2 || '%')
         GROUP BY o.id
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT $3 OFFSET $4`,
        [status, search, pageSize, offset]
      );
      return res.json({
        success: true,
        orders: result.rows,
        pagination: { page, pageSize, total: result.rows[0]?.total_count || 0 },
      });
    } catch (error) {
      console.error('Order operations list failed:', error.message);
      return res.status(503).json({ success: false, message: 'Order operations are temporarily unavailable.' });
    }
  });

  router.get('/:orderId', async (req, res) => {
    if (!UUID_PATTERN.test(req.params.orderId)) return res.status(400).json({ success: false, message: 'A valid order is required.' });
    try {
      const order = await pool.query(
        `SELECT o.id, o.order_reference, o.customer_email, o.customer_name, o.currency_code,
                o.subtotal_minor, o.processing_fee_minor, o.total_minor, o.status,
                o.purchase_policy_version, o.purchase_policy_acknowledged_at,
                o.created_at, o.updated_at
         FROM orders o WHERE o.id = $1 LIMIT 1`,
        [req.params.orderId]
      );
      if (!order.rowCount) return res.status(404).json({ success: false, message: 'Order not found.' });
      const [items, payments, entitlements, events] = await Promise.all([
        pool.query(
          `SELECT id, product_id, product_version_id, product_title_snapshot,
                  version_label_snapshot, owner_type_snapshot, creator_id_snapshot,
                  unit_price_minor, quantity, line_total_minor, creator_share_minor,
                  platform_share_minor, currency_code
           FROM order_items WHERE order_id = $1 ORDER BY created_at ASC`,
          [req.params.orderId]
        ),
        pool.query(
          `SELECT id, provider, provider_reference, provider_transaction_id,
                  amount_minor, currency_code, status, verified_at, failure_reason,
                  created_at, updated_at
           FROM payments WHERE order_id = $1 ORDER BY created_at DESC`,
          [req.params.orderId]
        ),
        pool.query(
          `SELECT pu.id, pu.entitlement_status, pu.granted_at, pu.created_at,
                  pu.product_id, pu.product_version_id, pu.customer_email
           FROM purchases pu JOIN order_items oi ON oi.id = pu.order_item_id
           WHERE oi.order_id = $1 ORDER BY pu.created_at ASC`,
          [req.params.orderId]
        ),
        pool.query(
          `SELECT e.event_type, e.processing_status, e.processing_attempts,
                  e.received_at, e.processed_at, e.last_error
           FROM payment_webhook_events e
           JOIN payments p ON p.provider = e.provider AND p.provider_reference = (e.payload->'data'->>'reference')
           WHERE p.order_id = $1
           ORDER BY e.received_at DESC LIMIT 50`,
          [req.params.orderId]
        ),
      ]);
      return res.json({ success: true, order: order.rows[0], items: items.rows, payments: payments.rows, entitlements: entitlements.rows, paymentEvents: events.rows });
    } catch (error) {
      console.error('Order operations detail failed:', error.message);
      return res.status(503).json({ success: false, message: 'Order details are temporarily unavailable.' });
    }
  });

  return router;
}

module.exports = { createOrderOperationsRouter };
