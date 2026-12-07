const express = require('express');
const crypto = require('node:crypto');
const { pool } = require('../config/database');
const { initializeTransaction } = require('../lib/paystack');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createCheckoutRouter(database = pool, options = {}) {
  const router = express.Router();

  router.post('/orders', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const productId = typeof req.body?.productId === 'string' ? req.body.productId : '';
    const productVersionId = typeof req.body?.productVersionId === 'string' ? req.body.productVersionId : '';
    const policyAccepted = req.body?.policyAccepted === true;
    const idempotencyKey = req.get('idempotency-key') || '';

    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, message: 'Enter a valid email address for purchase access.' });
    }
    if (!policyAccepted) {
      return res.status(400).json({ success: false, message: 'Confirm that all purchases are final and no refunds are offered before preparing your order.' });
    }
    if (!UUID_PATTERN.test(productId) || !UUID_PATTERN.test(productVersionId)) {
      return res.status(400).json({ success: false, message: 'Choose a valid published product version.' });
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      return res.status(400).json({ success: false, message: 'A valid checkout idempotency key is required. Please retry checkout.' });
    }
    if (!database) {
      return res.status(503).json({ success: false, message: 'Checkout is temporarily unavailable.' });
    }

    let client;
    let transactionOpen = false;
    try {
      client = await database.connect();
      await client.query('BEGIN');
      transactionOpen = true;

      const existing = await client.query(
        `SELECT o.id, o.order_reference, o.customer_email, o.currency_code,
                o.subtotal_minor, o.processing_fee_minor, o.total_minor, o.status,
                p.provider_reference, oi.product_id, oi.product_version_id
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         JOIN payments p ON p.order_id = o.id
         WHERE o.checkout_idempotency_key = $1
         FOR UPDATE OF o`,
        [idempotencyKey]
      );

      if (existing.rowCount) {
        const order = existing.rows[0];
        const sameRequest =
          order.customer_email.toLowerCase() === email &&
          order.product_id === productId &&
          order.product_version_id === productVersionId;
        await client.query('COMMIT');
        transactionOpen = false;
        if (!sameRequest) {
          return res.status(409).json({ success: false, message: 'This checkout key was already used for different purchase details. Start a new checkout.' });
        }
        return res.status(200).json({
          success: true,
          reused: true,
          order: {
            id: order.id,
            reference: order.order_reference,
            status: order.status,
            currencyCode: order.currency_code,
            subtotalMinor: String(order.subtotal_minor),
            processingFeeMinor: String(order.processing_fee_minor),
            totalMinor: String(order.total_minor),
          },
          paymentReference: order.provider_reference,
        });
      }

      const productResult = await client.query(
        `SELECT p.id AS product_id, p.title, p.owner_type, p.creator_id,
                pv.id AS product_version_id, pv.version_label,
                pv.price_minor, pv.currency_code, pv.is_free
         FROM products p
         JOIN product_versions pv ON pv.product_id = p.id
         WHERE p.id = $1
           AND pv.id = $2
           AND p.moderation_status = 'approved'
           AND p.publication_status = 'published'
           AND pv.status = 'published'
           AND (p.owner_type = 'company' OR EXISTS (SELECT 1 FROM creator_profiles cp WHERE cp.id = p.creator_id AND cp.status = 'approved'))
         FOR SHARE OF p, pv`,
        [productId, productVersionId]
      );

      if (!productResult.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ success: false, message: 'This product version is not currently available for purchase.' });
      }

      const product = productResult.rows[0];
      if (product.owner_type === 'creator' && process.env.CREATOR_MONETIZATION_ENABLED !== 'true') {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(503).json({
          success: false,
          message: 'Paid purchases of creator products are temporarily unavailable while creator payments and payouts are being configured. Please check back later.',
        });
      }
      const priceMinor = BigInt(product.price_minor);
      if (product.is_free || priceMinor <= 0n) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(400).json({ success: false, message: 'This product is free and does not require paid checkout.' });
      }
      if (priceMinor > BigInt(Number.MAX_SAFE_INTEGER)) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(422).json({ success: false, message: 'This product price is outside the supported checkout range.' });
      }

      // Processing-fee policy has not yet been configured. Do not invent a
      // fee or add an undisclosed amount to a customer's checkout.
      const subtotalMinor = Number(priceMinor);
      const processingFeeMinor = 0;
      const totalMinor = subtotalMinor;
      const creatorShareMinor = product.owner_type === 'creator'
        ? Number((priceMinor * 80n) / 100n)
        : 0;
      const platformShareMinor = totalMinor - creatorShareMinor;
      const reference = `HTO-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;

      const publishedPolicy = await client.query(
        `SELECT id, version FROM legal_documents
         WHERE document_type = 'refund_policy' AND status = 'published'
         ORDER BY published_at DESC LIMIT 1`
      );
      const policyVersion = publishedPolicy.rowCount ? publishedPolicy.rows[0].version : 'no-refund-policy-1.0';
      const orderResult = await client.query(
        `INSERT INTO orders
           (order_reference, checkout_idempotency_key, customer_email,
            currency_code, subtotal_minor, processing_fee_minor, total_minor, status,
            purchase_policy_version, purchase_policy_acknowledged_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8, NOW())
         RETURNING id, order_reference, status, currency_code,
                   subtotal_minor, processing_fee_minor, total_minor,
                   purchase_policy_version, purchase_policy_acknowledged_at`,
        [reference, idempotencyKey, email, product.currency_code, subtotalMinor, processingFeeMinor, totalMinor, policyVersion]
      );
      const order = orderResult.rows[0];

      if (publishedPolicy.rowCount) {
        await client.query(
          `INSERT INTO legal_document_acceptances
             (legal_document_id, customer_email, acceptance_context, ip_address, user_agent)
           VALUES ($1, $2, 'customer_purchase', $3, $4)`,
          [publishedPolicy.rows[0].id, email, req.ip || null, String(req.get('user-agent') || '').slice(0, 1000) || null]
        );
      }

      await client.query(
        `INSERT INTO order_items
           (order_id, product_id, product_version_id, product_title_snapshot,
            version_label_snapshot, owner_type_snapshot, creator_id_snapshot,
            unit_price_minor, quantity, line_total_minor, creator_share_minor,
            platform_share_minor, currency_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $8, $9, $10, $11)`,
        [
          order.id, product.product_id, product.product_version_id,
          product.title, product.version_label, product.owner_type,
          product.creator_id, subtotalMinor, creatorShareMinor,
          platformShareMinor, product.currency_code,
        ]
      );

      await client.query(
        `INSERT INTO payments
           (order_id, provider, provider_reference, amount_minor, currency_code, status)
         VALUES ($1, 'paystack', $2, $3, $4, 'pending')`,
        [order.id, reference, totalMinor, product.currency_code]
      );

      await client.query('COMMIT');
      transactionOpen = false;

      return res.status(201).json({
        success: true,
        reused: false,
        order: {
          id: order.id,
          reference: order.order_reference,
          status: order.status,
          currencyCode: order.currency_code,
          subtotalMinor: String(order.subtotal_minor),
          processingFeeMinor: String(order.processing_fee_minor),
          totalMinor: String(order.total_minor),
        },
        paymentReference: reference,
      });
    } catch (error) {
      if (client && transactionOpen) {
        try { await client.query('ROLLBACK'); } catch (rollbackError) {
          console.error('Checkout order rollback failed:', rollbackError.message);
        }
      }
      if (error.code === '23505') {
        try {
          const existing = await database.query(
            `SELECT o.id, o.order_reference, o.customer_email, o.currency_code,
                    o.subtotal_minor, o.processing_fee_minor, o.total_minor, o.status,
                    p.provider_reference, oi.product_id, oi.product_version_id
             FROM orders o
             JOIN order_items oi ON oi.order_id = o.id
             JOIN payments p ON p.order_id = o.id
             WHERE o.checkout_idempotency_key = $1
             LIMIT 1`,
            [idempotencyKey]
          );
          if (existing.rowCount) {
            const order = existing.rows[0];
            const sameRequest = order.customer_email.toLowerCase() === email &&
              order.product_id === productId && order.product_version_id === productVersionId;
            if (sameRequest) {
              return res.status(200).json({
                success: true,
                reused: true,
                order: {
                  id: order.id,
                  reference: order.order_reference,
                  status: order.status,
                  currencyCode: order.currency_code,
                  subtotalMinor: String(order.subtotal_minor),
                  processingFeeMinor: String(order.processing_fee_minor),
                  totalMinor: String(order.total_minor),
                },
                paymentReference: order.provider_reference,
              });
            }
          }
        } catch (lookupError) {
          console.error('Checkout idempotency recovery lookup failed:', lookupError.message);
        }
        return res.status(409).json({ success: false, message: 'This checkout key is already being processed. Retry using the same checkout details.' });
      }
      console.error('Checkout order creation failed:', error.message);
      return res.status(503).json({ success: false, message: 'We could not prepare your order. Please try again.' });
    } finally {
      if (client) client.release();
    }
  });


  router.post('/orders/:orderReference/status', async (req, res) => {
    const orderReference = typeof req.params.orderReference === 'string' ? req.params.orderReference.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[A-Za-z0-9-]{12,100}$/.test(orderReference) || !EMAIL_PATTERN.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, message: 'Provide a valid order reference and customer email.' });
    }
    if (!database) return res.status(503).json({ success: false, message: 'Order status is temporarily unavailable.' });
    try {
      const result = await database.query(
        `SELECT o.order_reference, o.status AS order_status, o.currency_code,
                o.total_minor, p.status AS payment_status, p.provider,
                p.updated_at AS payment_updated_at
         FROM orders o
         INNER JOIN payments p ON p.order_id = o.id
         WHERE o.order_reference = $1 AND LOWER(o.customer_email) = $2
           AND p.provider = 'paystack'
         LIMIT 1`,
        [orderReference, email]
      );
      res.set('Cache-Control', 'no-store, private');
      if (!result.rowCount) {
        return res.status(404).json({ success: false, message: 'We could not find an order matching those details.' });
      }
      const order = result.rows[0];
      return res.json({
        success: true,
        order: {
          reference: order.order_reference,
          status: order.order_status,
          paymentStatus: order.payment_status,
          currencyCode: order.currency_code,
          totalMinor: String(order.total_minor),
          updatedAt: order.payment_updated_at,
        },
      });
    } catch (error) {
      console.error('Customer order status lookup failed:', error.message);
      return res.status(503).json({ success: false, message: 'Order status is temporarily unavailable. Please try again shortly.' });
    }
  });

  router.post('/orders/:orderReference/paystack/initialize', async (req, res) => {
    const orderReference = typeof req.params.orderReference === 'string' ? req.params.orderReference.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[A-Za-z0-9-]{12,100}$/.test(orderReference) || !EMAIL_PATTERN.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, message: 'Provide a valid order reference and customer email.' });
    }
    const enabledCurrencies = new Set(String(process.env.PAYSTACK_SUPPORTED_CURRENCIES || '')
      .split(',').map(value => value.trim().toUpperCase()).filter(value => /^[A-Z]{3}$/.test(value)));
    if (process.env.PAYMENTS_ENABLED !== 'true' ||
        process.env.PAYMENT_FEE_POLICY_CONFIRMED !== 'true' ||
        !process.env.PAYSTACK_SECRET_KEY ||
        !process.env.PAYSTACK_CALLBACK_URL) {
      return res.status(503).json({ success: false, message: 'Online payment is not enabled yet. Orders are not charged until payment settings and fulfilment verification are complete.' });
    }
    if (!database) return res.status(503).json({ success: false, message: 'Checkout is temporarily unavailable.' });

    let client;
    let transactionOpen = false;
    let order;
    try {
      client = await database.connect();
      await client.query('BEGIN');
      transactionOpen = true;
      const result = await client.query(
        `SELECT o.id, o.order_reference, o.customer_email, o.currency_code, o.total_minor, o.status,
                p.id AS payment_id, p.provider_reference, p.status AS payment_status,
                p.authorization_url, p.initialized_at, p.initialization_started_at,
                p.initialization_attempts, p.last_initialization_error
         FROM orders o JOIN payments p ON p.order_id = o.id
         WHERE o.order_reference = $1 AND LOWER(o.customer_email) = $2
           AND p.provider = 'paystack'
         FOR UPDATE OF o, p`,
        [orderReference, email]
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ success: false, message: 'Order not found for this email address.' });
      }
      order = result.rows[0];
      if (order.status !== 'pending' || order.payment_status !== 'pending') {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.status(409).json({ success: false, message: 'This order is not awaiting payment.' });
      }
      if (order.last_initialization_error && !order.authorization_url) {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.status(202).json({
          success: true,
          pending: true,
          message: 'A previous payment setup outcome is being reconciled. Do not start another payment; check your order status shortly.',
        });
      }
      if (!enabledCurrencies.has(order.currency_code)) {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.status(422).json({ success: false, message: 'This currency has not been confirmed as enabled for your Paystack merchant account.' });
      }
      if (order.authorization_url && order.initialized_at) {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.json({ success: true, reused: true, authorizationUrl: order.authorization_url, reference: order.provider_reference });
      }
      if (order.initialization_started_at &&
          Date.now() - new Date(order.initialization_started_at).getTime() < 10 * 60 * 1000) {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.status(202).json({ success: true, pending: true, message: 'Payment setup is already in progress. Please retry shortly.' });
      }
      if (Number(order.initialization_attempts || 0) >= 3) {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.status(503).json({ success: false, message: 'Payment setup needs review before another attempt. Your order has not been confirmed as paid.' });
      }
      const claim = await client.query(
        `UPDATE payments
         SET initialization_started_at = NOW(),
             initialization_attempts = initialization_attempts + 1,
             updated_at = NOW()
         WHERE id = $1 AND status = 'pending'
         RETURNING id`,
        [order.payment_id]
      );
      if (!claim.rowCount) throw new Error('Payment setup could not be safely claimed.');
      await client.query('COMMIT');
      transactionOpen = false;

      const initialize = options.initializeTransaction || initializeTransaction;
      const transaction = await initialize({
        email: order.customer_email,
        amount: Number(order.total_minor),
        currency: order.currency_code,
        reference: order.provider_reference,
        callbackUrl: process.env.PAYSTACK_CALLBACK_URL,
        metadata: { order_id: order.id, order_reference: order.order_reference },
      });
      if (!transaction?.authorizationUrl || transaction.reference !== order.provider_reference) {
        throw new Error('Payment provider returned an incomplete or mismatched initialization response.');
      }
      const saved = await database.query(
        `UPDATE payments
         SET authorization_url = $2, initialized_at = NOW(),
             initialization_started_at = NULL, last_initialization_error = NULL,
             updated_at = NOW()
         WHERE id = $1 AND status = 'pending'
         RETURNING id`,
        [order.payment_id, transaction.authorizationUrl]
      );
      if (!saved.rowCount) {
        return res.status(409).json({ success: false, message: 'The order changed while payment was being prepared. Please check its latest status.' });
      }
      return res.json({ success: true, reused: false, authorizationUrl: transaction.authorizationUrl, reference: transaction.reference });
    } catch (error) {
      if (client && transactionOpen) {
        try { await client.query('ROLLBACK'); } catch (_) {}
      }
      if (order?.payment_id) {
        try {
          await database.query(
            `UPDATE payments
             SET initialization_started_at = NULL,
                initialized_at = COALESCE(initialized_at, NOW()),
                last_initialization_error = $2,
                updated_at = NOW()
             WHERE id = $1 AND status = 'pending'`,
            [order.payment_id, String(error.message || 'Initialization failed').slice(0, 500)]
          );
        } catch (_) {}
      }
      console.error('Paystack checkout initialization failed:', error.message);
      return res.status(503).json({ success: false, message: 'We could not confirm whether payment setup completed. Do not start another payment; we will check the provider before allowing another attempt.' });
    } finally {
      if (client) client.release();
    }
  });

  return router;
}

module.exports = { createCheckoutRouter };
