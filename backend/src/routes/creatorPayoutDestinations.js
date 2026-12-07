const express = require('express');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { requireCreatorWorkspaceAccess } = require('../middleware/requireApprovedCreator');
const {
  listKenyanMobileMoneyProviders,
  createKenyanMobileMoneyRecipient,
} = require('../lib/paystack');

function createCreatorPayoutDestinationRouter(database) {
  const router = express.Router();
  router.use(authenticate, requireRole('creator'), requireCreatorWorkspaceAccess(database));

  function ensurePayoutSetup(res) {
    if (process.env.PAYSTACK_PAYOUTS_ENABLED !== 'true') {
      res.status(503).json({ success: false, message: 'Creator payout setup is not enabled yet.' });
      return false;
    }
    if (!process.env.PAYSTACK_SECRET_KEY) {
      res.status(503).json({ success: false, message: 'Paystack payout credentials are not configured.' });
      return false;
    }
    if (!database) {
      res.status(503).json({ success: false, message: 'Payout storage is not configured.' });
      return false;
    }
    return true;
  }

  router.get('/payout-destinations/options', authenticate, requireRole('creator'), async (req, res) => {
    if (!ensurePayoutSetup(res)) return;
    try {
      const providers = await listKenyanMobileMoneyProviders();
      return res.json({ success: true, currencyCode: 'KES', destinationType: 'mobile_money', providers });
    } catch (error) {
      console.error('Paystack payout provider list failed:', error.message);
      return res.status(503).json({ success: false, message: 'Payout providers are temporarily unavailable.' });
    }
  });

  router.get('/payout-destinations', authenticate, requireRole('creator'), async (req, res) => {
    if (!database) return res.status(503).json({ success: false, message: 'Payout storage is not configured.' });
    try {
      const result = await database.query(
        `SELECT id, provider, destination_type, currency_code, provider_bank_code,
                masked_account, provider_status, creator_confirmed_at, created_at, updated_at
         FROM creator_payout_destinations
         WHERE creator_id = (SELECT id FROM creator_profiles WHERE user_id = $1)
           AND provider_status = 'active'
         ORDER BY created_at DESC
         LIMIT 1`,
        [req.user.id]
      );
      return res.json({ success: true, destination: result.rows[0] || null });
    } catch (error) {
      console.error('Creator payout destination lookup failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your payout destination is temporarily unavailable.' });
    }
  });

  router.put('/payout-destinations/mobile-money', authenticate, requireRole('creator'), async (req, res) => {
    if (!ensurePayoutSetup(res)) return;
    const name = typeof req.body?.accountHolderName === 'string' ? req.body.accountHolderName.trim() : '';
    const phoneNumber = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.trim() : '';
    const bankCode = typeof req.body?.providerCode === 'string' ? req.body.providerCode.trim() : '';
    if (req.body?.confirmOwnership !== true) {
      return res.status(400).json({ success: false, message: 'Confirm that this mobile-money number belongs to you and can receive your creator payouts.' });
    }

    let recipient;
    try {
      recipient = await createKenyanMobileMoneyRecipient({ name, phoneNumber, bankCode });
      if (!recipient.active || recipient.currency !== 'KES') {
        return res.status(409).json({ success: false, message: 'Paystack did not activate this payout destination. Check the details or contact support.' });
      }
    } catch (error) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
        ? error.status
        : error instanceof TypeError ? 400 : 503;
      if (status >= 500) console.error('Paystack payout recipient creation failed:', error.message);
      return res.status(status).json({
        success: false,
        message: status >= 500 ? 'Paystack could not register this payout destination. Please try again later.' : error.message,
      });
    }

    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const profile = await client.query(
        'SELECT id FROM creator_profiles WHERE user_id = $1 FOR UPDATE',
        [req.user.id]
      );
      if (!profile.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Creator profile not found.' });
      }
      await client.query(
        `UPDATE creator_payout_destinations
         SET provider_status = 'inactive', updated_at = NOW()
         WHERE creator_id = $1 AND provider = 'paystack' AND currency_code = 'KES'
           AND provider_status = 'active'`,
        [profile.rows[0].id]
      );
      let saved = await client.query(
        `INSERT INTO creator_payout_destinations
           (creator_id, provider, provider_recipient_code, destination_type, currency_code,
            provider_bank_code, masked_account, account_last4, provider_status, creator_confirmed_at)
         VALUES ($1, 'paystack', $2, 'mobile_money', 'KES', $3, $4, $5, 'active', NOW())
         ON CONFLICT (provider_recipient_code) DO NOTHING
         RETURNING id, provider, destination_type, currency_code, provider_bank_code,
                   masked_account, provider_status, creator_confirmed_at, created_at, updated_at`,
        [profile.rows[0].id, recipient.recipientCode, recipient.bankCode, recipient.maskedAccount, recipient.accountLast4]
      );
      if (!saved.rowCount) {
        const existingDestination = await client.query(
          `SELECT id, creator_id FROM creator_payout_destinations
           WHERE provider_recipient_code = $1 FOR UPDATE`,
          [recipient.recipientCode]
        );
        if (!existingDestination.rowCount || existingDestination.rows[0].creator_id !== profile.rows[0].id) {
          await client.query('ROLLBACK');
          return res.status(409).json({ success: false, message: 'This payout destination is already linked to another creator account.' });
        }
        saved = await client.query(
          `UPDATE creator_payout_destinations
           SET provider_bank_code = $2, masked_account = $3, account_last4 = $4,
               provider_status = 'active', creator_confirmed_at = NOW(), updated_at = NOW()
           WHERE id = $1
           RETURNING id, provider, destination_type, currency_code, provider_bank_code,
                     masked_account, provider_status, creator_confirmed_at, created_at, updated_at`,
          [existingDestination.rows[0].id, recipient.bankCode, recipient.maskedAccount, recipient.accountLast4]
        );
      }
      await client.query(
        `INSERT INTO audit_logs
           (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'creator.payout_destination_saved', 'creator_payout_destination', $2,
                 'Creator registered a Paystack mobile-money payout destination', $3::jsonb)`,
        [req.user.id, saved.rows[0].id, JSON.stringify({
          provider: 'paystack', currencyCode: 'KES', providerCode: recipient.bankCode,
          maskedAccount: recipient.maskedAccount,
        })]
      );
      await client.query('COMMIT');
      return res.status(201).json({ success: true, destination: saved.rows[0] });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      console.error('Creator payout destination save failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your payout destination could not be saved. Please try again.' });
    } finally {
      client.release();
    }
  });

  router.delete('/payout-destinations', authenticate, requireRole('creator'), async (req, res) => {
    if (!database) return res.status(503).json({ success: false, message: 'Payout storage is not configured.' });
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE creator_payout_destinations
         SET provider_status = 'inactive', updated_at = NOW()
         WHERE creator_id = (SELECT id FROM creator_profiles WHERE user_id = $1)
           AND provider = 'paystack' AND provider_status = 'active'
         RETURNING id`,
        [req.user.id]
      );
      if (result.rowCount) {
        await client.query(
          `INSERT INTO audit_logs
             (actor_user_id, actor_type, action, entity_type, entity_id, description)
           VALUES ($1, 'user', 'creator.payout_destination_removed', 'creator_payout_destination', $2,
                   'Creator deactivated their Paystack payout destination')`,
          [req.user.id, result.rows[0].id]
        );
      }
      await client.query('COMMIT');
      return res.json({ success: true, removed: result.rowCount > 0 });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      console.error('Creator payout destination removal failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your payout destination could not be removed.' });
    } finally {
      client.release();
    }
  });

  return router;
}

module.exports = { createCreatorPayoutDestinationRouter };
