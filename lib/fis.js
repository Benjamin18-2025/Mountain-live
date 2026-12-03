// ─────────────────────────────────────────────────────────────
//  FREESTYLE//LIVE — récupération des données FIS
//  Lit les pages publiques de fis-ski.com (calendrier, détails
//  d'étape, résultats) et construit un "snapshot" JSON.
//  Utilisé par le Worker Cloudflare ET par scripts/build-seed.mjs.
//  Aucune dépendance : fonctionne dans Workers et dans Node 18+.
// ─────────────────────────────────────────────────────────────

const BASE = "https://www.fis-ski.com/DB";
export const SECTORS = ["FS", "SB"];
export const DISCS = ["SS", "HP", "BA"];

export const urls = {
  calendar(sector, season) {
    const path = sector === "FS" ? "freestyle-freeski/freeski" : "snowboard";
    return `${BASE}/${path}/calendar-results.html?sectorcode=${sector}&seasoncode=${season}&categorycode=WC&disciplinecode=HP,BA,SS`;
  },
  event: (sector, id, season) => `${BASE}/general/event-details.html?sectorcode=${sector}&eventid=${id}&seasoncode=${season}`,
  results: (sector, id) => `${BASE}/general/results.html?sectorcode=${sector}&raceid=${id}`,
};

/* ── Outils HTML (regex tolérantes, pas de DOM dans Workers) ── */
const ENT = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", bull: "•" };
export function decode(s = "") {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&([a-z]+);/gi, (m, e) => ENT[e.toLowerCase()] ?? m);
}
export function tokens(html = "") {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]+>/g, "\n"),
  )
    .split("\n")
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}
export function anchors(html = "") {
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = (m[1].match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (href) out.push({ href: decode(href), inner: m[2] });
  }
  return out;
}

/* ── Dates ── */
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const mon = (s) => MONTHS[(s || "").slice(0, 3).toLowerCase()];

/** "26-27 Nov 2026" · "28 Nov-02 Dec 2026" · "30 Dec 2026-02 Jan 2027" · "05 Dec 2026" */
export function parseDateRange(t = "") {
  const s = t.replace(/\s*live\s*$/i, "").trim();
  let m = s.match(/^(\d{1,2})(?:\s+([A-Za-z]{3,}))?(?:\s+(\d{4}))?\s*-\s*(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/);
  if (m) {
    const [, d1, m1, y1, d2, m2, y2] = m;
    const em = mon(m2), ey = +y2;
    const sm = m1 ? mon(m1) : em;
    const sy = y1 ? +y1 : sm > em ? ey - 1 : ey;
    if (!em || !sm) return null;
    return { start: iso(sy, sm, +d1), end: iso(ey, em, +d2) };
  }
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/);
  if (m && mon(m[2])) { const d = iso(+m[3], mon(m[2]), +m[1]); return { start: d, end: d }; }
  return null;
}

/** Saison FIS : 2026/27 = "2027". Elle bascule en juillet. */
export function seasonCode(date = new Date()) {
  return String(date.getUTCMonth() >= 6 ? date.getUTCFullYear() + 1 : date.getUTCFullYear());
}

