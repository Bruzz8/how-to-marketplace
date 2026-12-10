const express = require('express');
const crypto = require('node:crypto');
const { pool } = require('../config/database');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validateEmailAddress } = require('../lib/emailValidation');

const router = express.Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const adminRoles = ['super_admin', 'platform_admin', 'customer_support'];

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

// Public, account-free product requests. A database-backed throttle remains
// effective across Cloudflare Worker isolates and does not depend on memory.
router.post('/requests', async (req, res) => {
  const name = cleanText(req.body?.name, 160);
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const subject = cleanText(req.body?.subject, 180);
  const message = cleanText(req.body?.message, 5000);
  const website = cleanText(req.body?.website, 200); // honeypot
  if (website) return res.status(202).json({ success: true, message: 'Thank you. Your request has been received.' });
  if (name.length < 2 || !EMAIL_PATTERN.test(email) || subject.length < 4 || message.length < 10) {
    return res.status(400).json({ success: false, message: 'Please provide your name, a valid email, a clear request title and at least 10 characters of detail.' });
  }
  if (message.length > 5000) return res.status(400).json({ success: false, message: 'Your request is too long. Please keep it under 5,000 characters.' });

  let validatedEmail;
  try {
    const validation = await validateEmailAddress(email);
    if (!validation.valid) return res.status(422).json({ success: false, message: validation.reason });
    validatedEmail = validation.email;
  } catch (error) {
    console.warn('Product request email validation unavailable:', error.code || error.message);
    return res.status(503).json({ success: false, message: 'We cannot verify this email domain right now. Please try again shortly.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const recent = await client.query(
      `SELECT COUNT(*)::int AS count
       FROM support_tickets
       WHERE LOWER(customer_email) = $1
         AND category = 'tutorial_content'
         AND created_at > NOW() - INTERVAL '15 minutes'`,
      [validatedEmail]
    );
    if (recent.rows[0].count >= 3) {
      await client.query('ROLLBACK');
      return res.status(429).json({ success: false, message: 'You have sent several requests recently. Please try again in a little while.' });
    }

    const reference = `HTO-IDEA-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const ticket = await client.query(
      `INSERT INTO support_tickets
         (ticket_reference, customer_email, customer_name, subject, category, priority, status)
       VALUES ($1, $2, $3, $4, 'tutorial_content', 'normal', 'open')
       RETURNING id, ticket_reference, subject, status, created_at`,
      [reference, validatedEmail, name, subject]
    );
    await client.query(
      `INSERT INTO support_messages (ticket_id, sender_email, sender_type, message)
       VALUES ($1, $2, 'customer', $3)`,
      [ticket.rows[0].id, validatedEmail, message]
    );
    // Create durable in-app alerts for platform administrators/support staff.
    // These stay inside the admin environment; creator accounts are excluded.
    await client.query(
      `INSERT INTO notifications
         (recipient_user_id, notification_type, title, message, action_url, delivery_channel, status)
       SELECT DISTINCT ura.user_id, 'customer_product_request', 'New customer product idea',
              $1, '/admin#support-inbox', 'in_app', 'pending'
       FROM user_role_assignments ura
       JOIN role_permissions rp ON rp.role_id = ura.role_id
       JOIN permissions p ON p.id = rp.permission_id AND p.code = 'support.manage'
       JOIN app_users u ON u.id = ura.user_id AND u.account_status = 'active'
       WHERE ura.revoked_at IS NULL`,
      [`${name} submitted a product idea: ${subject}`]
    );
    await client.query('COMMIT');
    return res.status(201).json({
      success: true,
      message: 'Your product idea has been sent to the HOW TO? team.',
      request: ticket.rows[0],
    });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch {} }
    console.error('Public product request could not be saved:', error.message);
    return res.status(503).json({ success: false, message: 'We could not save your request right now. Please try again.' });
  } finally {
    if (client) client.release();
  }
});

// Private administrative inbox. Creator accounts have no route or permission
// to view customer requests.
router.use('/admin', authenticate, requireRole(...adminRoles), requirePermission('support.manage'));

router.get('/admin/tickets', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.id, t.ticket_reference, t.customer_name, t.customer_email,
              t.subject, t.category, t.priority, t.status, t.created_at, t.updated_at,
              latest.message AS latest_message, latest.created_at AS latest_message_at,
              (SELECT COUNT(*)::int FROM support_messages m WHERE m.ticket_id = t.id) AS message_count
       FROM support_tickets t
       LEFT JOIN LATERAL (
         SELECT message, created_at FROM support_messages
         WHERE ticket_id = t.id ORDER BY created_at DESC LIMIT 1
       ) latest ON TRUE
       WHERE t.category = 'tutorial_content'
       ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'waiting_for_customer' THEN 2 ELSE 3 END,
                t.created_at DESC
       LIMIT 200`
    );
    return res.json({ success: true, tickets: result.rows });
  } catch (error) {
    console.error('Product request inbox could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'The product request inbox is temporarily unavailable.' });
  }
});

router.get('/admin/tickets/:ticketId', async (req, res) => {
  if (!UUID_PATTERN.test(req.params.ticketId)) return res.status(400).json({ success: false, message: 'A valid request ID is required.' });
  try {
    const ticket = await pool.query(
      `SELECT id, ticket_reference, customer_name, customer_email, subject,
              category, priority, status, created_at, updated_at
       FROM support_tickets WHERE id = $1 AND category = 'tutorial_content' LIMIT 1`,
      [req.params.ticketId]
    );
    if (!ticket.rowCount) return res.status(404).json({ success: false, message: 'This request was not found.' });
    const messages = await pool.query(
      `SELECT id, sender_type, sender_email, message, is_internal_note, created_at
       FROM support_messages
       WHERE ticket_id = $1
       ORDER BY created_at ASC`,
      [req.params.ticketId]
    );
    return res.json({ success: true, ticket: ticket.rows[0], messages: messages.rows });
  } catch (error) {
    console.error('Product request conversation could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'This request conversation is temporarily unavailable.' });
  }
});

router.post('/admin/tickets/:ticketId/replies', async (req, res) => {
  const { ticketId } = req.params;
  const message = cleanText(req.body?.message, 5000);
  if (!UUID_PATTERN.test(ticketId) || message.length < 2) {
    return res.status(400).json({ success: false, message: 'Write a reply of at least 2 characters.' });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const ticket = await client.query(
      `SELECT id FROM support_tickets WHERE id = $1 AND category = 'tutorial_content' FOR UPDATE`,
      [ticketId]
    );
    if (!ticket.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'This request was not found.' });
    }
    const inserted = await client.query(
      `INSERT INTO support_messages (ticket_id, sender_user_id, sender_type, message, is_internal_note)
       VALUES ($1, $2, 'support', $3, TRUE)
       RETURNING id, sender_type, message, created_at`,
      [ticketId, req.user.id, message]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, message: inserted.rows[0] });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch {} }
    console.error('Product request reply could not be saved:', error.message);
    return res.status(503).json({ success: false, message: 'Your reply could not be saved.' });
  } finally {
    if (client) client.release();
  }
});

router.patch('/admin/tickets/:ticketId', async (req, res) => {
  const { ticketId } = req.params;
  const status = cleanText(req.body?.status, 30);
  if (!UUID_PATTERN.test(ticketId) || !['open', 'in_progress', 'waiting_for_customer', 'resolved', 'closed'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Choose a valid request status.' });
  }
  try {
    const result = await pool.query(
      `UPDATE support_tickets SET status = $2,
         resolved_at = CASE WHEN $2 IN ('resolved', 'closed') THEN COALESCE(resolved_at, NOW()) ELSE NULL END,
         updated_at = NOW()
       WHERE id = $1 AND category = 'tutorial_content'
       RETURNING id, status, updated_at`,
      [ticketId, status]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'This request was not found.' });
    return res.json({ success: true, ticket: result.rows[0] });
  } catch (error) {
    console.error('Product request status could not be updated:', error.message);
    return res.status(503).json({ success: false, message: 'The request status could not be updated.' });
  }
});

module.exports = router;
