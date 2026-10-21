# GitHub Pages deployment

Flash Kanji is a static frontend PWA. It does not need a backend for the current stage.

## Recommended setup

1. Push this repository to GitHub.
2. Go to repository `Settings -> Pages`.
3. Set `Source` to `GitHub Actions`.
4. Push to `main` or run the workflow manually.

The workflow `.github/workflows/deploy-pages.yml` builds `index/` with Vite and publishes `index/dist` as the site root.

## Runtime storage

- Lessons, kanji metadata, hints, dialogues, achievements and monetization placeholders are JSON files under `index/public/data/`.
- User progress, SRS state, favorites, streaks and Moon Fragment transactions are stored in `localStorage`.
- Offline support is handled by `service-worker.js`.

## Important

- The deployed site is `index/dist`, built from `index/index.html` + `index/public/` on every push. `index/dist` is gitignored; do not commit it.
- Everything the site needs (robots.txt, CNAME, sitemaps, Yandex verification file, 404.html, APK) lives in `index/public/`. Repository-root copies are not served.
- Old `/index/...` and `/index/dist/...` URLs are replaced by canonical+meta-refresh stubs generated after the build by `tools/generate-legacy-stubs.mjs`.
- The workflow fails at "Verify Pages publishing source" while Settings > Pages > Source is not "GitHub Actions".
