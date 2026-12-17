#!/usr/bin/env node
/** Mirror TokenTracker official SVGs into assets/ (optional backup). No stories. */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const USER_ID = "a45ab6d3-56d9-494a-90ec-a783e7cecd81";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(ROOT, "assets");
const UA = "MarsResearcher-profile-sync/2.1 (+https://github.com/MarsResearcher/MarsResearcher)";
const BASE = "https://api.tokentracker.cc/functions";

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "image/svg+xml,*/*" },
  });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.text();
}

async function main() {
  await mkdir(ASSETS, { recursive: true });
  const mirrored = [];

  for (const theme of ["dark", "light"]) {
    for (const period of ["", "week", "month"]) {
      const qs = new URLSearchParams({ user_id: USER_ID, theme });
      if (period) qs.set("period", period);
      const name = period ? `tokentracker-${theme}-${period}.svg` : `tokentracker-${theme}.svg`;
      const svg = await fetchText(`${BASE}/tokentracker-embed-svg?${qs}`);
      await writeFile(join(ASSETS, name), svg);
      mirrored.push(name);
    }
  }

  for (const metric of ["tokens", "cost", "rank"]) {
    const badge = await fetchText(
      `${BASE}/tokentracker-badge-svg?user_id=${USER_ID}&metric=${metric}&style=flat-square`,
    );
    const name = `badge-${metric}.svg`;
    await writeFile(join(ASSETS, name), badge);
    mirrored.push(name);
  }

  console.log(JSON.stringify({ ok: true, mirrored }));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
