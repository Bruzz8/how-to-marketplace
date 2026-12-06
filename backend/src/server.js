require('dotenv').config();

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');

const { pool, checkDatabase } = require('./config/database');
const { createRateLimiter } = require('./middleware/rateLimit');
const authRoutes = require('./routes/auth');
const creatorRoutes = require('./routes/creators');
const { createCreatorPayoutDestinationRouter } = require('./routes/creatorPayoutDestinations');
const creatorTutorialRoutes = require('./routes/creatorTutorials');
const adminRoutes = require('./routes/admin');
const { startPurchaseEmailWorker, stopPurchaseEmailWorker } = require('./lib/purchaseEmailOutbox');
const companyProductRoutes = require('./routes/companyProducts');
const catalogueRoutes = require('./routes/catalogue');
const { createCheckoutRouter } = require('./routes/checkout');
const { createPaystackWebhookRouter } = require('./routes/paystackWebhook');
const { startPaystackWebhookWorker, stopPaystackWebhookWorker } = require('./lib/paystackWebhookProcessor');
const { startCustomerAccessEmailWorker, stopCustomerAccessEmailWorker } = require('./lib/customerAccessEmailOutbox');
const { createCustomerAccessRouter } = require('./routes/customerAccess');
const { createReviewRouter } = require('./routes/reviews');
const legalRoutes = require('./routes/legal');
const { createPrivacyRouter, createPrivacyAdminRouter } = require('./routes/privacy');
const { startNotificationEmailWorker, stopNotificationEmailWorker } = require('./lib/notifications');
const { createNotificationsRouter } = require('./routes/notifications');
const { createResendWebhookRouter } = require('./routes/resendWebhook');
const { createPreferencesRouter } = require('./routes/preferences');
const { createCustomerSupportRouter, createAdminSupportRouter } = require('./routes/support');
const { createOrderOperationsRouter } = require('./routes/orderOperations');
const { createCustomerAccessAdminRouter } = require('./routes/customerAccessAdmin');
const { createCustomerProductRequestRouter, createAdminProductRequestRouter } = require('./routes/productRequests');
const { createPlatformConfigRouter } = require('./routes/platformConfig');
const { startWeeklyPayoutScheduler, stopWeeklyPayoutScheduler } = require('./lib/weeklyPayouts');
const { startExchangeRateWorker } = require('./lib/exchangeRates');
const { createExchangeRatesRouter } = require('./routes/exchangeRates');
const { createCreatorProductTranslationsRouter, createCompanyProductTranslationsRouter, createAdminProductTranslationReviewRouter } = require('./routes/productTranslations');

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const trustProxyHops = process.env.TRUST_PROXY_HOPS;
if (trustProxyHops !== undefined && (!/^\d+$/.test(trustProxyHops) || Number(trustProxyHops) < 1)) {
  throw new Error('TRUST_PROXY_HOPS must be a positive integer when configured.');
}
if (trustProxyHops !== undefined) app.set('trust proxy', Number(trustProxyHops));

app.use(helmet());

app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true,
  exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'],
}));

// PostgreSQL-backed limits are shared across API instances. Keep the general
// ceiling high enough for normal browsing and apply tighter limits to abuse-prone flows.
if (pool) {
  app.use('/api/auth', createRateLimiter({ pool, scope: 'auth', windowMs: 15 * 60 * 1000, maxRequests: 12 }));
  app.use('/api/checkout', createRateLimiter({ pool, scope: 'checkout', windowMs: 60 * 1000, maxRequests: 20 }));
  app.use('/api/customer-access', createRateLimiter({ pool, scope: 'customer-access', windowMs: 60 * 1000, maxRequests: 30 }));
  app.use('/api', createRateLimiter({ pool, scope: 'api-global', windowMs: 60 * 1000, maxRequests: 300 }));
} else {
  console.warn('API rate limiting is inactive because DATABASE_URL is not configured.');
}

// Throttle uploads before buffering request bodies so large requests cannot bypass
// the ingress limit by consuming memory before route-level authorization.
if (pool) {
  const uploadIngressLimiter = createRateLimiter({
    pool, scope: 'upload-ingress', windowMs: 60 * 60 * 1000, maxRequests: 80,
  });
  app.post([
    '/api/admin/company-products/:productId/cover-image',
    '/api/admin/company-products/:productId/lessons/:lessonId/media',
    '/api/creators/tutorials/:productId/cover-image',
    '/api/creators/tutorials/:productId/lessons/:lessonId/media',
  ], uploadIngressLimiter);
}

