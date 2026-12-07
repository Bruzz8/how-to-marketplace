const express = require('express');
const { pool } = require('../config/database');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { enqueuePayoutStatusNotification, enqueueAdminAlert } = require('../lib/notifications');

const router = express.Router();
const adminRoles = [
  'super_admin',
  'platform_admin',
  'content_moderator',
  'customer_support',
  'finance_admin',
  'analytics_viewer',
];

function validIntegerQuery(value, min, max) {
  if (value === undefined) return true;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return false;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max;
}

router.use(authenticate, requireRole(...adminRoles));

// Creator application review is restricted to administrators with the
// explicit creators.review permission. Every decision is recorded in audit_logs.
router.get('/creators/applications', requirePermission('creators.review'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         cp.id, cp.public_name, cp.country_code, cp.preferred_language,
         cp.timezone, cp.biography, cp.status, cp.rejection_reason,
         cp.suspension_reason, cp.suspended_at, cp.reinstated_at, cp.created_at,
         u.email, u.display_name
       FROM creator_profiles cp
       JOIN app_users u ON u.id = cp.user_id
       WHERE cp.status IN ('pending', 'approved', 'rejected', 'suspended')
       ORDER BY
         CASE cp.status WHEN 'pending' THEN 0 ELSE 1 END,
         cp.created_at ASC
       LIMIT 100`
    );

    return res.json({ success: true, applications: result.rows });
  } catch (error) {
    console.error('Creator applications could not be loaded:', error.message);
    return res.status(503).json({
      success: false,
      message: 'Creator applications are temporarily unavailable.',
    });
  }
});

router.patch('/creators/applications/:creatorId/review', requirePermission('creators.review'), async (req, res) => {
  const { creatorId } = req.params;
  const decision = typeof req.body.decision === 'string' ? req.body.decision.trim() : '';
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(creatorId)) {
    return res.status(400).json({ success: false, message: 'A valid creator application ID is required.' });
  }
  if (!['approved', 'rejected'].includes(decision)) {
    return res.status(400).json({ success: false, message: 'Choose either approve or reject.' });
  }
  if (decision === 'rejected' && (reason.length < 5 || reason.length > 2000)) {
    return res.status(400).json({ success: false, message: 'Provide a rejection reason between 5 and 2,000 characters.' });
  }
  if (decision === 'approved' && reason.length > 2000) {
    return res.status(400).json({ success: false, message: 'Review notes must not exceed 2,000 characters.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query(
      'SELECT id, status FROM creator_profiles WHERE id = $1 FOR UPDATE',
      [creatorId]
    );

    if (!current.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Creator application not found.' });
    }
    if (current.rows[0].status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: 'This application has already been reviewed or is not awaiting review.',
      });
    }

    const updated = await client.query(
      `UPDATE creator_profiles
       SET status = $2, reviewed_by = $3, reviewed_at = NOW(),
           rejection_reason = $4, updated_at = NOW()
       WHERE id = $1
       RETURNING id, public_name, status, reviewed_at`,
      [creatorId, decision, req.user.id, decision === 'rejected' ? reason : null]
    );

    await client.query(
      `INSERT INTO audit_logs
         (actor_user_id, actor_type, action, entity_type, entity_id, description)
       VALUES ($1, 'user', $2, 'creator_profile', $3, $4)`,
      [
        req.user.id,
        decision === 'approved' ? 'creator.application_approved' : 'creator.application_rejected',
        creatorId,
        decision === 'approved'
          ? 'Creator application approved'
          : `Creator application rejected: ${reason}`,
      ]
    );

    await client.query('COMMIT');
    return res.json({ success: true, application: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Creator application review failed:', error.message);
    return res.status(503).json({
      success: false,
      message: 'The creator application review could not be completed.',
    });
  } finally {
    client.release();
  }
});


const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

router.get('/payments/exceptions', requirePermission('payments.reconcile'), async (req, res) => {
  try {
    const [events, initializationFailures] = await Promise.all([
      pool.query(
        `SELECT e.id, 'webhook' AS exception_type, e.event_type, e.processing_status,
                e.processing_attempts, e.last_error, e.received_at,
                e.payload->'data'->>'reference' AS provider_reference,
                e.payload->'verification'->>'status' AS verification_status,
                e.payload->'fulfilment'->>'attempts' AS fulfilment_attempts,
                e.payload->'fulfilment'->>'last_error' AS fulfilment_error,
                e.payload->'admin_review'->>'note' AS review_note,
                e.payload->'admin_review'->>'reviewed_at' AS reviewed_at,
                p.status AS payment_status, o.status AS order_status,
                o.order_reference, o.currency_code, o.total_minor
         FROM payment_webhook_events e
         LEFT JOIN payments p
           ON p.provider = 'paystack'
          AND p.provider_reference = e.payload->'data'->>'reference'
         LEFT JOIN orders o ON o.id = p.order_id
         WHERE e.provider = 'paystack'
           AND (
             (e.processing_status = 'failed' AND e.processing_attempts >= 5)
             OR (
               e.processing_status = 'processed'
               AND e.payload->'verification'->>'status' = 'success'
               AND COALESCE(e.payload->'fulfilment'->>'completed', 'false') <> 'true'
               AND (
                 p.id IS NULL
                 OR p.status IN ('failed', 'abandoned', 'reversed')
                 OR o.status IN ('failed', 'cancelled')
                 OR COALESCE(NULLIF(e.payload->'fulfilment'->>'attempts', '')::int, 0) >= 24
               )
             )
           )
         ORDER BY e.received_at ASC
         LIMIT 100`
      ),
      pool.query(
        `SELECT p.id, 'payment_initialization' AS exception_type,
                'payment.initialization_uncertain' AS event_type,
                'needs_review' AS processing_status,
                p.provider_check_attempts AS processing_attempts,
                p.last_initialization_error AS last_error, p.updated_at AS received_at,
                p.provider_reference, p.status AS payment_status,
                o.status AS order_status, o.order_reference,
                p.currency_code, p.amount_minor AS total_minor,
                (SELECT a.description FROM audit_logs a
                 WHERE a.entity_type = 'payment' AND a.entity_id = p.id
                   AND a.action = 'payment.initialization_exception_reviewed'
                 ORDER BY a.created_at DESC LIMIT 1) AS review_note
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.provider = 'paystack' AND p.status = 'pending'
           AND p.last_initialization_error IS NOT NULL
           AND p.provider_check_attempts >= 24
         ORDER BY p.updated_at ASC
         LIMIT 100`
      ),
    ]);
    const exceptions = [...events.rows, ...initializationFailures.rows]
      .sort((a, b) => new Date(a.received_at).getTime() - new Date(b.received_at).getTime())
      .slice(0, 100);
    return res.json({ success: true, exceptions });
  } catch (error) {
    console.error('Payment exception queue failed:', error.message);
    return res.status(503).json({ success: false, message: 'Payment reconciliation exceptions are temporarily unavailable.' });
  }
});

router.patch('/payments/exceptions/:eventId/review', requirePermission('payments.reconcile'), async (req, res) => {
  const { eventId } = req.params;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  const exceptionType = req.body?.exceptionType === 'payment_initialization' ? 'payment_initialization' : 'webhook';
  if (!UUID_PATTERN.test(eventId)) {
    return res.status(400).json({ success: false, message: 'A valid payment event ID is required.' });
  }
  if (note.length < 5 || note.length > 2000) {
    return res.status(400).json({ success: false, message: 'Enter a review note between 5 and 2,000 characters.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    if (exceptionType === 'payment_initialization') {
      const current = await client.query(
        `SELECT id FROM payments
         WHERE id = $1 AND provider = 'paystack' AND status = 'pending'
           AND last_initialization_error IS NOT NULL AND provider_check_attempts >= 24
         FOR UPDATE`,
        [eventId]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'This payment initialization exception is no longer awaiting review.' });
      }
      await client.query(
        `INSERT INTO audit_logs
           (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'payment.initialization_exception_reviewed', 'payment', $2, $3, $4::jsonb)`,
        [req.user.id, eventId, 'Uncertain Paystack initialization reviewed; payment/order state was not changed.', JSON.stringify({ note })]
      );
    } else {
      const current = await client.query(
        `SELECT id, event_type, processing_status, processing_attempts, payload
         FROM payment_webhook_events
         WHERE id = $1 AND provider = 'paystack'
           AND (
             (processing_status = 'failed' AND processing_attempts >= 5)
             OR (
               processing_status = 'processed'
               AND payload->'verification'->>'status' = 'success'
               AND COALESCE(payload->'fulfilment'->>'completed', 'false') <> 'true'
             )
           )
         FOR UPDATE`,
        [eventId]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'This payment exception is no longer awaiting review.' });
      }
      await client.query(
        `UPDATE payment_webhook_events
         SET payload = payload || jsonb_build_object(
           'admin_review', jsonb_build_object(
             'reviewed_by', $2::text,
             'reviewed_at', NOW(),
             'note', $3::text
           )
         )
         WHERE id = $1`,
        [eventId, req.user.id, note]
      );
      await client.query(
        `INSERT INTO audit_logs
           (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'payment.exception_reviewed', 'payment_webhook_event', $2, $3, $4::jsonb)`,
        [req.user.id, eventId, 'Payment exception reviewed; payment/order state was not changed.', JSON.stringify({ note })]
      );
    }
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Review note recorded. Payment and purchase-access states were not changed.' });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Payment exception review failed:', error.message);
    return res.status(503).json({ success: false, message: 'The payment exception review could not be saved.' });
  } finally {
    if (client) client.release();
  }
});

router.patch('/creators/:creatorId/suspension', requirePermission('creators.suspend'), async (req, res) => {
  const { creatorId } = req.params;
  const decision = typeof req.body.decision === 'string' ? req.body.decision.trim() : '';
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
  if (!UUID_PATTERN.test(creatorId)) return res.status(400).json({ success: false, message: 'A valid creator profile is required.' });
  if (!['suspend', 'reinstate'].includes(decision)) return res.status(400).json({ success: false, message: 'Choose suspend or reinstate.' });
  if (decision === 'suspend' && (reason.length < 5 || reason.length > 2000)) {
    return res.status(400).json({ success: false, message: 'Provide a suspension reason between 5 and 2,000 characters.' });
  }
  if (reason.length > 2000) return res.status(400).json({ success: false, message: 'The review note must not exceed 2,000 characters.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const current = await client.query('SELECT id, status FROM creator_profiles WHERE id = $1 FOR UPDATE', [creatorId]);
    if (!current.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Creator profile not found.' });
    }
    const expectedStatus = decision === 'suspend' ? 'approved' : 'suspended';
    if (current.rows[0].status !== expectedStatus) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: decision === 'suspend' ? 'Only an approved creator can be suspended.' : 'Only a suspended creator can be reinstated.' });
    }
    const updated = await client.query(
      `UPDATE creator_profiles
       SET status = $2,
           suspension_reason = CASE WHEN $2 = 'suspended' THEN $3 ELSE NULL END,
           suspended_at = CASE WHEN $2 = 'suspended' THEN NOW() ELSE suspended_at END,
           reinstated_at = CASE WHEN $2 = 'approved' THEN NOW() ELSE reinstated_at END,
           reviewed_by = $4, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $1
       RETURNING id, public_name, status, suspension_reason, suspended_at, reinstated_at, updated_at`,
      [creatorId, decision === 'suspend' ? 'suspended' : 'approved', decision === 'suspend' ? reason : null, req.user.id]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', $2, 'creator_profile', $3, $4, $5::jsonb)`,
      [req.user.id, decision === 'suspend' ? 'creator.suspended' : 'creator.reinstated', creatorId,
        decision === 'suspend' ? `Creator suspended: ${reason}` : 'Creator reinstated after suspension',
        JSON.stringify({ decision, reason: reason || null })]
    );
    await enqueueAdminAlert(client, {
      audience: 'moderation',
      sourceEventKey: 'creator_status:' + updated.rows[0].id + ':' + updated.rows[0].status + ':' + String(new Date(updated.rows[0].updated_at).getTime()),
      title: decision === 'suspend' ? 'Creator account suspended' : 'Creator account reinstated',
      message: decision === 'suspend'
        ? 'A creator account was suspended following an administrator review. Check the moderation record for the documented reason.'
        : 'A previously suspended creator account was reinstated after administrator review.',
      actionUrl: '/admin',
    });
    await client.query('COMMIT');
    return res.json({ success: true, creator: updated.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Creator suspension action failed:', error.message);
    return res.status(503).json({ success: false, message: 'The creator access status could not be changed.' });
  } finally { if (client) client.release(); }
});



