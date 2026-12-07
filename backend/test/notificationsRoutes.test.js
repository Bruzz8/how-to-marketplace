const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const { createNotificationsRouter } = require('../src/routes/notifications');

const USER_ID = '123e4567-e89b-42d3-a456-426614174000';
const NOTIFICATION_ID = '123e4567-e89b-42d3-a456-426614174001';

function makeDatabase() {
  const state = { queries: [] };
  return {
    state,
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('COUNT(*)::int AS unread_count')) return { rowCount: 1, rows: [{ unread_count: 3 }] };
      if (sql.includes('COUNT(*) FILTER')) return { rowCount: 1, rows: [{ total_count: 4, unread_count: 3 }] };
      if (sql.includes('SELECT id, notification_type')) return {
        rowCount: 1,
        rows: [{
          id: NOTIFICATION_ID, notification_type: 'creator_sale', title: 'New sale',
          message: 'A creator product sold.', action_url: '/creator/dashboard',
          read_at: null, created_at: new Date('2026-12-06T10:00:00.000Z'),
        }],
      };
      if (sql.includes('UPDATE notifications') && sql.includes('RETURNING id, read_at')) return {
        rowCount: values[1] === USER_ID ? 1 : 0,
        rows: [{ id: NOTIFICATION_ID, read_at: new Date('2026-12-06T11:00:00.000Z') }],
      };
      if (sql.includes('UPDATE notifications SET read_at = NOW()')) return { rowCount: 3, rows: [] };
      throw new Error('Unexpected notifications query: ' + sql);
    },
  };
}

async function withServer(database, run) {
  const app = express();
  app.use('/api/notifications', createNotificationsRouter(database, (req, res, next) => {
    req.user = { id: USER_ID };
    next();
  }));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('notification list is scoped to the authenticated user and returns unread pagination metadata', async () => {
  const database = makeDatabase();
  await withServer(database, async base => {
    const response = await fetch(base + '/api/notifications?page=1&pageSize=20');
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.notifications.length, 1);
    assert.equal(data.unreadCount, 3);
    assert.deepEqual(data.pagination, { page: 1, pageSize: 20, total: 4, hasMore: false });
    const list = database.state.queries.find(item => item.sql.includes('SELECT id, notification_type'));
    assert.deepEqual(list.values, [USER_ID, 20, 0]);
    assert.match(list.sql, /recipient_user_id = \$1/);
    assert.match(list.sql, /delivery_channel IN \('in_app', 'both'\)/);
    assert.doesNotMatch(list.sql, /recipient_email/);
  });
});

test('notification unread count is based on read_at and authenticated user ownership', async () => {
  const database = makeDatabase();
  await withServer(database, async base => {
    const response = await fetch(base + '/api/notifications/unread-count');
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.unreadCount, 3);
    assert.deepEqual(database.state.queries[0].values, [USER_ID]);
    assert.match(database.state.queries[0].sql, /read_at IS NULL/);
  });
});

test('marking one notification read preserves email delivery status and enforces ownership', async () => {
  const database = makeDatabase();
  await withServer(database, async base => {
    const response = await fetch(base + '/api/notifications/' + NOTIFICATION_ID + '/read', { method: 'PATCH' });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.notification.id, NOTIFICATION_ID);
    const update = database.state.queries[0];
    assert.deepEqual(update.values, [NOTIFICATION_ID, USER_ID]);
    assert.match(update.sql, /read_at = COALESCE\(read_at, NOW\(\)\)/);
    assert.match(update.sql, /recipient_user_id = \$2/);
    assert.doesNotMatch(update.sql, /SET status/);
  });
});

test('mark all notifications read affects only unread in-app notifications for the current user', async () => {
  const database = makeDatabase();
  await withServer(database, async base => {
    const response = await fetch(base + '/api/notifications/read-all', { method: 'PATCH' });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.updated, 3);
    assert.deepEqual(database.state.queries[0].values, [USER_ID]);
    assert.match(database.state.queries[0].sql, /read_at IS NULL/);
    assert.match(database.state.queries[0].sql, /recipient_user_id = \$1/);
  });
});

test('notification IDs are validated before database updates', async () => {
  const database = makeDatabase();
  await withServer(database, async base => {
    const response = await fetch(base + '/api/notifications/not-a-uuid/read', { method: 'PATCH' });
    assert.equal(response.status, 400);
    assert.equal(database.state.queries.length, 0);
  });
});
