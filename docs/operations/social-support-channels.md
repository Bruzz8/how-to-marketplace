# Public social and support channels

HOW TO? can direct visitors to the company's official Telegram, Instagram and Facebook profiles from the public website footer. These are contact links, not an automated social inbox integration.

## Configure the public links

Set the following variables in the frontend deployment environment (and in the local `frontend/.env` file when testing locally):

- `VITE_SUPPORT_EMAIL`: monitored support email address.
- `VITE_TELEGRAM_URL`: official Telegram profile, channel or business contact URL on `t.me` or `telegram.me`.
- `VITE_INSTAGRAM_URL`: official Instagram profile URL.
- `VITE_FACEBOOK_URL`: official Facebook page/profile URL.

Only HTTPS URLs on the expected platform domains are rendered. Leave a value empty until the company controls and has verified the destination. Never add a personal account or an unverified third-party contact.

After changing frontend environment variables, rebuild and redeploy the frontend. Vite exposes `VITE_*` values in browser assets, so these settings must contain public contact details only, never credentials or private tokens.

## Support and customer safety

- Tell customers to use the official channels shown on the website.
- Ask for an order reference and the email used at checkout when investigating a purchase.
- Never ask customers to send passwords, one-time codes, full card numbers, CVVs or payment credentials through social messages.
- Payment and account-access changes must be verified through the platform's backend and payment provider, not accepted solely because a social message claims a payment was made.
- Keep a record of support cases in the platform's support workflow when that workflow is enabled; social DMs alone are not a reliable case-management or audit system.
- Do not promise automated Telegram, Instagram or Facebook message ingestion. The current feature only links to the official profiles.
