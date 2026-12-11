const express = require('express');
const { pool } = require('../config/database');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');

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

/**
 * Exact order-reference lookup for customer support.
 * Requires orders.read; returns only the matching order and its immutable item snapshots.
 */
router.get('/orders/lookup/:orderReference', requirePermission('orders.read'), async (req, res) => {
  const orderReference = typeof req.params.orderReference === 'string'
    ? req.params.orderReference.trim().toUpperCase()
    : '';
  if (!/^HTO-[A-F0-9]{32}$/.test(orderReference)) {
    return res.status(400).json({ success: false, message: 'Enter the complete order number exactly as shown on the receipt.' });
  }
  try {
    const orderResult = await pool.query(
      `SELECT id, order_reference, customer_email, currency_code,
              subtotal_minor, processing_fee_minor, total_minor, status, created_at
       FROM orders
       WHERE order_reference = $1
       LIMIT 1`,
      [orderReference]
    );
    if (!orderResult.rowCount) {
      return res.status(404).json({ success: false, message: 'No order was found with that order number.' });
    }
    const order = orderResult.rows[0];
    const [itemsResult, paymentsResult] = await Promise.all([
      pool.query(
        `SELECT oi.id, oi.product_title_snapshot, oi.version_label_snapshot,
                oi.owner_type_snapshot, oi.quantity, oi.unit_price_minor,
                oi.line_total_minor, oi.currency_code,
                COALESCE(pu.entitlement_status, 'not_created') AS entitlement_status,
                pu.created_at AS entitlement_created_at
         FROM order_items oi
         LEFT JOIN purchases pu ON pu.order_item_id = oi.id
         WHERE oi.order_id = $1
         ORDER BY oi.created_at ASC, oi.id ASC`,
        [order.id]
      ),
      pool.query(
        `SELECT provider, provider_reference, amount_minor, currency_code, status, created_at
         FROM payments
         WHERE order_id = $1
         ORDER BY created_at DESC`,
        [order.id]
      ),
    ]);
    return res.json({
      success: true,
      order,
      items: itemsResult.rows,
      payments: paymentsResult.rows,
    });
  } catch (error) {
    console.error('Admin order lookup failed:', error.message);
    return res.status(503).json({ success: false, message: 'Order details are temporarily unavailable. Please try again.' });
  }
});


