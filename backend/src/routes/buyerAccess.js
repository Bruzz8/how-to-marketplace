'use strict';

const express = require('express');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');
const { pool } = require('../config/database');
const b2 = require('../lib/b2Storage');
const { readBearerToken, findActivePurchase, issuePurchaseTokens } = require('../lib/buyerAccess');

const MAX_PDF_BYTES = 40 * 1024 * 1024;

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
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 254
        || !/^HTO-[A-F0-9]{32}$/.test(orderReference)) {
      return res.status(400).json({ success: false, message: 'Enter the purchase email and order reference exactly as shown on your receipt.' });
    }
    try {
      const credentials = await issuePurchaseTokens(database, orderReference, email);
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
      const ebooks = assets.rows
        .filter(item => item.asset_kind === 'document' && /^application\/pdf$/i.test(item.detected_content_type || ''))
        .map(item => ({
          id: item.id,
          lessonId: item.lesson_id,
          title: item.original_filename || 'Ebook',
          downloadEndpoint: `/api/access/ebooks/${item.id}`,
        }));
      return res.json({
        success: true,
        purchase: {
          productTitle: req.purchase.product_title,
          versionLabel: req.purchase.version_label,
          purchasedVersionOnly: true,
        },
        lessons: lessons.rows,
        ebooks,
        videos,
      });
    } catch (error) {
      console.error('Buyer content load failed:', error.message);
      return res.status(503).json({ success: false, message: 'Purchased content could not be loaded.' });
    }
  });

  router.get('/ebooks/:assetId', requirePurchase, async (req, res) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.assetId)) {
      return res.status(400).json({ success: false, message: 'A valid ebook reference is required.' });
    }
    res.set('Cache-Control', 'no-store, private');
    try {
      const result = await database.query(
        `SELECT storage_key, original_filename, detected_content_type, size_bytes
         FROM studio_assets
         WHERE id = $1 AND product_version_id = $2
           AND storage_provider = 'filebase_s3'
           AND asset_kind = 'document'
           AND processing_status = 'ready'
           AND LOWER(detected_content_type) = 'application/pdf'
         LIMIT 1`,
        [req.params.assetId, req.purchase.product_version_id]
      );
      if (!result.rowCount) return res.status(404).json({ success: false, message: 'This ebook is not part of the purchased version.' });
      if (Number(result.rows[0].size_bytes) > MAX_PDF_BYTES) {
        return res.status(413).json({ success: false, message: 'This PDF exceeds the safe watermark processing limit.' });
      }
      const signedUrl = await storage.createPrivateReadUrl(result.rows[0].storage_key, 120);
      const upstream = await fetch(signedUrl);
      if (!upstream.ok) throw new Error('Private ebook source could not be retrieved.');
      const source = new Uint8Array(await upstream.arrayBuffer());
      if (source.byteLength > MAX_PDF_BYTES || source.byteLength < 5 || String.fromCharCode(...source.slice(0, 5)) !== '%PDF-') {
        return res.status(415).json({ success: false, message: 'The stored ebook is not a supported PDF document.' });
      }
      const pdf = await PDFDocument.load(source, { updateMetadata: false });
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const email = String(req.purchase.customer_email || '').slice(0, 180);
      const watermark = `Licensed to ${email} · Purchase ${String(req.purchase.purchase_id).slice(0, 8)}`;
      for (const page of pdf.getPages()) {
        const { width, height } = page.getSize();
        const fontSize = Math.max(10, Math.min(16, width / 42));
        page.drawText(watermark, {
          x: Math.max(12, width * 0.08),
          y: Math.max(18, height * 0.48),
          size: fontSize,
          font,
          color: rgb(0.45, 0.45, 0.45),
          opacity: 0.28,
          rotate: degrees(-28),
          maxWidth: width * 0.84,
        });
        page.drawText(watermark, {
          x: 14, y: 12, size: 7, font,
          color: rgb(0.35, 0.35, 0.35),
          opacity: 0.75,
          maxWidth: width - 28,
        });
      }
      const output = await pdf.save({ useObjectStreams: true });
      const safeName = String(result.rows[0].original_filename || 'ebook.pdf')
        .replace(/[^a-z0-9._-]/gi, '_').slice(0, 100);
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="HOW-TO-${safeName}"`,
        'Content-Length': String(output.byteLength),
        'X-Content-Type-Options': 'nosniff',
      });
      return res.status(200).send(Buffer.from(output));
    } catch (error) {
      console.error('Watermarked ebook delivery failed:', error.message);
      return res.status(503).json({ success: false, message: 'The watermarked ebook could not be prepared. Please try again.' });
    }
  });

  return router;
}

module.exports = { createBuyerAccessRouter };
