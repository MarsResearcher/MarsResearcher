#!/usr/bin/env node
/** Mirror TokenTracker + Gitscout cards into assets/. No stories. */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const USER_ID = "a45ab6d3-56d9-494a-90ec-a783e7cecd81";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(ROOT, "assets");
const UA = "MarsResearcher-profile-sync/3.0 (+https://github.com/MarsResearcher/MarsResearcher)";
const TT = "https://api.tokentracker.cc/functions";

async function fetchBytes(url, headers = {}) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, ...headers },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function fetchText(url) {
  return (await fetchBytes(url, { Accept: "image/svg+xml,*/*" })).toString("utf8");
}

async function main() {
  await mkdir(ASSETS, { recursive: true });
  const mirrored = [];

  for (const theme of ["dark", "light"]) {
    const name = `tokentracker-${theme}.svg`;
    const svg = await fetchText(`${TT}/tokentracker-embed-svg?user_id=${USER_ID}&theme=${theme}`);
    await writeFile(join(ASSETS, name), svg);
    mirrored.push(name);
  }

  for (const metric of ["tokens", "cost", "rank"]) {
    const name = `badge-${metric}.svg`;
    const badge = await fetchText(
      `${TT}/tokentracker-badge-svg?user_id=${USER_ID}&metric=${metric}&style=flat-square`,
    );
    await writeFile(join(ASSETS, name), badge);
    mirrored.push(name);
  }

  // Live /badge URL casing-loops; OG works with a social crawler UA.
  const gitscout = await fetchBytes("https://gitscout.io/og/MarsResearcher", {
    "User-Agent": "Twitterbot/1.0",
    Accept: "image/png,image/*",
  });
  await writeFile(join(ASSETS, "gitscout.png"), gitscout);
  mirrored.push("gitscout.png");

  console.log(JSON.stringify({ ok: true, mirrored }));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
