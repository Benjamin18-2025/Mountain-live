// ─────────────────────────────────────────────────────────────
//  FREESTYLE//LIVE — Worker Cloudflare
//  • /api/data   → snapshot JSON (classements, résultats, calendrier)
//  • /api/health → état du Worker
//  • le reste    → fichiers du dossier public/
//
//  Le snapshot se met à jour tout seul : à chaque visite, s'il est
//  trop vieux, le Worker relit fis-ski.com en arrière-plan.
//  Toutes les 5 min, une tâche planifiée (cron) le rafraîchit aussi.
//  Stockage : mémoire du Worker + cache Cloudflare, et KV si tu
//  ajoutes le binding STORE (optionnel, voir README).
// ─────────────────────────────────────────────────────────────
import { refresh } from "./lib/fis.js";
import seed from "./data/seed.json";

const CACHE_KEY = "https://freestyle-live.internal/snapshot/v1";
const MAX_AGE_LIVE = 90e3;   // 90 s pendant une étape en direct
const MAX_AGE = 4 * 60e3;    // 4 min sinon
const BUDGET = 40;           // requêtes FIS max par mise à jour (limite gratuite : 50)

let mem = null;
let running = null;

async function load(env) {
  if (mem) return mem;
  let best = seed;
  const pick = (s) => { if (s?.season && (!best || (s.checkedAt || "") > (best.checkedAt || "") || best.source === "seed")) best = s; };
  try { if (env.STORE) pick(await env.STORE.get("snapshot", "json")); } catch {}
  try { const r = await caches.default.match(CACHE_KEY); if (r) pick(await r.json()); } catch {}
  mem = best;
  return mem;
}

async function save(env, snap) {
  mem = snap;
  const body = JSON.stringify(snap);
  try { if (env.STORE) await env.STORE.put("snapshot", body); } catch {}
  try {
    await caches.default.put(CACHE_KEY, new Response(body, {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=604800" },
    }));
  } catch {}
}

function update(env) {
  if (running) return running;
  running = (async () => {
    const cur = await load(env);
    const next = await refresh(cur, { budget: BUDGET, log: (...a) => console.log("•", ...a) });
    // si FIS est injoignable, on garde les données existantes
    if (next.stats?.ok || !cur?.season) await save(env, next);
    else mem = { ...cur, checkedAt: next.checkedAt, stats: next.stats };
    return mem;
  })().finally(() => { running = null; });
  return running;
}

const isLive = (s) => ["FS", "SB"].some((k) => s?.sports?.[k]?.events?.some((e) => e.live));
const age = (s) => Date.now() - Date.parse(s?.checkedAt || 0);

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
});

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/data") {
      let snap = await load(env);
      const limit = isLive(snap) ? MAX_AGE_LIVE : MAX_AGE;
      if (age(snap) > limit) {
        const job = update(env);
        // Très vieux (ou données de départ) : on attend un peu la mise à jour
        if (snap.source === "seed" || age(snap) > 30 * 60e3) {
          snap = await Promise.race([job.catch(() => snap), new Promise((r) => setTimeout(() => r(snap), 9000))]);
        } else ctx.waitUntil(job.catch(() => {}));
      }
      return json(snap);
    }

    if (url.pathname === "/api/health") {
      const s = await load(env);
      return json({ ok: true, platform: "cloudflare", source: s.source, season: s.season, checkedAt: s.checkedAt, updatedAt: s.updatedAt, races: Object.keys(s.races || {}).length, stats: s.stats || null, kv: !!env.STORE });
    }

    if (url.pathname === "/api/refresh" && request.method === "POST") {
      return json(await update(env));
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(update(env).catch((e) => console.log("cron", e.message)));
  },
};
