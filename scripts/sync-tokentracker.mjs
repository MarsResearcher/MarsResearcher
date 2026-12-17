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

async function ensureDay0(point) {
  const path = join(DATA, "day0.json");
  try {
    const existing = JSON.parse(await readFile(path, "utf8"));
    if (existing?.date) return existing;
  } catch {
    // create below
  }
  const day0 = {
    ...point,
    sealed_at: new Date().toISOString(),
    note: "First public meter reading · 第一次公开读数",
  };
  await writeFile(path, `${JSON.stringify(day0, null, 2)}\n`);
  return day0;
}

function hashPick(seed, list) {
  let h = 0;
  for (const ch of seed) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

function pickTransmission(point) {
  const sleepy = [
    {
      zh: "火星上的人还在睡，计量器却醒着。",
      en: "Mars is still asleep. The meter is not.",
    },
    {
      zh: "💤 先睡觉。数字自己会涨。",
      en: "💤 Sleep first. The numbers can wait—and won’t.",
    },
    {
      zh: "慢是一种功能，不是 bug。",
      en: "Slow is a feature, not a bug.",
    },
  ];
  const spicy = [
    {
      zh: "用量有点吵——该去小岛散步了。",
      en: "Tokens getting loud — time to walk the island.",
    },
    {
      zh: "今天的燃料闻起来像火箭。",
      en: "Today’s fuel smells like a rocket.",
    },
    {
      zh: "看板在盯着你。你也在盯着看板。",
      en: "The board is watching you. You’re watching it back.",
    },
    {
      zh: "虚空寄来账单了。先逃。",
      en: "The void sent an invoice. Run first.",
    },
  ];
  const craft = [
    {
      zh: "计量器安静时，适合打开排版台。",
      en: "When the meter hushes, open the layout bench.",
    },
    {
      zh: "造一点小东西，再回来看天气。",
      en: "Make a small thing. Then check the weather again.",
    },
    {
      zh: "手比排行榜诚实。",
      en: "Hands are more honest than leaderboards.",
    },
  ];

  let pool = sleepy;
  let mood = "sleepy";
  if (point.rank && point.rank <= 500) {
    pool = spicy;
    mood = "spicy";
  } else if (point.cost_usd != null && point.cost_usd < 100) {
    pool = craft;
    mood = "craft";
  }

  const line = hashPick(`${point.date}:${point.rank}:${point.tokens_label}`, pool);
  const escape =
    mood === "spicy"
      ? {
          zh: "逃去小岛 →",
          en: "Escape to the island →",
          href: "https://marsresearcher.github.io/island-time/",
        }
      : mood === "craft"
        ? {
            zh: "坐下做东西 →",
            en: "Sit and make →",
            href: "https://marsresearcher.github.io/piclab/",
          }
        : {
            zh: "看完整画像 →",
            en: "Open full profile →",
            href: `https://www.tokentracker.cc/u/${USER_ID}?ref=readme`,
          };

  return { ...line, mood, escape, date: point.date };
}

function renderTransmission(tx, theme) {
  const dark = theme === "dark";
  const bg = dark ? "#0d1117" : "#ffffff";
  const panel = dark ? "#161b22" : "#f6f8fa";
  const border = dark ? "#30363d" : "#d0d7de";
  const text = dark ? "#e6edf3" : "#1f2328";
  const muted = dark ? "#8b949e" : "#656d76";
  const accent = dark ? "#58a6ff" : "#0969da";
  const sans = "ui-sans-serif, system-ui, sans-serif";
  const width = 720;
  const height = 96;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily transmission">
  <title>${esc(tx.zh)} / ${esc(tx.en)}</title>
  <rect width="100%" height="100%" rx="16" fill="${bg}"/>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="${panel}" stroke="${border}"/>
  <text x="24" y="28" font-size="11" fill="${accent}" font-family="${sans}" font-weight="600">TRANSMISSION · ${esc(tx.date)} · ${esc(tx.mood)}</text>
  <text x="24" y="54" font-size="16" fill="${text}" font-family="${sans}" font-weight="600">${esc(tx.zh)}</text>
  <text x="24" y="76" font-size="13" fill="${muted}" font-family="${sans}">${esc(tx.en)}</text>
</svg>
`;
}

/** Big clickable “door” — mood decides where it leads. */
function renderHatch(tx, theme) {
  const dark = theme === "dark";
  const bg = dark ? "#0d1117" : "#ffffff";
  const spicy = tx.mood === "spicy";
  const craft = tx.mood === "craft";
  const fill = spicy
    ? dark
      ? "#238636"
      : "#2da44e"
    : craft
      ? dark
        ? "#1f6feb"
        : "#0969da"
      : dark
        ? "#6e7681"
        : "#656d76";
  const text = "#ffffff";
  const muted = dark ? "#c9d1d9" : "#f6f8fa";
  const sans = "ui-sans-serif, system-ui, sans-serif";
  const width = 720;
  const height = 88;
  const label =
    tx.mood === "spicy"
      ? "DOOR · 逃走 Escape"
      : tx.mood === "craft"
        ? "DOOR · 动手 Craft"
        : "DOOR · 计量 Meter";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(tx.escape.zh)}">
  <title>${esc(tx.escape.zh)} ${esc(tx.escape.en)}</title>
  <rect width="100%" height="100%" rx="16" fill="${bg}"/>
  <rect x="8" y="8" width="${width - 16}" height="${height - 16}" rx="12" fill="${fill}"/>
  <text x="36" y="36" font-size="12" fill="${muted}" font-family="${sans}" font-weight="600">${esc(label)}</text>
  <text x="36" y="62" font-size="22" fill="${text}" font-family="${sans}" font-weight="700">${esc(tx.escape.zh)}  ${esc(tx.escape.en)}</text>
</svg>
`;
}

/** Sleepy Mars mark — orbit completeness rises as rank number gets smaller. */
function renderMarsMark(point, theme) {
  const dark = theme === "dark";
  const bg = "none";
  const planet = dark ? "#c1440e" : "#e8590c";
  const shade = dark ? "#8a2e0a" : "#c2410c";
  const ring = dark ? "#8b949e" : "#656d76";
  const zzz = dark ? "#e6edf3" : "#1f2328";
  const rank = Math.max(1, point.rank || 9999);
  // rank 1 ≈ full ring, rank 5000+ ≈ thin arc
  const completeness = Math.max(0.12, Math.min(1, 1 - Math.log10(rank) / 4));
  const circ = 2 * Math.PI * 34;
  const dash = circ * completeness;
  const gap = circ - dash;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="220" height="120" viewBox="0 0 220 120" role="img" aria-label="Sleepy Mars">
  <title>MarsResearcher · rank #${esc(String(rank))}</title>
  <rect width="220" height="120" fill="${bg}"/>
  <ellipse cx="90" cy="62" rx="42" ry="40" fill="${planet}"/>
  <ellipse cx="78" cy="54" rx="10" ry="7" fill="${shade}" opacity="0.55"/>
  <ellipse cx="104" cy="72" rx="14" ry="9" fill="${shade}" opacity="0.4"/>
  <!-- sleepy eyes -->
  <path d="M72 58 q6 6 12 0" fill="none" stroke="#1f1208" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M96 58 q6 6 12 0" fill="none" stroke="#1f1208" stroke-width="2.5" stroke-linecap="round"/>
  <!-- zzz -->
  <text x="128" y="40" font-size="16" fill="${zzz}" font-family="ui-sans-serif, system-ui, sans-serif" font-weight="700">💤</text>
  <!-- orbit -->
  <circle cx="90" cy="62" r="34" fill="none" stroke="${ring}" stroke-width="2" stroke-dasharray="${dash.toFixed(1)} ${gap.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 90 62)" opacity="0.9"/>
  <circle cx="${90 + 34}" cy="62" r="3.5" fill="${ring}"/>
  <text x="150" y="70" font-size="12" fill="${ring}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">#${esc(String(rank))}</text>
</svg>
`;
}

function poeticCommitMessage(point, tx) {
  return `day ${point.date} · ${point.tokens_label} · #${point.rank} · ${tx.en}`;
}

async function upsertRadioLog(entry) {
  const path = join(DATA, "radio-log.json");
  let log = { entries: [] };
  try {
    log = JSON.parse(await readFile(path, "utf8"));
  } catch {
    // fresh log
  }
  const entries = Array.isArray(log.entries) ? [...log.entries] : [];
  const idx = entries.findIndex((e) => e.date === entry.date);
  if (idx >= 0) entries[idx] = entry;
  else entries.push(entry);
  entries.sort((a, b) => a.date.localeCompare(b.date));
  const next = { updated_at: new Date().toISOString(), entries: entries.slice(-14) };
  await writeFile(path, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

/** Absurd receipt billed to the void. */
function renderVoidInvoice(point, day0, theme) {
  const dark = theme === "dark";
  const bg = dark ? "#0d1117" : "#ffffff";
  const panel = dark ? "#161b22" : "#f6f8fa";
  const border = dark ? "#30363d" : "#d0d7de";
  const text = dark ? "#e6edf3" : "#1f2328";
  const muted = dark ? "#8b949e" : "#656d76";
  const accent = dark ? "#f0883e" : "#bf3989";
  const mono = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  const sans = "ui-sans-serif, system-ui, sans-serif";
  const width = 720;
  const height = 250;
  const invoiceNo = `VOID-${point.date.replaceAll("-", "")}`;
  const paid = "PAID IN CURIOSITY · 以好奇支付";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Invoice to the void">
  <title>Invoice to the void · ${esc(point.tokens_label)}</title>
  <rect width="100%" height="100%" rx="16" fill="${bg}"/>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="${panel}" stroke="${border}" stroke-dasharray="6 4"/>
  <text x="28" y="36" font-size="18" font-weight="700" fill="${text}" font-family="${sans}">INVOICE → THE VOID · 给虚空的收据</text>
  <text x="28" y="58" font-size="12" fill="${muted}" font-family="${mono}">${esc(invoiceNo)} · from MarsResearcher / UNTHINK</text>
  <line x1="28" y1="72" x2="${width - 28}" y2="72" stroke="${border}" stroke-dasharray="2 4"/>
  <text x="28" y="100" font-size="13" fill="${muted}" font-family="${sans}">ITEM</text>
  <text x="420" y="100" font-size="13" fill="${muted}" font-family="${sans}">QTY</text>
  <text x="560" y="100" font-size="13" fill="${muted}" font-family="${sans}">AMOUNT</text>
  <text x="28" y="128" font-size="14" fill="${text}" font-family="${mono}">AI coding tokens</text>
  <text x="420" y="128" font-size="14" fill="${text}" font-family="${mono}">${esc(point.tokens_label)}</text>
  <text x="560" y="128" font-size="14" fill="${text}" font-family="${mono}">$${esc(String(point.cost_usd))}</text>
  <text x="28" y="156" font-size="14" fill="${text}" font-family="${mono}">Leaderboard rank</text>
  <text x="420" y="156" font-size="14" fill="${text}" font-family="${mono}">1</text>
  <text x="560" y="156" font-size="14" fill="${accent}" font-family="${mono}">#${esc(String(point.rank))}</text>
  <text x="28" y="184" font-size="14" fill="${text}" font-family="${mono}">Day-0 plaque</text>
  <text x="420" y="184" font-size="14" fill="${text}" font-family="${mono}">${esc(day0?.date || "—")}</text>
  <text x="560" y="184" font-size="14" fill="${text}" font-family="${mono}">sealed</text>
  <line x1="28" y1="200" x2="${width - 28}" y2="200" stroke="${border}"/>
  <text x="28" y="226" font-size="14" font-weight="700" fill="${accent}" font-family="${sans}">${esc(paid)}</text>
  <text x="${width - 28}" y="226" font-size="12" fill="${muted}" font-family="${mono}" text-anchor="end">no refunds · 概不退款</text>
</svg>
`;
}

/** Recent transmission diary — gets funnier as days stack. */
function renderRadioLog(radio, theme) {
  const dark = theme === "dark";
  const bg = dark ? "#0d1117" : "#ffffff";
  const panel = dark ? "#161b22" : "#f6f8fa";
  const border = dark ? "#30363d" : "#d0d7de";
  const text = dark ? "#e6edf3" : "#1f2328";
  const muted = dark ? "#8b949e" : "#656d76";
  const accent = dark ? "#58a6ff" : "#0969da";
  const mono = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  const sans = "ui-sans-serif, system-ui, sans-serif";
  const entries = (radio.entries || []).slice(-7).reverse();
  const width = 720;
  const rowH = 34;
  const headerH = 56;
  const height = headerH + Math.max(entries.length, 1) * rowH + 24;

  const rows =
    entries.length === 0
      ? `<text x="24" y="${headerH + 18}" font-size="13" fill="${muted}" font-family="${sans}">No transmissions yet.</text>`
      : entries
          .map((e, i) => {
            const y = headerH + i * rowH;
            return `
    <text x="24" y="${y + 18}" font-size="12" fill="${muted}" font-family="${mono}">${esc(e.date)}</text>
    <text x="120" y="${y + 18}" font-size="12" fill="${accent}" font-family="${mono}">${esc(e.mood)}</text>
    <text x="200" y="${y + 18}" font-size="13" fill="${text}" font-family="${sans}">${esc(e.zh)}</text>`;
          })
          .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Mars radio log">
  <title>Mars radio log</title>
  <rect width="100%" height="100%" rx="16" fill="${bg}"/>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="${panel}" stroke="${border}"/>
  <text x="24" y="32" font-size="16" font-weight="700" fill="${text}" font-family="${sans}">RADIO LOG · 火星电台</text>
  <text x="24" y="48" font-size="11" fill="${muted}" font-family="${sans}">Last transmissions from the sleepy lab</text>
  ${rows}
</svg>
`;
}

async function patchReadmeHatch(href) {
  const readmePath = join(ROOT, "README.md");
  let readme = await readFile(readmePath, "utf8");
  const block = `<!-- HATCH:START -->
<p align="center">
  <a href="${href}">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./assets/hatch-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./assets/hatch-light.svg" />
      <img src="./assets/hatch-dark.svg" alt="Today’s door" width="100%" />
    </picture>
  </a>
</p>
<!-- HATCH:END -->`;
  if (!readme.includes("<!-- HATCH:START -->")) {
    throw new Error("README.md missing HATCH markers");
  }
  readme = readme.replace(
    /<!-- HATCH:START -->[\s\S]*?<!-- HATCH:END -->/,
    block,
  );
  await writeFile(readmePath, readme);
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

  const day0 = history.day0;
  const plaque = day0
    ? `<text x="${width - padX}" y="34" font-size="11" fill="${muted}" font-family="${mono}" text-anchor="end">DAY-0 ${esc(day0.date)} · ${esc(day0.tokens_label)} · #${esc(String(day0.rank))}</text>`
    : "";

  // Hero stats
  const hero = `
  <text x="${padX}" y="34" font-size="18" font-weight="700" fill="${text}" font-family="${sans}">AI coding weather · 用量天气</text>
  ${plaque}
  <text x="${padX}" y="54" font-size="12" fill="${muted}" font-family="${sans}">Mars lab meter · 28-day strip · git-owned</text>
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
  const day0 = await ensureDay0(point);
  const history = {
    ...upsertPoint(await loadHistory(), point),
    day0,
  };
  await writeFile(join(DATA, "history.json"), `${JSON.stringify(history, null, 2)}\n`);

  const tx = pickTransmission(point);
  await writeFile(join(DATA, "transmission.json"), `${JSON.stringify(tx, null, 2)}\n`);
  await writeFile(join(DATA, "hatch.json"), `${JSON.stringify(tx.escape, null, 2)}\n`);
  await writeFile(join(ASSETS, "transmission-dark.svg"), renderTransmission(tx, "dark"));
  await writeFile(join(ASSETS, "transmission-light.svg"), renderTransmission(tx, "light"));
  await writeFile(join(ASSETS, "hatch-dark.svg"), renderHatch(tx, "dark"));
  await writeFile(join(ASSETS, "hatch-light.svg"), renderHatch(tx, "light"));
  await writeFile(join(ASSETS, "mars-dark.svg"), renderMarsMark(point, "dark"));
  await writeFile(join(ASSETS, "mars-light.svg"), renderMarsMark(point, "light"));

  const radio = await upsertRadioLog({
    date: tx.date,
    mood: tx.mood,
    zh: tx.zh,
    en: tx.en,
    door: tx.escape.href,
  });
  await writeFile(join(ASSETS, "radio-dark.svg"), renderRadioLog(radio, "dark"));
  await writeFile(join(ASSETS, "radio-light.svg"), renderRadioLog(radio, "light"));
  await writeFile(join(ASSETS, "invoice-dark.svg"), renderVoidInvoice(point, day0, "dark"));
  await writeFile(join(ASSETS, "invoice-light.svg"), renderVoidInvoice(point, day0, "light"));

  await patchReadmeHatch(tx.escape.href);
  await writeFile(join(DATA, "commit-message.txt"), `${poeticCommitMessage(point, tx)}\n`);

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
        mood: tx.mood,
        line: tx.en,
        door: tx.escape.href,
        day0: day0.date,
        radio_entries: radio.entries.length,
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
