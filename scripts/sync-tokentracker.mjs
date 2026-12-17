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

function dateUTC(d) {
  return d.toISOString().slice(0, 10);
}

function addDaysUTC(isoDate, delta) {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return dateUTC(d);
}

function heatColor(level, dark) {
  // 0 empty → 4 hottest (GitHub-ish greens)
  const darkScale = ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"];
  const lightScale = ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"];
  return (dark ? darkScale : lightScale)[level] || (dark ? darkScale[0] : lightScale[0]);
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
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  const sans = "ui-sans-serif, system-ui, sans-serif";

  const byDate = new Map(history.points.map((p) => [p.date, p]));
  const latest = history.points[history.points.length - 1];
  const end = latest?.date || todayUTC();
  const days = 28;
  const start = addDaysUTC(end, -(days - 1));

  // Build 28-day window + intensity from token deltas (fallback: presence)
  const windowPoints = [];
  for (let i = 0; i < days; i++) {
    const date = addDaysUTC(start, i);
    windowPoints.push({ date, point: byDate.get(date) || null });
  }
  const tokenVals = history.points.map((p) => p.tokens || 0);
  const minT = Math.min(...tokenVals, 0);
  const maxT = Math.max(...tokenVals, 1);
  const span = Math.max(maxT - minT, 1);

  function levelFor(point) {
    if (!point) return 0;
    if (history.points.length < 2) return 3;
    const t = ((point.tokens || 0) - minT) / span;
    if (t >= 0.75) return 4;
    if (t >= 0.5) return 3;
    if (t >= 0.25) return 2;
    return 1;
  }

  const width = 720;
  const padX = 24;
  const headerH = 118;
  const cell = 14;
  const gap = 3;
  const heatW = days * (cell + gap) - gap;
  const heatX = padX;
  const heatY = headerH;
  const heatH = cell;
  const sparkY = heatY + heatH + 28;
  const sparkH = 56;
  const recent = history.points.slice(-7);
  const rowH = 26;
  const rowsY = sparkY + sparkH + 28;
  const footerH = 28;
  const height =
    rowsY + Math.max(recent.length, 1) * rowH + footerH + 8;

  // Hero stats
  const hero = `
  <text x="${padX}" y="34" font-size="18" font-weight="700" fill="${text}" font-family="${sans}">AI coding weather · 用量天气</text>
  <text x="${padX}" y="54" font-size="12" fill="${muted}" font-family="${sans}">28-day strip · last snapshots · git-owned</text>
  <text x="${padX}" y="92" font-size="28" font-weight="700" fill="${text}" font-family="${mono}">${esc(latest?.tokens_label || "—")}</text>
  <text x="${padX}" y="110" font-size="12" fill="${muted}" font-family="${sans}">tokens</text>
  <text x="220" y="92" font-size="28" font-weight="700" fill="${text}" font-family="${mono}">$${esc(String(latest?.cost_usd ?? "—"))}</text>
  <text x="220" y="110" font-size="12" fill="${muted}" font-family="${sans}">cost</text>
  <text x="400" y="92" font-size="28" font-weight="700" fill="${accent}" font-family="${mono}">#${esc(String(latest?.rank ?? "—"))}</text>
  <text x="400" y="110" font-size="12" fill="${muted}" font-family="${sans}">rank</text>`;

  // Heat strip
  const heatCells = windowPoints
    .map((w, i) => {
      const x = heatX + i * (cell + gap);
      const lvl = levelFor(w.point);
      const title = w.point
        ? `${w.date}: ${w.point.tokens_label} · $${w.point.cost_usd} · #${w.point.rank}`
        : `${w.date}: no snapshot`;
      return `<rect x="${x}" y="${heatY}" width="${cell}" height="${cell}" rx="3" fill="${heatColor(lvl, dark)}"><title>${esc(title)}</title></rect>`;
    })
    .join("");

  const heatLegend = `
  <text x="${padX}" y="${heatY + cell + 16}" font-size="11" fill="${muted}" font-family="${sans}">${esc(start)} → ${esc(end)}</text>
  <text x="${padX + heatW - 70}" y="${heatY + cell + 16}" font-size="11" fill="${muted}" font-family="${sans}" text-anchor="end">less</text>
  ${[0, 1, 2, 3, 4]
    .map(
      (lvl, i) =>
        `<rect x="${padX + heatW - 64 + i * 12}" y="${heatY + cell + 7}" width="10" height="10" rx="2" fill="${heatColor(lvl, dark)}"/>`,
    )
    .join("")}
  <text x="${padX + heatW + 4}" y="${heatY + cell + 16}" font-size="11" fill="${muted}" font-family="${sans}">more</text>`;

  // Sparkline of cumulative tokens across window (step on snapshot days)
  let lastTok = null;
  const sparkVals = windowPoints.map((w) => {
    if (w.point) lastTok = w.point.tokens;
    return lastTok;
  });
  const known = sparkVals.filter((v) => v != null);
  const sMin = Math.min(...known, 0);
  const sMax = Math.max(...known, 1);
  const sSpan = Math.max(sMax - sMin, 1);
  const sparkPts = sparkVals
    .map((v, i) => {
      if (v == null) return null;
      const x = heatX + i * (cell + gap) + cell / 2;
      const y = sparkY + sparkH - ((v - sMin) / sSpan) * (sparkH - 8) - 4;
      return `${x},${y}`;
    })
    .filter(Boolean);
  const sparkPath =
    sparkPts.length > 1
      ? `<polyline fill="none" stroke="${accent}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${sparkPts.join(" ")}"/>`
      : sparkPts.length === 1
        ? `<circle cx="${sparkPts[0].split(",")[0]}" cy="${sparkPts[0].split(",")[1]}" r="4" fill="${accent}"/>`
        : "";
  const sparkDots = windowPoints
    .map((w, i) => {
      if (!w.point || sparkVals[i] == null) return "";
      const x = heatX + i * (cell + gap) + cell / 2;
      const y =
        sparkY + sparkH - ((sparkVals[i] - sMin) / sSpan) * (sparkH - 8) - 4;
      return `<circle cx="${x}" cy="${y}" r="3" fill="${accent}"/>`;
    })
    .join("");

  const sparkBg = dark ? "#0d1117" : "#ffffff";
  const sparkBlock = `
  <text x="${padX}" y="${sparkY - 8}" font-size="12" font-weight="600" fill="${text}" font-family="${sans}">Cumulative tokens · 累计 tokens</text>
  <rect x="${padX}" y="${sparkY}" width="${heatW}" height="${sparkH}" rx="8" fill="${sparkBg}" stroke="${grid}"/>
  ${sparkPath}
  ${sparkDots}`;

  // Recent rows
  const rows =
    recent.length === 0
      ? `<text x="${padX}" y="${rowsY + 18}" font-size="13" fill="${muted}" font-family="${sans}">Waiting for first sync…</text>`
      : recent
          .map((p, i) => {
            const y = rowsY + i * rowH;
            return `
    <text x="${padX}" y="${y + 16}" font-size="12" fill="${muted}" font-family="${mono}">${esc(p.date)}</text>
    <text x="140" y="${y + 16}" font-size="12" fill="${text}" font-family="${mono}">${esc(p.tokens_label)}</text>
    <text x="260" y="${y + 16}" font-size="12" fill="${text}" font-family="${mono}">$${esc(String(p.cost_usd))}</text>
    <text x="360" y="${y + 16}" font-size="12" fill="${muted}" font-family="${mono}">#${esc(String(p.rank))}</text>`;
          })
          .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="AI coding weather ledger">
  <title>AI coding weather · ${esc(latest?.tokens_label || "?")} tokens</title>
  <rect width="100%" height="100%" rx="16" fill="${bg}"/>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="${panel}" stroke="${border}"/>
  ${hero}
  ${heatCells}
  ${heatLegend}
  ${sparkBlock}
  <text x="${padX}" y="${rowsY - 10}" font-size="12" font-weight="600" fill="${text}" font-family="${sans}">Recent · 最近</text>
  ${rows}
  <text x="${padX}" y="${height - 12}" font-size="11" fill="${muted}" font-family="${sans}">${history.points.length} snapshot${history.points.length === 1 ? "" : "s"} · synced ${esc(history.updated_at || "—")}</text>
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
