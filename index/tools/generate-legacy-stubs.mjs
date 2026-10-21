#!/usr/bin/env node
// GitHub Pages cannot send 301. Every URL that was indexed under /index/ or /index/dist/
// gets a static stub with rel=canonical + meta refresh pointing at the exact new URL.
// Stubs intentionally carry no noindex: Google needs to crawl them to consolidate signals.
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE_URL = "https://flashkanji.space";
const distDir = path.resolve(fileURLToPath(new URL("..", import.meta.url)), process.argv[2] || "dist");
const LEGACY_PREFIXES = ["/index/dist", "/index"];

function escapeAttr(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function stubHtml(targetUrl) {
  const safe = escapeAttr(targetUrl);
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Flash Kanji</title>
<link rel="canonical" href="${safe}">
<meta http-equiv="refresh" content="0; url=${safe}">
<script>
(function () {
  var target = new URL(${JSON.stringify(targetUrl)});
  target.search = location.search;
  target.hash = location.hash;
  location.replace(target.href);
})();
</script>
</head>
<body>
<p><a href="${safe}">${safe}</a></p>
</body>
</html>
`;
}

async function sitemapPaths() {
  const sitemapDir = path.join(distDir, "sitemaps");
  const paths = new Set(["/"]);
  if (!existsSync(sitemapDir)) throw new Error(`No sitemaps in ${sitemapDir}; run the build first`);
  for (const name of await readdir(sitemapDir)) {
    if (!name.endsWith(".xml")) continue;
    const xml = await readFile(path.join(sitemapDir, name), "utf8");
    for (const match of xml.matchAll(/<loc>(.*?)<\/loc>/g)) paths.add(new URL(match[1]).pathname);
  }
  return [...paths];
}

async function writeLegacyServiceWorkers() {
  const template = await readFile(fileURLToPath(new URL("./legacy-service-worker.js", import.meta.url)), "utf8");
  const source = template.replace("__SITE_URL__", SITE_URL);
  for (const prefix of LEGACY_PREFIXES) await writeFile(path.join(distDir, prefix, "service-worker.js"), source, "utf8");
}

async function main() {
  await rm(path.join(distDir, "index"), { recursive: true, force: true });
  const paths = await sitemapPaths();
  let count = 0;
  for (const prefix of LEGACY_PREFIXES) {
    for (const pathname of paths) {
      const dir = path.join(distDir, prefix, pathname === "/" ? "" : pathname);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, "index.html"), stubHtml(`${SITE_URL}${pathname}`), "utf8");
      count += 1;
    }
    // /index/index.html and /index/dist/index.html resolve to the same file as /index/ and /index/dist/.
  }
  await writeLegacyServiceWorkers();
  console.log(`Legacy redirect stubs written: ${count} under ${LEGACY_PREFIXES.join(", ")}`);
}

main().catch((error) => { console.error(error.message || error); process.exitCode = 1; });
