import { readFileSync } from "node:fs";

// Resolve relative to the fixture, independent of Playwright's working directory.
const payload = JSON.parse(readFileSync(new URL("../../../public/data/changelog.json", import.meta.url), "utf8"));
export default payload as { currentVersion: string; entries: { version: string; title: { ru: string; en: string }; items: { ru: string[]; en: string[] } }[] };
