const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  enqueueCreatorSaleNotification,
  enqueuePayoutStatusNotification,
  enqueueAdminAlert,
  buildNotificationEmail,
  processOneNotificationEmail,
} = require('../src/lib/notifications');

test('creator sale notification is tied to the creator account and idempotent order item source key', async () => {
  let query;
  let values;
  const result = await enqueueCreatorSaleNotification({
    async query(sql, params) {
      query = sql;
      values = params;
      return { rowCount: 1, rows: [{ id: 'notification-1' }] };
    },
  }, {
    id: 'order-item-1',
    creator_id_snapshot: '123e4567-e89b-42d3-a456-426614174000',
    product_title_snapshot: 'Creator photography course',
    creator_share_minor: '96000',
    currency_code: 'KES',
  });
  assert.equal(result.queued, true);
  assert.match(query, /FROM creator_profiles cp/);
  assert.match(query, /JOIN app_users u/);
  assert.match(query, /'creator_sale'/);
  assert.match(query, /'both'/);
  assert.match(query, /ON CONFLICT \(source_event_key\)/);
  assert.deepEqual(values, [
    '123e4567-e89b-42d3-a456-426614174000',
    'New sale: Creator photography course',
    /Your creator share for this sale is/.test(values[2]) ? values[2] : '',
    'creator_sale:order_item:order-item-1',
  ]);
  assert.match(values[2], /KES/);
  assert.doesNotMatch(values[2], /buyer@example\.com/);
});

test('duplicate creator sale enqueue is harmless while missing creator ownership fails safely', async () => {
  const duplicate = await enqueueCreatorSaleNotification({
    async query(sql) {
      if (sql.includes('INSERT INTO notifications')) return { rowCount: 0, rows: [] };
      if (sql.includes('SELECT id FROM notifications')) return { rowCount: 1, rows: [{ id: 'existing-notification' }] };
      throw new Error('Unexpected duplicate check query: ' + sql);
    },
  }, {
    id: 'order-item-1',
    creator_id_snapshot: '123e4567-e89b-42d3-a456-426614174000',
    product_title_snapshot: 'Creator photography course',
    creator_share_minor: '96000',
    currency_code: 'KES',
  });
  assert.deepEqual(duplicate, { queued: false, duplicate: true });
  await assert.rejects(() => enqueueCreatorSaleNotification({
    async query(sql) {
      if (sql.includes('INSERT INTO notifications') || sql.includes('SELECT id FROM notifications')) return { rowCount: 0, rows: [] };
      throw new Error('Unexpected missing-owner query: ' + sql);
    },
  }, {
    id: 'order-item-2',
    creator_id_snapshot: '123e4567-e89b-42d3-a456-426614174001',
    product_title_snapshot: 'Orphaned creator course',
    creator_share_minor: '96000',
    currency_code: 'KES',
  }), /Creator account could not be resolved/);
});

test('payout status notifications cover request approval processing paid failure and reversal with unique transition keys', async () => {
  const statuses = ['requested', 'approved', 'processing', 'paid', 'failed', 'reversed'];
  for (const status of statuses) {
    let values;
    const result = await enqueuePayoutStatusNotification({
      async query(sql, params = []) {
        if (sql.includes('FROM payouts p')) return {
          rowCount: 1,
          rows: [{
            id: 'payout-1', creator_id: 'creator-1', payout_reference: 'PAYOUT-123',
            amount_minor: '12500', currency_code: 'KES',
            user_id: 'creator-user-1', email: 'creator@example.com',
          }],
        };
        if (sql.includes('INSERT INTO notifications')) {
          values = params;
          return { rowCount: 1, rows: [{ id: 'notification-' + status }] };
        }
        throw new Error('Unexpected payout notification query: ' + sql);
      },
    }, 'payout-1', status, 'attempt-' + status);
    assert.equal(result.queued, true);
    assert.equal(values[0], 'creator-user-1');
    assert.equal(values[1], 'creator@example.com');
    assert.match(values[2], /PAYOUT-123/);
    assert.match(values[3], /KES/);
    assert.equal(values[4], 'payout_status:payout-1:' + status + ':attempt-' + status);
  }
});