// Creator application review is restricted to administrators with the
// explicit creators.review permission. Every decision is recorded in audit_logs.
router.get('/creators/applications', requirePermission('creators.review'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         cp.id, cp.public_name, cp.country_code, cp.preferred_language,
         cp.timezone, cp.biography, cp.status, cp.created_at,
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

const SOCIAL_SETTING_HOSTS = {
  social_telegram_url: ['t.me', 'telegram.me'],
  social_whatsapp_url: ['whatsapp.com', 'www.whatsapp.com', 'api.whatsapp.com', 'wa.me'],
  social_instagram_url: ['instagram.com', 'www.instagram.com'],
  social_facebook_url: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.me'],
  social_tiktok_url: ['tiktok.com', 'www.tiktok.com'],
  social_youtube_url: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
};

router.get('/settings/social', requirePermission('platform.settings.manage'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT setting_key, setting_value
       FROM platform_settings
       WHERE setting_key = ANY($1::varchar[])
       ORDER BY setting_key`,
      [Object.keys(SOCIAL_SETTING_HOSTS)]
    );
    const settings = Object.fromEntries(result.rows.map(row => [
      row.setting_key,
      row.setting_value,
    ]));
    return res.json({ success: true, settings });
  } catch (error) {
    console.error('Social media settings could not be loaded:', error.message);
    return res.status(503).json({ success: false, message: 'Social media settings are temporarily unavailable.' });
  }
});

router.patch('/settings/social/:settingKey', requirePermission('platform.settings.manage'), async (req, res) => {
  const { settingKey } = req.params;
  const allowedHosts = SOCIAL_SETTING_HOSTS[settingKey];
  const rawValue = req.body?.value;
  const value = rawValue === null || rawValue === '' ? null : (typeof rawValue === 'string' ? rawValue.trim() : undefined);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

  if (!allowedHosts) {
    return res.status(404).json({ success: false, message: 'Social channel setting not found.' });
  }
  if (value === undefined || (value !== null && value.length > 2048)) {
    return res.status(400).json({ success: false, message: 'Enter a valid HTTPS channel URL or leave it empty.' });
  }
  if (value !== null) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || !allowedHosts.includes(url.hostname.toLowerCase()) || url.username || url.password) {
        throw new Error('Invalid social URL');
      }
    } catch {
      return res.status(400).json({ success: false, message: 'Use a valid HTTPS URL from the selected social platform.' });
    }
  }
  if (reason.length < 5 || reason.length > 1000) {
    return res.status(400).json({ success: false, message: 'Provide a reason between 5 and 1,000 characters for this change.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE platform_settings
       SET setting_value = $2::jsonb, updated_by = $3, updated_at = NOW()
       WHERE setting_key = $1
       RETURNING setting_key, setting_value`,
      [settingKey, JSON.stringify(value), req.user.id]
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Social channel setting is not initialized. Apply the social settings migration first.' });
    }
    await client.query(
      `INSERT INTO audit_logs
         (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
       VALUES ($1, 'user', 'platform.setting_updated', 'platform_setting', NULL, $2, $3::jsonb)`,
      [req.user.id, reason, JSON.stringify({ settingKey, value })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, setting: { key: updated.rows[0].setting_key, value } });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Social settings rollback failed:', rollbackError.message);
      }
    }
    console.error('Social media setting update failed:', error.message);
    return res.status(503).json({ success: false, message: 'The social media setting could not be saved.' });
  } finally {
    if (client) client.release();
  }
});


