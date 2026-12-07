const { pool } = require('../config/database');
const { sendTransactionalEmail } = require('./purchaseEmail');
const { runMonitoredCycle, setWorkerEnabled } = require('./workerMonitoring');
const { reconcileUnmatchedResendEvents } = require('./resendWebhook');

const MAX_ATTEMPTS = 8;
const POLL_INTERVAL_MS = 15000;
let workerTimer;
let workerRunning = false;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function formatMoney(amountMinor, currencyCode) {
  const amount = Number(amountMinor);
  const currency = String(currencyCode || '').toUpperCase();
  if (!Number.isSafeInteger(amount) || amount < 0 || !/^[A-Z]{3}$/.test(currency)) {
    throw new Error('Creator notification contains an invalid amount or currency.');
  }
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat('en', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits })
    .format(amount / (10 ** digits));
}

async function enqueueCreatorSaleNotification(client, item) {
  if (!client || typeof client.query !== 'function') throw new TypeError('A transaction-scoped database client is required.');
  if (!item || typeof item.id !== 'string' || typeof item.creator_id_snapshot !== 'string') {
    throw new Error('A creator sale notification requires an order item and creator profile.');
  }
  const productTitle = String(item.product_title_snapshot || 'Your product').trim().slice(0, 180);
  const amount = formatMoney(item.creator_share_minor, item.currency_code);
  const title = ('New sale: ' + productTitle).slice(0, 220);
  const message = `A customer purchased "${productTitle}". Your creator share for this sale is ${amount}. Open your creator dashboard to review your earnings.`;
  const sourceEventKey = 'creator_sale:order_item:' + item.id;
  const result = await client.query(
    `INSERT INTO notifications
       (recipient_user_id, recipient_email, notification_type, title, message,
        action_url, delivery_channel, status, source_event_key)
     SELECT cp.user_id, u.email, 'creator_sale', $2, $3,
            '/creator/dashboard', 'both', 'pending', $4
     FROM creator_profiles cp
     JOIN app_users u ON u.id = cp.user_id
     WHERE cp.id = $1
     ON CONFLICT (source_event_key) WHERE source_event_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [item.creator_id_snapshot, title, message, sourceEventKey]
  );
  if (result.rowCount === 1) return { queued: true, duplicate: false };
  const existing = await client.query('SELECT id FROM notifications WHERE source_event_key = $1 LIMIT 1', [sourceEventKey]);
  if (existing.rowCount) return { queued: false, duplicate: true };
  throw new Error('Creator account could not be resolved for the verified sale.');
}

async function enqueuePayoutStatusNotification(client, payoutId, status, transitionKey = '') {
  if (!client || typeof client.query !== 'function') throw new TypeError('A transaction-scoped database client is required.');
  const messages = {
    requested: ['Payout request received', 'Your payout request has been recorded. The requested amount is reserved while it awaits review.'],
    approved: ['Payout approved', 'Your payout request has been approved and is being prepared for provider processing.'],
    processing: ['Payout processing', 'Your payout has been submitted for provider processing. We will notify you when the result is confirmed.'],
    paid: ['Payout completed', 'Your payout has been confirmed as paid by the provider.'],
    failed: ['Payout needs attention', 'Your payout transfer failed. The reserved amount remains traceable and requires an authorized review before another attempt.'],
    reversed: ['Payout reversed', 'The provider reversed your payout. The amount has been returned to your available earnings balance.'],
  };
  if (!Object.hasOwn(messages, status)) throw new Error('Unsupported payout notification status.');
  const result = await client.query(
    `SELECT p.id, p.creator_id, p.payout_reference, p.amount_minor::text, p.currency_code,
            cp.user_id, u.email
     FROM payouts p
     JOIN creator_profiles cp ON cp.id = p.creator_id
     JOIN app_users u ON u.id = cp.user_id
     WHERE p.id = $1 LIMIT 1`,
    [payoutId]
  );
  if (!result.rowCount) throw new Error('Creator payout owner could not be resolved for notification.');
  const payout = result.rows[0];
  const amount = formatMoney(payout.amount_minor, payout.currency_code);
  const [heading, explanation] = messages[status];
  const title = (heading + ' · ' + payout.payout_reference).slice(0, 220);
  const message = `${explanation} Payout ${payout.payout_reference}: ${amount}.`;
  const keySuffix = String(transitionKey || status).slice(0, 100);
  const sourceEventKey = `payout_status:${payout.id}:${status}:${keySuffix}`;
  const inserted = await client.query(
    `INSERT INTO notifications
       (recipient_user_id, recipient_email, notification_type, title, message,
        action_url, delivery_channel, status, source_event_key)
     VALUES ($1, $2, 'payout_status', $3, $4, '/creator/dashboard', 'both', 'pending', $5)
     ON CONFLICT (source_event_key) WHERE source_event_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [payout.user_id, payout.email, title, message, sourceEventKey]
  );
  if (inserted.rowCount) return { queued: true, duplicate: false };
  const existing = await client.query('SELECT id FROM notifications WHERE source_event_key = $1 LIMIT 1', [sourceEventKey]);
  if (existing.rowCount) return { queued: false, duplicate: true };
  throw new Error('Payout notification could not be recorded.');
}

