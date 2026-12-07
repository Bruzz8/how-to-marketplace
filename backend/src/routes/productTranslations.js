const express = require('express');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { isSupportedLocale } = require('../lib/supportedLocales');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;

function createOwnerRouter(database, ownerType) {
  const router = express.Router();
  if (ownerType === 'creator') router.use(authenticate, requireRole('creator'));
  else router.use(authenticate, requireRole('super_admin', 'platform_admin'), requirePermission('company_products.manage'));

  async function getOwnedProduct(productId, userId) {
    const result = await database.query(
      `SELECT p.id, p.title, p.language_code, p.owner_type, cp.user_id AS creator_user_id, cp.status AS creator_status
       FROM products p
       LEFT JOIN creator_profiles cp ON cp.id = p.creator_id
       WHERE p.id = $1 AND p.owner_type = $2
         AND p.publication_status <> 'archived' AND p.moderation_status <> 'suspended'
       LIMIT 1`,
      [productId, ownerType]
    );
    if (!result.rowCount) return { error: 'Product not found.', status: 404 };
    if (ownerType === 'creator' && result.rows[0].creator_user_id !== userId) {
      return { error: 'You can only manage translations for your own tutorials.', status: 403 };
    }
    if (ownerType === 'creator' && !result.rows[0].creator_user_id) {
      return { error: 'The creator ownership record is unavailable.', status: 409 };
    }
    if (ownerType === 'creator' && result.rows[0].creator_status !== 'approved') {
      return { error: 'Your creator profile must be approved to manage product translations.', status: 403 };
    }
    return { product: result.rows[0] };
  }

  router.get('/:productId/translations', async (req, res) => {
    const { productId } = req.params;
    if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid product ID is required.' });
    try {
      const owned = await getOwnedProduct(productId, req.user.id);
      if (owned.error) return res.status(owned.status).json({ success: false, message: owned.error });
      const result = await database.query(
        `SELECT pt.id, pt.locale_code, sl.language_name, sl.native_name,
                pt.draft_title, pt.draft_short_description, pt.draft_description,
                pt.approved_title, pt.approved_short_description, pt.approved_description,
                pt.status, pt.submitted_at, pt.reviewed_at, pt.moderation_notes
         FROM product_translations pt
         JOIN supported_locales sl ON sl.locale_code = pt.locale_code
         WHERE pt.product_id = $1
         ORDER BY sl.language_name, pt.locale_code`,
        [productId]
      );
      return res.json({ success: true, originalLanguage: owned.product.language_code, translations: result.rows });
    } catch (error) {
      console.error('Product translations could not be loaded:', error.message);
      return res.status(503).json({ success: false, message: 'Product translations are temporarily unavailable.' });
    }
  });

  router.put('/:productId/translations', async (req, res) => {
    const { productId } = req.params;
    const localeCode = typeof req.body.localeCode === 'string' ? req.body.localeCode.trim() : '';
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const shortDescription = typeof req.body.shortDescription === 'string' ? req.body.shortDescription.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    if (!UUID_PATTERN.test(productId)) return res.status(400).json({ success: false, message: 'A valid product ID is required.' });
    if (title.length < 4 || title.length > 220 || shortDescription.length > 500 || description.length < 40 || description.length > 20000) {
      return res.status(400).json({ success: false, message: 'Provide a title and description within the allowed limits.' });
    }
    try {
      const owned = await getOwnedProduct(productId, req.user.id);
      if (owned.error) return res.status(owned.status).json({ success: false, message: owned.error });
      if (!await isSupportedLocale(database, localeCode)) {
        return res.status(400).json({ success: false, message: 'Choose an active supported content language.' });
      }
      if (localeCode === owned.product.language_code) {
        return res.status(400).json({ success: false, message: 'A translation must use a language different from the original content language.' });
      }
      const client = await database.connect();
      let result;
      try {
        await client.query('BEGIN');
        result = await client.query(
          `INSERT INTO product_translations
           (product_id, locale_code, draft_title, draft_short_description, draft_description,
            status, submitted_by, submitted_at, reviewed_by, reviewed_at, moderation_notes, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'pending', $6, NOW(), NULL, NULL, NULL, NOW())
         ON CONFLICT (product_id, locale_code) DO UPDATE
         SET draft_title = EXCLUDED.draft_title,
             draft_short_description = EXCLUDED.draft_short_description,
             draft_description = EXCLUDED.draft_description,
             status = 'pending',
             submitted_by = EXCLUDED.submitted_by,
             submitted_at = NOW(),
             reviewed_by = NULL,
             reviewed_at = NULL,
             moderation_notes = NULL,
             updated_at = NOW()
         RETURNING id, product_id, locale_code, status, submitted_at`,
        [productId, localeCode, title, shortDescription || null, description, req.user.id]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', 'product.translation_submitted', 'product_translation', $2,
                 'Product translation submitted for moderation', $3::jsonb)`,
        [req.user.id, result.rows[0].id, JSON.stringify({ productId, localeCode })]
      );
        await client.query('COMMIT');
      } catch (transactionError) {
        try { await client.query('ROLLBACK'); } catch (rollbackError) {
          console.error('Product translation submission rollback failed:', rollbackError.message);
        }
        throw transactionError;
      } finally {
        client.release();
      }
      return res.status(202).json({ success: true, translation: result.rows[0] });
    } catch (error) {
      console.error('Product translation submission failed:', error.message);
      return res.status(503).json({ success: false, message: 'The product translation could not be submitted.' });
    }
  });

  return router;
}

function createAdminReviewRouter(database) {
  const router = express.Router();
  router.use(authenticate, requireRole('super_admin', 'platform_admin', 'content_moderator'), requirePermission('products.moderate'));

  router.get('/queue', async (req, res) => {
    try {
      const result = await database.query(
        `SELECT pt.id, pt.product_id, pt.locale_code, sl.language_name, sl.native_name,
                pt.draft_title, pt.draft_short_description, pt.draft_description,
                pt.submitted_at, p.title AS original_title, p.language_code AS original_language,
                p.owner_type, cp.public_name AS creator_name
         FROM product_translations pt
         JOIN products p ON p.id = pt.product_id
         JOIN supported_locales sl ON sl.locale_code = pt.locale_code
         LEFT JOIN creator_profiles cp ON cp.id = p.creator_id
         WHERE pt.status = 'pending'
         ORDER BY pt.submitted_at ASC
         LIMIT 100`
      );
      return res.json({ success: true, translations: result.rows });
    } catch (error) {
      console.error('Product translation moderation queue failed:', error.message);
      return res.status(503).json({ success: false, message: 'The translation review queue is temporarily unavailable.' });
    }
  });

  router.patch('/:translationId/review', async (req, res) => {
    const { translationId } = req.params;
    const decision = typeof req.body.decision === 'string' ? req.body.decision.trim() : '';
    const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : '';
    if (!UUID_PATTERN.test(translationId)) return res.status(400).json({ success: false, message: 'A valid translation ID is required.' });
    if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ success: false, message: 'Choose approve or reject.' });
    if (decision === 'rejected' && (notes.length < 5 || notes.length > 2000)) return res.status(400).json({ success: false, message: 'Provide a rejection reason between 5 and 2,000 characters.' });
    if (notes.length > 2000) return res.status(400).json({ success: false, message: 'Review notes must not exceed 2,000 characters.' });

    let client;
    try {
      client = await database.connect();
      await client.query('BEGIN');
      const current = await client.query(
        'SELECT id, product_id, locale_code, draft_title, draft_short_description, draft_description FROM product_translations WHERE id = $1 AND status = \'pending\' FOR UPDATE',
        [translationId]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'A pending product translation was not found.' });
      }
      const translation = current.rows[0];
      if (decision === 'approved') {
        await client.query(
          `UPDATE product_translations
           SET approved_title = draft_title,
               approved_short_description = draft_short_description,
               approved_description = draft_description,
               status = 'approved', reviewed_by = $2, reviewed_at = NOW(),
               moderation_notes = $3, updated_at = NOW()
           WHERE id = $1`,
          [translationId, req.user.id, notes || null]
        );
      } else {
        await client.query(
          `UPDATE product_translations
           SET status = 'rejected', reviewed_by = $2, reviewed_at = NOW(),
               moderation_notes = $3, updated_at = NOW()
           WHERE id = $1`,
          [translationId, req.user.id, notes]
        );
      }
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, entity_type, entity_id, description, after_data)
         VALUES ($1, 'user', $2, 'product_translation', $3, $4, $5::jsonb)`,
        [req.user.id, decision === 'approved' ? 'product.translation_approved' : 'product.translation_rejected',
          translationId, `Product translation ${decision}: ${notes || 'No additional notes'}`,
          JSON.stringify({ productId: translation.product_id, localeCode: translation.locale_code, decision })]
      );
      await client.query('COMMIT');
      return res.json({ success: true, translation: { id: translationId, productId: translation.product_id, localeCode: translation.locale_code, status: decision } });
    } catch (error) {
      if (client) {
        try { await client.query('ROLLBACK'); } catch (rollbackError) {
          console.error('Product translation review rollback failed:', rollbackError.message);
        }
      }
      console.error('Product translation review failed:', error.message);
      return res.status(503).json({ success: false, message: 'The product translation review could not be completed.' });
    } finally {
      if (client) client.release();
    }
  });

  return router;
}

module.exports = {
  createCreatorProductTranslationsRouter: database => createOwnerRouter(database, 'creator'),
  createCompanyProductTranslationsRouter: database => createOwnerRouter(database, 'company'),
  createAdminProductTranslationReviewRouter: createAdminReviewRouter,
};