router.get('/products/queue', requirePermission('products.moderate'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.id, p.title, p.short_description, p.description, p.created_at,
              cp.public_name AS creator_name, u.email AS creator_email,
              pv.id AS version_id, pv.major_version, pv.minor_version, pv.patch_version,
              pv.submitted_at,
              (SELECT COUNT(*)::int FROM lessons l WHERE l.product_version_id = pv.id) AS lesson_count
       FROM products p
       JOIN creator_profiles cp ON cp.id = p.creator_id
       JOIN app_users u ON u.id = cp.user_id
       JOIN LATERAL (
         SELECT id, major_version, minor_version, patch_version, submitted_at
         FROM product_versions
         WHERE product_id = p.id AND status = 'submitted'
         ORDER BY major_version DESC, minor_version DESC, patch_version DESC
         LIMIT 1
       ) pv ON TRUE
       WHERE p.owner_type = 'creator' AND p.moderation_status = 'pending'
       ORDER BY pv.submitted_at ASC NULLS LAST, p.created_at ASC
       LIMIT 100`
    );
    return res.json({ success: true, products: result.rows });
  } catch (error) {
    console.error('Product moderation queue failed:', error.message);
    return res.status(503).json({ success: false, message: 'The content review queue is temporarily unavailable.' });
  }
});

router.patch('/products/:productId/review', requirePermission('products.moderate'), async (req, res) => {
  const { productId } = req.params;
  const decision = typeof req.body.decision === 'string' ? req.body.decision.trim() : '';
  const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : '';

  if (!UUID_PATTERN.test(productId)) {
    return res.status(400).json({ success: false, message: 'A valid tutorial ID is required.' });
  }
  if (!['approved', 'rejected'].includes(decision)) {
    return res.status(400).json({ success: false, message: 'Choose either approve or reject.' });
  }
  if (decision === 'rejected' && (notes.length < 5 || notes.length > 2000)) {
    return res.status(400).json({ success: false, message: 'Provide review feedback between 5 and 2,000 characters.' });
  }
  if (notes.length > 2000) {
    return res.status(400).json({ success: false, message: 'Review notes must not exceed 2,000 characters.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const submitted = await client.query(
      `SELECT p.id, p.title, pv.id AS version_id
       FROM products p
       JOIN product_versions pv ON pv.product_id = p.id AND pv.status = 'submitted'
       WHERE p.id = $1 AND p.owner_type = 'creator' AND p.moderation_status = 'pending'
       ORDER BY pv.major_version DESC, pv.minor_version DESC, pv.patch_version DESC
       LIMIT 1
       FOR UPDATE OF p`,
      [productId]
    );

    if (!submitted.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'A submitted tutorial awaiting review was not found.' });
    }

    const current = submitted.rows[0];
    await client.query(
      `UPDATE products
       SET moderation_status = $2, reviewed_by = $3, reviewed_at = NOW(),
           moderation_notes = $4, updated_at = NOW()
       WHERE id = $1`,
      [productId, decision, req.user.id, notes || null]
    );
    await client.query(
      `UPDATE product_versions
       SET status = $2, approved_at = CASE WHEN $2 = 'approved' THEN NOW() ELSE NULL END,
           updated_at = NOW()
       WHERE id = $1`,
      [current.version_id, decision === 'approved' ? 'approved' : 'draft']
    );
    await client.query(
      `INSERT INTO audit_logs
         (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', $2, 'product', $3, $4, $5::jsonb)`,
      [
        req.user.id,
        decision === 'approved' ? 'product.moderation_approved' : 'product.moderation_rejected',
        productId,
        decision === 'approved' ? 'Creator tutorial approved for publication preparation' : 'Creator tutorial returned for revision',
        JSON.stringify({ decision, notes: notes || null, versionId: current.version_id }),
      ]
    );

    await client.query('COMMIT');
    return res.json({ success: true, product: { id: current.id, title: current.title, moderationStatus: decision } });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Product review rollback failed:', rollbackError.message);
      }
    }
    console.error('Product moderation failed:', error.message);
    return res.status(503).json({ success: false, message: 'The tutorial review could not be completed.' });
  } finally {
    if (client) client.release();
  }
});

