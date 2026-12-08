import { env } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// Apply Worker bindings before loading the CommonJS application, because
// database/auth modules read configuration during module initialization.
const environmentKeys = [
  "FRONTEND_URL",
  "NEON_AUTH_BASE_URL",
  "NEON_AUTH_JWKS_URL",
  "DISPOSABLE_EMAIL_DOMAINS",
  "PAYSTACK_SECRET_KEY",
  "PAYSTACK_WEBHOOK_SECRET",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "RESEND_API_KEY",
  "EMAIL_FROM",
];

for (const key of environmentKeys) {
  if (env[key] !== undefined && env[key] !== null) {
    process.env[key] = String(env[key]);
  }
}

const databaseConnectionString =
  env.HYPERDRIVE?.connectionString || env.DATABASE_URL;

if (databaseConnectionString) {
  process.env.DATABASE_URL = databaseConnectionString;
}

process.env.CLOUDFLARE_WORKERS = "1";

// Use synchronous CommonJS loading rather than top-level await/dynamic import.
// Worker startup validation rejects asynchronous I/O performed in global scope.
const { app } = require("./server.js");
const { processOnePurchaseEmail } = require("./lib/purchaseEmailOutbox.js");

if (!app || typeof processOnePurchaseEmail !== "function") {
  throw new Error("Cloudflare Worker failed to load the Express app or purchase email outbox.");
}

const HTTP_PORT = 3000;
app.listen(HTTP_PORT);

const handleHttpRequest = httpServerHandler({ port: HTTP_PORT });

export default {
  fetch: handleHttpRequest,

  // Cloudflare Cron Triggers replace the persistent setInterval worker.
  // Process a bounded batch on each invocation; the outbox remains durable
  // in PostgreSQL and failed messages retain their retry schedule.
  async scheduled(controller, workerEnv, ctx) {
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      console.warn(
        "Purchase email processing skipped: configure RESEND_API_KEY and EMAIL_FROM as Worker secrets."
      );
      return;
    }

    for (let index = 0; index < 5; index += 1) {
      const processed = await processOnePurchaseEmail();
      if (!processed) break;
    }
  },
};
