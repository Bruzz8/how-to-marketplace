const express = require('express');
const crypto = require('node:crypto');
const { hashAccessToken } = require('../lib/customerAccessTokens');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COOKIE_NAME = 'howto_access';
const CATEGORIES = new Set(['general', 'payment', 'billing_question', 'purchase_access', 'purchase_dispute', 'tutorial_content', 'creator_account', 'technical_issue', 'other']);
const STATUSES = new Set(['open', 'in_progress', 'waiting_for_customer', 'resolved', 'closed']);
const PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);

function readCookie(req) {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index >= 0 && part.slice(0, index).trim() === COOKIE_NAME) {
      try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}

function createCustomerSupportRouter(pool) {
  const router = express.Router();

  async function getEmail(req) {
    const token = readCookie(req);
    if (!token) return '';
    const result = await pool.query(
      `SELECT customer_email FROM customer_access_sessions
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [hashAccessToken(token)]
    );
    return result.rows[0]?.customer_email || '';
  }

  router.get('/tickets', async (req, res) => {
    if (!pool) return res.status(503).json({ success: false, message: 'Customer support is temporarily unavailable.' });
    try {
      const email = await getEmail(req);
      if (!email) return res.status(401).json({ success: false, message: 'Open your secure purchase access link to view support tickets.' });
      const result = await pool.query(
        `SELECT t.id, t.ticket_reference, t.subject, t.category, t.priority, t.status,
                t.created_at, t.updated_at, t.resolved_at,
                last_message.message AS latest_message, last_message.created_at AS latest_message_at
         FROM support_tickets t
         LEFT JOIN LATERAL (
           SELECT message, created_at FROM support_messages
           WHERE ticket_id = t.id AND is_internal_note = FALSE
           ORDER BY created_at DESC LIMIT 1
         ) last_message ON TRUE
         WHERE LOWER(t.customer_email) = LOWER($1)
         ORDER BY t.updated_at DESC, t.id DESC LIMIT 100`,
        [email]
      );
      return res.json({ success: true, tickets: result.rows });
    } catch (error) {
      console.error('Customer support ticket list failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your support tickets could not be loaded.' });
    }
  });

  router.post('/tickets', async (req, res) => {
    try {
      const enabled = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = 'support_tickets_enabled'");
      if (enabled.rows[0]?.setting_value === false) return res.status(403).json({ success: false, message: 'New support tickets are temporarily disabled.' });
    } catch (error) {
      console.error('Support availability check failed:', error.message);
      return res.status(503).json({ success: false, message: 'Customer support is temporarily unavailable.' });
    }
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const category = typeof req.body?.category === 'string' ? req.body.category : 'general';
    const orderReference = typeof req.body?.orderReference === 'string' ? req.body.orderReference.trim() : '';
    if (!CATEGORIES.has(category)) return res.status(400).json({ success: false, message: 'Choose a valid support category.' });
    if (subject.length < 3 || subject.length > 220 || message.length < 10 || message.length > 10000) {
      return res.status(400).json({ success: false, message: 'Enter a subject (3–220 characters) and message (10–10,000 characters).' });
    }
    if (!pool) return res.status(503).json({ success: false, message: 'Customer support is temporarily unavailable.' });
    let client;
    try {
      const email = await getEmail(req);
      if (!email) return res.status(401).json({ success: false, message: 'Open your secure purchase access link before creating a support ticket.' });
      client = await pool.connect();
      await client.query('BEGIN');
      let orderId = null;
      if (orderReference) {
        const order = await client.query(
          'SELECT id FROM orders WHERE order_reference = $1 AND LOWER(customer_email) = LOWER($2) LIMIT 1 FOR SHARE',
          [orderReference, email]
        );
        if (!order.rowCount) {
          await client.query('ROLLBACK');
          return res.status(404).json({ success: false, message: 'The order reference does not belong to this verified email.' });
        }
        orderId = order.rows[0].id;
      }
      const reference = 'HTS-' + crypto.randomBytes(10).toString('hex').toUpperCase();
      const ticket = await client.query(
        `INSERT INTO support_tickets (ticket_reference, customer_email, order_id, subject, category)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, ticket_reference, subject, category, priority, status, created_at`,
        [reference, email, orderId, subject, category]
      );
      await client.query(
        `INSERT INTO support_messages (ticket_id, sender_email, sender_type, message)
         VALUES ($1, $2, 'customer', $3)`,
        [ticket.rows[0].id, email, message]
      );
      await client.query('COMMIT');
      return res.status(201).json({ success: true, ticket: ticket.rows[0] });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Customer support ticket creation failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your support ticket could not be created.' });
    } finally { if (client) client.release(); }
  });

  router.get('/tickets/:reference', async (req, res) => {
    if (!pool) return res.status(503).json({ success: false, message: 'Customer support is temporarily unavailable.' });
    try {
      const email = await getEmail(req);
      if (!email) return res.status(401).json({ success: false, message: 'A verified purchase access session is required.' });
      const ticket = await pool.query(
        `SELECT id, ticket_reference, subject, category, priority, status, created_at, updated_at, resolved_at
         FROM support_tickets WHERE ticket_reference = $1 AND LOWER(customer_email) = LOWER($2) LIMIT 1`,
        [req.params.reference, email]
      );
      if (!ticket.rowCount) return res.status(404).json({ success: false, message: 'Support ticket not found.' });
      const messages = await pool.query(
        `SELECT sender_type, message, created_at FROM support_messages
         WHERE ticket_id = $1 AND is_internal_note = FALSE ORDER BY created_at ASC`,
        [ticket.rows[0].id]
      );
      return res.json({ success: true, ticket: ticket.rows[0], messages: messages.rows });
    } catch (error) {
      console.error('Customer support ticket detail failed:', error.message);
      return res.status(503).json({ success: false, message: 'The support conversation could not be loaded.' });
    }
  });

  router.post('/tickets/:reference/messages', async (req, res) => {
    try {
      const enabled = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = 'support_tickets_enabled'");
      if (enabled.rows[0]?.setting_value === false) return res.status(403).json({ success: false, message: 'Customer replies are temporarily disabled.' });
    } catch (error) {
      console.error('Support reply availability check failed:', error.message);
      return res.status(503).json({ success: false, message: 'Customer support is temporarily unavailable.' });
    }
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 2 || message.length > 10000) return res.status(400).json({ success: false, message: 'Messages must be between 2 and 10,000 characters.' });
    if (!pool) return res.status(503).json({ success: false, message: 'Customer support is temporarily unavailable.' });
    let client;
    try {
      const email = await getEmail(req);
      if (!email) return res.status(401).json({ success: false, message: 'A verified purchase access session is required.' });
      client = await pool.connect();
      await client.query('BEGIN');
      const ticket = await client.query(
        `SELECT id, status FROM support_tickets
         WHERE ticket_reference = $1 AND LOWER(customer_email) = LOWER($2) FOR UPDATE`,
        [req.params.reference, email]
      );
      if (!ticket.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Support ticket not found.' });
      }
      if (ticket.rows[0].status === 'closed') {
        await client.query('ROLLBACK');
        return res.status(409).json({ success: false, message: 'This ticket is closed. Create a new ticket for further assistance.' });
      }
      const inserted = await client.query(
        `INSERT INTO support_messages (ticket_id, sender_email, sender_type, message)
         VALUES ($1, $2, 'customer', $3) RETURNING id, sender_type, message, created_at`,
        [ticket.rows[0].id, email, message]
      );
      await client.query(
        `UPDATE support_tickets SET status = CASE WHEN status IN ('waiting_for_customer', 'resolved') THEN 'open' ELSE status END,
           updated_at = NOW(), resolved_at = NULL WHERE id = $1`,
        [ticket.rows[0].id]
      );
      await client.query('COMMIT');
      return res.status(201).json({ success: true, message: inserted.rows[0] });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Customer support reply failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your reply could not be sent.' });
    } finally { if (client) client.release(); }
  });

  return router;
}

function createAdminSupportRouter(pool) {
  const router = express.Router();
  router.use(authenticate, requireRole('super_admin', 'platform_admin', 'customer_support'), requirePermission('support.manage'));

  router.get('/tickets', async (req, res) => {
    try {
      if (req.query.status !== undefined && (typeof req.query.status !== 'string' || !STATUSES.has(req.query.status))) return res.status(400).json({ success: false, message: 'Choose a valid support ticket status.' });
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      const result = await pool.query(
        `SELECT t.id, t.ticket_reference, t.customer_email, t.customer_name, t.subject,
                t.category, t.priority, t.status, t.assigned_to, t.created_at, t.updated_at,
                t.resolved_at, o.order_reference
         FROM support_tickets t LEFT JOIN orders o ON o.id = t.order_id
         WHERE ($1 = '' OR t.status = $1)
         ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
                  t.created_at ASC LIMIT 200`,
        [status]
      );
      return res.json({ success: true, tickets: result.rows });
    } catch (error) {
      console.error('Admin support queue failed:', error.message);
      return res.status(503).json({ success: false, message: 'Support queue is temporarily unavailable.' });
    }
  });

  router.get('/tickets/:ticketId', async (req, res) => {
    if (!UUID_PATTERN.test(req.params.ticketId)) return res.status(400).json({ success: false, message: 'A valid ticket is required.' });
    try {
      const ticket = await pool.query(
        `SELECT t.*, o.order_reference FROM support_tickets t
         LEFT JOIN orders o ON o.id = t.order_id WHERE t.id = $1 LIMIT 1`,
        [req.params.ticketId]
      );
      if (!ticket.rowCount) return res.status(404).json({ success: false, message: 'Support ticket not found.' });
      const messages = await pool.query(
        `SELECT id, sender_type, sender_email, sender_user_id, message, is_internal_note, created_at
         FROM support_messages WHERE ticket_id = $1 ORDER BY created_at ASC`,
        [req.params.ticketId]
      );
      return res.json({ success: true, ticket: ticket.rows[0], messages: messages.rows });
    } catch (error) {
      console.error('Admin support ticket detail failed:', error.message);
      return res.status(503).json({ success: false, message: 'Support ticket detail is temporarily unavailable.' });
    }
  });

  router.patch('/tickets/:ticketId', async (req, res) => {
    const { ticketId } = req.params;
    const status = typeof req.body?.status === 'string' ? req.body.status : '';
    const priority = typeof req.body?.priority === 'string' ? req.body.priority : '';
    if (!UUID_PATTERN.test(ticketId)) return res.status(400).json({ success: false, message: 'A valid ticket is required.' });
    if (!STATUSES.has(status) || !PRIORITIES.has(priority)) return res.status(400).json({ success: false, message: 'Choose a valid ticket status and priority.' });
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const updated = await client.query(
        `UPDATE support_tickets SET status = $2, priority = $3,
           assigned_to = COALESCE(assigned_to, $4),
           resolved_at = CASE WHEN $2 IN ('resolved', 'closed') THEN NOW() ELSE NULL END,
           updated_at = NOW()
         WHERE id = $1 RETURNING id, ticket_reference, status, priority, assigned_to, resolved_at`,
        [ticketId, status, priority, req.user.id]
      );
      if (!updated.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Support ticket not found.' });
      }
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'support.ticket_updated', 'support_ticket', $2, 'Support ticket status or priority updated', $3::jsonb)`,
        [req.user.id, ticketId, JSON.stringify({ status, priority })]
      );
      await client.query('COMMIT');
      return res.json({ success: true, ticket: updated.rows[0] });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Admin support ticket update failed:', error.message);
      return res.status(503).json({ success: false, message: 'Support ticket could not be updated.' });
    } finally { if (client) client.release(); }
  });

  router.post('/tickets/:ticketId/messages', async (req, res) => {
    const { ticketId } = req.params;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const isInternalNote = req.body?.isInternalNote === true;
    if (!UUID_PATTERN.test(ticketId)) return res.status(400).json({ success: false, message: 'A valid ticket is required.' });
    if (message.length < 2 || message.length > 10000) return res.status(400).json({ success: false, message: 'Messages must be between 2 and 10,000 characters.' });
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const ticket = await client.query('SELECT id, status, customer_email, ticket_reference FROM support_tickets WHERE id = $1 FOR UPDATE', [ticketId]);
      if (!ticket.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Support ticket not found.' });
      }
      const inserted = await client.query(
        `INSERT INTO support_messages (ticket_id, sender_user_id, sender_type, message, is_internal_note)
         VALUES ($1, $2, 'support', $3, $4)
         RETURNING id, sender_type, message, is_internal_note, created_at`,
        [ticketId, req.user.id, message, isInternalNote]
      );
      const nextStatus = isInternalNote ? ticket.rows[0].status : 'waiting_for_customer';
      await client.query(
        `UPDATE support_tickets SET status = $2, assigned_to = COALESCE(assigned_to, $3),
           updated_at = NOW() WHERE id = $1`,
        [ticketId, nextStatus, req.user.id]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'support.message_sent', 'support_ticket', $2, 'Support reply or internal note added', $3::jsonb)`,
        [req.user.id, ticketId, JSON.stringify({ isInternalNote })]
      );
      if (!isInternalNote) {
        await client.query(
          `INSERT INTO notifications (recipient_email, notification_type, title, message, action_url, delivery_channel)
           VALUES ($1, 'support.reply', 'Support replied to your ticket', 'A support agent has replied to your support ticket.', $2, 'email')`,
          [ticket.rows[0].customer_email, '/support/' + ticket.rows[0].ticket_reference]
        );
      }
      await client.query('COMMIT');
      return res.status(201).json({ success: true, message: inserted.rows[0] });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) {} }
      console.error('Admin support reply failed:', error.message);
      return res.status(503).json({ success: false, message: 'Support reply could not be sent.' });
    } finally { if (client) client.release(); }
  });

  return router;
}

module.exports = { createCustomerSupportRouter, createAdminSupportRouter };