test('admin alerts target only active role-authorized administrators and are idempotent per recipient', async () => {
  let query;
  let values;
  const result = await enqueueAdminAlert({
    async query(sql, params) {
      query = sql;
      values = params;
      return { rowCount: 2, rows: [{ id: 'admin-notification-1' }, { id: 'admin-notification-2' }] };
    },
  }, {
    audience: 'moderation',
    sourceEventKey: 'content_report:123e4567-e89b-42d3-a456-426614174000',
    title: 'New content report',
    message: 'A verified customer submitted a report.',
    actionUrl: '/admin/reports',
  });
  assert.deepEqual(result, { queued: 2, audience: 'moderation' });
  assert.match(query, /u\.account_status = 'active'/);
  assert.match(query, /CASE WHEN u\.email_verified_at IS NOT NULL THEN u\.email END/);
  assert.match(query, /JOIN user_role_assignments/);
  assert.match(query, /r\.code = ANY\(\$1::text\[\]\)/);
  assert.match(query, /ON CONFLICT \(source_event_key\)/);
  assert.match(query, /\$6 \|\| ':' \|\| u\.id::text/);
  assert.deepEqual(values[0], ['super_admin', 'platform_admin', 'content_moderator']);
  assert.equal(values[1], 'admin_moderation_alert');
  assert.equal(values[4], '/admin/reports');
  assert.equal(values[5], 'content_report:123e4567-e89b-42d3-a456-426614174000');
  await assert.rejects(() => enqueueAdminAlert({ query: async () => ({ rowCount: 0, rows: [] }) }, {
    audience: 'all_users',
    sourceEventKey: 'bad-event-key',
    title: 'Unsafe alert',
    message: 'Do not fan this out.',
    actionUrl: 'https://attacker.example',
  }), /Admin alert details are invalid/);
});

test('security and moderation lifecycle routes enqueue transactional admin alerts', () => {
  const creators = fs.readFileSync(path.join(__dirname, '../src/routes/creators.js'), 'utf8');
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const reviews = fs.readFileSync(path.join(__dirname, '../src/routes/reviews.js'), 'utf8');
  assert.match(creators, /enqueueAdminAlert\(client,[\s\S]*?sourceEventKey: 'creator_application:'/);
  assert.match(reviews, /enqueueAdminAlert\(client,[\s\S]*?sourceEventKey: 'content_report:'/);
  assert.match(reviews, /sourceEventKey: 'review_report:'/);
  assert.match(reviews, /sourceEventKey: 'copyright_notice:'/);
  assert.match(admin, /sourceEventKey: 'account_status:'/);
  assert.match(admin, /sourceEventKey: 'role_granted:'/);
  assert.match(admin, /sourceEventKey: 'role_revoked:'/);
  assert.match(admin, /sourceEventKey: 'creator_status:'/);
});

test('creator sale email safely escapes notification content and restricts action links to the platform origin', () => {
  const message = buildNotificationEmail({
    recipient_email: 'creator@example.com',
    title: '<img src=x onerror=alert(1)>',
    message: 'A sale was made for <script>alert(1)</script>.',
    action_url: '/creator/dashboard',
  }, 'https://learn.example');
  assert.equal(message.to, 'creator@example.com');
  assert.doesNotMatch(message.html, /<img src=x/);
  assert.doesNotMatch(message.html, /<script>/);
  assert.match(message.html, /&lt;script&gt;/);
  assert.match(message.html, /https:\/\/learn\.example\/creator\/dashboard/);
  assert.throws(() => buildNotificationEmail({
    recipient_email: 'creator@example.com', title: 'Sale', message: 'Sale', action_url: 'https://attacker.example/path',
  }, 'https://learn.example'), /stay on the HOW TO\? site/);
  assert.throws(() => buildNotificationEmail({
    recipient_email: 'creator@example.com', title: 'Sale', message: 'Sale', action_url: '/creator/dashboard',
  }, 'http://learn.example'), /HTTPS/);
});

function makeNotificationDatabase() {
  const state = { queries: [], deliveryUpdates: [], notificationUpdates: [] };
  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT id, event_type FROM email_delivery_events')) return { rowCount: 0, rows: [] };
          if (sql.includes('UPDATE notification_deliveries') && sql.includes("status = 'failed'")) return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT n.id, n.recipient_email')) return {
            rowCount: 1,
            rows: [{
              id: 'notification-1',
              recipient_email: 'creator@example.com',
              notification_type: 'creator_sale',
              title: 'New sale: Photography course',
              message: 'Your creator share is KES 960.00.',
              action_url: '/creator/dashboard',
              last_attempt: 0,
            }],
          };
          if (sql.includes('INSERT INTO notification_deliveries')) return { rowCount: 1, rows: [{ id: 'delivery-1' }] };
          throw new Error('Unexpected notification claim query: ' + sql);
        },
        release() {},
      };
    },
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('UPDATE notification_deliveries') && sql.includes("status = 'sent'")) {
        state.deliveryUpdates.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('UPDATE notification_deliveries') && (sql.includes("status = 'failed'") || sql.includes('SET status = $2'))) {
        state.deliveryUpdates.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('UPDATE notifications')) {
        state.notificationUpdates.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected notification update query: ' + sql);
    },
  };
}

