const express = require('express');
const { verifyResendWebhook, processResendWebhook } = require('../lib/resendWebhook');

function createResendWebhookRouter(database) {
  const router = express.Router();

  router.post('/', async (req, res) => {
    const secret = process.env.RESEND_WEBHOOK_SECRET;
    if (!secret) {
      return res.status(503).json({ success: false, message: 'Resend webhook verification is not configured.' });
    }
    const rawBody = req.body;
    let verified;
    let event;
    try {
      verified = verifyResendWebhook({ rawBody, headers: req.headers, secret });
      event = JSON.parse(rawBody.toString('utf8'));
    } catch (error) {
      return res.status(400).json({ success: false, message: 'Webhook signature or payload is invalid.' });
    }
    try {
      const result = await processResendWebhook(database, verified.messageId, event);
      return res.status(200).json({ success: true, duplicate: result.duplicate, applied: result.applied });
    } catch (error) {
      console.error('Resend delivery webhook processing failed:', error.message);
      return res.status(500).json({ success: false, message: 'Webhook event could not be recorded.' });
    }
  });

  return router;
}

module.exports = { createResendWebhookRouter };
