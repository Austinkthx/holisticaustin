# Holistic Austin

A lightweight website for Holistic Austin, hosted on Vercel.

## Project structure

- `index.html`: page content, navigation, and contact interface
- `css/styles.css`: site design, layout, responsive rules, and animations
- `js/main.js`: contact form interaction
- `api/contact.js`: Vercel contact endpoint (disabled by default)

No custom build step or package installation is required. Google Fonts are loaded externally.

## Local development

From the repository root, run:

```sh
python -m http.server 8000
```

Then open http://localhost:8000 in a browser.

## Branches and deployment

- `main`: production website. Do not commit development changes directly here.
- `development`: working branch for changes and Vercel previews.

Commit and push changes to `development`, then review the Vercel preview deployment before opening a pull request into `main`.

## Secure contact delivery (preview first)

Existing Resend settings remain required. The form is disabled until ALL security settings are configured. The production flag is not enabled by this change.

Create a Cloudflare Turnstile managed widget with the exact protected Vercel preview hostname; use the stable development branch URL rather than a changing deployment URL. Verify that Vercel preview deployment protection is enabled. Create an Upstash Redis database (single primary region), obtain its REST URL and read/write REST token. Neither provider requires changing Namecheap nameservers.

In Vercel, assign each variable to Preview → development only:

| Variable | Value |
| --- | --- |
| CONTACT_TO | holisticaustin@gmail.com |
| CONTACT_FROM | inquiries@send.holisticaustin.com |
| RESEND_API_KEY | existing sending-only secret |
| CONTACT_PREVIEW_ENABLED | true for controlled testing |
| CONTACT_ALLOWED_HOSTS | exact preview hostname, no https:// or path |
| TURNSTILE_SITE_KEY | public widget site key |
| TURNSTILE_SECRET_KEY | secret widget key |
| UPSTASH_REDIS_REST_URL | HTTPS Redis REST URL |
| UPSTASH_REDIS_REST_TOKEN | secret read/write Redis REST token |
| CONTACT_RATE_LIMIT_SECRET | random secret of at least 32 characters (e.g. node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") |

Select Secret for credentials and the random secret. Never put them in Git or screenshots. Redeploy the development branch after configuration. Test using fictional information only. Check delivery and reply-to. The browser sends only to the same-origin endpoint; the server validates the Turnstile token, hostname and action. It uses Vercel's forwarded IP to derive an HMAC-pseudonymous counter (IPv6 /64), not raw IP addresses. Redis keys expire: max 10 valid-format attempts per IP group and 300 globally per 10 minutes; max 3 delivery attempts per IP group per 15 minutes and 50 globally per 24 hours, using atomic fixed-window counters. The challenge replay key expires after five minutes. Delivery failures still consume quota. Limits and bot verification fail closed on service failure. No contact message is stored in Redis; the email provider and inbox process the inquiry. Keep the preview protected and disable CONTACT_PREVIEW_ENABLED when not testing.

## Production rollout (not yet authorized)

After successful preview testing, review privacy wording and retention practices, add the actual production hostnames to a production Turnstile widget, and configure corresponding Production variables (separate credentials recommended). Set CONTACT_ALLOWED_HOSTS to the exact production hostnames. Set CONTACT_PRODUCTION_ENABLED=true ONLY when ready to publish. The production flag is otherwise off. Merge into main only with owner approval. Test one real end-to-end delivery using fictional data, monitor provider logs, and disable the production flag and redeploy if delivery or abuse protection fails. Existing deployments retain their configured environment variables; remove or protect obsolete preview deployments when retiring them.

## Tests

Run `node --test tests/contact.test.cjs`. These use mocked provider responses, not live credentials; no email is sent during tests.