// Raw upload/webhook bodies must be captured before the JSON parser changes them.
// Reject compressed upload bodies to prevent decompression-based resource exhaustion.
app.use([
  '/api/admin/company-products/:productId/cover-image',
  '/api/creators/tutorials/:productId/cover-image',
], express.raw({ type: 'image/*', limit: '5mb', inflate: false }));
const lessonMediaUploadPaths = [
  '/api/admin/company-products/:productId/lessons/:lessonId/media',
  '/api/creators/tutorials/:productId/lessons/:lessonId/media',
];
app.use(lessonMediaUploadPaths, express.raw({ type: 'image/*', limit: '10mb', inflate: false }));
app.use(lessonMediaUploadPaths, express.raw({ type: ['video/mp4', 'video/webm'], limit: '100mb', inflate: false }));
app.use(lessonMediaUploadPaths, express.raw({ type: 'application/pdf', limit: '20mb', inflate: false }));
app.use('/api/payments/paystack/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
app.use('/api/email/resend/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));

app.use('/api/auth', authRoutes);
app.use('/api/creators', creatorRoutes);
app.use('/api/creators', createCreatorPayoutDestinationRouter(pool));
app.use('/api/creators/tutorials', creatorTutorialRoutes);
app.use('/api/creators/tutorials', createCreatorProductTranslationsRouter(pool));
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', createNotificationsRouter(pool));
app.use('/api/email/resend/webhook', createResendWebhookRouter(pool));
app.use('/api/preferences', createPreferencesRouter(pool));
app.use('/api/admin/company-products', companyProductRoutes);
app.use('/api/admin/company-products', createCompanyProductTranslationsRouter(pool));
app.use('/api/admin/product-translations', createAdminProductTranslationReviewRouter(pool));
app.use('/api/catalogue', catalogueRoutes);
app.use('/api/checkout', createCheckoutRouter(pool));
app.use('/api/payments/paystack/webhook', createPaystackWebhookRouter(pool));
app.use('/api/customer-access', createCustomerAccessRouter(pool));
app.use('/api/customer-access/reviews', createReviewRouter(pool));
app.use('/api/reviews', createReviewRouter(pool));
app.use('/api/legal', legalRoutes);
app.use('/api/customer-access/privacy', createPrivacyRouter(pool, { customerSession: true }));
app.use('/api/privacy', createPrivacyRouter(pool));
app.use('/api/admin/privacy', createPrivacyAdminRouter(pool));
app.use('/api/customer-access/support', createCustomerSupportRouter(pool));
app.use('/api/admin/support', createAdminSupportRouter(pool));
app.use('/api/admin/order-operations', createOrderOperationsRouter(pool));
app.use('/api/admin/customer-access', createCustomerAccessAdminRouter(pool));
app.use('/api/product-requests', createCustomerProductRequestRouter(pool));
app.use('/api/customer-access/product-requests', createCustomerProductRequestRouter(pool));
app.use('/api/admin/product-requests', createAdminProductRequestRouter(pool));
app.use('/api/platform/config', createPlatformConfigRouter(pool));
app.use('/api/exchange-rates', createExchangeRatesRouter(pool));

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'HOW TO? API is running.',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/health/database', async (req, res) => {
  try {
    const database = await checkDatabase();

    res.status(200).json({
      success: true,
      message: 'Database connection successful.',
      database: database.database,
      serverTime: database.server_time,
    });
  } catch (error) {
    console.error('Database health check failed:', error.message);

    res.status(503).json({
      success: false,
      message: 'Database connection is not ready.',
    });
  }
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'API endpoint not found.',
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const status = error?.type === 'entity.parse.failed'
    ? 400
    : error?.type === 'entity.too.large'
      ? 413
      : Number.isInteger(error?.status) && error.status >= 400 && error.status < 500
        ? error.status
        : 500;

  const message = status === 400
    ? 'Request body contains invalid JSON.'
    : status === 413
      ? 'Request body is too large.'
      : 'An unexpected server error occurred.';

  if (status >= 500) {
    console.error('Unhandled application error:', error.message);
  } else {
    console.warn('Rejected request:', error.message);
  }

  return res.status(status).json({ success: false, message });
});

let server;
let exchangeRateWorker;

if (require.main === module) {
  server = app.listen(PORT, () => {
    console.log(`HOW TO? API running on port ${server.address().port}`);
    startPurchaseEmailWorker();
    startPaystackWebhookWorker();
    startCustomerAccessEmailWorker();
    startNotificationEmailWorker();
    startWeeklyPayoutScheduler(pool);
    exchangeRateWorker = startExchangeRateWorker({ database: pool });
  });

  async function shutdown() {
    console.log('Shutting down HOW TO? API...');

    stopPurchaseEmailWorker();
    stopPaystackWebhookWorker();
    stopCustomerAccessEmailWorker();
    stopNotificationEmailWorker();
    stopWeeklyPayoutScheduler();
    exchangeRateWorker?.stop();
    server.close(async () => {
      if (pool) {
        await pool.end();
      }

      process.exit(0);
    });
  }

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { app };
