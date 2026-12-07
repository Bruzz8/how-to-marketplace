const crypto = require('node:crypto');

const MAX_TIMESTAMP_SKEW_SECONDS = 300;
const EVENT_STATUS = Object.freeze({
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delayed',
  'email.failed': 'failed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.suppressed': 'suppressed',
});
const TERMINAL_DELIVERY_STATUSES = ['delivered', 'bounced', 'complained', 'suppressed'];

function headerValue(headers, name) {
  if (typeof headers?.get === 'function') return headers.get(name) || '';
  const key = Object.keys(headers || {}).find(item => item.toLowerCase() === name.toLowerCase());
  const value = key ? headers[key] : '';
  return Array.isArray(value) ? value[0] || '' : String(value || '');
}

function verifyResendWebhook({ rawBody, headers, secret = process.env.RESEND_WEBHOOK_SECRET, now = Date.now() }) {
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || rawBody.length > 1024 * 1024) {
    throw new Error('Webhook body is missing or exceeds the allowed size.');
  }
  if (typeof secret !== 'string' || !secret.startsWith('whsec_')) {
    throw new Error('Resend webhook signing secret is not configured.');
  }
  const secretPart = secret.slice(6);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(secretPart)) throw new Error('Resend webhook signing secret is invalid.');
  const key = Buffer.from(secretPart, 'base64');
  if (!key.length) throw new Error('Resend webhook signing secret is invalid.');

  const messageId = headerValue(headers, 'svix-id');
  const timestamp = headerValue(headers, 'svix-timestamp');
  const signatures = headerValue(headers, 'svix-signature');
  if (!messageId || messageId.length > 180 || !/^\d{1,12}$/.test(timestamp) || !signatures) {
    throw new Error('Resend webhook signature headers are incomplete.');
  }
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds) ||
      Math.abs(Math.floor(now / 1000) - timestampSeconds) > MAX_TIMESTAMP_SKEW_SECONDS) {
    throw new Error('Resend webhook timestamp is outside the allowed replay window.');
  }

  const signedContent = Buffer.concat([
    Buffer.from(messageId + '.' + timestamp + '.', 'utf8'),
    rawBody,
  ]);
  const expected = crypto.createHmac('sha256', key).update(signedContent).digest();
  const valid = signatures.split(/\s+/).some(signature => {
    const match = signature.match(/^v1,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) return false;
    const supplied = Buffer.from(match[1], 'base64');
    return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  });
  if (!valid) throw new Error('Resend webhook signature verification failed.');
  return { messageId, timestamp: timestampSeconds };
}

async function applyResendDeliveryEvent(client, emailId, eventType) {
  const status = EVENT_STATUS[eventType];
  if (!status || !emailId) return 0;
  const errorText = status === 'delivered' ? null : 'Resend event: ' + eventType;

  const purchase = await client.query(
    `UPDATE purchase_email_outbox
     SET status = $2,
         next_attempt_at = CASE WHEN $2 = 'failed' THEN NOW() + INTERVAL '5 minutes' ELSE next_attempt_at END,
         last_error = $3, updated_at = NOW(),
         sent_at = CASE WHEN $2 = 'delivered' THEN COALESCE(sent_at, NOW()) ELSE sent_at END
     WHERE provider_reference = $1
       AND status IN ('sent', 'failed', 'delayed')
     RETURNING id`,
    [emailId, status, errorText]
  );
  const access = await client.query(
    `UPDATE customer_access_email_outbox
     SET status = $2,
         next_attempt_at = CASE WHEN $2 = 'failed' THEN NOW() + INTERVAL '5 minutes' ELSE next_attempt_at END,
         last_error = $3, updated_at = NOW(),
         sent_at = CASE WHEN $2 = 'delivered' THEN COALESCE(sent_at, NOW()) ELSE sent_at END,
         encrypted_access_token = CASE WHEN $2 = 'delivered' THEN NULL ELSE encrypted_access_token END
     WHERE provider_reference = $1
       AND status IN ('sent', 'failed', 'delayed')
     RETURNING id`,
    [emailId, status, errorText]
  );
  const deliveries = await client.query(
    `UPDATE notification_deliveries
     SET status = $2, completed_at = NOW(), failure_reason = $3
     WHERE provider_reference = $1
       AND channel = 'email'
       AND status IN ('sent', 'failed', 'delayed')
     RETURNING notification_id`,
    [emailId, status, errorText]
  );
  if (['failed', 'bounced', 'complained', 'suppressed'].includes(status) && deliveries.rowCount) {
    await client.query(
      `UPDATE notifications n SET status = 'failed'
       FROM notification_deliveries d
       WHERE d.notification_id = n.id AND d.provider_reference = $1
         AND d.channel = 'email' AND d.status = ANY($2::text[])
         AND n.status IN ('pending', 'failed', 'sent')`,
      [emailId, ['failed', 'bounced', 'complained', 'suppressed']]
    );
  }
  return purchase.rowCount + access.rowCount + deliveries.rowCount;
}

