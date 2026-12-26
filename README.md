# Holistic Austin

A lightweight static website for Holistic Austin, hosted on Vercel.

## Project structure

- `index.html`: page content, navigation, and contact interface
- `css/styles.css`: site design, layout, responsive rules, and animations
- `js/main.js`: placeholder for future client-side functionality

No build step or package installation is required. Google Fonts are loaded externally.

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

## Current limitations

The contact interface is currently a visual placeholder; it does not send messages or book sessions. This restructuring intentionally preserves the existing appearance and behavior.