router.get('/overview', async (req, res) => {
  try {
    const permissions = req.user.permissions;
    const canReadPlatformAnalytics = permissions.includes('analytics.platform.read');
    const canReadCreators = permissions.includes('creators.review') || canReadPlatformAnalytics;
    const canReadProducts = permissions.includes('products.moderate') || canReadPlatformAnalytics;
    const canReadOrders = permissions.includes('orders.read') || canReadPlatformAnalytics;
    const canReadFinance = permissions.includes('finance.read');
    const [
      creators, products, orders, payments, tickets, payouts, audit, recentOrders,
      financialSales, financialShares, financialRefunds, ledgerBalances, dailyPaidOrders,
    ] = await Promise.all([
      canReadCreators ? pool.query(`SELECT status, COUNT(*)::int AS count FROM creator_profiles GROUP BY status`) : Promise.resolve({ rows: [] }),
      canReadProducts ? pool.query(`SELECT moderation_status, publication_status, COUNT(*)::int AS count FROM products GROUP BY moderation_status, publication_status`) : Promise.resolve({ rows: [] }),
      canReadOrders ? pool.query(`SELECT status, COUNT(*)::int AS count FROM orders GROUP BY status`) : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('payments.read') || canReadFinance
        ? pool.query(`SELECT status, currency_code, COUNT(*)::int AS count, COALESCE(SUM(amount_minor), 0)::text AS amount_minor FROM payments GROUP BY status, currency_code ORDER BY currency_code, status`)
        : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('support.manage')
        ? pool.query(`SELECT status, priority, COUNT(*)::int AS count FROM support_tickets GROUP BY status, priority`)
        : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('payouts.manage') || canReadFinance
        ? pool.query(`SELECT status, currency_code, COUNT(*)::int AS count, COALESCE(SUM(amount_minor), 0)::text AS amount_minor FROM payouts GROUP BY status, currency_code ORDER BY currency_code, status`)
        : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('audit.read')
        ? pool.query(`SELECT a.id, a.action, a.entity_type, a.description, a.created_at, u.display_name AS actor_name FROM audit_logs a LEFT JOIN app_users u ON u.id = a.actor_user_id ORDER BY a.created_at DESC LIMIT 12`)
        : Promise.resolve({ rows: [] }),
      req.user.permissions.includes('orders.read')
        ? pool.query(`SELECT id, order_reference, customer_email, currency_code, total_minor, status, created_at FROM orders ORDER BY created_at DESC LIMIT 8`)
        : Promise.resolve({ rows: [] }),
      canReadFinance
        ? pool.query(`
            SELECT currency_code, COUNT(*)::int AS paid_order_count,
                   COALESCE(SUM(subtotal_minor), 0)::text AS gross_sales_minor,
                   COALESCE(SUM(processing_fee_minor), 0)::text AS processing_fees_minor,
                   COALESCE(SUM(total_minor), 0)::text AS customer_paid_minor
            FROM orders
            WHERE status IN ('paid', 'partially_refunded', 'refunded')
            GROUP BY currency_code
            ORDER BY currency_code
          `)
        : Promise.resolve({ rows: [] }),
      canReadFinance
        ? pool.query(`
            SELECT oi.currency_code,
                   COALESCE(SUM(oi.creator_share_minor) FILTER (WHERE oi.owner_type_snapshot = 'creator'), 0)::text AS creator_share_minor,
                   COALESCE(SUM(oi.platform_share_minor), 0)::text AS platform_share_minor
            FROM order_items oi
            JOIN orders o ON o.id = oi.order_id
            WHERE o.status IN ('paid', 'partially_refunded', 'refunded')
            GROUP BY oi.currency_code
            ORDER BY oi.currency_code
          `)
        : Promise.resolve({ rows: [] }),
      canReadFinance
        ? pool.query(`
            SELECT currency_code, COUNT(*)::int AS successful_refund_count,
                   COALESCE(SUM(amount_minor), 0)::text AS refunded_minor
            FROM refunds
            WHERE status = 'successful'
            GROUP BY currency_code
            ORDER BY currency_code
          `)
        : Promise.resolve({ rows: [] }),
      canReadFinance
        ? pool.query(`
            SELECT fa.currency_code, fa.account_purpose,
                   COALESCE(SUM(
                     CASE
                       WHEN fa.account_type IN ('asset', 'expense')
                         THEN CASE WHEN le.entry_type = 'debit' THEN le.amount_minor ELSE -le.amount_minor END
                       ELSE CASE WHEN le.entry_type = 'credit' THEN le.amount_minor ELSE -le.amount_minor END
                     END
                   ), 0)::text AS balance_minor
            FROM financial_accounts fa
            JOIN ledger_entries le ON le.account_id = fa.id
            JOIN ledger_transactions lt ON lt.id = le.transaction_id
            WHERE fa.is_active = TRUE AND lt.transaction_status = 'posted'
            GROUP BY fa.currency_code, fa.account_purpose
            ORDER BY fa.currency_code, fa.account_purpose
          `)
        : Promise.resolve({ rows: [] }),
      canReadFinance
        ? pool.query(`
            SELECT days.day::date AS day, COUNT(o.id)::int AS paid_orders
            FROM generate_series(
              CURRENT_DATE - INTERVAL '29 days',
              CURRENT_DATE,
              INTERVAL '1 day'
            ) AS days(day)
            LEFT JOIN orders o
              ON o.status IN ('paid', 'partially_refunded', 'refunded')
             AND o.created_at >= days.day
             AND o.created_at < days.day + INTERVAL '1 day'
            GROUP BY days.day
            ORDER BY days.day
          `)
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
        financial: canReadFinance ? {
          paidSales: financialSales.rows,
          revenueShares: financialShares.rows,
          refunds: financialRefunds.rows,
          ledgerBalances: ledgerBalances.rows,
          dailyPaidOrders: dailyPaidOrders.rows,
        } : null,
      },
      recentAuditEvents: audit.rows,
      recentOrders: recentOrders.rows,
    });
  } catch (error) {
    console.error('Admin overview failed:', error.message);
    res.status(503).json({ success: false, message: 'Administrative overview is temporarily unavailable.' });
  }
});


const financePayoutRoles = requireRole('super_admin', 'platform_admin', 'finance_admin');

router.get('/payouts', financePayoutRoles, requirePermission('payouts.manage'), async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT p.id, p.payout_reference, p.creator_id, cp.public_name AS creator_name, " +
      "p.currency_code, p.amount_minor::text, p.status, p.request_type, p.requested_at, p.processed_at, " +
      "pa.provider_reference, pa.status AS attempt_status, pa.failure_reason " +
      "FROM payouts p JOIN creator_profiles cp ON cp.id = p.creator_id " +
      "LEFT JOIN LATERAL (SELECT provider_reference, status, failure_reason FROM payout_attempts " +
      "WHERE payout_id = p.id ORDER BY attempt_number DESC LIMIT 1) pa ON TRUE " +
      "ORDER BY CASE p.status WHEN 'requested' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, p.requested_at ASC LIMIT 200"
    );
    return res.json({ success: true, payouts: result.rows });
  } catch (error) {
    console.error('Admin payout queue failed:', error.message);
    return res.status(503).json({ success: false, message: 'Payout queue is temporarily unavailable.' });
  }
});

