'use strict';

const express = require('express');
const { pool } = require('../config/database');
const b2 = require('../lib/b2Storage');
const { readBearerToken, findActivePurchase, issuePurchaseTokens } = require('../lib/buyerAccess');\nconst { validateEmailAddress } = require('../lib/emailValidation');

const MAX_DOWNLOAD_BYTES = 500 * 1024 * 1024;

function createBuyerAccessRouter(database = pool, storage = b2) {
  const router = express.Router();

  async function requirePurchase(req, res, next) {
    const token = readBearerToken(req.get('authorization'));
    if (!token) return res.status(401).json({ success: false, message: 'A valid purchase access link is required.' });
    try {
      const purchase = await findActivePurchase(database, token);
      if (!purchase) return res.status(403).json({ success: false, message: 'This purchase access link is invalid, expired or no longer active.' });
      req.purchase = purchase;
      return next();
    } catch (error) {
      console.error('Buyer access authorization failed:', error.message);
      return res.status(503).json({ success: false, message: 'Purchase access is temporarily unavailable.' });
    }
  }

  router.post('/recover', async (req, res) => {
    res.set('Cache-Control', 'no-store, private');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const orderReference = typeof req.body?.orderReference === 'string' ? req.body.orderReference.trim().toUpperCase() : '';
    if (!/^HTO-[A-F0-9]{32}$/.test(orderReference)) {
      return res.status(400).json({ success: false, message: 'Enter the purchase email and order reference exactly as shown on your receipt.' });
    }
    try {
      const validation = await validateEmailAddress(email);
      if (!validation.valid) return res.status(422).json({ success: false, message: validation.reason });
      const credentials = await issuePurchaseTokens(database, orderReference, validation.email);
      if (!credentials.length) return res.status(404).json({ success: false, message: 'We could not match an active paid purchase to those details.' });
      return res.json({ success: true, buyerAccess: credentials });
    } catch (error) {
      console.error('Buyer purchase recovery failed:', error.message);
      return res.status(503).json({ success: false, message: 'Purchase recovery is temporarily unavailable.' });
    }
  });

  router.get('/content', requirePurchase, async (req, res) => {
    res.set('Cache-Control', 'no-store, private');
    try {
      const [lessons, assets] = await Promise.all([
        database.query(
          `SELECT id, title, introduction, lesson_type, content_document,
                  content_format, display_order, estimated_minutes
           FROM lessons
           WHERE product_version_id = $1
           ORDER BY display_order, created_at`,
          [req.purchase.product_version_id]
        ),
        database.query(
          `SELECT id, lesson_id, asset_kind, original_filename,
                  detected_content_type, size_bytes, processing_status
           FROM studio_assets
           WHERE product_version_id = $1
             AND storage_provider = 'filebase_s3'
             AND processing_status = 'ready'
             AND asset_kind IN ('document','video')
           ORDER BY created_at`,
          [req.purchase.product_version_id]
        ),
      ]);

      const products = assets.rows.map(item => ({
        id: item.id,
        lessonId: item.lesson_id,
        title: item.original_filename || (item.asset_kind === 'video' ? 'Tutorial video' : 'Product file'),
        kind: item.asset_kind,
        contentType: item.detected_content_type || 'application/octet-stream',
        downloadEndpoint: `/api/access/products/${item.id}/download`,
      }));

      const videos = [];
      for (const asset of assets.rows.filter(item => item.asset_kind === 'video')) {
        const stored = await database.query(
          `SELECT storage_key FROM studio_assets
           WHERE id = $1 AND product_version_id = $2 AND storage_provider = 'filebase_s3'
             AND processing_status = 'ready'`,
          [asset.id, req.purchase.product_version_id]
        );
        if (!stored.rowCount) continue;
        videos.push({
          id: asset.id,
          lessonId: asset.lesson_id,
          title: asset.original_filename || 'Video lesson',
          playbackUrl: await storage.createPrivateReadUrl(stored.rows[0].storage_key, 300),
          expiresInSeconds: 300,
        });
      }

      const existingReview = await database.query(
        `SELECT id, rating, title, review_text AS "reviewText", reviewed_at AS "reviewedAt"
         FROM product_reviews WHERE purchase_id = $1 LIMIT 1`,
        [req.purchase.purchase_id]
      );
      return res.json({
        success: true,
        purchase: {
          id: req.purchase.purchase_id,
          productId: req.purchase.product_id,
          productSlug: req.purchase.product_slug,
          productTitle: req.purchase.product_title,
          versionLabel: req.purchase.version_label,
          customerEmail: req.purchase.customer_email,
          orderReference: req.purchase.order_reference,
          purchasedVersionOnly: true,
          review: existingReview.rows[0] || null,
        },
        lessons: lessons.rows,
        products,
        videos,
      });
    } catch (error) {
      console.error('Buyer content load failed:', error.message);
      return res.status(503).json({ success: false, message: 'Purchased content could not be loaded.' });
    }
  });

  router.post('/review', requirePurchase, async (req, res) => {
    res.set('Cache-Control', 'no-store, private');
    const rating = Number(req.body?.rating);
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 180) : '';
    const reviewText = typeof req.body?.reviewText === 'string' ? req.body.reviewText.trim().slice(0, 3000) : '';
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || (!title && !reviewText)) {
      return res.status(400).json({ success: false, message: 'Choose a 1–5 star rating and add a short review.' });
    }
    try {
      const inserted = await database.query(
        `INSERT INTO product_reviews
           (purchase_id, product_id, product_version_id, rating, title, review_text, status)
         VALUES ($1, $2, $3, $4, NULLIF($5, ''), NULLIF($6, ''), 'published')
         ON CONFLICT (purchase_id) DO NOTHING
         RETURNING id, rating, title, review_text AS "reviewText", reviewed_at AS "reviewedAt"`,
        [req.purchase.purchase_id, req.purchase.product_id, req.purchase.product_version_id, rating, title, reviewText]
      );
      if (!inserted.rowCount) {
        return res.status(409).json({ success: false, message: 'A review has already been submitted for this purchase.' });
      }
      return res.status(201).json({ success: true, message: 'Thank you. Your verified review has been published.', review: inserted.rows[0] });
    } catch (error) {
      console.error('Buyer verified review submission failed:', error.message);
      return res.status(503).json({ success: false, message: 'Your review could not be saved right now. Please try again.' });
    }
  });

  router.get('/products/:assetId/preview', requirePurchase, async (req, res) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.assetId)) {
      return res.status(400).json({ success: false, message: 'A valid product file reference is required.' });
    }
    res.set('Cache-Control', 'no-store, private');
    try {
      const result = await database.query(
        `SELECT storage_key, original_filename, detected_content_type, size_bytes, asset_kind
         FROM studio_assets
         WHERE id = $1 AND product_version_id = $2
           AND storage_provider = 'filebase_s3'
           AND asset_kind IN ('document','video')
           AND processing_status = 'ready'
         LIMIT 1`,
        [req.params.assetId, req.purchase.product_version_id]
      );
      if (!result.rowCount) return res.status(404).json({ success: false, message: 'This file is not part of the purchased product version.' });
      const asset = result.rows[0];
      const allowedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain']);
      const contentType = String(asset.detected_content_type || '').toLowerCase().split(';')[0].trim();
      if (!allowedTypes.has(contentType)) {
        return res.status(415).json({ success: false, message: 'This file type cannot be previewed in the browser. Please download it instead.' });
      }
      if (Number(asset.size_bytes) > MAX_DOWNLOAD_BYTES) {
        return res.status(413).json({ success: false, message: 'This product file exceeds the safe preview limit.' });
      }
      const signedUrl = await storage.createPrivateReadUrl(asset.storage_key, 120);
      const upstream = await fetch(signedUrl);
      if (!upstream.ok) throw new Error('Private product file could not be retrieved.');
      const output = Buffer.from(await upstream.arrayBuffer());
      if (!output.length || output.length > MAX_DOWNLOAD_BYTES) {
        return res.status(413).json({ success: false, message: 'This product file exceeds the safe preview limit.' });
      }
      res.set({
        'Content-Type': contentType,
        'Content-Disposition': 'inline',
        'Content-Length': String(output.byteLength),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:",
      });
      return res.status(200).send(output);
    } catch (error) {
      console.error('Buyer product preview failed:', error.message);
      return res.status(503).json({ success: false, message: 'The purchased product could not be previewed. Please try again.' });
    }
  });

  router.get('/products/:assetId/download', requirePurchase, async (req, res) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.assetId)) {
      return res.status(400).json({ success: false, message: 'A valid product file reference is required.' });
    }
    res.set('Cache-Control', 'no-store, private');
    try {
      const result = await database.query(
        `SELECT storage_key, original_filename, detected_content_type, size_bytes, asset_kind
         FROM studio_assets
         WHERE id = $1 AND product_version_id = $2
           AND storage_provider = 'filebase_s3'
           AND asset_kind IN ('document','video')
           AND processing_status = 'ready'
         LIMIT 1`,
        [req.params.assetId, req.purchase.product_version_id]
      );
      if (!result.rowCount) return res.status(404).json({ success: false, message: 'This file is not part of the purchased product version.' });
      const asset = result.rows[0];
      if (Number(asset.size_bytes) > MAX_DOWNLOAD_BYTES) {
        return res.status(413).json({ success: false, message: 'This product file exceeds the safe download limit.' });
      }
      const signedUrl = await storage.createPrivateReadUrl(asset.storage_key, 120);
      const upstream = await fetch(signedUrl);
      if (!upstream.ok) throw new Error('Private product file could not be retrieved.');
      const output = Buffer.from(await upstream.arrayBuffer());
      if (!output.length || output.length > MAX_DOWNLOAD_BYTES) {
        return res.status(413).json({ success: false, message: 'This product file exceeds the safe download limit.' });
      }
      const safeName = String(asset.original_filename || (asset.asset_kind === 'video' ? 'tutorial-video' : 'product-file'))
        .replace(/[^a-z0-9._-]/gi, '_').slice(0, 150);
      res.set({
        'Content-Type': asset.detected_content_type || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="HOW-TO-${safeName}"`,
        'Content-Length': String(output.byteLength),
        'X-Content-Type-Options': 'nosniff',
      });
      return res.status(200).send(output);
    } catch (error) {
      console.error('Buyer product download failed:', error.message);
      return res.status(503).json({ success: false, message: 'The purchased product could not be downloaded. Please try again.' });
    }
  });

  return router;
}

module.exports = { createBuyerAccessRouter };