async function enqueueAdminAlert(client, alert) {
  if (!client || typeof client.query !== 'function') throw new TypeError('A transaction-scoped database client is required.');
  const audiences = {
    moderation: ['super_admin', 'platform_admin', 'content_moderator'],
    security: ['super_admin', 'platform_admin'],
  };
  const roles = audiences[alert?.audience];
  const sourceEventKey = String(alert?.sourceEventKey || '').trim();
  const title = String(alert?.title || '').trim().slice(0, 220);
  const message = String(alert?.message || '').trim().slice(0, 2000);
  const actionUrl = String(alert?.actionUrl || '/admin').trim();
  if (!roles || !/^[a-z0-9:_-]{8,160}$/i.test(sourceEventKey) || !title || !message ||
      !actionUrl.startsWith('/') || actionUrl.startsWith('//')) {
    throw new Error('Admin alert details are invalid.');
  }
  const inserted = await client.query(
    `INSERT INTO notifications
       (recipient_user_id, recipient_email, notification_type, title, message,
        action_url, delivery_channel, status, source_event_key)
     SELECT DISTINCT u.id, CASE WHEN u.email_verified_at IS NOT NULL THEN u.email END, $2, $3, $4, $5, 'both', 'pending',
            $6 || ':' || u.id::text
     FROM app_users u
     JOIN user_role_assignments ura ON ura.user_id = u.id AND ura.revoked_at IS NULL
     JOIN roles r ON r.id = ura.role_id
     WHERE u.account_status = 'active' AND r.code = ANY($1::text[])
     ON CONFLICT (source_event_key) WHERE source_event_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [roles, alert.audience === 'security' ? 'admin_security_alert' : 'admin_moderation_alert',
      title, message, actionUrl, sourceEventKey]
  );
  return { queued: inserted.rowCount, audience: alert.audience };
}

function buildNotificationEmail(notification, frontendUrl = process.env.FRONTEND_URL) {
  const base = new URL(String(frontendUrl || '').trim());
  if (base.protocol !== 'https:' && base.hostname !== 'localhost') {
    throw new Error('FRONTEND_URL must be HTTPS before notification email delivery.');
  }
  const target = new URL(notification.action_url || '/', base.origin);
  if (target.origin !== base.origin) throw new Error('Notification action links must stay on the HOW TO? site.');
  const title = escapeHtml(notification.title);
  const message = escapeHtml(notification.message);
  const actionUrl = escapeHtml(target.href);
  return {
    to: notification.recipient_email,
    subject: 'HOW TO? · ' + String(notification.title || 'Account notification').slice(0, 160),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#172b4d"><main style="max-width:620px;margin:30px auto;padding:28px;background:#fff;border:1px solid #e5eaf1;border-radius:14px"><div style="font-weight:800;color:#246bfd;letter-spacing:1px">HOW TO?</div><h1 style="font-size:24px;color:#10243e">${title}</h1><p style="line-height:1.7;white-space:pre-line">${message}</p><p><a href="${actionUrl}" style="display:inline-block;padding:12px 18px;background:#246bfd;color:#fff;text-decoration:none;border-radius:9px;font-weight:700">Open your dashboard</a></p><p style="font-size:12px;color:#667085">Automated account notification from YB TECH COMPANY.</p></main></body></html>`,
    text: `HOW TO?\n\n${notification.title}\n\n${notification.message}\n\nOpen: ${target.href}`,
  };
}

