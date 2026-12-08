# HOW TO? Cloudflare Workers backend setup

The existing Express API is now wired to a Cloudflare Workers entry point at `src/worker.js`. The Node.js server entry point remains available for local development and a future traditional Node.js host.

## Runtime design

- Express 5 is exposed through Cloudflare's `httpServerHandler`.
- The Worker uses the Cloudflare Node.js compatibility runtime.
- PostgreSQL uses a new `pg.Client` per database operation/transaction in Workers. Hyperdrive is preferred because it owns the connection pool; the adapter can also use a `DATABASE_URL` Worker secret during initial smoke testing.
- The purchase-email outbox is processed by a Cron Trigger once per minute. The persistent Node.js `setInterval` worker is not started inside Workers.
- Email-domain MX/A/AAAA checks use DNS-over-HTTPS through `fetch`, rather than Node's unsupported DNS resolver.

## Cloudflare resources and configuration still required

### 1. Create a Hyperdrive configuration for Neon

In the Cloudflare dashboard, open **Workers & Pages → Hyperdrive → Create configuration**.

Use the Neon PostgreSQL connection details for the HOW TO? production database. Cloudflare's Neon guide recommends creating a dedicated database role for Hyperdrive and using the direct (not Neon pooled) connection string when creating the Hyperdrive configuration.

After Cloudflare creates the configuration, copy its Hyperdrive ID. Add this binding to `wrangler.toml`:

```toml
[[hyperdrive]]
binding = "HYPERDRIVE"
id = "PASTE_THE_REAL_HYPERDRIVE_ID_HERE"
```

Do not commit a database URL, password, or any other secret to GitHub.

### 2. Configure Worker variables/secrets

Set these in the Cloudflare Worker settings (or with Wrangler secrets):

- `FRONTEND_URL` — `https://ybhowto.bbroot.com`
- `NEON_AUTH_BASE_URL` — existing Neon Auth base URL
- `NEON_AUTH_JWKS_URL` — existing Neon Auth JWKS URL
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `RESEND_API_KEY` — required for purchase emails
- `EMAIL_FROM` — verified sender address in Resend
- `DISPOSABLE_EMAIL_DOMAINS` — optional comma-separated extra blocklist
- `PAYSTACK_SECRET_KEY` and `PAYSTACK_WEBHOOK_SECRET` — only if/when Paystack is enabled again

The Worker reads the database connection from `env.HYPERDRIVE.connectionString`. If Hyperdrive is not yet configured, it can read a `DATABASE_URL` Worker secret for a temporary connectivity smoke test.

GitHub repository secrets are not automatically copied into Cloudflare. Add the values separately in Cloudflare, and never paste secret values into source files or chat.

### 3. Apply database migrations before deploying

The Worker does not run schema migrations at startup. Run migrations from a trusted Node.js environment with the production Neon connection string, or use the Neon SQL Editor to apply only migrations that are not yet recorded in `schema_migrations`.

From the repository root, in a trusted Node.js environment:

```bash
cd backend
npm ci
DATABASE_URL='YOUR_NEON_CONNECTION_STRING' npm run db:migrate
DATABASE_URL='YOUR_NEON_CONNECTION_STRING' npm run db:migrate:check
```

Do not put the production connection string in GitHub files or paste it into chat. Confirm the migration check reports no pending migrations before enabling production traffic.

### 4. Optional GitHub Actions deployment

For one-click deployments from GitHub, configure:

- GitHub Actions secret: `CLOUDFLARE_API_TOKEN` with permission to deploy Workers.
- GitHub Actions repository variable: `CLOUDFLARE_ACCOUNT_ID`.
- Confirm the Hyperdrive binding is configured in `wrangler.toml` before deploying.

Then open **GitHub → Actions → Deploy HOW TO? API to Cloudflare Workers → Run workflow** and type `DEPLOY` to confirm. This workflow is manual; ordinary code pushes do not automatically deploy production.

### 5. Deployment settings

- Root directory: `backend`
- Build/install: `npm ci`
- Deploy command: `npm run cf:deploy`
- Wrangler config: `backend/wrangler.toml`
- Worker entry point: `backend/src/worker.js`

The Cron Trigger is configured for every minute in `wrangler.toml`. It processes up to five queued purchase emails per invocation when Resend is configured.

## Verification required before production

1. GitHub Actions must pass backend tests and the Wrangler dry-run build.
2. Add the real Hyperdrive ID and Worker secrets.
3. Deploy the Worker and confirm `/api/health` returns HTTP 200.
4. Confirm `/api/health/database` returns HTTP 200.
5. Verify Neon Auth/JWKS, creator onboarding, creator workspace, catalogue, media upload, and admin endpoints against the deployed Worker.
6. Verify the Cron Trigger can process a test purchase-email outbox item.
7. In Cloudflare Pages → HOW TO? project → Settings → Environment variables, set `VITE_API_BASE_URL` to the deployed Worker URL (for example, `https://how-to-marketplace-api.<your-workers-subdomain>.workers.dev`). Trigger a new Pages deployment so Vite embeds the new value in the frontend build.
8. Test CORS and the API from `https://ybhowto.bbroot.com`.

A successful Wrangler build is not a production readiness sign-off. Do not switch customer traffic or enable paid checkout until the database, authentication, media, email, and checkout flows have been tested end-to-end.
