const { pool } = require('../config/database');
const { sendTransactionalEmail } = require('./purchaseEmail');
const { hashAccessToken, decryptAccessToken } = require('./customerAccessTokens');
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

function buildCustomerAccessEmail(purchase, accessUrl) {
  const title = escapeHtml(purchase.product_title_snapshot);
  const version = escapeHtml(purchase.version_label_snapshot || 'Purchased version');
  const safeUrl = escapeHtml(accessUrl);
  return {
    to: purchase.customer_email,
    subject: `Your HOW TO? purchase is ready · ${purchase.order_reference}`,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="font-family:Arial,sans-serif;color:#172b4d"><main style="max-width:620px;margin:30px auto;padding:28px;background:#fff;border:1px solid #e5eaf1;border-radius:14px"><h1 style="color:#10243e">Your learning access is ready</h1><p>You now have lifetime access to the exact product version you purchased.</p><h2>${title}</h2><p>Version: ${version}</p><p><a href="${safeUrl}" style="display:inline-block;padding:13px 18px;background:#246bfd;color:#fff;text-decoration:none;border-radius:9px;font-weight:bold">Open your learning library</a></p><p>This secure link opens your purchase access. Keep it private. Later major versions are separate purchases.</p><p style="color:#667085;font-size:12px">Order reference: ${escapeHtml(purchase.order_reference)}</p></main></body></html>`,
    text: [
      'Your HOW TO? purchase is ready.',
      `Product: ${purchase.product_title_snapshot}`,
      `Version: ${purchase.version_label_snapshot || 'Purchased version'}`,
      'You have lifetime access to the exact version purchased.',
      `Open your learning library: ${accessUrl}`,
      'Keep this secure link private. Later major versions are separate purchases.',
      `Order reference: ${purchase.order_reference}`,
    ].join('\n'),
  };
}

async function claimNextAccessEmail(database = pool) {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE customer_access_email_outbox
       SET status = CASE WHEN attempt_count >= $1 THEN 'dead' ELSE 'failed' END,
           next_attempt_at = NOW(), updated_at = NOW(),
           last_error = COALESCE(last_error, 'Recovered after a worker interruption.')
       WHERE status = 'processing' AND updated_at < NOW() - INTERVAL '10 minutes'`,
      [MAX_ATTEMPTS]
    );
    const result = await client.query(
      `WITH candidate AS (
         SELECT id FROM customer_access_email_outbox
         WHERE status IN ('pending', 'failed') AND next_attempt_at <= NOW()
           AND attempt_count < $1
         ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1
       )
       UPDATE customer_access_email_outbox o
       SET status = 'processing', provider_reference = NULL, attempt_count = attempt_count + 1, updated_at = NOW()
       FROM candidate WHERE o.id = candidate.id
       RETURNING o.id, o.purchase_id, o.recipient_email, o.attempt_count`,
      [MAX_ATTEMPTS]
    );
    await client.query('COMMIT');
    return result.rows[0] || null;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function processOneCustomerAccessEmail(options = {}) {
  const database = options.database || pool;
  if (!database) return false;
  const job = await claimNextAccessEmail(database);
  if (!job) return false;
  try {
    const result = await database.query(
      `SELECT pu.id AS purchase_id, pu.customer_email, pu.product_id, pu.product_version_id,
              pu.entitlement_status, oi.product_title_snapshot, oi.version_label_snapshot,
              o.order_reference, at.token_hash, outbox.encrypted_access_token
       FROM purchases pu
       JOIN order_items oi ON oi.id = pu.order_item_id
       JOIN orders o ON o.id = oi.order_id
       JOIN access_tokens at ON at.purchase_id = pu.id AND at.revoked_at IS NULL
         AND at.consumed_at IS NULL
       JOIN customer_access_email_outbox outbox ON outbox.purchase_id = pu.id
       WHERE pu.id = $1 AND pu.entitlement_status = 'active'
       ORDER BY at.created_at DESC LIMIT 1`,
      [job.purchase_id]
    );
    if (!result.rowCount) throw new Error('Active purchase access token was not found.');
    const purchase = result.rows[0];
    const token = decryptAccessToken(purchase.encrypted_access_token, options.accessTokenSecret || process.env.ACCESS_TOKEN_SECRET);
    const tokenHash = hashAccessToken(token);
    if (tokenHash !== purchase.token_hash) throw new Error('Purchase access token integrity check failed.');
    const refreshed = await database.query(
      `UPDATE access_tokens SET expires_at = NOW() + INTERVAL '30 minutes'
       WHERE purchase_id = $1 AND token_hash = $2
         AND revoked_at IS NULL AND consumed_at IS NULL
       RETURNING id`,
      [purchase.purchase_id, tokenHash]
    );
    if (!refreshed.rowCount) throw new Error('Purchase access token is no longer available for delivery.');
    const siteUrl = String(options.frontendUrl || process.env.FRONTEND_URL || '').trim();
    let accessUrl;
    try {
      const base = new URL(siteUrl);
      if (base.protocol !== 'https:' && base.hostname !== 'localhost') throw new Error('HTTPS required');
      accessUrl = new URL('/access#token=' + encodeURIComponent(token), base.origin).href;
    } catch {
      throw new Error('FRONTEND_URL must be configured as the public HTTPS site origin before sending purchase access.');
    }
    const message = buildCustomerAccessEmail(purchase, accessUrl);
    const sendEmail = options.sendEmail || sendTransactionalEmail;
    const providerReference = await sendEmail(message);
    await database.query(
      `UPDATE customer_access_email_outbox
       SET status = 'sent', provider_reference = $2, last_error = NULL,
           sent_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'processing'`,
      [job.id, providerReference]
    );
    // Keep the encrypted token until Resend confirms delivery so a bounce can be diagnosed safely.
    await reconcileUnmatchedResendEvents(database, providerReference);
    return true;
  } catch (error) {
    const exhausted = error.retryable === false || job.attempt_count >= MAX_ATTEMPTS;
    const delayMinutes = Math.min(60, 2 ** Math.min(job.attempt_count, 6));
    await database.query(
      `UPDATE customer_access_email_outbox SET status = $2,
         next_attempt_at = NOW() + ($3 * INTERVAL '1 minute'),
         last_error = $4, updated_at = NOW()
       WHERE id = $1 AND status = 'processing'`,
      [job.id, exhausted ? 'dead' : 'failed', delayMinutes, String(error.message || 'Customer access email failed').slice(0, 1000)]
    );
    console.error('Customer purchase access email failed:', error.message);
    return false;
  }
}

async function runWorkerCycle() {
  if (workerRunning || !pool) return;
  workerRunning = true;
  const cycleStartedAt = new Date();
  try {
    await runMonitoredCycle(pool, 'customer_access_email', async () => {
      let succeeded = 0;
      for (let index = 0; index < 5; index += 1) {
        if (!await processOneCustomerAccessEmail()) break;
        succeeded += 1;
      }
      const failures = await pool.query(
        `SELECT COUNT(*)::int AS count FROM customer_access_email_outbox
         WHERE status IN ('failed', 'dead', 'bounced', 'complained', 'suppressed') AND updated_at >= $1`,
        [cycleStartedAt]
      );
      const failed = Number(failures.rows[0]?.count || 0);
      return { claimed: succeeded + failed, succeeded, failed, lastError: failed ? 'Customer access email delivery needs review; inspect its outbox state and Resend event history.' : null };
    });
  } catch (error) {
    console.error('Customer access email worker cycle failed:', error.message);
  } finally { workerRunning = false; }
}

function startCustomerAccessEmailWorker() {
  if (workerTimer) return;
  if (!process.env.ACCESS_TOKEN_SECRET || process.env.ACCESS_TOKEN_SECRET.length < 32 ||
      !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    console.warn('Customer access email worker is not started: configure ACCESS_TOKEN_SECRET and transactional email settings.');
    return;
  }
  setWorkerEnabled(pool, 'customer_access_email', true).catch(error => console.error('Could not update customer access email worker status:', error.message));
  workerTimer = setInterval(runWorkerCycle, POLL_INTERVAL_MS);
  workerTimer.unref();
  runWorkerCycle();
}

function stopCustomerAccessEmailWorker() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = undefined;
  setWorkerEnabled(pool, 'customer_access_email', false).catch(error => console.error('Could not update customer access email worker status:', error.message));
}

module.exports = { buildCustomerAccessEmail, processOneCustomerAccessEmail, startCustomerAccessEmailWorker, stopCustomerAccessEmailWorker };