router.patch('/payouts/:payoutId/approve', financePayoutRoles, requirePermission('payouts.manage'), async (req, res) => {
  const { payoutId } = req.params;
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payoutId)) {
    return res.status(400).json({ success: false, message: 'A valid payout ID is required.' });
  }
  if (reason.length < 5 || reason.length > 1000) {
    return res.status(400).json({ success: false, message: 'Provide an approval reason between 5 and 1,000 characters.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query('SELECT id, status, currency_code, amount_minor FROM payouts WHERE id = $1 FOR UPDATE', [payoutId]);
    if (!current.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Payout not found.' });
    }
    if (!['requested', 'failed'].includes(current.rows[0].status)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Only a requested or failed payout can be approved.' });
    }
    const updated = await client.query(
      "UPDATE payouts SET status = 'approved', updated_at = NOW() WHERE id = $1 RETURNING id, status, currency_code, amount_minor::text, updated_at",
      [payoutId]
    );
    await enqueuePayoutStatusNotification(client, payoutId, 'approved', updated.rows[0].updated_at.toISOString());
    await client.query(
      "INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data) " +
      "VALUES ($1, 'user', 'payout.admin_approved', 'payout', $2, $3, $4::jsonb)",
      [req.user.id, payoutId, reason, JSON.stringify(updated.rows[0])]
    );
    await client.query('COMMIT');
    return res.json({ success: true, payout: updated.rows[0] });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('Admin payout approval failed:', error.message);
    return res.status(503).json({ success: false, message: 'Payout approval could not be completed.' });
  } finally {
    client.release();
  }
});

router.post('/payouts/:payoutId/send', financePayoutRoles, requirePermission('payouts.manage'), async (req, res) => {
  try {
    const { initiateApprovedPaystackPayout } = require('../lib/creatorPaystackPayouts');
    const result = await initiateApprovedPaystackPayout(pool, req.params.payoutId);
    return res.status(result.initiated ? 202 : 200).json({ success: true, ...result });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 503;
    return res.status(status).json({ success: false, message: error.message || 'Payout transfer could not be started.' });
  }
});

router.get('/reports', requirePermission('products.moderate'), async (req, res) => {
  try {
    const [contentReports, reviewReports] = await Promise.all([
      pool.query(
        `SELECT id, 'content' AS report_type, target_type, target_id, reason,
                description AS details, status, reporter_email, created_at
         FROM content_reports
         WHERE status IN ('pending', 'reviewing')
         ORDER BY created_at ASC LIMIT 100`
      ),
      pool.query(
        `SELECT id, 'review' AS report_type, 'review' AS target_type, review_id AS target_id,
                reason, details, status, reporter_email, created_at
         FROM review_reports
         WHERE status IN ('pending', 'reviewing')
         ORDER BY created_at ASC LIMIT 100`
      ),
    ]);
    const reports = [...contentReports.rows, ...reviewReports.rows]
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
      .slice(0, 150);
    return res.json({ success: true, reports });
  } catch (error) {
    console.error('Moderation report queue failed:', error.message);
    return res.status(503).json({ success: false, message: 'The moderation queue is temporarily unavailable.' });
  }
});

router.patch('/reports/:reportType/:reportId', requirePermission('products.moderate'), async (req, res) => {
  const { reportType, reportId } = req.params;
  const decision = typeof req.body?.decision === 'string' ? req.body.decision.trim() : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!['content', 'review'].includes(reportType) || !UUID_PATTERN.test(reportId)) {
    return res.status(400).json({ success: false, message: 'Choose a valid report.' });
  }
  if (!['reviewing', 'resolved', 'dismissed', 'hide_content', 'suspend_creator'].includes(decision)) {
    return res.status(400).json({ success: false, message: 'Choose a valid moderation action.' });
  }
  if (reason.length < 5 || reason.length > 2000) {
    return res.status(400).json({ success: false, message: 'Provide a moderation reason between 5 and 2,000 characters.' });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const table = reportType === 'content' ? 'content_reports' : 'review_reports';
    const current = await client.query(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [reportId]);
    if (!current.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }
    if (!['pending', 'reviewing'].includes(current.rows[0].status)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This report has already been resolved or dismissed.' });
    }
    const report = current.rows[0];
    let moderatedTarget = null;
    let moderationTargetType = 'report';
    let moderationTargetId = reportId;
    let moderationAction = decision === 'dismissed' ? 'report_dismissed' : 'other';
    let reportStatus = decision;
    if (decision === 'hide_content') {
      if (reportType === 'review') {
        const hidden = await client.query(
          `UPDATE product_reviews SET status = 'hidden', updated_at = NOW()
           WHERE id = $1 AND status = 'published' RETURNING id`,
          [report.review_id]
        );
        if (!hidden.rowCount) {
          await client.query('ROLLBACK');
          return res.status(409).json({ success: false, message: 'The review is no longer published.' });
        }
        moderationTargetType = 'review';
        moderationTargetId = report.review_id;
        moderationAction = 'hidden';
      } else if (report.target_type !== 'creator') {
        const product = await client.query(
          `SELECT p.id FROM products p
           LEFT JOIN product_versions pv ON pv.product_id = p.id
           LEFT JOIN lessons l ON l.product_version_id = pv.id
           LEFT JOIN lesson_media lm ON lm.lesson_id = l.id
           WHERE (p.id = $1 AND $2 = 'product')
              OR (pv.id = $1 AND $2 = 'product_version')
              OR (l.id = $1 AND $2 = 'lesson')
              OR (lm.id = $1 AND $2 = 'media')
           LIMIT 1 FOR UPDATE OF p`,
          [report.target_id, report.target_type]
        );
        if (!product.rowCount) {
          await client.query('ROLLBACK');
          return res.status(404).json({ success: false, message: 'The reported product is no longer available.' });
        }
        await client.query(
          `UPDATE products SET moderation_status = 'suspended', publication_status = 'unpublished', updated_at = NOW()
           WHERE id = $1`, [product.rows[0].id]
        );
        moderationTargetType = 'product';
        moderationTargetId = product.rows[0].id;
        moderationAction = 'hidden';
      } else {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Use the creator suspension action for creator reports.' });
      }
      reportStatus = 'resolved';
    }
    if (decision === 'suspend_creator') {
      if (reportType !== 'content' || report.target_type !== 'creator' || !req.user.permissions.includes('creators.suspend')) {
        await client.query('ROLLBACK');
        return res.status(403).json({ success: false, message: 'Creator suspension permission is required for this report.' });
      }
      const suspended = await client.query(
        `UPDATE creator_profiles SET status = 'suspended', suspension_reason = $2,
           suspended_at = NOW(), reviewed_by = $3, reviewed_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND status = 'approved' RETURNING id`,
        [report.target_id, reason, req.user.id]
      );
      if (!suspended.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ success: false, message: 'The creator is no longer in an approved state.' });
      }
      moderationTargetType = 'creator';
      moderationTargetId = report.target_id;
      moderationAction = 'suspended';
      reportStatus = 'resolved';
    }
    const updated = reportType === 'content'
      ? await client.query(
          `UPDATE content_reports SET status = $2, assigned_to = $3,
             resolved_at = CASE WHEN $2 IN ('resolved', 'dismissed') THEN NOW() ELSE NULL END
           WHERE id = $1 RETURNING id, status, target_type, target_id`,
          [reportId, reportStatus, req.user.id]
        )
      : await client.query(
          `UPDATE review_reports SET status = $2, reviewed_by = $3,
             reviewed_at = CASE WHEN $2 IN ('resolved', 'dismissed') THEN NOW() ELSE NULL END
           WHERE id = $1 RETURNING id, status, review_id`,
          [reportId, reportStatus, req.user.id]
        );
    await client.query(
      `INSERT INTO moderation_actions
         (moderator_id, target_type, target_id, action, reason, internal_notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [req.user.id, moderationTargetType, moderationTargetId, moderationAction, reason, JSON.stringify({ reportType, decision, reportId })]
    );
    await client.query(
      `INSERT INTO audit_logs
         (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'moderation.report_updated', $2, $3, $4, $5::jsonb)`,
      [req.user.id, reportType + '_report', reportId, reason, JSON.stringify({ decision })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, report: updated.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Moderation report update failed:', error.message);
    return res.status(503).json({ success: false, message: 'The report could not be updated.' });
  } finally { if (client) client.release(); }
});


router.get('/copyright-notices', requirePermission('products.moderate'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, reporter_email, claimant_name, claimant_email, rights_owner_name,
              target_type, target_id, copyrighted_work_description, infringing_location_url,
              status, created_at
       FROM copyright_notices
       WHERE status IN ('pending', 'reviewing')
       ORDER BY created_at ASC LIMIT 100`
    );
    return res.json({ success: true, notices: result.rows });
  } catch (error) {
    console.error('Copyright notice queue failed:', error.message);
    return res.status(503).json({ success: false, message: 'Copyright notices are temporarily unavailable.' });
  }
});