const { sendTransactionalEmail } = require('../lib/purchaseEmail');
const USER_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROTECTED_ADMIN_ROLES = ['super_admin', 'platform_admin', 'content_moderator', 'customer_support', 'finance_admin', 'analytics_viewer'];
function escapeUserEmail(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
async function writeUserAudit(client, actorId, action, targetId, description, afterData = {}) {
  await client.query(
    'INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)',
    [actorId, 'user', action, 'app_user', targetId, description, JSON.stringify(afterData)]
  );
}

// Online recently = a valid Neon Auth session refreshed within the last five minutes.
router.get('/users', requirePermission('users.read'), async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 160) : '';
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  if (!['all', 'active', 'suspended', 'closed', 'unlinked'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Choose a valid account status filter.' });
  }
  try {
    const result = await pool.query(
      'SELECT u.id, nu.id AS auth_user_id, COALESCE(u.email, nu.email) AS email, COALESCE(u.display_name, nu.name) AS display_name, ' +
      'COALESCE(u.account_status, \'unlinked\') AS account_status, COALESCE(u.created_at, nu."createdAt") AS created_at, ' +
      'COALESCE(roles.codes, ARRAY[]::varchar[]) AS roles, ' +
      'COALESCE(sessions.active_sessions, 0)::int AS active_sessions, ' +
      'COALESCE(sessions.recently_active, FALSE) AS recently_active, sessions.last_seen ' +
      'FROM app_users u FULL OUTER JOIN neon_auth."user" nu ON nu.id::text = u.auth_subject ' +
      'LEFT JOIN LATERAL (SELECT ARRAY_AGG(DISTINCT r.code ORDER BY r.code) AS codes FROM user_role_assignments ura JOIN roles r ON r.id = ura.role_id WHERE ura.user_id = u.id AND ura.revoked_at IS NULL) roles ON TRUE ' +
      'LEFT JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE s."expiresAt" > NOW())::int AS active_sessions, BOOL_OR(s."expiresAt" > NOW() AND s."updatedAt" >= NOW() - INTERVAL \'5 minutes\') AS recently_active, MAX(s."updatedAt") AS last_seen FROM neon_auth."session" s WHERE s."userId" = nu.id) sessions ON TRUE ' +
      'WHERE ($1 = \'\' OR COALESCE(u.email, nu.email) ILIKE \'%\' || $1 || \'%\' OR COALESCE(u.display_name, nu.name, \'\') ILIKE \'%\' || $1 || \'%\') ' +
      'AND ($2 = \'all\' OR ($2 = \'unlinked\' AND u.id IS NULL AND nu.id IS NOT NULL) OR COALESCE(u.account_status, \'unlinked\') = $2) ' +
      'ORDER BY COALESCE(sessions.last_seen, u.created_at, nu."createdAt") DESC LIMIT 200',
      [search, status]
    );
    return res.json({ success: true, users: result.rows, generatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Admin user directory failed:', error.message);
    return res.status(503).json({ success: false, message: 'The user directory is temporarily unavailable. Verify the Neon Auth session schema.' });
  }
});

router.patch('/users/:userId/suspend', requirePermission('users.manage'), async (req, res) => {
  const userId = req.params.userId;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!USER_UUID_PATTERN.test(userId)) return res.status(400).json({ success: false, message: 'A valid user ID is required.' });
  if (reason.length < 10 || reason.length > 2000) return res.status(400).json({ success: false, message: 'Enter a clear suspension reason between 10 and 2,000 characters.' });
  let client, target;
  try {
    client = await pool.connect(); await client.query('BEGIN');
    const found = await client.query(
      'SELECT id, auth_subject, email, display_name, account_status FROM app_users WHERE id=$1 FOR UPDATE',
      [userId]
    );
    if (!found.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ success:false,message:'User not found.' }); }
    target = found.rows[0];
    const roleResult = await client.query(
      'SELECT COALESCE(ARRAY_AGG(DISTINCT r.code), ARRAY[]::varchar[]) AS roles FROM user_role_assignments ura JOIN roles r ON r.id=ura.role_id WHERE ura.user_id=$1 AND ura.revoked_at IS NULL',
      [userId]
    );
    target.roles = roleResult.rows[0].roles;
    if (target.id === req.user.id || target.roles.some(role => PROTECTED_ADMIN_ROLES.includes(role))) {
      await client.query('ROLLBACK'); return res.status(403).json({ success:false,message:'Your own account and administrator accounts are protected.' });
    }
    if (target.account_status !== 'active') { await client.query('ROLLBACK'); return res.status(409).json({ success:false,message:'This account is not active.' }); }
    await client.query('UPDATE app_users SET account_status=\'suspended\', updated_at=NOW() WHERE id=$1', [userId]);
    await client.query('DELETE FROM neon_auth."session" WHERE "userId"=$1', [target.auth_subject]);
    await writeUserAudit(client, req.user.id, 'user.account_suspended', userId, 'Account suspended: ' + reason, { reason, email: target.email });
    await client.query('COMMIT');
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch {} }
    console.error('User suspension failed:', error.message);
    return res.status(503).json({ success:false,message:'The account could not be suspended.' });
  } finally { if (client) client.release(); }

  let notificationSent = false;
  try {
    const greeting = escapeUserEmail(target.display_name || 'there');
    const safeReason = escapeUserEmail(reason);
    const html = '<!doctype html><html><body style="font-family:Arial,sans-serif;color:#172b4d;line-height:1.6"><h2>HOW TO? account suspended</h2><p>Hello ' + greeting + ',</p><p>Your HOW TO? account has been suspended by the platform administration team.</p><p><strong>Reason provided:</strong><br>' + safeReason + '</p><p>If you believe this decision was made in error, contact support and submit an appeal. Your account may be restored after review.</p><p>YB TECH COMPANY · HOW TO?</p></body></html>';
    const text = 'HOW TO? account suspended\n\nHello ' + (target.display_name || 'there') + ',\n\nYour account has been suspended.\n\nReason: ' + reason + '\n\nIf you believe this decision was made in error, contact support and submit an appeal. Your account may be restored after review.';
    await sendTransactionalEmail({ to:target.email, subject:'Important: your HOW TO? account has been suspended', html, text });
    notificationSent = true;
  } catch (error) { console.error('Suspension notification could not be delivered:', error.message); }
  return res.json({ success:true, user:{id:target.id,accountStatus:'suspended'}, notificationSent, message:notificationSent?'Account suspended and notification email sent.':'Account suspended, but the notification email could not be sent. Check email service configuration.' });
});

