import { env } from "cloudflare:workers";
import { handleAsNodeRequest } from "cloudflare:node";

const HTTP_PORT = 3000;
let serverInitializationPromise;

function configureRuntimeEnvironment() {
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

  // R2 bindings are objects, not environment-variable strings. Keep the
  // bucket private and expose the binding only to server-side application code.
  globalThis.__HOWTO_STUDIO_MEDIA_BUCKET = env.STUDIO_MEDIA || null;

  process.env.CLOUDFLARE_WORKERS = "1";
}

function ensureHttpServer() {
  if (!serverInitializationPromise) {
    serverInitializationPromise = (async () => {
      // Defer runtime setup and Express loading until the first request.
      configureRuntimeEnvironment();

      const { app } = await import("./server.js");
      if (!app || typeof app.listen !== "function") {
        throw new Error("Cloudflare Worker failed to load the Express application.");
      }

      app.listen(HTTP_PORT);
    })().catch((error) => {
      serverInitializationPromise = undefined;
      throw error;
    });
  }

  return serverInitializationPromise;
}

export default {
  async fetch(request) {
    await ensureHttpServer();
    return handleAsNodeRequest(HTTP_PORT, request);
  },

  async scheduled(controller, workerEnv, ctx) {
    configureRuntimeEnvironment();

    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      console.warn(
        "Purchase email processing skipped: configure RESEND_API_KEY and EMAIL_FROM as Worker secrets."
      );
      return;
    }

    const { processOnePurchaseEmail } = await import("./lib/purchaseEmailOutbox.js");

    for (let index = 0; index < 5; index += 1) {
      const processed = await processOnePurchaseEmail();
      if (!processed) break;
    }
  },
};