router.patch('/copyright-notices/:noticeId', requirePermission('products.moderate'), async (req, res) => {
  const { noticeId } = req.params;
  const decision = typeof req.body?.decision === 'string' ? req.body.decision.trim() : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!UUID_PATTERN.test(noticeId)) return res.status(400).json({ success: false, message: 'A valid copyright notice is required.' });
  if (!['reviewing', 'takedown_issued', 'rejected'].includes(decision)) return res.status(400).json({ success: false, message: 'Choose reviewing, takedown issued or rejected.' });
  if (reason.length < 5 || reason.length > 2000) return res.status(400).json({ success: false, message: 'Provide a decision reason between 5 and 2,000 characters.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const current = await client.query('SELECT * FROM copyright_notices WHERE id = $1 FOR UPDATE', [noticeId]);
    if (!current.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Copyright notice not found.' });
    }
    const notice = current.rows[0];
    if (!['pending', 'reviewing'].includes(notice.status)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This copyright notice has already received a final decision.' });
    }
    let actionTargetType = 'report';
    let actionTargetId = noticeId;
    let action = decision === 'rejected' ? 'rejected' : 'other';
    if (decision === 'takedown_issued') {
      if (notice.target_type === 'creator') {
        if (!req.user.permissions.includes('creators.suspend')) {
          await client.query('ROLLBACK');
          return res.status(403).json({ success: false, message: 'Creator suspension permission is required for this takedown.' });
        }
        const creator = await client.query(
          `UPDATE creator_profiles SET status = 'suspended', suspension_reason = $2,
             suspended_at = NOW(), reviewed_by = $3, reviewed_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND status = 'approved' RETURNING id`,
          [notice.target_id, reason, req.user.id]
        );
        if (!creator.rowCount) {
          await client.query('ROLLBACK');
          return res.status(409).json({ success: false, message: 'The creator is not currently approved.' });
        }
        actionTargetType = 'creator';
        actionTargetId = notice.target_id;
        action = 'suspended';
      } else {
        const product = await client.query(
          `SELECT p.id FROM products p
           LEFT JOIN product_versions pv ON pv.product_id = p.id
           LEFT JOIN lessons l ON l.product_version_id = pv.id
           LEFT JOIN lesson_media lm ON lm.lesson_id = l.id
           WHERE (p.id = $1 AND $2 = 'product')
              OR (pv.id = $1 AND $2 = 'product_version')
              OR (l.id = $1 AND $2 = 'lesson')
              OR (lm.id = $1 AND $2 = 'media')
           LIMIT 1 FOR UPDATE OF p`,
          [notice.target_id, notice.target_type]
        );
        if (!product.rowCount) {
          await client.query('ROLLBACK');
          return res.status(404).json({ success: false, message: 'The reported content is no longer available.' });
        }
        await client.query(
          `UPDATE products SET moderation_status = 'suspended', publication_status = 'unpublished', updated_at = NOW()
           WHERE id = $1`, [product.rows[0].id]
        );
        actionTargetType = 'product';
        actionTargetId = product.rows[0].id;
        action = 'hidden';
      }
    }
    const updated = await client.query(
      `UPDATE copyright_notices
       SET status = $2, reviewed_by = $3, reviewed_at = CASE WHEN $2 = 'reviewing' THEN NULL ELSE NOW() END,
           decision_reason = $4, updated_at = NOW()
       WHERE id = $1 RETURNING id, status, reviewed_at`,
      [noticeId, decision, req.user.id, reason]
    );
    await client.query(
      `INSERT INTO moderation_actions (moderator_id, target_type, target_id, action, reason, internal_notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [req.user.id, actionTargetType, actionTargetId, action, reason, JSON.stringify({ noticeId, decision, targetType: notice.target_type, targetId: notice.target_id })]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'copyright.notice_decided', 'copyright_notice', $2, $3, $4::jsonb)`,
      [req.user.id, noticeId, reason, JSON.stringify({ decision })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, notice: updated.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Copyright notice decision failed:', error.message);
    return res.status(503).json({ success: false, message: 'The copyright notice decision could not be saved.' });
  } finally { if (client) client.release(); }
});


router.get('/audit-logs', requirePermission('audit.read'), async (req, res) => {
  if (['action', 'entityType', 'search'].some(key => req.query[key] !== undefined && (typeof req.query[key] !== 'string' || req.query[key].length > ({ action: 120, entityType: 80, search: 180 }[key])))) return res.status(400).json({ success: false, message: 'One or more audit filters are invalid.' });
  if (req.query.actorId !== undefined && (typeof req.query.actorId !== 'string' || !UUID_PATTERN.test(req.query.actorId))) return res.status(400).json({ success: false, message: 'Choose a valid audit actor.' });
  if (!validIntegerQuery(req.query.page, 1, 100000) || !validIntegerQuery(req.query.pageSize, 10, 100)) return res.status(400).json({ success: false, message: 'Audit pagination values are invalid.' });
  const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
  const entityType = typeof req.query.entityType === 'string' ? req.query.entityType.trim() : '';
  const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
  const pageSize = Math.max(10, Math.min(100, Number.parseInt(req.query.pageSize, 10) || 25));
  const offset = (page - 1) * pageSize;
  try {
    const result = await pool.query(
      `SELECT a.id, a.action, a.entity_type, a.entity_id, a.description,
              a.actor_type, a.actor_user_id, u.display_name AS actor_name,
              a.correlation_id, a.created_at,
              COUNT(*) OVER()::int AS total_count
       FROM audit_logs a
       LEFT JOIN app_users u ON u.id = a.actor_user_id
       WHERE ($1 = '' OR a.action ILIKE '%' || $1 || '%')
         AND ($2 = '' OR a.entity_type = $2)
         AND ($3 = '' OR a.actor_user_id = $3::uuid)
         AND ($4 = '' OR a.description ILIKE '%' || $4 || '%'
              OR a.entity_id::text ILIKE '%' || $4 || '%')
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT $5 OFFSET $6`,
      [action, entityType, actorId, search, pageSize, offset]
    );
    return res.json({
      success: true,
      events: result.rows,
      pagination: { page, pageSize, total: result.rows[0]?.total_count || 0 },
    });
  } catch (error) {
    console.error('Admin audit log query failed:', error.message);
    return res.status(503).json({ success: false, message: 'Audit history is temporarily unavailable.' });
  }
});


router.get('/analytics/platform', requirePermission('analytics.platform.read'), async (req, res) => {
  const allowedPeriods = [7, 30, 90, 365];
  if (req.query.days !== undefined && (typeof req.query.days !== 'string' || !/^\\d+$/.test(req.query.days) || !allowedPeriods.includes(Number(req.query.days)))) {
    return res.status(400).json({ success: false, message: 'Choose a valid analytics period.' });
  }
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  try {
    const [totals, revenue, dailyOrders, dailyRevenue, topProducts, paymentHealth, customerGrowth] = await Promise.all([
      pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM app_users) AS total_users,
           (SELECT COUNT(*)::int FROM creator_profiles WHERE status = 'approved') AS approved_creators,
           (SELECT COUNT(*)::int FROM products WHERE moderation_status = 'approved' AND publication_status = 'published') AS published_products,
           (SELECT COUNT(*)::int FROM orders) AS total_orders,
           (SELECT COUNT(*)::int FROM orders WHERE status = 'paid') AS paid_orders,
           (SELECT COUNT(*)::int FROM purchases WHERE entitlement_status = 'active') AS active_entitlements`
      ),
      pool.query(
        `SELECT currency_code, COUNT(*)::int AS paid_orders,
                COALESCE(SUM(subtotal_minor), 0)::text AS sales_subtotal_minor,
                COALESCE(SUM(processing_fee_minor), 0)::text AS processing_fees_minor,
                COALESCE(SUM(total_minor), 0)::text AS customer_paid_minor
         FROM orders
         WHERE status = 'paid' AND created_at >= NOW() - ($1 * INTERVAL '1 day')
         GROUP BY currency_code ORDER BY currency_code`,
        [days]
      ),
      pool.query(
        `SELECT series.day::date AS day, COUNT(o.id)::int AS paid_orders
         FROM generate_series(CURRENT_DATE - ($1 - 1) * INTERVAL '1 day', CURRENT_DATE, INTERVAL '1 day') series(day)
         LEFT JOIN orders o ON o.status = 'paid'
           AND o.created_at >= series.day AND o.created_at < series.day + INTERVAL '1 day'
         GROUP BY series.day ORDER BY series.day`,
        [days]
      ),
      pool.query(
        `SELECT series.day::date AS day, o.currency_code,
                COALESCE(SUM(o.total_minor), 0)::text AS customer_paid_minor,
                COUNT(o.id)::int AS paid_orders
         FROM generate_series(CURRENT_DATE - ($1 - 1) * INTERVAL '1 day', CURRENT_DATE, INTERVAL '1 day') series(day)
         LEFT JOIN orders o ON o.status = 'paid'
           AND o.created_at >= series.day AND o.created_at < series.day + INTERVAL '1 day'
         GROUP BY series.day, o.currency_code ORDER BY series.day, o.currency_code`,
        [days]
      ),
      pool.query(
        `SELECT oi.product_id, oi.product_title_snapshot, oi.version_label_snapshot,
                oi.currency_code, COUNT(DISTINCT o.id)::int AS paid_orders,
                COALESCE(SUM(oi.line_total_minor), 0)::text AS sales_minor
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE o.status = 'paid' AND o.created_at >= NOW() - ($1 * INTERVAL '1 day')
         GROUP BY oi.product_id, oi.product_title_snapshot, oi.version_label_snapshot, oi.currency_code
         ORDER BY SUM(oi.line_total_minor) DESC LIMIT 20`,
        [days]
      ),
      pool.query(
        `SELECT p.currency_code, p.status, COUNT(*)::int AS payment_count,
                COALESCE(SUM(p.amount_minor), 0)::text AS amount_minor
         FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE o.created_at >= NOW() - ($1 * INTERVAL '1 day')
         GROUP BY p.currency_code, p.status ORDER BY p.currency_code, p.status`,
        [days]
      ),
      pool.query(
        `SELECT first_order.day::date AS day, COUNT(*)::int AS new_customers
         FROM (
           SELECT LOWER(customer_email) AS customer_email, MIN(created_at)::date AS day
           FROM orders WHERE status = 'paid' GROUP BY LOWER(customer_email)
         ) first_order
         WHERE first_order.day >= CURRENT_DATE - ($1 - 1) * INTERVAL '1 day'
         GROUP BY first_order.day ORDER BY first_order.day`,
        [days]
      ),
    ]);
    return res.json({
      success: true,
      generatedAt: new Date().toISOString(),
      periodDays: days,
      totals: totals.rows[0],
      revenueByCurrency: revenue.rows,
      dailyPaidOrders: dailyOrders.rows,
      dailyRevenueByCurrency: dailyRevenue.rows,
      topProducts: topProducts.rows,
      paymentHealth: paymentHealth.rows,
      newCustomers: customerGrowth.rows,
      currencyNote: 'Monetary totals remain separated by ISO currency and are never added across currencies.',
    });
  } catch (error) {
    console.error('Platform analytics query failed:', error.message);
    return res.status(503).json({ success: false, message: 'Platform analytics are temporarily unavailable.' });
  }
});


router.get('/jobs', requirePermission('jobs.manage'), async (req, res) => {
  try {
    const [jobs, runs, alerts, queues, retryable] = await Promise.all([
      pool.query(
        `SELECT job_key, display_name, enabled, status, last_started_at,
                last_heartbeat_at, last_finished_at, last_succeeded_at,
                last_failed_at, consecutive_failures, last_error, updated_at,
                CASE
                  WHEN enabled = FALSE THEN 'disabled'
                  WHEN status = 'running' AND job_key = 'weekly_payout_scheduler'
                    AND last_heartbeat_at < NOW() - INTERVAL '26 hours' THEN 'stale'
                  WHEN status = 'running' AND last_heartbeat_at < NOW() - INTERVAL '5 minutes' THEN 'stale'
                  WHEN consecutive_failures >= 3 THEN 'critical'
                  ELSE status
                END AS health_state
         FROM worker_jobs ORDER BY display_name`
      ),
      pool.query(
        `SELECT id, job_key, status, started_at, finished_at, duration_ms,
                claimed_count, succeeded_count, failed_count, error_message
         FROM worker_job_runs ORDER BY started_at DESC LIMIT 100`
      ),
      pool.query(
        `SELECT id, job_key, severity, status, message, created_at
         FROM worker_job_alerts WHERE status IN ('open', 'acknowledged')
         ORDER BY CASE severity WHEN 'critical' THEN 0 ELSE 1 END, created_at DESC LIMIT 100`
      ),
      pool.query(
        `SELECT 'purchase_email' AS queue, status, COUNT(*)::int AS count
         FROM purchase_email_outbox GROUP BY status
         UNION ALL
         SELECT 'customer_access_email', status, COUNT(*)::int
         FROM customer_access_email_outbox GROUP BY status
         UNION ALL
         SELECT 'notification_email', status, COUNT(*)::int
         FROM notification_deliveries WHERE channel = 'email' GROUP BY status
         UNION ALL
         SELECT 'paystack_webhook', processing_status, COUNT(*)::int
         FROM payment_webhook_events WHERE provider = 'paystack' GROUP BY processing_status
         ORDER BY queue, status`
      ),
      pool.query(
        `SELECT 'purchase_email' AS job_key, id, status, attempt_count AS attempts, last_error, updated_at
         FROM purchase_email_outbox WHERE status IN ('failed', 'dead')
         UNION ALL
         SELECT 'customer_access_email', id, status, attempt_count, last_error, updated_at
         FROM customer_access_email_outbox WHERE status IN ('failed', 'dead')
         UNION ALL
         SELECT 'paystack_webhook', id, processing_status, processing_attempts, last_error, received_at
         FROM payment_webhook_events
         WHERE provider = 'paystack' AND processing_status = 'failed'
           AND event_type IN ('charge.success', 'charge.failed')
         ORDER BY updated_at DESC LIMIT 100`
      ),
    ]);
    return res.json({ success: true, jobs: jobs.rows, recentRuns: runs.rows, alerts: alerts.rows, queues: queues.rows, retryable: retryable.rows });
  } catch (error) {
    console.error('Worker monitoring dashboard failed:', error.message);
    return res.status(503).json({ success: false, message: 'Background job monitoring is temporarily unavailable.' });
  }
});

router.post('/jobs/:jobKey/retry/:recordId', requirePermission('jobs.manage'), async (req, res) => {
  const { jobKey, recordId } = req.params;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const retryTargets = {
    purchase_email: {
      table: 'purchase_email_outbox',
      sql: `UPDATE purchase_email_outbox SET status = 'pending', attempt_count = 0,
              next_attempt_at = NOW(), last_error = NULL, updated_at = NOW()
            WHERE id = $1 AND status IN ('failed', 'dead') RETURNING id`,
    },
    customer_access_email: {
      table: 'customer_access_email_outbox',
      sql: `UPDATE customer_access_email_outbox SET status = 'pending', attempt_count = 0,
              next_attempt_at = NOW(), last_error = NULL, updated_at = NOW()
            WHERE id = $1 AND status IN ('failed', 'dead') RETURNING id`,
    },
    paystack_webhook: {
      table: 'payment_webhook_events',
      sql: `UPDATE payment_webhook_events SET processing_status = 'received',
              processing_attempts = 0, processing_started_at = NULL,
              processed_at = NULL, last_error = NULL
            WHERE id = $1 AND provider = 'paystack' AND processing_status = 'failed'
              AND event_type IN ('charge.success', 'charge.failed') RETURNING id`,
    },
  };
  if (!retryTargets[jobKey] || !UUID_PATTERN.test(recordId)) return res.status(400).json({ success: false, message: 'This job record is not eligible for manual retry.' });
  if (reason.length < 5 || reason.length > 1000) return res.status(400).json({ success: false, message: 'Provide a retry reason between 5 and 1,000 characters.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(retryTargets[jobKey].sql, [recordId]);
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'The record is not in a retryable failed/dead state.' });
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'worker.job_retried', $2, $3, $4, $5::jsonb)`,
      [req.user.id, retryTargets[jobKey].table, recordId, reason, JSON.stringify({ jobKey })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, message: 'The failed job record has been requeued for automatic processing.' });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Worker record retry failed:', error.message);
    return res.status(503).json({ success: false, message: 'The job record could not be requeued.' });
  } finally { if (client) client.release(); }
});

router.post('/jobs/alerts/:alertId/acknowledge', requirePermission('jobs.manage'), async (req, res) => {
  const { alertId } = req.params;
  if (!UUID_PATTERN.test(alertId)) return res.status(400).json({ success: false, message: 'A valid worker alert is required.' });
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  if (note.length < 5 || note.length > 1000) return res.status(400).json({ success: false, message: 'Provide an acknowledgement note between 5 and 1,000 characters.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE worker_job_alerts SET status = 'acknowledged', acknowledged_by = $2,
         acknowledged_at = NOW(), message = message || E'\\nAcknowledged: ' || $3
       WHERE id = $1 AND status = 'open' RETURNING id, job_key, status, acknowledged_at`,
      [alertId, req.user.id, note]
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This alert is no longer open.' });
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description)
       VALUES ($1, 'user', 'worker.alert_acknowledged', 'worker_job_alert', $2, $3)`,
      [req.user.id, alertId, note]
    );
    await client.query('COMMIT');
    return res.json({ success: true, alert: result.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Worker alert acknowledgement failed:', error.message);
    return res.status(503).json({ success: false, message: 'The worker alert could not be acknowledged.' });
  } finally { if (client) client.release(); }
});


router.get('/users', requirePermission('users.read'), async (req, res) => {
  if (req.query.search !== undefined && (typeof req.query.search !== 'string' || req.query.search.length > 180)) return res.status(400).json({ success: false, message: 'User search filter is invalid.' });
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (req.query.status !== undefined && (typeof req.query.status !== 'string' || !['active', 'suspended', 'closed'].includes(req.query.status))) return res.status(400).json({ success: false, message: 'Choose a valid account status.' });
  if (!validIntegerQuery(req.query.page, 1, 100000) || !validIntegerQuery(req.query.pageSize, 10, 100)) return res.status(400).json({ success: false, message: 'User pagination values are invalid.' });
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
  const pageSize = Math.max(10, Math.min(100, Number.parseInt(req.query.pageSize, 10) || 25));
  try {
    const result = await pool.query(
      `SELECT u.id, u.email, u.display_name, u.email_verified_at, u.account_status, u.created_at,
              cp.id AS creator_profile_id, cp.public_name AS creator_public_name, cp.status AS creator_status,
              COALESCE(ARRAY_AGG(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), ARRAY[]::VARCHAR[]) AS roles,
              COUNT(*) OVER()::int AS total_count
       FROM app_users u
       LEFT JOIN user_role_assignments ura ON ura.user_id = u.id AND ura.revoked_at IS NULL
       LEFT JOIN roles r ON r.id = ura.role_id
       LEFT JOIN creator_profiles cp ON cp.user_id = u.id
       WHERE ($1 = '' OR u.account_status = $1)
         AND ($2 = '' OR u.email ILIKE '%' || $2 || '%' OR COALESCE(u.display_name, '') ILIKE '%' || $2 || '%')
       GROUP BY u.id, cp.id
       ORDER BY u.created_at DESC, u.id DESC
       LIMIT $3 OFFSET $4`,
      [status, search, pageSize, (page - 1) * pageSize]
    );
    return res.json({ success: true, users: result.rows, pagination: { page, pageSize, total: result.rows[0]?.total_count || 0 } });
  } catch (error) {
    console.error('Admin user list failed:', error.message);
    return res.status(503).json({ success: false, message: 'User records are temporarily unavailable.' });
  }
});

router.get('/users/:userId', requirePermission('users.read'), async (req, res) => {
  if (!UUID_PATTERN.test(req.params.userId)) return res.status(400).json({ success: false, message: 'A valid user is required.' });
  try {
    const result = await pool.query(
      `SELECT u.id, u.email, u.display_name, u.email_verified_at, u.account_status, u.created_at,
              cp.id AS creator_profile_id, cp.public_name AS creator_public_name,
              cp.status AS creator_status, cp.suspension_reason AS creator_suspension_reason,
              COALESCE(ARRAY_AGG(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), ARRAY[]::VARCHAR[]) AS roles
       FROM app_users u
       LEFT JOIN user_role_assignments ura ON ura.user_id = u.id AND ura.revoked_at IS NULL
       LEFT JOIN roles r ON r.id = ura.role_id
       LEFT JOIN creator_profiles cp ON cp.user_id = u.id
       WHERE u.id = $1 GROUP BY u.id, cp.id LIMIT 1`,
      [req.params.userId]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'User not found.' });
    return res.json({ success: true, user: result.rows[0] });
  } catch (error) {
    console.error('Admin user detail failed:', error.message);
    return res.status(503).json({ success: false, message: 'User detail is temporarily unavailable.' });
  }
});

router.patch('/users/:userId/status', requireRole('super_admin', 'platform_admin'), requirePermission('users.manage'), async (req, res) => {
  const { userId } = req.params;
  const status = typeof req.body?.status === 'string' ? req.body.status : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!UUID_PATTERN.test(userId)) return res.status(400).json({ success: false, message: 'A valid user is required.' });
  if (!['active', 'suspended', 'closed'].includes(status)) return res.status(400).json({ success: false, message: 'Choose active, suspended or closed.' });
  if (reason.length < 5 || reason.length > 2000) return res.status(400).json({ success: false, message: 'Provide a reason between 5 and 2,000 characters.' });
  if (userId === req.user.id && status !== 'active') return res.status(409).json({ success: false, message: 'You cannot suspend or close your own active admin account.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const current = await client.query('SELECT id, account_status FROM app_users WHERE id = $1 FOR UPDATE', [userId]);
    if (!current.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    const privilegedRole = await client.query(
      `SELECT r.code FROM user_role_assignments ura JOIN roles r ON r.id = ura.role_id
       WHERE ura.user_id = $1 AND ura.revoked_at IS NULL
         AND r.code IN ('super_admin', 'platform_admin') LIMIT 1`,
      [userId]
    );
    if (privilegedRole.rowCount && !req.user.roles.includes('super_admin')) {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: 'Only a super administrator can change another platform administrator account.' });
    }
    if (status !== 'active') {
      const protectedAdmin = await client.query(
        `SELECT 1 FROM user_role_assignments ura JOIN roles r ON r.id = ura.role_id
         WHERE ura.user_id = $1 AND ura.revoked_at IS NULL AND r.code = 'super_admin'`,
        [userId]
      );
      if (protectedAdmin.rowCount) {
        const activeAdmins = await client.query(
          `SELECT COUNT(DISTINCT u.id)::int AS count FROM app_users u
           JOIN user_role_assignments ura ON ura.user_id = u.id AND ura.revoked_at IS NULL
           JOIN roles r ON r.id = ura.role_id
           WHERE r.code = 'super_admin' AND u.account_status = 'active'`
        );
        if (Number(activeAdmins.rows[0]?.count || 0) <= 1) {
          await client.query('ROLLBACK');
          return res.status(409).json({ success: false, message: 'The last active super administrator cannot be suspended or closed.' });
        }
      }
    }
    const updated = await client.query(
      `UPDATE app_users SET account_status = $2, updated_at = NOW()
       WHERE id = $1 RETURNING id, email, account_status, updated_at`,
      [userId, status]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'user.account_status_changed', 'app_user', $2, $3, $4::jsonb)`,
      [req.user.id, userId, reason, JSON.stringify({ status, previousStatus: current.rows[0].account_status })]
    );
    await enqueueAdminAlert(client, {
      audience: 'security',
      sourceEventKey: 'account_status:' + updated.rows[0].id + ':' + status + ':' + String(new Date(updated.rows[0].updated_at).getTime()),
      title: 'User account status changed',
      message: 'An administrator changed a user account status to ' + status + '. Review the immutable audit record if further investigation is required.',
      actionUrl: '/admin/users',
    });
    await client.query('COMMIT');
    return res.json({ success: true, user: updated.rows[0], message: 'Account status updated. Authentication checks will enforce this status on subsequent requests.' });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Admin user status change failed:', error.message);
    return res.status(503).json({ success: false, message: 'User account status could not be changed.' });
  } finally { if (client) client.release(); }
});

router.post('/users/:userId/roles', requireRole('super_admin'), requirePermission('users.manage'), async (req, res) => {
  const { userId } = req.params;
  const roleCode = typeof req.body?.roleCode === 'string' ? req.body.roleCode : '';
  const allowedRoles = new Set(['customer_support', 'content_moderator', 'finance_admin', 'analytics_viewer']);
  if (!UUID_PATTERN.test(userId) || !allowedRoles.has(roleCode)) return res.status(400).json({ success: false, message: 'Only approved non-owner operational roles can be assigned here.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const user = await client.query('SELECT id FROM app_users WHERE id = $1 AND account_status = \'active\' FOR UPDATE', [userId]);
    const role = await client.query('SELECT id FROM roles WHERE code = $1', [roleCode]);
    if (!user.rowCount || !role.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Active user or role not found.' });
    }
    const assignment = await client.query(
      `INSERT INTO user_role_assignments (user_id, role_id, granted_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, role_id) WHERE revoked_at IS NULL DO NOTHING
       RETURNING id`,
      [userId, role.rows[0].id, req.user.id]
    );
    if (assignment.rowCount) {
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'user.role_granted', 'app_user', $2, $3, $4::jsonb)`,
        [req.user.id, userId, 'Operational role granted', JSON.stringify({ roleCode })]
      );
      await enqueueAdminAlert(client, {
        audience: 'security',
        sourceEventKey: 'role_granted:' + assignment.rows[0].id,
        title: 'Operational administrator role granted',
        message: 'A super administrator granted the ' + roleCode + ' role to an account. Review the immutable audit record if this was unexpected.',
        actionUrl: '/admin/users',
      });
    }
    await client.query('COMMIT');
    return res.json({ success: true, assigned: assignment.rowCount === 1 });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Admin user role grant failed:', error.message);
    return res.status(503).json({ success: false, message: 'User role could not be assigned.' });
  } finally { if (client) client.release(); }
});