router.patch('/users/:userId/restore', requirePermission('users.manage'), async (req, res) => {
  const userId=req.params.userId;
  if (!USER_UUID_PATTERN.test(userId)) return res.status(400).json({success:false,message:'A valid user ID is required.'});
  let client;
  try {
    client=await pool.connect(); await client.query('BEGIN');
    const found=await client.query('SELECT id,account_status,auth_subject FROM app_users WHERE id=$1 FOR UPDATE',[userId]);
    if (!found.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({success:false,message:'User not found.'}); }
    if (found.rows[0].account_status!=='suspended') { await client.query('ROLLBACK'); return res.status(409).json({success:false,message:'Only suspended accounts can be restored.'}); }
    const identity=await client.query('SELECT id FROM neon_auth."user" WHERE id=$1',[found.rows[0].auth_subject]);
    if (!identity.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({success:false,message:'The Neon Auth identity no longer exists; this account cannot be restored.'}); }
    await client.query('UPDATE app_users SET account_status=\'active\',updated_at=NOW() WHERE id=$1',[userId]);
    await writeUserAudit(client,req.user.id,'user.account_restored',userId,'Suspended account restored after administrative review',{accountStatus:'active'});
    await client.query('COMMIT');
    return res.json({success:true,user:{id:userId,accountStatus:'active'},message:'Account restored. The user must sign in again.'});
  } catch(error) {
    if(client){try{await client.query('ROLLBACK');}catch{}}
    console.error('User restoration failed:',error.message);
    return res.status(503).json({success:false,message:'The account could not be restored.'});
  } finally {if(client)client.release();}
});