/* ── Calendrier ── */
export function parseCalendar(html, sector) {
  const groups = new Map();
  for (const a of anchors(html)) {
    const m = a.href.match(/event-details\.html\?[^#]*?eventid=(\d+)/i);
    if (!m) continue;
    if (!groups.has(m[1])) groups.set(m[1], []);
    groups.get(m[1]).push(...tokens(a.inner));
  }
  const events = [];
  for (const [id, toks] of groups) {
    const text = toks.join(" ");
    if (!/\bWC\b/.test(text)) continue;
    const discs = [...new Set([...text.matchAll(/\b\d+\s*x\s*(BA|SS|HP)\b/g)].map((x) => x[1]))];
    if (!discs.length) continue;
    let di = -1, range = null;
    for (let i = 0; i < toks.length && !range; i++) { range = parseDateRange(toks[i]); if (range) di = i; }
    if (!range) {
      const m = text.match(/(\d{1,2}(?:\s+[A-Za-z]{3})?(?:\s+\d{4})?\s*-\s*\d{1,2}\s+[A-Za-z]{3}\s+\d{4}|\d{1,2}\s+[A-Za-z]{3}\s+\d{4})/);
      if (m) range = parseDateRange(m[1]);
    }
    if (!range) continue;
    const skip = (t) => /^live$/i.test(t) || /^[A-Z]$/.test(t) || parseDateRange(t);
    let place = "";
    for (let i = di + 1; i < toks.length; i++) { if (!skip(toks[i])) { place = toks[i]; break; } }
    const nation = toks.find((t) => /^[A-Z]{3}$/.test(t) && !["QUA", "WC"].includes(t) && t !== place) || "";
    events.push({
      id, sector, place, nation, start: range.start, end: range.end, discs,
      live: toks.some((t) => /^live$/i.test(t)),
      cancelled: /cancel+ed/i.test(text) && !/not cancel+ed/i.test(text),
    });
  }
  return events.sort((a, b) => a.start.localeCompare(b.start));
}

/* ── Détails d'une étape : liste des épreuves Coupe du monde ── */
export function parseEvent(html, event) {
  const groups = new Map();
  for (const a of anchors(html)) {
    const m = a.href.match(/results\.html\?[^#]*?raceid=(\d+)/i);
    if (!m) continue;
    if (!groups.has(m[1])) groups.set(m[1], []);
    groups.get(m[1]).push(...tokens(a.inner));
  }
  const races = [];
  for (const [id, toks] of groups) {
    const text = toks.join(" ");
    if (/qualif|\bQUA\b/i.test(text) || !/\bWC\b/.test(text)) continue;
    const disc = /big\s*air/i.test(text) ? "BA" : /slope/i.test(text) ? "SS" : /half\s*-?\s*pipe/i.test(text) ? "HP" : null;
    if (!disc) continue;
    const gender = toks.includes("W") || /women|ladies/i.test(text) ? "W" : toks.includes("M") || /\bmen\b/i.test(text) ? "M" : null;
    if (!gender) continue;
    races.push({ id, disc, gender, date: raceDate(toks, event) });
  }
  return races;
}
function raceDate(toks, ev) {
  const t = toks.find((x) => /^\d{1,2}\s+[A-Za-z]{3}$/.test(x));
  if (!t || !ev?.start) return ev?.end || null;
  const [d, m] = t.split(/\s+/);
  const sy = +ev.start.slice(0, 4), sm = +ev.start.slice(5, 7);
  const mm = mon(m);
  if (!mm) return ev.end;
  return iso(mm < sm ? sy + 1 : sy, mm, +d);
}

/* ── Résultats d'une épreuve ── */
const NAME_RE = /^[A-ZÀ-ÖØ-Þ'’.\-]{2,}(?:\s+[A-ZÀ-ÖØ-Þ'’.\-]{1,})*\s+\S/;
export function parseResults(html) {
  const rows = [];
  const seen = new Set();
  for (const a of anchors(html)) {
    if (!/athlete-biography/i.test(a.href) || /type=result/i.test(a.href)) continue;
    const cid = (a.href.match(/competitorid=(\d+)/i) || [])[1] || "";
    const toks = tokens(a.inner);
    const ni = toks.findIndex((t) => NAME_RE.test(t) && /[a-zà-ÿ]/.test(t));
    if (ni < 0) continue;
    const rankTok = toks.slice(0, ni).find((t) => /^\d{1,3}$/.test(t));
    if (!rankTok) continue; // DNS / DNF / DSQ
    const after = toks.slice(ni + 1);
    const nIdx = after.findIndex((t) => /^[A-Z]{3}$/.test(t));
    const nation = nIdx >= 0 ? after[nIdx] : "";
    const nums = after.slice(nIdx + 1).filter((t) => /^-?\d+(?:[.,]\d+)?$/.test(t));
    const score = nums.length ? parseFloat(nums[0].replace(",", ".")) : null;
    const last = nums.at(-1);
    const cup = nums.length >= 3 && /^\d+$/.test(last) ? +last : 0;
    const key = cid || toks[ni];
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ rank: +rankTok, name: toks[ni], nation, score, cup });
  }
  return rows.sort((a, b) => a.rank - b.rank);
}

/* ── Snapshot ── */
export function emptySnapshot(season) {
  return { version: 1, season, source: "empty", updatedAt: null, checkedAt: null, sports: { FS: { events: [] }, SB: { events: [] } }, races: {} };
}

const DAY = 864e5;
const today = (now) => new Date(now).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

/**
 * Met à jour un snapshot en respectant un budget de requêtes
 * (le plan gratuit Cloudflare limite à 50 sous-requêtes par appel).
 * Les épreuves terminées sont gardées telles quelles : seules les
 * étapes en cours ou récentes sont re-téléchargées.
 */
export async function refresh(prev, { fetchImpl = fetch, now = Date.now(), budget = 40, log = () => {} } = {}) {
  const season = seasonCode(new Date(now));
  const snap = prev && prev.season === season ? structuredClone(prev) : emptySnapshot(season);
  snap.sports ??= { FS: { events: [] }, SB: { events: [] } };
  snap.races ??= {};
  let left = budget, ok = 0, failed = 0;
  const before = JSON.stringify({ s: snap.sports, r: snap.races });

  const get = async (url) => {
    if (left <= 0) throw new Error("budget");
    left--;
    const res = await fetchImpl(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; FreestyleLive/1.0; +https://github.com)",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en",
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    ok++;
    return res.text();
  };

  // 1) Calendriers
  for (const sector of SECTORS) {
    try {
      const events = parseCalendar(await get(urls.calendar(sector, season)), sector);
      if (events.length) {
        const old = new Map((snap.sports[sector]?.events || []).map((e) => [e.id, e]));
        snap.sports[sector] = { events: events.map((e) => ({ ...e, races: old.get(e.id)?.races || [], checked: old.get(e.id)?.checked || null })) };
      }
    } catch (e) { failed++; log("calendrier", sector, e.message); }
  }

  // 2) Étapes à (re)vérifier : en direct d'abord, puis les plus récentes
  const t = today(now);
  const tasks = [];
  for (const sector of SECTORS) {
    for (const ev of snap.sports[sector].events) {
      if (ev.cancelled || ev.start > t) continue;
      const recent = ev.end >= addDays(t, -2);
      const incomplete = !ev.races.length || ev.races.some((id) => !snap.races[id]?.final);
      if (ev.live || recent || incomplete) tasks.push({ sector, ev, prio: ev.live ? 0 : recent ? 1 : 2 });
    }
  }
  tasks.sort((a, b) => a.prio - b.prio || b.ev.start.localeCompare(a.ev.start));

  for (const { sector, ev } of tasks) {
    if (left <= 1) break;
    const needDetails = ev.live || !ev.races.length || ev.end >= addDays(t, -2);
    if (needDetails) {
      try {
        const races = parseEvent(await get(urls.event(sector, ev.id, season)), ev);
        if (races.length) ev.races = races.map((r) => r.id);
        for (const r of races) {
          snap.races[r.id] = { ...(snap.races[r.id] || { rows: [] }), ...r, sector, eventId: ev.id, place: ev.place, nation: ev.nation };
        }
        ev.checked = new Date(now).toISOString();
      } catch (e) { failed++; log("étape", ev.place, e.message); continue; }
    }
    for (const id of ev.races) {
      const race = snap.races[id];
      if (!race || race.final) continue;
      if (race.date && race.date > t) continue; // pas encore disputée
      if (left <= 0) break;
      try {
        const rows = parseResults(await get(urls.results(sector, id)));
        if (rows.length) race.rows = rows.filter((r) => r.cup > 0 || r.rank <= 30);
        race.final = !!race.rows.length && ev.end < addDays(t, -1) && !ev.live;
      } catch (e) { failed++; log("résultats", id, e.message); }
    }
  }

  // Ménage : on ne garde que les épreuves encore au calendrier
  const keep = new Set(SECTORS.flatMap((s) => snap.sports[s].events.flatMap((e) => e.races)));
  for (const id of Object.keys(snap.races)) if (!keep.has(id)) delete snap.races[id];

  const changed = JSON.stringify({ s: snap.sports, r: snap.races }) !== before;
  snap.checkedAt = new Date(now).toISOString();
  if (changed || !snap.updatedAt) snap.updatedAt = snap.checkedAt;
  if (ok) snap.source = "fis";
  snap.stats = { requests: budget - left, ok, failed, pending: tasks.length };
  return snap;
}
