if (process.env.CLOUDFLARE_WORKERS !== '1') {
  require('dotenv').config();
}

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');

const { pool, checkDatabase } = require('./config/database');
const authRoutes = require('./routes/auth');
const creatorRoutes = require('./routes/creators');
const creatorTutorialRoutes = require('./routes/creatorTutorials');
const adminRoutes = require('./routes/admin');
const { startPurchaseEmailWorker, stopPurchaseEmailWorker } = require('./lib/purchaseEmailOutbox');
const companyProductRoutes = require('./routes/companyProducts');
const catalogueRoutes = require('./routes/catalogue');
const { createCheckoutRouter } = require('./routes/checkout');
const { createPaystackWebhookRouter } = require('./lib/paystackWebhook');
const supportRoutes = require('./routes/support');
const studioRoutes = require('./routes/studio');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.disable('x-powered-by');
app.use(helmet());

const configuredFrontendOrigins = String(process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

function isAllowedFrontendOrigin(origin) {
  if (!origin) return true;
  if (configuredFrontendOrigins.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'https:'
      && /^(?:[a-z0-9-]+\\.)?how-to-marketplace\\.pages\\.dev$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

app.use(cors({
  origin(origin, callback) {
    if (isAllowedFrontendOrigin(origin)) return callback(null, true);
    return callback(new Error('This frontend origin is not allowed to access the HOW TO? API.'));
  },
}));

// Paystack must receive the exact raw bytes for HMAC signature verification.
app.use('/api/webhooks/paystack', createPaystackWebhookRouter(pool));

// // Product cover uploads are raw image bytes, isolated from the JSON API parser.
app.use('/api/admin/company-products', express.raw({ type: 'image/*', limit: '5mb' }));
app.use('/api/creators/tutorials', express.raw({ type: 'image/*', limit: '5mb' }));
// Studio chunked uploads use small JSON authorization/completion requests; media chunks
// travel directly to Cloudinary. Keep the legacy small-file endpoint capped for compatibility.
app.use('/api/studio', express.raw({
  type: ['image/jpeg','image/png','image/webp','video/mp4','video/webm'],
  limit: '25mb',
}));
app.use(express.json({ limit: '1mb' }));

app.use('/api/auth', authRoutes);
app.use('/api/creators', creatorRoutes);
app.use('/api/creators/tutorials', creatorTutorialRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin/company-products', companyProductRoutes);
app.use('/api/catalogue', catalogueRoutes);
app.use('/api/checkout', createCheckoutRouter(pool));
app.use('/api/support', supportRoutes);
app.use('/api/studio', studioRoutes);

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'HOW TO? API is running.',
    runtime: process.env.CLOUDFLARE_WORKERS === '1' ? 'cloudflare-workers' : 'node',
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

// The Cloudflare entry point owns the HTTP listener and scheduled email work.
// Keep the traditional listener for local development and Node.js hosting.
let server;

if (require.main === module && process.env.CLOUDFLARE_WORKERS !== '1') {
  server = app.listen(PORT, () => {
    console.log(`HOW TO? API running on port ${server.address().port}`);
    startPurchaseEmailWorker();
  });

  async function shutdown() {
    console.log('Shutting down HOW TO? API...');

    stopPurchaseEmailWorker();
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