# Holistic Austin

A lightweight website for Holistic Austin, hosted on Vercel.

## Project structure

- `index.html`: page content, navigation, and contact interface
- `css/styles.css`: site design, layout, responsive rules, and animations
- `js/main.js`: contact form interaction
- `api/contact.js`: preview-only Vercel contact endpoint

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

## Preview contact delivery

The static local server shows the form disabled. Use Vercel Preview to test delivery. Configure these variables for the **development** Preview environment only:

- `CONTACT_TO`: confirmed business inbox
- `CONTACT_FROM`: bare email address on a sender domain verified with Resend
- `RESEND_API_KEY`: sending-only credential, stored only in Vercel
- `CONTACT_PREVIEW_ENABLED`: set to `true` only for the controlled delivery test

Redeploy Preview after making changes. Keep the preview access-protected and submit a fictional inquiry to check both inbox receipt and the Reply-To address. Keep credentials and submitted data out of Git and logs. Disable the flag after the test. The endpoint refuses mail in Production, even if merged. Add a server-side rate limit before any public rollout. Do not change the production deployment as part of preview setup.
