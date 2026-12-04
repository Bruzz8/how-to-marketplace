const express = require('express');
const { pool } = require('../config/database');
const { authenticate, requireRole } = require('../middleware/authenticate');

const router = express.Router();
const adminRoles = [
  'super_admin',
  'platform_admin',
  'content_moderator',
  'customer_support',
  'finance_admin',
  'analytics_viewer',
];

router.use(authenticate, requireRole(...adminRoles));

router.get('/overview', async (req, res) => {
  try {
    const [
      creators, products, orders, payments, tickets, payouts, audit, recentOrders,
    ] = await Promise.all([
      pool.query(`SELECT status, COUNT(*)::int AS count FROM creator_profiles GROUP BY status`),
      pool.query(`SELECT moderation_status, publication_status, COUNT(*)::int AS count FROM products GROUP BY moderation_status, publication_status`),
      pool.query(`SELECT status, COUNT(*)::int AS count FROM orders GROUP BY status`),
      req.user.permissions.includes('payments.read') || req.user.permissions.includes('finance.read')
        ? pool.query(`SELECT status, currency_code, COUNT(*)::int AS count, COALESCE(SUM(amount_minor), 0)::text AS amount_minor FROM payments GROUP BY status, currency_code ORDER BY currency_code, status`)
        : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('support.manage')
        ? pool.query(`SELECT status, priority, COUNT(*)::int AS count FROM support_tickets GROUP BY status, priority`)
        : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('payouts.manage') || req.user.permissions.includes('finance.read')
        ? pool.query(`SELECT status, currency_code, COUNT(*)::int AS count, COALESCE(SUM(amount_minor), 0)::text AS amount_minor FROM payouts GROUP BY status, currency_code ORDER BY currency_code, status`)
        : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('audit.read')
        ? pool.query(`SELECT a.id, a.action, a.entity_type, a.description, a.created_at, u.display_name AS actor_name FROM audit_logs a LEFT JOIN app_users u ON u.id = a.actor_user_id ORDER BY a.created_at DESC LIMIT 12`)
        : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('orders.read')
        ? pool.query(`SELECT id, order_reference, customer_email, currency_code, total_minor, status, created_at FROM orders ORDER BY created_at DESC LIMIT 8`)
        : Promise.resolve({ rows: [] }),
    ]);

    res.json({
      success: true,
      generatedAt: new Date().toISOString(),
      permissions: req.user.permissions,
      metrics: {
        creators: creators.rows,
        products: products.rows,
        orders: orders.rows,
        payments: payments.rows,
        supportTickets: tickets.rows,
        payouts: payouts.rows,
      },
      recentAuditEvents: audit.rows,
      recentOrders: recentOrders.rows,
    });
  } catch (error) {
    console.error('Admin overview failed:', error.message);
    res.status(503).json({ success: false, message: 'Administrative overview is temporarily unavailable.' });
  }
});

module.exports = router;
