# HOW TO? Frontend

React + Vite storefront and account experience for the HOW TO? knowledge marketplace.

## Requirements

- Node.js 20.19+ or 22.12+
- Neon Managed Auth enabled for the intended Neon branch
- HOW TO? backend running on port 5000

## Local setup

From the repository root:

```bash
cd frontend
cp .env.example .env
```

Open `frontend/.env` and set `VITE_NEON_AUTH_URL` to the exact Neon Auth Base URL shown in Neon Console → Settings → Better Auth → Project Info. This is a public service URL, not a database password or private key.

Install and start:

```bash
npm install
npm run dev
```

Vite serves the frontend on port 5173 and proxies `/api` requests to the backend at `http://localhost:5000`.

In another terminal, from the repository root:

```bash
cd backend
node src/server.js
```

## Current frontend scope

- Public responsive landing page.
- Sign-up and sign-in using Neon Managed Auth.
- Email verification callback page.
- Password-reset request and reset page.
- Authenticated account page connected to `GET /api/auth/me`.
- Accessible form labels, keyboard focus styles, reduced-motion support and mobile layouts.

The learning library is intentionally an honest in-development state. It does not display sample products, fake purchases, fabricated metrics or invented account activity.

## Verification

From `frontend/`:

```bash
npm run build
```

The frontend build must pass before proceeding to the next implementation phase.

## Environment safety

- Never commit `.env`.
- Commit only `.env.example` with placeholders.
- `VITE_*` values are included in browser code. Only public configuration such as the Neon Auth Base URL belongs there.
- Never put database URLs containing credentials, private API keys, Paystack secret keys, SMTP passwords or signing secrets in frontend environment variables.
