#!/usr/bin/env node
/**
 * Mirror TokenTracker embeds into this profile repo and grow a local ledger.
 * No secrets. Public leaderboard profile only.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const USER_ID = "a45ab6d3-56d9-494a-90ec-a783e7cecd81";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(ROOT, "assets");
const DATA = join(ROOT, "data");
const UA = "MarsResearcher-profile-sync/1.0 (+https://github.com/MarsResearcher/MarsResearcher)";
const BASE = "https://api.tokentracker.cc/functions";

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "image/svg+xml,*/*" },
  });
  if (!res.ok) {
    throw new Error(`GET ${url} → ${res.status}`);
  }
  return res.text();
}

function parseLabel(raw) {
  const u = String(raw).trim().toUpperCase();
  const m = u.match(/^([\d.]+)\s*([KMB])?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  const unit = m[2] || "";
  if (unit === "B") return n * 1e9;
  if (unit === "M") return n * 1e6;
  if (unit === "K") return n * 1e3;
  return n;
}

function parseStats(svg) {
  const title = svg.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
  // e.g. xinl z — 31.02B tokens, $713, rank #435
  const m = title.match(
    /([\d.]+)\s*([KMB])?\s*tokens.*?\$\s*([\d,]+(?:\.\d+)?).*?#\s*(\d+)/i,
  );
  if (!m) {
    throw new Error(`Could not parse stats from title: ${title}`);
  }
  const tokensLabel = `${m[1]}${(m[2] || "").toUpperCase()}`;
  const tokens = parseLabel(`${m[1]}${m[2] || ""}`);
  const costUsd = Number(m[3].replace(/,/g, ""));
  const rank = Number(m[4]);
  return { title, tokensLabel, tokens, costUsd, rank };
}

function todayUTC() {
  return new Date().toISOString().slice(0, 10);
}

async function loadHistory() {
  try {
    const raw = await readFile(join(DATA, "history.json"), "utf8");
    return JSON.parse(raw);
  } catch {
    return { updated_at: null, points: [] };
  }
}

function upsertPoint(history, point) {
  const points = [...history.points];
  const idx = points.findIndex((p) => p.date === point.date);
  if (idx >= 0) points[idx] = point;
  else points.push(point);
  points.sort((a, b) => a.date.localeCompare(b.date));
  // keep ~180 daily snapshots
  const trimmed = points.slice(-180);
  return {
    updated_at: new Date().toISOString(),
    points: trimmed,
  };
}

function esc(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderLedger(history, theme) {
  const dark = theme === "dark";
  const bg = dark ? "#0d1117" : "#ffffff";
  const panel = dark ? "#161b22" : "#f6f8fa";
  const border = dark ? "#30363d" : "#d0d7de";
  const text = dark ? "#e6edf3" : "#1f2328";
  const muted = dark ? "#8b949e" : "#656d76";
  const accent = dark ? "#3fb950" : "#1a7f37";
  const grid = dark ? "#21262d" : "#eaeef2";

  const points = history.points.slice(-14);
  const width = 680;
  const rowH = 28;
  const headerH = 64;
  const footerH = 36;
  const height = headerH + Math.max(points.length, 1) * rowH + footerH + 16;
  const latest = points[points.length - 1];

  const maxTokens = Math.max(...points.map((p) => p.tokens || 0), 1);
  const bars = points
    .map((p, i) => {
      const y = headerH + i * rowH;
      const barW = Math.max(4, Math.round(((p.tokens || 0) / maxTokens) * 160));
      return `
      <rect x="24" y="${y + 6}" width="${barW}" height="16" rx="3" fill="${accent}" opacity="0.85"/>
      <text x="200" y="${y + 18}" font-size="13" fill="${muted}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">${esc(p.date)}</text>
      <text x="320" y="${y + 18}" font-size="13" fill="${text}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">${esc(p.tokens_label)} tok</text>
      <text x="460" y="${y + 18}" font-size="13" fill="${text}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">$${esc(String(p.cost_usd))}</text>
      <text x="560" y="${y + 18}" font-size="13" fill="${muted}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">#${esc(String(p.rank))}</text>`;
    })
    .join("");

  const empty =
    points.length === 0
      ? `<text x="24" y="${headerH + 20}" font-size="13" fill="${muted}" font-family="ui-sans-serif, system-ui, sans-serif">Waiting for first sync…</text>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="AI coding ledger">
  <title>AI coding ledger · ${esc(latest?.tokens_label || "?")} tokens</title>
  <rect width="100%" height="100%" rx="16" fill="${bg}"/>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="${panel}" stroke="${border}"/>
  <text x="24" y="32" font-size="18" font-weight="700" fill="${text}" font-family="ui-sans-serif, system-ui, sans-serif">AI coding ledger · 用量账本</text>
  <text x="24" y="52" font-size="12" fill="${muted}" font-family="ui-sans-serif, system-ui, sans-serif">Daily snapshots owned in git · 每天一张快照，写进仓库自己的历史</text>
  <line x1="24" y1="${headerH - 4}" x2="${width - 24}" y2="${headerH - 4}" stroke="${grid}"/>
  ${bars || empty}
  <text x="24" y="${height - 14}" font-size="11" fill="${muted}" font-family="ui-sans-serif, system-ui, sans-serif">${points.length} snapshot${points.length === 1 ? "" : "s"} · synced ${esc(history.updated_at || "—")}</text>
</svg>
`;
}

async function main() {
  await mkdir(ASSETS, { recursive: true });
  await mkdir(DATA, { recursive: true });

  const dark = await fetchText(
    `${BASE}/tokentracker-embed-svg?user_id=${USER_ID}&theme=dark`,
  );
  const light = await fetchText(
    `${BASE}/tokentracker-embed-svg?user_id=${USER_ID}&theme=light`,
  );
  const stats = parseStats(dark);

  for (const metric of ["tokens", "cost", "rank"]) {
    const badge = await fetchText(
      `${BASE}/tokentracker-badge-svg?user_id=${USER_ID}&metric=${metric}&style=flat-square`,
    );
    await writeFile(join(ASSETS, `badge-${metric}.svg`), badge);
  }

  await writeFile(join(ASSETS, "tokentracker-dark.svg"), dark);
  await writeFile(join(ASSETS, "tokentracker-light.svg"), light);

  const point = {
    date: todayUTC(),
    tokens: stats.tokens,
    tokens_label: stats.tokensLabel,
    cost_usd: stats.costUsd,
    rank: stats.rank,
    source_title: stats.title,
  };
  const history = upsertPoint(await loadHistory(), point);
  await writeFile(join(DATA, "history.json"), `${JSON.stringify(history, null, 2)}\n`);

  await writeFile(join(ASSETS, "ledger-dark.svg"), renderLedger(history, "dark"));
  await writeFile(join(ASSETS, "ledger-light.svg"), renderLedger(history, "light"));

  console.log(
    JSON.stringify(
      {
        ok: true,
        date: point.date,
        tokens_label: point.tokens_label,
        cost_usd: point.cost_usd,
        rank: point.rank,
        snapshots: history.points.length,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