test('notification email worker claims, sends and records a successful email delivery', async () => {
  const database = makeNotificationDatabase();
  let delivered;
  const result = await processOneNotificationEmail({
    database,
    frontendUrl: 'https://learn.example',
    sendEmail: async message => { delivered = message; return 'resend-notification-1'; },
  });
  assert.equal(result, true);
  assert.equal(delivered.to, 'creator@example.com');
  assert.match(delivered.text, /KES 960\.00/);
  assert.equal(database.state.deliveryUpdates.length, 1);
  assert.match(database.state.deliveryUpdates[0].sql, /status = 'sent'/);
  assert.equal(database.state.notificationUpdates.length, 1);
  assert.match(database.state.notificationUpdates[0].sql, /status = 'sent'/);
});

test('notification email failure is recorded for retry without deleting the in-app notification', async () => {
  const database = makeNotificationDatabase();
  const result = await processOneNotificationEmail({
    database,
    frontendUrl: 'https://learn.example',
    sendEmail: async () => { throw new Error('provider temporarily unavailable'); },
  });
  assert.equal(result, false);
  assert.equal(database.state.deliveryUpdates.length, 1);
  assert.match(database.state.deliveryUpdates[0].sql, /status = 'failed'/);
  assert.equal(database.state.notificationUpdates.length, 1);
  assert.match(database.state.notificationUpdates[0].sql, /status = 'failed'/);
});

test('permanent notification email provider rejection is dead-lettered without repeated retries', async () => {
  const database = makeNotificationDatabase();
  const result = await processOneNotificationEmail({
    database,
    frontendUrl: 'https://learn.example',
    sendEmail: async () => { throw Object.assign(new Error('Invalid sender'), { retryable: false }); },
  });
  assert.equal(result, false);
  assert.equal(database.state.deliveryUpdates.length, 1);
  assert.equal(database.state.deliveryUpdates[0].values[1], 'dead');
});

test('notification schema supports durable idempotent source events and delivery attempts', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/040_notification_idempotency.sql'), 'utf8');
  const schema = fs.readFileSync(path.join(__dirname, '../../database/migrations/006_notifications_and_support.sql'), 'utf8');
  assert.match(migration, /ADD COLUMN IF NOT EXISTS source_event_key/);
  assert.match(migration, /UNIQUE INDEX IF NOT EXISTS notifications_source_event_key_idx/);
  assert.match(migration, /'notification_email'/);
  assert.match(schema, /CREATE TABLE notifications/);
  assert.match(schema, /CREATE TABLE notification_deliveries/);
  assert.match(schema, /UNIQUE \(notification_id, channel, attempt_number\)/);
});
