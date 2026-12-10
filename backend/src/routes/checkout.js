const express = require('express');
const crypto = require('node:crypto');
const { pool } = require('../config/database');
const { initializeTransaction, verifyTransaction } = require('../lib/paystack');
const { processPaystackWebhook } = require('../lib/paystackWebhook');
const { issuePurchaseTokens } = require('../lib/buyerAccess');\nconst { validateEmailAddress } = require('../lib/emailValidation');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createCheckoutRouter(database = pool) {
  const router = express.Router();

  router.get('/verify', async (req, res) => {
    res.set('Cache-Control', 'no-store, private');
    const reference = typeof req.query.reference === 'string' ? req.query.reference : '';
    if (!/^[A-Za-z0-9.=-]{1,100}$/.test(reference)) {
      return res.status(400).json({ success: false, message: 'A valid payment reference is required.' });
    }
    if (process.env.PAYMENTS_ENABLED !== 'true') {
      return res.status(503).json({ success: false, message: 'Payment verification is temporarily unavailable.' });
    }
    try {
      const verified = await verifyTransaction(reference);
      if (verified.status === 'success') {
        await processPaystackWebhook({ event: 'charge.success', data: verified }, database, async () => verified);
      } else if (verified.status === 'failed') {
        await processPaystackWebhook({ event: 'charge.failed', data: verified }, database, async () => verified);
      }
      const result = await database.query(
        `SELECT o.order_reference, o.status, o.customer_email, o.currency_code,
                o.total_minor, p.provider_reference
         FROM orders o JOIN payments p ON p.order_id = o.id
         WHERE p.provider = 'paystack' AND p.provider_reference = $1`,
        [reference]
      );
      if (!result.rowCount) return res.status(404).json({ success: false, message: 'We could not find this order.' });
      const order = result.rows[0];
      const buyerAccess = order.status === 'paid'
        ? await issuePurchaseTokens(database, order.order_reference)
        : [];
      return res.status(200).json({
        success: true,
        paid: order.status === 'paid',
        status: order.status,
        orderReference: order.order_reference,
        buyerAccess,
      });
    } catch (error) {
      console.error('Paystack return verification failed:', error.message);
      return res.status(503).json({ success: false, message: 'We could not confirm this payment yet. Your order has not been granted access. Please refresh in a moment.' });
    }
  });

  router.post('/orders', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const productId = typeof req.body?.productId === 'string' ? req.body.productId : '';
    const productVersionId = typeof req.body?.productVersionId === 'string' ? req.body.productVersionId : '';
    const idempotencyKey = req.get('idempotency-key') || '';

    let checkedEmail;
    try {
      const validation = await validateEmailAddress(email);
      if (!validation.valid) {
        return res.status(422).json({ success: false, message: validation.reason });
      }
      checkedEmail = validation.email;
    } catch (error) {
      console.warn('Checkout email validation unavailable:', error.code || error.message);
      return res.status(503).json({ success: false, message: 'We cannot verify this email domain right now. Please try again shortly.' });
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
         LEFT JOIN payments p ON p.order_id = o.id AND p.provider = 'paystack'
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
        if (order.status === 'paid') {
          const buyerAccess = await issuePurchaseTokens(database, order.order_reference, email);
          return res.status(200).json({
            success: true, reused: true, paid: Boolean(order.provider_reference),
            free: !order.provider_reference,
            order: { id: order.id, reference: order.order_reference, status: order.status },
            paymentReference: order.provider_reference || null,
            buyerAccess,
          });
        }
        const checkout = await initializeTransaction({
          email,
          amount: Number(order.total_minor),
          currency: order.currency_code,
          reference: order.provider_reference,
          callbackUrl: process.env.FRONTEND_URL ? `${process.env.FRONTEND_URL.replace(/\/$/, '')}/checkout/return` : undefined,
          metadata: { order_reference: order.order_reference, product_id: productId, product_version_id: productVersionId },
        });
        return res.status(200).json({
          success: true, reused: true, paid: false,
          order: { id: order.id, reference: order.order_reference, status: order.status,
            currencyCode: order.currency_code, subtotalMinor: String(order.subtotal_minor),
            processingFeeMinor: String(order.processing_fee_minor), totalMinor: String(order.total_minor) },
          paymentReference: checkout.reference, authorizationUrl: checkout.authorizationUrl,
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
         FOR SHARE OF p, pv`,
        [productId, productVersionId]
      );

      if (!productResult.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(404).json({ success: false, message: 'This product version is not currently available for purchase.' });
      }

      const product = productResult.rows[0];
      const priceMinor = BigInt(product.price_minor);
      if (product.is_free || priceMinor <= 0n) {
        const reference = `HTO-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
        const orderResult = await client.query(
          `INSERT INTO orders
             (order_reference, checkout_idempotency_key, customer_email,
              currency_code, subtotal_minor, processing_fee_minor, total_minor, status)
           VALUES ($1, $2, $3, $4, 0, 0, 0, 'paid')
           RETURNING id, order_reference, status, currency_code,
                     subtotal_minor, processing_fee_minor, total_minor`,
          [reference, idempotencyKey, email, product.currency_code]
        );
        const order = orderResult.rows[0];
        const itemResult = await client.query(
          `INSERT INTO order_items
             (order_id, product_id, product_version_id, product_title_snapshot,
              version_label_snapshot, owner_type_snapshot, creator_id_snapshot,
              unit_price_minor, quantity, line_total_minor, creator_share_minor,
              platform_share_minor, currency_code)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 1, 0, 0, 0, $8)
           RETURNING id`,
          [order.id, product.product_id, product.product_version_id,
            product.title, product.version_label, product.owner_type,
            product.creator_id, product.currency_code]
        );
        await client.query(
          `INSERT INTO purchases
             (order_item_id, customer_email, product_id, product_version_id, entitlement_status)
           VALUES ($1, $2, $3, $4, 'active')
           ON CONFLICT (order_item_id) DO NOTHING`,
          [itemResult.rows[0].id, email, product.product_id, product.product_version_id]
        );
        await client.query('COMMIT');
        transactionOpen = false;
        const buyerAccess = await issuePurchaseTokens(database, order.order_reference, email);
        return res.status(201).json({
          success: true, reused: false, paid: false, free: true,
          order: { id: order.id, reference: order.order_reference, status: order.status,
            currencyCode: order.currency_code, subtotalMinor: '0',
            processingFeeMinor: '0', totalMinor: '0' },
          paymentReference: null,
          buyerAccess,
        });
      }
      if (product.owner_type !== 'company' || product.creator_id !== null) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(403).json({ success: false, message: 'Paid creator sales are not enabled yet. Free creator products can be accessed immediately.' });
      }
      // Free products are fulfilled above without invoking any payment provider.
      const paystackSandbox = /^sk_test_/.test(process.env.PAYSTACK_SECRET_KEY || '');
      if (!paystackSandbox && process.env.PURCHASE_DELIVERY_ENABLED !== 'true') {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(503).json({ success: false, message: 'Paid checkout is temporarily unavailable while secure buyer delivery is being finalized. No payment has been taken.' });
      }
      if (process.env.PAYMENTS_ENABLED !== 'true') {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return res.status(503).json({ success: false, message: 'Online payments are not enabled yet. Please try again later.' });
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
      const creatorShareMinor = 0;
      const platformShareMinor = totalMinor;
      const reference = `HTO-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;

      const orderResult = await client.query(
        `INSERT INTO orders
           (order_reference, checkout_idempotency_key, customer_email,
            currency_code, subtotal_minor, processing_fee_minor, total_minor, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
         RETURNING id, order_reference, status, currency_code,
                   subtotal_minor, processing_fee_minor, total_minor`,
        [reference, idempotencyKey, email, product.currency_code, subtotalMinor, processingFeeMinor, totalMinor]
      );
      const order = orderResult.rows[0];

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

      const checkout = await initializeTransaction({
        email,
        amount: totalMinor,
        currency: product.currency_code,
        reference,
        callbackUrl: process.env.FRONTEND_URL ? `${process.env.FRONTEND_URL.replace(/\/$/, '')}/checkout/return` : undefined,
        metadata: { order_reference: order.order_reference, product_id: productId, product_version_id: productVersionId },
      });
      return res.status(201).json({
        success: true, reused: false, paid: false,
        order: { id: order.id, reference: order.order_reference, status: order.status,
          currencyCode: order.currency_code, subtotalMinor: String(order.subtotal_minor),
          processingFeeMinor: String(order.processing_fee_minor), totalMinor: String(order.total_minor) },
        paymentReference: checkout.reference, authorizationUrl: checkout.authorizationUrl,
      });
    } catch (error) {
      if (client && transactionOpen) {
        try { await client.query('ROLLBACK'); } catch (rollbackError) {
          console.error('Checkout order rollback failed:', rollbackError.message);
        }
      }
      if (error.code === '23505') {
        return res.status(409).json({ success: false, message: 'This checkout is already being processed. Retry using the same checkout details.' });
      }
      console.error('Checkout order creation failed:', error.message);
      return res.status(503).json({ success: false, message: 'We could not prepare your order. Please try again.' });
    } finally {
      if (client) client.release();
    }
  });

  return router;
}

module.exports = { createCheckoutRouter };
