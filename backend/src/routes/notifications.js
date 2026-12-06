const express = require('express');
const { authenticate } = require('../middleware/authenticate');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createNotificationsRouter(database, authMiddleware = authenticate) {
  const router = express.Router();
  router.use(authMiddleware);

  router.get('/unread-count', async (req, res) => {
    try {
      const result = await database.query(
        `SELECT COUNT(*)::int AS unread_count
         FROM notifications
         WHERE recipient_user_id = $1
           AND delivery_channel IN ('in_app', 'both')
           AND read_at IS NULL`,
        [req.user.id]
      );
      return res.json({ success: true, unreadCount: Number(result.rows[0]?.unread_count || 0) });
    } catch (error) {
      console.error('Notification unread count failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your notifications are temporarily unavailable.' });
    }
  });

  router.get('/', async (req, res) => {
    if (![ [req.query.page, 1, 100000], [req.query.pageSize, 10, 50] ].every(([value, min, max]) => value === undefined || (typeof value === 'string' && /^\\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= min && Number(value) <= max))) return res.status(400).json({ success: false, message: 'Notification pagination values are invalid.' });
    const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
    const pageSize = Math.max(10, Math.min(50, Number.parseInt(req.query.pageSize, 10) || 20));
    try {
      const [items, totals] = await Promise.all([
        database.query(
          `SELECT id, notification_type, title, message, action_url, read_at, created_at
           FROM notifications
           WHERE recipient_user_id = $1
             AND delivery_channel IN ('in_app', 'both')
           ORDER BY created_at DESC, id DESC
           LIMIT $2 OFFSET $3`,
          [req.user.id, pageSize, (page - 1) * pageSize]
        ),
        database.query(
          `SELECT COUNT(*)::int AS total_count,
                  COUNT(*) FILTER (WHERE read_at IS NULL)::int AS unread_count
           FROM notifications
           WHERE recipient_user_id = $1
             AND delivery_channel IN ('in_app', 'both')`,
          [req.user.id]
        ),
      ]);
      return res.json({
        success: true,
        notifications: items.rows,
        unreadCount: Number(totals.rows[0]?.unread_count || 0),
        pagination: {
          page,
          pageSize,
          total: Number(totals.rows[0]?.total_count || 0),
          hasMore: page * pageSize < Number(totals.rows[0]?.total_count || 0),
        },
      });
    } catch (error) {
      console.error('Notification list failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your notifications are temporarily unavailable.' });
    }
  });

  router.patch('/:notificationId/read', async (req, res) => {
    const { notificationId } = req.params;
    if (!UUID_PATTERN.test(notificationId)) {
      return res.status(400).json({ success: false, message: 'A valid notification ID is required.' });
    }
    try {
      const result = await database.query(
        `UPDATE notifications
         SET read_at = COALESCE(read_at, NOW())
         WHERE id = $1 AND recipient_user_id = $2
           AND delivery_channel IN ('in_app', 'both')
         RETURNING id, read_at`,
        [notificationId, req.user.id]
      );
      if (!result.rowCount) return res.status(404).json({ success: false, message: 'Notification not found.' });
      return res.json({ success: true, notification: result.rows[0] });
    } catch (error) {
      console.error('Notification read update failed:', error.message);
      return res.status(503).json({ success: false, message: 'This notification could not be updated.' });
    }
  });

  router.patch('/read-all', async (req, res) => {
    try {
      const result = await database.query(
        `UPDATE notifications SET read_at = NOW()
         WHERE recipient_user_id = $1
           AND delivery_channel IN ('in_app', 'both')
           AND read_at IS NULL`,
        [req.user.id]
      );
      return res.json({ success: true, updated: result.rowCount });
    } catch (error) {
      console.error('All notifications read update failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your notifications could not be updated.' });
    }
  });

  return router;
}

module.exports = { createNotificationsRouter };
