import { env } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";

// Copy Worker bindings into process.env before the Express application is
// loaded. The application is imported lazily inside fetch(), not at startup.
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

const HTTP_PORT = 3000;
let httpHandlerPromise;

function getHttpHandler() {
  if (!httpHandlerPromise) {
    httpHandlerPromise = import("./server.js").then(({ app }) => {
      if (!app || typeof app.listen !== "function") {
        throw new Error("Cloudflare Worker failed to load the Express application.");
      }

      app.listen(HTTP_PORT);
      return httpServerHandler({ port: HTTP_PORT });
    }).catch((error) => {
      // Allow a later request to retry initialization after a transient failure.
      httpHandlerPromise = undefined;
      throw error;
    });
  }

  return httpHandlerPromise;
}

export default {
  async fetch(request, workerEnv, ctx) {
    const handler = await getHttpHandler();
    return handler(request, workerEnv, ctx);
  },

  // Load the email outbox only inside the scheduled event, never at startup.
  async scheduled(controller, workerEnv, ctx) {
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