router.delete('/users/:userId', requirePermission('users.manage'), async (req,res)=>{
  const userId=req.params.userId;
  const reason=typeof req.body?.reason==='string'?req.body.reason.trim():'';
  if(!USER_UUID_PATTERN.test(userId)) return res.status(400).json({success:false,message:'A valid user ID is required.'});
  if(reason.length<10||reason.length>2000) return res.status(400).json({success:false,message:'Enter a clear deletion reason between 10 and 2,000 characters.'});
  let client;
  try{
    client=await pool.connect(); await client.query('BEGIN');
    const found=await client.query(
      'SELECT id,auth_subject,email,account_status FROM app_users WHERE id=$1 FOR UPDATE',
      [userId]
    );
    if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({success:false,message:'User not found.'});}
    const target=found.rows[0];
    const roleResult=await client.query(
      'SELECT COALESCE(ARRAY_AGG(DISTINCT r.code),ARRAY[]::varchar[]) AS roles FROM user_role_assignments ura JOIN roles r ON r.id=ura.role_id WHERE ura.user_id=$1 AND ura.revoked_at IS NULL',
      [userId]
    );
    target.roles=roleResult.rows[0].roles;
    if(target.id===req.user.id||target.roles.some(role=>PROTECTED_ADMIN_ROLES.includes(role))){await client.query('ROLLBACK');return res.status(403).json({success:false,message:'Your own account and administrator accounts cannot be permanently deleted here.'});}
    await writeUserAudit(client,req.user.id,'user.account_permanently_deleted',userId,'Neon Auth identity deleted; retained application record anonymized: '+reason,{reason,previousEmail:target.email,previousStatus:target.account_status});
    await client.query('DELETE FROM neon_auth."session" WHERE "userId"=$1',[target.auth_subject]);
    const deleted=await client.query('DELETE FROM neon_auth."user" WHERE id=$1 RETURNING id',[target.auth_subject]);
    if(!deleted.rowCount){await client.query('ROLLBACK');return res.status(409).json({success:false,message:'The Neon Auth identity was not found; no account data was changed.'});}
    await client.query('UPDATE user_role_assignments SET revoked_at=COALESCE(revoked_at,NOW()) WHERE user_id=$1',[userId]);
    await client.query('UPDATE creator_profiles SET public_name=\'Deleted creator\',legal_name=NULL,biography=NULL,status=\'suspended\',updated_at=NOW() WHERE user_id=$1',[userId]);
    await client.query('UPDATE app_users SET auth_subject=\'deleted:\'||id::text,email=\'deleted+\'||id::text||\'@deleted.invalid\',display_name=\'Deleted account\',email_verified_at=NULL,account_status=\'closed\',updated_at=NOW() WHERE id=$1',[userId]);
    await client.query('COMMIT');
    return res.json({success:true,message:'Neon Auth identity and sessions permanently deleted. Retained platform records were anonymized for audit and commerce integrity.'});
  }catch(error){
    if(client){try{await client.query('ROLLBACK');}catch{}}
    console.error('Permanent user deletion failed:',error.message);
    return res.status(503).json({success:false,message:'The account could not be permanently deleted. No partial deletion was committed.'});
  }finally{if(client)client.release();}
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

    const dailyFinancials = canReadFinance ? await pool.query(`
      WITH days AS (
        SELECT generate_series(CURRENT_DATE - INTERVAL '29 days', CURRENT_DATE, INTERVAL '1 day')::date AS day
      ), currencies AS (
        SELECT DISTINCT currency_code FROM orders
        WHERE status IN ('paid','partially_refunded','refunded')
          AND created_at >= CURRENT_DATE - INTERVAL '29 days'
      ), sales AS (
        SELECT created_at::date AS day, currency_code,
               COALESCE(SUM(subtotal_minor),0)::text AS gross_sales_minor,
               COALESCE(SUM(processing_fee_minor),0)::text AS processing_fees_minor
        FROM orders
        WHERE status IN ('paid','partially_refunded','refunded')
          AND created_at >= CURRENT_DATE - INTERVAL '29 days'
        GROUP BY created_at::date, currency_code
      ), shares AS (
        SELECT o.created_at::date AS day, oi.currency_code,
               COALESCE(SUM(oi.creator_share_minor) FILTER (WHERE oi.owner_type_snapshot='creator'),0)::text AS creator_share_minor,
               COALESCE(SUM(oi.platform_share_minor),0)::text AS platform_share_minor
        FROM order_items oi JOIN orders o ON o.id=oi.order_id
        WHERE o.status IN ('paid','partially_refunded','refunded')
          AND o.created_at >= CURRENT_DATE - INTERVAL '29 days'
        GROUP BY o.created_at::date, oi.currency_code
      )
      SELECT d.day, c.currency_code,
             COALESCE(s.gross_sales_minor,'0') AS gross_sales_minor,
             COALESCE(s.processing_fees_minor,'0') AS processing_fees_minor,
             COALESCE(sh.creator_share_minor,'0') AS creator_share_minor,
             COALESCE(sh.platform_share_minor,'0') AS platform_share_minor
      FROM days d CROSS JOIN currencies c
      LEFT JOIN sales s ON s.day=d.day AND s.currency_code=c.currency_code
      LEFT JOIN shares sh ON sh.day=d.day AND sh.currency_code=c.currency_code
      ORDER BY c.currency_code,d.day
    `) : { rows: [] };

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
          dailyFinancials: dailyFinancials.rows,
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

module.exports = router;