router.delete('/users/:userId/roles/:roleCode', requireRole('super_admin'), requirePermission('users.manage'), async (req, res) => {
  const { userId, roleCode } = req.params;
  if (!UUID_PATTERN.test(userId) || !['customer_support', 'content_moderator', 'finance_admin', 'analytics_viewer'].includes(roleCode)) {
    return res.status(400).json({ success: false, message: 'This role cannot be revoked through this endpoint.' });
  }
  if (userId === req.user.id) return res.status(409).json({ success: false, message: 'You cannot revoke your own operational role.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE user_role_assignments ura SET revoked_at = NOW()
       FROM roles r WHERE ura.role_id = r.id AND ura.user_id = $1
         AND r.code = $2 AND ura.revoked_at IS NULL RETURNING ura.id`,
      [userId, roleCode]
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Active role assignment not found.' });
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'user.role_revoked', 'app_user', $2, 'Operational role revoked', $3::jsonb)`,
      [req.user.id, userId, JSON.stringify({ roleCode })]
    );
    await enqueueAdminAlert(client, {
      audience: 'security',
      sourceEventKey: 'role_revoked:' + result.rows[0].id,
      title: 'Operational administrator role revoked',
      message: 'A super administrator revoked the ' + roleCode + ' role from an account. Review the immutable audit record if this was unexpected.',
      actionUrl: '/admin/users',
    });
    await client.query('COMMIT');
    return res.json({ success: true });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Admin user role revoke failed:', error.message);
    return res.status(503).json({ success: false, message: 'User role could not be revoked.' });
  } finally { if (client) client.release(); }
});


