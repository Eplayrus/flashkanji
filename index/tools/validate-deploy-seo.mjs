import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve("dist");
const origin = "https://flashkanji.space";
const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(m=>m[1].trim());
function localPath(url) {
  const u = new URL(url);
  assert.equal(u.origin, origin);
  assert(!u.hash && !u.search && !u.pathname.startsWith("/index/"), "noncanonical URL: "+url);
  const name = decodeURIComponent(u.pathname) + (u.pathname.endsWith("/") ? "index.html" : "");
  const target = path.resolve(root, "." + name);
  assert(target.startsWith(root + path.sep));
  return target;
}
const index = await fs.readFile(path.join(root,"sitemap.xml"),"utf8");
assert(index.includes("<sitemapindex"), "expected sitemap index");
const robots = await fs.readFile(path.join(root,"robots.txt"), "utf8");
assert(robots.includes("Sitemap: "+origin+"/sitemap.xml"));
const parts = locs(index);
assert(parts.length > 0);
const urls = [];
for(const part of parts) {
  const xml = await fs.readFile(localPath(part),"utf8");
  assert(xml.includes("<urlset"), part);
  urls.push(...locs(xml));
}
assert.equal(new Set(urls).size, urls.length, "duplicate sitemap URL");
for (const url of urls) {
  const html = await fs.readFile(localPath(url),"utf8");
  assert(html.includes('rel="canonical" href="'+url+'"'), "canonical mismatch: "+url);
  assert(!/<meta[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html), "noindex: "+url);
  assert(!/<meta[^>]*http-equiv=["']refresh/i.test(html), "redirect in sitemap: "+url);
  assert(/<h1(?:\s[^>]*)?>[\s\S]*?<\/h1>/i.test(html), "no heading: "+url);
}
await fs.access(path.join(root,"assets/og/flashkanji-og.webp"));
const primary = JSON.parse(await fs.readFile(path.join(root,"manifest.webmanifest"),"utf8"));
const legacy = JSON.parse(await fs.readFile(path.join(root,"index/dist/manifest.webmanifest"),"utf8"));
assert.equal(new URL(primary.id,origin).href,new URL(legacy.id,origin).href,"PWA identity changed");
assert.equal(legacy.start_url,"/"); assert.equal(legacy.scope,"/");
for (const item of [...legacy.icons,...legacy.screenshots,...legacy.shortcuts.flatMap(s=>s.icons||[])]) {
  const target = new URL(item.src,origin);
  assert.equal(target.origin,origin);
  await fs.access(path.resolve(root,"."+target.pathname));
}
await fs.access(path.join(root,"index/dist/service-worker.js"));
const verification = "yandex_fd57ad803ca03f70.html";
assert.deepEqual(await fs.readFile(path.join(root,verification)),await fs.readFile(path.join("..",verification)), "existing Yandex verification must survive deployment");
console.log(JSON.stringify({artifact:root,sitemapParts:parts.length,indexablePages:urls.length,errors:0}));