async function claimNextNotificationEmail(database = pool) {
  if (!database) return null;
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE notification_deliveries
       SET status = 'failed', completed_at = NOW(),
           failure_reason = COALESCE(failure_reason, 'Recovered after a worker interruption.')
       WHERE channel = 'email' AND status = 'processing'
         AND attempted_at < NOW() - INTERVAL '10 minutes'`
    );
    const candidate = await client.query(
      `SELECT n.id, n.recipient_email, n.notification_type, n.title, n.message, n.action_url,
              COALESCE(attempts.last_attempt, 0) AS last_attempt
       FROM notifications n
       LEFT JOIN LATERAL (
         SELECT MAX(attempt_number) AS last_attempt
         FROM notification_deliveries d
         WHERE d.notification_id = n.id AND d.channel = 'email'
       ) attempts ON TRUE
       WHERE n.delivery_channel IN ('email', 'both')
         AND n.recipient_email IS NOT NULL
         AND n.status IN ('pending', 'failed')
         AND COALESCE(attempts.last_attempt, 0) < $1
         AND NOT EXISTS (
           SELECT 1 FROM notification_deliveries d
           WHERE d.notification_id = n.id AND d.channel = 'email'
             AND d.status IN ('processing', 'sent', 'delivered', 'dead', 'delayed', 'bounced', 'complained', 'suppressed')
         )
         AND NOT EXISTS (
           SELECT 1 FROM notification_deliveries d
           WHERE d.notification_id = n.id AND d.channel = 'email'
             AND d.status = 'failed' AND d.completed_at >
               NOW() - (LEAST(60, POWER(2, d.attempt_number)::int) * INTERVAL '1 minute')
         )
       ORDER BY n.created_at, n.id
       FOR UPDATE OF n SKIP LOCKED
       LIMIT 1`,
      [MAX_ATTEMPTS]
    );
    if (!candidate.rowCount) {
      await client.query('COMMIT');
      return null;
    }
    const item = candidate.rows[0];
    const attemptNumber = Number(item.last_attempt || 0) + 1;
    const delivery = await client.query(
      `INSERT INTO notification_deliveries
         (notification_id, channel, provider, status, attempt_number)
       VALUES ($1, 'email', 'resend', 'processing', $2)
       RETURNING id`,
      [item.id, attemptNumber]
    );
    await client.query('COMMIT');
    return { ...item, delivery_id: delivery.rows[0].id, attempt_number: attemptNumber };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally { client.release(); }
}

async function processOneNotificationEmail(options = {}) {
  const database = options.database || pool;
  if (!database) return null;
  const job = await claimNextNotificationEmail(database);
  if (!job) return null;
  try {
    const message = buildNotificationEmail(job, options.frontendUrl || process.env.FRONTEND_URL);
    const sendEmail = options.sendEmail || sendTransactionalEmail;
    const providerReference = await sendEmail(message);
    await database.query(
      `UPDATE notification_deliveries
       SET status = 'sent', provider_reference = $2, completed_at = NOW(), failure_reason = NULL
       WHERE id = $1 AND status = 'processing'`,
      [job.delivery_id, providerReference]
    );
    await database.query(
      `UPDATE notifications SET status = 'sent'
       WHERE id = $1 AND status IN ('pending', 'failed')`,
      [job.id]
    );
    await reconcileUnmatchedResendEvents(database, providerReference);
    return true;
  } catch (error) {
    const terminalFailure = error.retryable === false || job.attempt_number >= MAX_ATTEMPTS;
    await database.query(
      `UPDATE notification_deliveries
       SET status = $2, completed_at = NOW(), failure_reason = $3
       WHERE id = $1 AND status = 'processing'`,
      [job.delivery_id, terminalFailure ? 'dead' : 'failed', String(error.message || 'Notification email failed').slice(0, 1000)]
    );
    await database.query(
      `UPDATE notifications SET status = 'failed'
       WHERE id = $1 AND status IN ('pending', 'failed')`,
      [job.id]
    );
    console.error('Notification email delivery failed:', error.message);
    return false;
  }
}

async function runWorkerCycle() {
  if (workerRunning || !pool) return;
  workerRunning = true;
  try {
    await runMonitoredCycle(pool, 'notification_email', async () => {
      let claimed = 0;
      let succeeded = 0;
      let failed = 0;
      for (let index = 0; index < 10; index += 1) {
        const result = await processOneNotificationEmail();
        if (result === null) break;
        claimed += 1;
        if (result) succeeded += 1;
        else failed += 1;
      }
      return { claimed, succeeded, failed, lastError: failed ? 'Notification email delivery failed; inspect notification_deliveries.' : null };
    });
  } catch (error) {
    console.error('Notification email worker cycle failed:', error.message);
  } finally { workerRunning = false; }
}

function startNotificationEmailWorker() {
  if (workerTimer) return;
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM || !process.env.FRONTEND_URL) {
    console.warn('Notification email worker is not started: configure RESEND_API_KEY, EMAIL_FROM and FRONTEND_URL.');
    setWorkerEnabled(pool, 'notification_email', false).catch(error => console.error('Could not disable notification email worker status:', error.message));
    return;
  }
  setWorkerEnabled(pool, 'notification_email', true).catch(error => console.error('Could not update notification email worker status:', error.message));
  workerTimer = setInterval(runWorkerCycle, POLL_INTERVAL_MS);
  workerTimer.unref();
  runWorkerCycle();
}

function stopNotificationEmailWorker() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = undefined;
  setWorkerEnabled(pool, 'notification_email', false).catch(error => console.error('Could not update notification email worker status:', error.message));
}

module.exports = {
  enqueueCreatorSaleNotification,
  enqueuePayoutStatusNotification,
  enqueueAdminAlert,
  buildNotificationEmail,
  claimNextNotificationEmail,
  processOneNotificationEmail,
  startNotificationEmailWorker,
  stopNotificationEmailWorker,
};
