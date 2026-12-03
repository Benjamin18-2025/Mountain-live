/* ═══════════════════════════════════════════════════════════
   FREESTYLE//LIVE — logique de l'application
   Lit /api/data (servi par le Worker Cloudflare) et se rafraîchit
   toute seule. Les classements sont calculés ici à partir des
   points Coupe du monde de chaque manche.
   ═══════════════════════════════════════════════════════════ */
(() => {
  "use strict";

  const DATA_URL = "/api/data";
  const FALLBACK_URL = "data/seed.json"; // si le Worker ne répond pas (test en local)
  const POLL_MS = 60_000;
  const POLL_LIVE_MS = 25_000;
  const TOP_N = 10;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  const SPORT = { FS: "Ski freestyle", SB: "Snowboard" };
  const SPORT_SHORT = { FS: "Ski", SB: "Snowboard" };
  const DISC = { SS: "Slopestyle", HP: "Halfpipe", BA: "Big Air" };
  const GENDER = { M: "Hommes", W: "Femmes" };
  const GENDER_S = { M: "H", W: "F" };
  // Les Mondiaux ne comptent pas pour la Coupe du monde : affichés à part
  const SPECIAL = [{ id: "wsc-2027", place: "Montafon", nation: "AUT", start: "2027-03-06", end: "2027-03-20", label: "Championnats du monde", discs: ["SS", "HP", "BA"], special: true }];

  // Codes pays FIS (CIO) → drapeau emoji
  const IOC = {
    AUT: "AT", SUI: "CH", GER: "DE", FRA: "FR", ITA: "IT", USA: "US", CAN: "CA", NOR: "NO", SWE: "SE", FIN: "FI",
    CHN: "CN", JPN: "JP", KOR: "KR", NZL: "NZ", AUS: "AU", GBR: "GB", NED: "NL", BEL: "BE", ESP: "ES", AND: "AD",
    CZE: "CZ", SVK: "SK", SLO: "SI", POL: "PL", UKR: "UA", EST: "EE", LAT: "LV", LTU: "LT", ISL: "IS", DEN: "DK",
    IRL: "IE", POR: "PT", GRE: "GR", CRO: "HR", SRB: "RS", BUL: "BG", ROU: "RO", HUN: "HU", TUR: "TR", ISR: "IL",
    ARG: "AR", CHI: "CL", BRA: "BR", MEX: "MX", RSA: "ZA", KAZ: "KZ", GEO: "GE", ARM: "AM", LIE: "LI", MON: "MC",
    LUX: "LU", BIH: "BA", MNE: "ME", MKD: "MK", HKG: "HK", TPE: "TW", PHI: "PH", IND: "IN", COL: "CO", PER: "PE",
  };
  const flag = (c) => {
    if (!c) return "🏳️";
    if (c === "AIN") return "🏳️";
    const iso = IOC[c] || (c.length === 2 ? c : null);
    return iso ? String.fromCodePoint(...[...iso].map((x) => 0x1f1a5 + x.charCodeAt(0))) : "🏳️";
  };
  const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  /** "LAPLANTE Cody" → { first: "Cody", last: "LAPLANTE" } */
  const splitName = (n = "") => {
    const w = n.trim().split(/\s+/);
    let i = 0;
    while (i < w.length - 1 && w[i] === w[i].toUpperCase() && /[A-ZÀ-Þ]/.test(w[i])) i++;
    if (i === 0) i = 1;
    return { last: w.slice(0, i).join(" "), first: w.slice(i).join(" ") };
  };
  const pretty = (n) => { const { first, last } = splitName(n); return `${first} ${last}`.trim(); };
  const lastName = (n) => splitName(n).last;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const fmtDay = (d, opts = { day: "numeric", month: "short" }) => new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", opts);
  const fmtRange = (a, b) => (a === b ? fmtDay(a, { day: "numeric", month: "long" }) : `${fmtDay(a, { day: "numeric" })}${a.slice(5, 7) !== b.slice(5, 7) ? " " + fmtDay(a, { month: "short" }) : ""} – ${fmtDay(b, { day: "numeric", month: "short" })}`);
  const de = (place) => (/^[AEIOUYÉH]/i.test(place) ? "d'" : "de ") + place;

  const state = {
    data: null,
    sport: store.get("fl-sport") || "FS",
    disc: store.get("fl-disc") || "BA",
    gender: store.get("fl-gender") || "M",
    showAll: false, query: "", seenFeed: new Set(), first: true, timer: null, nextAt: 0, offline: false,
  };

  /* ── Neige ────────────────────────────────────────────── */
  function snow() {
    const c = $("#snow"), ctx = c.getContext("2d");
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let W, H, flakes = [];
    const resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      W = c.width = innerWidth * dpr; H = c.height = innerHeight * dpr;
      const n = Math.round(Math.min(160, (innerWidth * innerHeight) / 9000));
      flakes = Array.from({ length: n }, () => mk(true));
    };
    const mk = (any) => {
      const z = Math.random();
      return { x: Math.random() * W, y: any ? Math.random() * H : -10, r: (0.6 + z * 2.4) * (devicePixelRatio || 1), v: 0.3 + z * 1.2, a: 0.25 + z * 0.6, p: Math.random() * 6.28, w: 0.4 + Math.random() };
    };
    let t = 0;
    const loop = () => {
      t += 0.01;
      ctx.clearRect(0, 0, W, H);
      for (const f of flakes) {
        f.y += f.v * (devicePixelRatio || 1);
        f.x += Math.sin(t * f.w + f.p) * 0.5 + 0.25;
        if (f.y > H + 10 || f.x > W + 10) Object.assign(f, mk(false), { x: Math.random() * W * 1.1 - W * 0.1 });
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283);
        ctx.fillStyle = `rgba(235,248,255,${f.a})`; ctx.fill();
      }
      requestAnimationFrame(loop);
    };
    addEventListener("resize", resize); resize(); loop();
  }

  /* ── Intro : le saut ──────────────────────────────────── */
  function intro() {
    const el = $("#intro");
    let seen = false; try { seen = sessionStorage.getItem("fl-intro") === "1"; } catch {}
    if (seen || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.classList.add("done"); return Promise.resolve(); }
    const svg = $(".intro-jump", el), arc = $("#arc", el), rider = $(".rider", el);
    return new Promise((res) => {
      requestAnimationFrame(() => svg.classList.add("go"));
      const len = arc.getTotalLength(), t0 = performance.now() + 250, dur = 1000;
      rider.style.opacity = 1;
      const step = (t) => {
        const k = Math.max(0, Math.min(1, (t - t0) / dur));
        const p = arc.getPointAtLength(len * k);
        rider.setAttribute("cx", p.x); rider.setAttribute("cy", p.y);
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      setTimeout(() => $(".intro-go", el).classList.add("show"), 1150);
      setTimeout(() => { el.classList.add("done"); try { sessionStorage.setItem("fl-intro", "1"); } catch {} res(); }, 2050);
    });
  }

  /* ── Compteur animé ───────────────────────────────────── */
  function countTo(el, to, dur = 1100) {
    const from = Number(el.dataset.count || 0);
    el.dataset.count = to;
    if (from === to) { el.textContent = to; return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ── Données dérivées ─────────────────────────────────── */
  const events = (sport) => state.data?.sports?.[sport]?.events || [];
  const races = () => Object.values(state.data?.races || {});
  const raceList = (sport, disc, gender) => races()
    .filter((r) => r.sector === sport && r.disc === disc && r.gender === gender && r.rows?.length)
    .sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id.localeCompare(b.id));

  function standings(sport, disc, gender) {
    const map = new Map();
    for (const r of raceList(sport, disc, gender)) {
      for (const row of r.rows) {
        const s = map.get(row.name) || { name: row.name, nation: row.nation, points: 0, wins: 0, podiums: 0, starts: 0, best: 99 };
        s.points += row.cup || 0; s.starts++;
        if (row.rank === 1) s.wins++;
        if (row.rank <= 3) s.podiums++;
        s.best = Math.min(s.best, row.rank);
        if (row.nation) s.nation = row.nation;
        map.set(row.name, s);
      }
    }
    const arr = [...map.values()].filter((s) => s.points > 0).sort((a, b) => b.points - a.points || b.wins - a.wins || a.best - b.best);
    arr.forEach((s, i) => { s.pos = i && arr[i - 1].points === s.points ? arr[i - 1].pos : i + 1; });
    return arr;
  }
  const isDone = (ev) => ev.end < todayISO() && !ev.live;
  const plannedFor = (sport, disc) => events(sport).filter((e) => e.discs.includes(disc) && !e.cancelled);
  function nextEventFor(sport, disc) {
    const t = todayISO();
    return plannedFor(sport, disc).find((e) => e.live || e.end >= t) || null;
  }
  const isLiveDisc = (sport, disc) => events(sport).some((e) => e.live && e.discs.includes(disc));

  /* ── Chargement ───────────────────────────────────────── */
  async function load() {
    try {
      let res = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" }).catch(() => null);
      if (!res || !res.ok || !(res.headers.get("content-type") || "").includes("json")) res = await fetch(`${FALLBACK_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      const prev = state.data;
      state.data = data;
      state.offline = false;

      const feed = buildFeed();
      const fresh = feed.filter((f) => !state.seenFeed.has(f.id));
      if (!state.first && fresh.length) fresh.slice(0, 3).reverse().forEach(notify);
      feed.forEach((f) => state.seenFeed.add(f.id));

      if (state.first) autoPick();
      render(prev, fresh.map((f) => f.id));
      setSync();
    } catch (e) {
      console.warn("Chargement impossible :", e);
      state.offline = true;
      setSync();
    } finally {
      state.first = false;
      schedule();
    }
  }
  const anyLive = () => ["FS", "SB"].some((s) => events(s).some((e) => e.live));
  function schedule() {
    clearTimeout(state.timer);
    const ms = anyLive() ? POLL_LIVE_MS : POLL_MS;
    state.nextAt = Date.now() + ms;
    state.timer = setTimeout(load, ms);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() > state.nextAt - 5000) load(); });

  /** Au premier chargement : si rien n'a encore eu lieu dans la discipline mémorisée, on prend celle qui bouge. */
  function autoPick() {
    if (store.get("fl-picked")) return;
    const live = events(state.sport).find((e) => e.live);
    const last = races().filter((r) => r.sector === state.sport && r.rows?.length).sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
    const d = live?.discs[0] || last?.disc;
    if (d) state.disc = d;
    syncTabs();
  }

  const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
  function rel(d) {
    const s = (new Date(d) - Date.now()) / 1000, a = Math.abs(s);
    if (a < 60) return "à l'instant";
    if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
    if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
    if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), "day");
    return new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  }
  function setSync() {
    const dot = $("#syncDot"), txt = $("#syncText"), d = state.data;
    if (state.offline && !d) { dot.className = "sync-dot err"; txt.textContent = "Hors ligne — nouvel essai bientôt"; return; }
    const live = anyLive();
    const seed = d?.source === "seed";
    dot.className = "sync-dot " + (state.offline ? "err" : live ? "live" : seed ? "seed" : "ok");
    const when = d?.checkedAt ? rel(d.checkedAt) : "—";
    txt.textContent = state.offline ? "Hors ligne · données en cache"
      : seed ? "Données de départ · synchro FIS en attente"
      : live ? `ÉTAPE EN DIRECT · vérifié ${when}` : `Synchronisé · vérifié ${when}`;
    $("#footUpdated").textContent = d?.updatedAt ? `Dernier changement dans les données : ${new Date(d.updatedAt).toLocaleString("fr-FR")}` : "";
  }

  /* ── Rendu ────────────────────────────────────────────── */
  function render(prev, freshIds = []) {
    renderHero();
    renderCountdown();
    renderLive();
    renderStandings(prev);
    renderPodium();
    renderNations();
    renderCalendar();
    renderFeed(freshIds);
    renderTicker();
    renderDiscDots();
  }
  function renderSelection() {
    state.showAll = false;
    $("#standings").innerHTML = "";
    renderHero(); renderCountdown(); renderLive(); renderStandings(); renderPodium(); renderNations(); renderCalendar(); renderDiscDots();
  }

  function renderHero() {
    const { sport, disc, gender } = state;
    const st = standings(sport, disc, gender);
    const lead = st[0];
    const done = raceList(sport, disc, gender).length;
    const planned = plannedFor(sport, disc);
    const total = Math.max(planned.length, done);
    const finished = total > 0 && planned.every(isDone) && done >= planned.length;
    $("#heroEyebrow").textContent = `Coupe du monde ${seasonLabel()} · ${SPORT[sport]} · ${DISC[disc]} ${GENDER[gender].toLowerCase()}`;
    const nameEl = $("#heroName");
    let name, kicker;
    if (lead) {
      name = pretty(lead.name);
      kicker = finished ? "Globe de cristal" : "Leader du classement";
    } else {
      name = DISC[disc];
      kicker = "Ouverture de la saison";
    }
    $("#heroKicker").textContent = kicker;
    if (nameEl.dataset.name !== name) {
      nameEl.dataset.name = name;
      let i = 0;
      const words = name.split(/\s+/);
      nameEl.innerHTML = words.map((w, wi) => `<span class="w${wi === words.length - 1 && words.length > 1 ? " lw" : ""}">${[...w].map((c) => `<span class="ch" style="animation-delay:${i++ * 32}ms">${esc(c)}</span>`).join("")}</span>`).join(" ");
    }
    $("#heroBg").textContent = lead?.nation || (sport === "FS" ? "SKI" : "SNOW");
    if (lead) {
      $("#heroMeta").innerHTML = `<span class="pill">${flag(lead.nation)} ${esc(lead.nation)}</span>`
        + (lead.wins ? `<span class="pill gold">🏆 ${lead.wins} victoire${lead.wins > 1 ? "s" : ""}</span>` : "")
        + `<span class="pill">${lead.podiums} podium${lead.podiums > 1 ? "s" : ""}</span>`;
    } else {
      const n = nextEventFor(sport, disc);
      $("#heroMeta").innerHTML = n
        ? `<span>Première manche : </span><span class="pill">${flag(n.nation)} ${esc(n.place)}</span><span>${fmtRange(n.start, n.end)}</span>`
        : `<span>Aucune manche de ${DISC[disc]} au calendrier cette saison.</span>`;
    }
    countTo($("#statPts"), lead?.points || 0);
    countTo($("#statGap"), lead && st[1] ? lead.points - st[1].points : 0);
    $("#statRaces").textContent = `${done}/${total}`;
  }
  const seasonLabel = () => { const y = +(state.data?.season || new Date().getFullYear()); return `${y - 1}/${String(y).slice(2)}`; };

  /* ── Compte à rebours ─────────────────────────────────── */
  function renderCountdown() {
    const { sport, disc } = state;
    let ev = nextEventFor(sport, disc);
    const special = SPECIAL.find((s) => s.discs.includes(disc) && s.end >= todayISO() && (!ev || s.start < ev.start));
    if (special) ev = special;
    const card = $("#cdCard");
    card.dataset.start = ev ? ev.start : "";
    card.classList.toggle("is-live", !!ev?.live);
    if (!ev) {
      $("#cdLabel").textContent = "Saison terminée";
      $("#cdName").textContent = "Rendez-vous l'hiver prochain";
      $("#cdPlace").textContent = "";
      $("#cdBadges").innerHTML = "";
      $("#cdDate").textContent = "";
      return;
    }
    $("#cdLabel").textContent = ev.live ? "🔴 En direct" : ev.special ? "Prochain grand rendez-vous" : `Prochaine étape · ${DISC[disc]}`;
    $("#cdName").textContent = ev.special ? ev.label : `${ev.place}`;
    $("#cdPlace").textContent = `${flag(ev.nation)} ${ev.special ? ev.place + " · " : ""}${SPORT[sport]} · ${ev.discs.map((d) => DISC[d]).join(" + ")}`;
    $("#cdBadges").innerHTML = ev.discs.map((d) => `<span class="badge ${d === disc ? "on" : ""}">${d}</span>`).join("");
    $("#cdDate").textContent = ev.live ? `● Étape en cours · ${fmtRange(ev.start, ev.end)}` : `${fmtRange(ev.start, ev.end)} ${ev.end.slice(0, 4)}`;
    tickCountdown();
  }
  function tickCountdown() {
    const start = $("#cdCard").dataset.start;
    if (!start) return;
    const diff = Math.max(0, Date.parse(start + "T09:00:00Z") - Date.now());
    const parts = { d: Math.floor(diff / 864e5), h: Math.floor(diff / 36e5) % 24, m: Math.floor(diff / 6e4) % 60, s: Math.floor(diff / 1e3) % 60 };
    for (const u in parts) {
      const el = $(`#countdown [data-u="${u}"]`);
      const v = String(parts[u]).padStart(2, "0");
      if (el.textContent !== v) { el.textContent = v; el.classList.remove("flip"); void el.offsetWidth; el.classList.add("flip"); }
    }
  }

  /* ── Direct ───────────────────────────────────────────── */
  function renderLive() {
    const p = $("#livePanel");
    const ev = events(state.sport).find((e) => e.live);
    if (!ev) { p.classList.add("hidden"); return; }
    p.classList.remove("hidden");
    $("#liveTitle").textContent = `${ev.discs.map((d) => DISC[d]).join(" + ")} ${de(ev.place)}`;
    $("#liveSub").textContent = `${flag(ev.nation)} ${SPORT[state.sport]} · ${fmtRange(ev.start, ev.end)}`;
    $("#liveLink").href = `https://www.fis-ski.com/DB/general/event-details.html?sectorcode=${state.sport}&eventid=${ev.id}&seasoncode=${state.data.season}`;
    const rs = (ev.races || []).map((id) => state.data.races[id]).filter(Boolean)
      .sort((a, b) => (b.rows?.length ? 1 : 0) - (a.rows?.length ? 1 : 0) || (b.date || "").localeCompare(a.date || "") || (a.gender === state.gender ? -1 : 1));
    $("#liveRaces").innerHTML = rs.length ? rs.map((r) => `
      <div class="live-race"><h3>${DISC[r.disc]} · ${GENDER[r.gender]} · ${fmtDay(r.date || ev.start)}</h3>
      ${r.rows?.length ? `<ol>${r.rows.slice(0, 8).map((x) => `<li><span class="p">${x.rank}</span><span>${flag(x.nation)} ${esc(pretty(x.name))}</span><span class="s">${x.score != null ? x.score.toFixed(2) : ""}</span></li>`).join("")}</ol>`
        : `<div class="live-wait">⏳ Finale pas encore disputée — les résultats s'afficheront ici dès qu'ils tombent.</div>`}</div>`).join("")
      : `<div class="live-wait">⏳ Qualifications en cours. Le classement de la finale apparaîtra ici automatiquement.</div>`;
  }

  /* ── Classement (animation FLIP) ──────────────────────── */
  function renderStandings(prev) {
    const { sport, disc, gender } = state;
    const list = $("#standings");
    const all = standings(sport, disc, gender);
    $("#standTitle").textContent = `Classement ${DISC[disc]} ${GENDER_S[gender]}`;
    const q = state.query.toLowerCase();
    let rows = q ? all.filter((r) => `${r.name} ${r.nation}`.toLowerCase().includes(q)) : all;
    if (!state.showAll && !q) rows = rows.slice(0, TOP_N);
    $("#moreBtn").style.display = q || all.length <= TOP_N ? "none" : "";
    $("#moreBtn").textContent = state.showAll ? "Réduire" : `Voir tout le classement (${all.length})`;

    if (!all.length) {
      const n = nextEventFor(sport, disc);
      list.innerHTML = `<li class="empty">❄️ Pas encore de manche de <b>${DISC[disc]}</b> ${SPORT[sport].toLowerCase()} ${GENDER[gender].toLowerCase()} cette saison.${n ? `<br/>Rendez-vous à <b>${esc(n.place)}</b> ${flag(n.nation)}, ${fmtRange(n.start, n.end)}` : ""}</li>`;
      return;
    }
    const oldRects = new Map($$(".row", list).map((el) => [el.dataset.key, el.getBoundingClientRect()]));
    let prevMap = new Map();
    if (prev) { const cur = state.data; state.data = prev; prevMap = new Map(standings(sport, disc, gender).map((r) => [r.name, r])); state.data = cur; }
    const max = all[0].points || 1;
    list.innerHTML = rows.map((r, i) => {
      const { first, last } = splitName(r.name);
      const old = prevMap.get(r.name);
      const changed = prev && old && (old.points !== r.points || old.pos !== r.pos);
      const gap = r === all[0] ? "LEADER" : `-${all[0].points - r.points}`;
      const extra = [r.wins ? `<b>🏆 ${r.wins}</b>` : "", `${r.starts} manche${r.starts > 1 ? "s" : ""}`, r.best <= 3 ? `meilleur : ${r.best}e` : ""].filter(Boolean).join(" · ");
      return `<li class="row p${r.pos} ${changed ? "changed" : ""}" data-key="${esc(r.name)}" style="animation-delay:${oldRects.size ? 0 : i * 40}ms">
        <span class="bar" data-w="${(r.points / max) * 100}"></span>
        <span class="pos">${r.pos}</span>
        <span class="fl" title="${esc(r.nation)}">${flag(r.nation)}</span>
        <div class="who"><div class="nm">${esc(first)}<span class="last">${esc(last)}</span></div><div class="tm">${esc(r.nation)} · ${extra}</div></div>
        <div class="pts"><b>${r.points}</b><small>${gap}</small></div>
      </li>`;
    }).join("");
    requestAnimationFrame(() => {
      $$(".row", list).forEach((el) => {
        const bar = $(".bar", el); bar.style.width = bar.dataset.w + "%";
        const o = oldRects.get(el.dataset.key);
        if (!o) return;
        el.style.animation = "none"; el.style.opacity = 1;
        const dy = o.top - el.getBoundingClientRect().top;
        if (dy) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 700, easing: "cubic-bezier(.2,.8,.2,1)" });
      });
    });
  }

  /* ── Podium de la dernière manche ─────────────────────── */
  const sig = {};
  const same = (k, v) => { const j = JSON.stringify(v); if (sig[k] === j) return true; sig[k] = j; return false; };
  function renderPodium() {
    const { sport, disc, gender } = state;
    const last = raceList(sport, disc, gender).at(-1);
    if (same("podium", [sport, disc, gender, last?.id, last?.rows?.slice(0, 3)])) return;
    if (!last) {
      $("#podiumTitle").textContent = "Dernière manche";
      $("#podiumSub").textContent = "";
      $("#podium").innerHTML = `<div class="empty" style="grid-column:1/-1">Le podium de la prochaine manche s'affichera ici.</div>`;
      return;
    }
    const items = last.rows.slice(0, 3);
    $("#podiumTitle").textContent = "Dernière manche";
    $("#podiumSub").textContent = `${flag(last.nation)} ${DISC[disc]} ${de(last.place)} · ${fmtDay(last.date, { day: "numeric", month: "long" })}`;
    const order = [items[1], items[0], items[2]].filter(Boolean);
    const H = { 1: 150, 2: 108, 3: 78 };
    $("#podium").innerHTML = order.map((r) => {
      const p = Math.min(3, r.rank);
      return `<div class="step s${p}">
        <div class="av" style="animation-delay:${0.5 + (3 - p) * 0.15}s">${flag(r.nation)}</div>
        <div class="pn">${esc(lastName(r.name))}</div>
        <div class="pt">${r.score != null ? r.score.toFixed(2) : ""}</div>
        <div class="block" data-h="${H[p]}">${r.rank}</div>
      </div>`;
    }).join("");
    requestAnimationFrame(() => setTimeout(() => $$("#podium .block").forEach((b) => (b.style.height = b.dataset.h + "px")), 60));
  }

  /* ── Nations ──────────────────────────────────────────── */
  function renderNations() {
    const { sport, disc, gender } = state;
    const st = standings(sport, disc, gender);
    if (same("nations", [sport, disc, gender, st.map((s) => [s.nation, s.points])])) return;
    const sums = {};
    st.forEach((r) => { sums[r.nation] = (sums[r.nation] || 0) + r.points; });
    const arr = Object.entries(sums).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const max = arr[0]?.[1] || 1;
    $("#nations").innerHTML = arr.length ? arr.map(([n, v]) => `
      <div class="na-row"><span class="na-name">${flag(n)} ${esc(n)}</span>
      <div class="na-track"><div class="na-fill" data-w="${(v / max) * 100}"></div></div><span class="na-val">${v}</span></div>`).join("")
      : `<div class="empty">—</div>`;
    requestAnimationFrame(() => setTimeout(() => $$(".na-fill").forEach((f) => (f.style.width = f.dataset.w + "%")), 80));
  }

  /* ── Calendrier ───────────────────────────────────────── */
  function renderCalendar() {
    const { sport, disc } = state;
    const evs = [...events(sport), ...SPECIAL].sort((a, b) => a.start.localeCompare(b.start));
    const next = nextEventFor(sport, disc);
    const wc = events(sport).filter((e) => !e.cancelled);
    const done = wc.filter(isDone).length;
    $("#calTitle").textContent = `Calendrier ${SPORT[sport].toLowerCase()} ${seasonLabel()}`;
    $("#calProgressText").textContent = `${done}/${wc.length} étapes`;
    requestAnimationFrame(() => ($("#calProgress").style.width = `${(done / (wc.length || 1)) * 100}%`));
    let n = 0;
    $("#calendar").innerHTML = evs.map((e) => {
      const has = e.discs.includes(disc);
      const cls = [e.special ? "special" : "", e.live ? "live" : !e.special && isDone(e) ? "done" : "", next && e.id === next.id && !e.live ? "next" : "", !has ? "dim" : ""].join(" ");
      const r = e.special ? "HORS COUPE DU MONDE" : `ÉTAPE ${String(++n).padStart(2, "0")}`;
      return `<article class="ev ${cls}">
        <div class="r">${r}</div>
        <div class="f">${flag(e.nation)}</div>
        <div class="n">${esc(e.special ? `${e.label}` : e.place)}</div>
        <div class="d">${e.special ? esc(e.place) + " · " : ""}${fmtRange(e.start, e.end)}</div>
        <div class="b">${e.discs.map((d) => `<span class="badge ${d === disc ? "on" : ""}">${DISC[d]}</span>`).join("")}</div>
      </article>`;
    }).join("");
    const target = $("#calendar .ev.live") || $("#calendar .ev.next");
    if (target && (state.first || state.scrollCal)) { state.scrollCal = false; setTimeout(() => $("#calendar").scrollTo({ left: target.offsetLeft - 20, behavior: "smooth" }), 900); }
  }

  /* ── Fil d'actu + bandeau ─────────────────────────────── */
  function buildFeed() {
    const out = [];
    for (const s of ["FS", "SB"]) {
      for (const e of events(s)) {
        if (e.live) out.push({ id: `live-${s}-${e.id}`, ts: new Date().toISOString(), date: e.start, type: "live", title: `EN DIRECT : ${e.discs.map((d) => DISC[d]).join(" + ")} ${de(e.place)}`, text: `${SPORT[s]} · ${flag(e.nation)} ${fmtRange(e.start, e.end)}`, tag: SPORT_SHORT[s] });
      }
    }
    for (const r of races()) {
      if (!r.rows?.length) continue;
      const w = r.rows[0];
      out.push({
        id: `win-${r.sector}-${r.id}-${w.name}`, date: r.date, ts: (r.date || "") + "T20:00:00Z", type: "win",
        title: `${pretty(w.name)} remporte le ${DISC[r.disc]} ${de(r.place)}`,
        text: `Podium : ${r.rows.slice(0, 3).map((x) => `${flag(x.nation)} ${lastName(x.name)}${x.score != null ? ` (${x.score.toFixed(2)})` : ""}`).join(" · ")}`,
        tag: `${SPORT_SHORT[r.sector]} · ${DISC[r.disc]} ${GENDER_S[r.gender]}`,
      });
    }
    return out.sort((a, b) => (b.type === "live") - (a.type === "live") || (b.date || "").localeCompare(a.date || ""));
  }
  const ICON = { win: "🏆", live: "●", info: "❄️" };
  function renderFeed(freshIds) {
    const feed = buildFeed();
    $("#feed").innerHTML = feed.length ? feed.slice(0, 30).map((f) => `
      <li class="t-${f.type} ${!state.first && freshIds.includes(f.id) ? "new" : ""}">
        <span class="ic">${ICON[f.type] || "•"}</span>
        <div class="ft">${esc(f.title)}</div>
        <div class="fx">${esc(f.text || "")}</div>
        <div class="fm"><span class="tag">${esc(f.tag || "")}</span><span>${f.type === "live" ? "maintenant" : f.date ? fmtDay(f.date, { weekday: "short", day: "numeric", month: "short" }) : ""}</span></div>
      </li>`).join("") : `<li class="empty">Aucun résultat pour l'instant.</li>`;
  }
  function renderTicker() {
    const items = buildFeed().slice(0, 10).map((f) => f.title);
    const nxt = ["FS", "SB"].map((s) => events(s).find((e) => e.start > todayISO())).filter(Boolean);
    nxt.forEach((e) => items.push(`À venir : ${e.discs.map((d) => DISC[d]).join(" + ")} ${de(e.place)} (${SPORT_SHORT[e.sector]}), ${fmtRange(e.start, e.end)}`));
    const html = items.map((t) => `<span>${esc(t)}</span>`).join("");
    const el = $("#ticker");
    if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html + html; }
  }
  function renderDiscDots() {
    $$(".disc").forEach((b) => {
      const live = isLiveDisc(state.sport, b.dataset.disc);
      let dot = $(".dot", b);
      if (live && !dot) { dot = document.createElement("span"); dot.className = "dot"; dot.title = "En direct"; b.appendChild(dot); }
      if (!live && dot) dot.remove();
    });
  }

  /* ── Alertes ──────────────────────────────────────────── */
  function notify(f) {
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = `<b>${ICON[f.type] || "❄️"} ${esc(f.title)}</b><span>${esc(f.text || "")}</span>`;
    $("#toasts").appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 450); }, 7000);
    if (store.get("fl-notif") === "1" && "Notification" in window && Notification.permission === "granted") {
      try { new Notification(f.title, { body: f.text || "", icon: "assets/apple-touch-icon.png", tag: f.id }); } catch {}
    }
  }
  function setupNotif() {
    const b = $("#notifBtn");
    const sync = () => b.classList.toggle("on", store.get("fl-notif") === "1" && "Notification" in window && Notification.permission === "granted");
    sync();
    b.addEventListener("click", async () => {
      if (!("Notification" in window)) { notify({ type: "info", title: "Notifications indisponibles", text: "Ton navigateur ne les prend pas en charge. Sur iPhone, ajoute d'abord le site à l'écran d'accueil." }); return; }
      if (store.get("fl-notif") === "1") { store.set("fl-notif", "0"); sync(); return; }
      const p = await Notification.requestPermission();
      store.set("fl-notif", p === "granted" ? "1" : "0"); sync();
      notify({ type: "info", title: p === "granted" ? "Alertes activées" : "Alertes refusées", text: p === "granted" ? "Tu seras prévenu à chaque nouveau résultat (page ouverte)." : "Tu peux les autoriser dans les réglages du navigateur." });
    });
  }

  /* ── Onglets ──────────────────────────────────────────── */
  function moveInk() {
    const a = $(".sport.active"), ink = $("#sportInk");
    if (!a) return;
    ink.style.width = a.offsetWidth + "px";
    ink.style.transform = `translateX(${a.offsetLeft - 6}px)`;
  }
  function syncTabs() {
    $$(".sport").forEach((x) => x.classList.toggle("active", x.dataset.sport === state.sport));
    $$(".disc").forEach((x) => x.classList.toggle("active", x.dataset.disc === state.disc));
    $$(".gtab").forEach((x) => x.classList.toggle("active", x.dataset.gender === state.gender));
    moveInk();
  }
  function choose(k, v) {
    if (state[k] === v) return;
    state[k] = v;
    store.set(`fl-${k}`, v); store.set("fl-picked", "1");
    state.scrollCal = k !== "gender";
    syncTabs();
    if (state.data) renderSelection();
  }
  function setupTabs() {
    $$(".sport").forEach((t) => t.addEventListener("click", () => choose("sport", t.dataset.sport)));
    $$(".disc").forEach((t) => t.addEventListener("click", () => choose("disc", t.dataset.disc)));
    $$(".gtab").forEach((t) => t.addEventListener("click", () => choose("gender", t.dataset.gender)));
    addEventListener("resize", moveInk);
    document.fonts?.ready.then(moveInk);
    syncTabs();
  }

  function setupReveal() {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.06 });
    $$("main > section, main > .grid").forEach((el) => { el.classList.add("reveal"); io.observe(el); });
  }

  /* ── Démarrage ────────────────────────────────────────── */
  document.addEventListener("DOMContentLoaded", async () => {
    snow();
    setupTabs();
    setupNotif();
    $("#moreBtn").addEventListener("click", () => { state.showAll = !state.showAll; renderStandings(); });
    $("#search").addEventListener("input", (e) => { state.query = e.target.value.trim(); renderStandings(); });
    const loading = load();
    await intro();
    await loading;
    setupReveal();
    setInterval(tickCountdown, 1000);
    setInterval(() => {
      const s = Math.max(0, Math.round((state.nextAt - Date.now()) / 1000));
      $("#nextCheck").textContent = `Prochaine vérification dans ${s}s`;
    }, 1000);
    setInterval(setSync, 30_000);
  });
})();
