# Pages root migration — 2026-12-28

The old site serves the app at /index/dist/ while canonical locale pages and sitemap files are expected at the domain root. Sample checks of the canonical locale pages returned HTTP 404. The tested artifact is index/dist; publish that directory using the existing Pages workflow, rather than the repository root.

## Changes and tests

- Validate the final deployment artifact after the Vite build: 2147 canonical pages in three sitemaps, public OG asset and existing Yandex verification file.
- Preserve the old PWA manifest URL and service-worker scope. The compatibility worker redirects legacy entry points without modifying learning data. Existing manifest identity resolves to the same origin root; the updated start URL and scope use the root.
- Correct Review page entry motion and test synchronization; no change to the review algorithm.
- Local production build, TypeScript, lint, 85 unit tests and 81 browser tests passed (2.9 min). SEO source and artifact validation passed.
- A separate localhost rehearsal used the exact historical deployed build local-1790527881488 from commit fae70870f31baf62dd159ebfcdf40bbb37eaa3ce. A synthetic Review card, answer history, counters, due date and UI language remained identical across the move. Old shortcuts retained query/hash; the compatibility manifest and worker returned 200; warm offline Home opened from both legacy entry routes. No page errors.
- Not a physical-device WebAPK installation test. The browser test is an isolated Chromium rehearsal, not proof of every device or of production indexing.
- Initial JavaScript still exceeds the performance budget. Selective lesson loading and code splitting remain separate work.

## Rehearse locally

1. From repository root, extract the historical app into the ignored directory tmp/migration/legacy-20260927, preserving the root index.html and index/dist hierarchy:
   git archive --format=zip --output=legacy.zip fae70870f31baf62dd159ebfcdf40bbb37eaa3ce index.html index/dist
2. From index, install dependencies, run npm run build, then node tools/validate-deploy-seo.mjs and node tools/audit-root-migration.mjs.
3. No real learner profile is accessed. The audit writes tmp/migration/root-migration.json.
4. After publication check root HTML, sitemap index, 200 responses for its component sitemaps and RU/EN landing pages, legacy shortcuts, real public build ID, and then submit the sitemap to verified webmaster accounts.