async function reconcileUnmatchedResendEvents(database, emailId) {
  if (!database || !emailId) return 0;
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    const events = await client.query(
      `SELECT id, event_type FROM email_delivery_events
       WHERE provider = 'resend' AND provider_email_id = $1
         AND processing_status = 'unmatched'
       ORDER BY received_at, id FOR UPDATE`,
      [emailId]
    );
    let applied = 0;
    for (const event of events.rows) {
      const count = await applyResendDeliveryEvent(client, emailId, event.event_type);
      if (count > 0) {
        await client.query(
          `UPDATE email_delivery_events SET processing_status = 'applied',
             processed_at = NOW(), processing_error = NULL WHERE id = $1`,
          [event.id]
        );
        applied += 1;
      }
    }
    await client.query('COMMIT');
    return applied;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally { client.release(); }
}

async function enqueueEmailDeliveryAdminAlert(client, messageId, eventType) {
  const eventHash = crypto.createHash('sha256').update(messageId).digest('hex');
  await client.query(
    `INSERT INTO notifications
       (recipient_user_id, recipient_email, notification_type, title, message,
        action_url, delivery_channel, status, source_event_key)
     SELECT DISTINCT u.id, CASE WHEN u.email_verified_at IS NOT NULL THEN u.email END,
            'admin_email_delivery_alert', 'Email delivery requires review',
            'Resend reported an email delivery ' || $2 || '. Review the delivery event and recipient record before any manual retry.',
            '/admin/jobs', 'both', 'pending', 'resend_delivery:' || $1 || ':' || u.id::text
     FROM app_users u
     JOIN user_role_assignments ura ON ura.user_id = u.id AND ura.revoked_at IS NULL
     JOIN roles r ON r.id = ura.role_id
     WHERE u.account_status = 'active' AND r.code = ANY($3::text[])
     ON CONFLICT (source_event_key) WHERE source_event_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [eventHash, eventType, ['super_admin', 'platform_admin']]
  );
}

async function processResendWebhook(database, messageId, event) {
  if (!database || !messageId || !event || typeof event.type !== 'string') {
    throw new Error('Resend webhook event is invalid.');
  }
  const emailId = typeof event.data?.email_id === 'string' ? event.data.email_id.slice(0, 180) : null;
  const recipient = Array.isArray(event.data?.to) ? event.data.to[0] : event.data?.to;
  const recipientHash = typeof recipient === 'string' && recipient.trim()
    ? crypto.createHash('sha256').update(recipient.trim().toLowerCase()).digest('hex')
    : null;
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO email_delivery_events
         (provider, provider_event_id, event_type, provider_email_id, recipient_hash)
       VALUES ('resend', $1, $2, $3, $4)
       ON CONFLICT (provider, provider_event_id) DO NOTHING
       RETURNING id`,
      [messageId, event.type.slice(0, 80), emailId, recipientHash]
    );
    if (!inserted.rowCount) {
      await client.query('COMMIT');
      return { duplicate: true, applied: false };
    }
    let processingStatus = 'ignored';
    let affected = 0;
    if (EVENT_STATUS[event.type] && emailId) {
      affected = await applyResendDeliveryEvent(client, emailId, event.type);
      processingStatus = affected ? 'applied' : 'unmatched';
      if (['email.bounced', 'email.complained', 'email.suppressed'].includes(event.type)) {
        await enqueueEmailDeliveryAdminAlert(client, messageId, event.type);
      }
    }
    await client.query(
      `UPDATE email_delivery_events SET processing_status = $2, processed_at = NOW()
       WHERE id = $1`,
      [inserted.rows[0].id, processingStatus]
    );
    await client.query('COMMIT');
    return { duplicate: false, applied: affected > 0, affected, processingStatus };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally { client.release(); }
}

module.exports = {
  verifyResendWebhook,
  processResendWebhook,
  reconcileUnmatchedResendEvents,
  applyResendDeliveryEvent,
};