const PLATFORM_SETTING_RULES = Object.freeze({
  creator_applications_enabled: value => typeof value === 'boolean',
  product_requests_enabled: value => typeof value === 'boolean',
  support_tickets_enabled: value => typeof value === 'boolean',
  storefront_announcement: value => typeof value === 'string' && value.length <= 300,
});

router.get('/settings', requirePermission('platform.settings.manage'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT setting_key, setting_value, description, updated_at
       FROM platform_settings
       WHERE setting_key = ANY($1::varchar[])
       ORDER BY setting_key`
    , [Object.keys(PLATFORM_SETTING_RULES)]);
    return res.json({
      success: true,
      settings: result.rows,
      runtimeCapabilities: {
        emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
        paystackCheckoutConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY && process.env.PAYSTACK_PUBLIC_KEY),
        paystackPayoutRecipientsEnabled: process.env.PAYSTACK_PAYOUTS_ENABLED === 'true',
        paystackPayoutTransfersEnabled: process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED === 'true',
        paystackLivePayoutTransfersEnabled: process.env.PAYSTACK_PAYOUT_LIVE_ENABLED === 'true',
        weeklyPayoutSchedulerEnabled: process.env.PAYOUT_SCHEDULER_ENABLED === 'true',
      },
      note: 'Secret credentials are never returned or editable here. Live payment and payout execution remain controlled by server-side environment approvals.',
    });
  } catch (error) {
    console.error('Platform settings read failed:', error.message);
    return res.status(503).json({ success: false, message: 'Platform settings are temporarily unavailable.' });
  }
});

router.patch('/settings/:settingKey', requirePermission('platform.settings.manage'), async (req, res) => {
  const { settingKey } = req.params;
  const value = req.body?.value;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!Object.hasOwn(PLATFORM_SETTING_RULES, settingKey) || !PLATFORM_SETTING_RULES[settingKey](value)) {
    return res.status(400).json({ success: false, message: 'This setting key or value is not supported.' });
  }
  if (reason.length < 5 || reason.length > 1000) return res.status(400).json({ success: false, message: 'Provide a reason between 5 and 1,000 characters.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE platform_settings SET setting_value = $2::jsonb, updated_by = $3, updated_at = NOW()
       WHERE setting_key = $1 RETURNING setting_key, setting_value, updated_at`,
      [settingKey, JSON.stringify(value), req.user.id]
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Platform setting not found.' });
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'platform.setting_updated', 'platform_setting', NULL, $2, $3::jsonb)`,
      [req.user.id, reason, JSON.stringify({ settingKey, value })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, setting: updated.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
    console.error('Platform setting update failed:', error.message);
    return res.status(503).json({ success: false, message: 'Platform setting could not be updated.' });
  } finally { if (client) client.release(); }
});


module.exports = router;
