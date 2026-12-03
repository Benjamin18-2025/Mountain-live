// Tests du parseur sur des extraits au format des pages fis-ski.com
//   node test/parser.test.mjs
import assert from "node:assert/strict";
import { parseCalendar, parseEvent, parseResults, parseDateRange, refresh, urls } from "../lib/fis.js";

const calRow = (id, date, place, nat, cat, live = false) => `
<div class="table-row reset-padding">
 <div class="container g-xs-24">
  <a class="pr-1 g-lg-1 g-md-1 g-sm-2 hidden-xs justify-left" href="https://www.fis-ski.com/DB/general/event-details.html?sectorcode=FS&amp;eventid=${id}&amp;seasoncode=2027" target="_self">
   <div class="status"><div class="status__item"><span class="status__item status__item_selected" title="Data available">D</span><span title="PDF available">P</span></div>
   <div><span title="No changes">C</span><span title="Not cancelled">C</span></div></div></a>
  <a class="pr-xs-0 g-lg-2 g-md-3 g-sm-2 g-xs-4 justify-left" href="https://www.fis-ski.com/DB/general/event-details.html?sectorcode=FS&amp;eventid=${id}&amp;seasoncode=2027"><div class="g-row"><div class="g-xs-24">${date}</div>${live ? '<span class="live__content">live</span>' : ""}</div></a>
  <a class="g-lg-4 g-md-4 g-sm-9 g-xs-8 justify-left bold" href="https://www.fis-ski.com/DB/general/event-details.html?sectorcode=FS&amp;eventid=${id}&amp;seasoncode=2027"><div class="clip">${place}</div></a>
  <a class="g-lg-1 g-md-1 g-sm-1 g-xs-3 justify-left" href="https://www.fis-ski.com/DB/general/event-details.html?sectorcode=FS&amp;eventid=${id}&amp;seasoncode=2027"><div class="country country_flag"><span class="country__flag"><span class="flag-${nat} flag"></span></span><span class="country__name-short">${nat}</span></div></a>
  <a class="g-lg-12 g-md-12 g-sm-7 hidden-xs" href="https://www.fis-ski.com/DB/general/event-details.html?sectorcode=FS&amp;eventid=${id}&amp;seasoncode=2027"><div class="split-row__item"><div class="clip">WC &bull; QUA</div></div><div class="split-row__item"><div class="clip">${cat}</div></div></a>
  <a class="g-lg-2 g-md-2 hidden-sm-down" href="https://www.fis-ski.com/DB/general/event-details.html?sectorcode=FS&amp;eventid=${id}&amp;seasoncode=2027"><div>FS</div><div class="gender"><div class="gender__item gender__item_l">W</div><div class="gender__item gender__item_m">M</div></div></a>
 </div>
</div>`;

const cal = `<html><body>
${calRow(62853, "26-27 Nov 2026", "Innsbruck", "AUT", "4xBA")}
${calRow(62854, "03-05 Dec 2026", "Beijing", "CHN", "4xBA", true)}
${calRow(62862, "25-28 Feb 2027", "Aspen", "USA", "4xHP 4xSS")}
${calRow(99999, "30 Dec 2026-02 Jan 2027", "Calgary", "CAN", "4xHP")}
<a href="https://www.fis-ski.com/DB/general/event-details.html?sectorcode=FS&amp;eventid=63127&amp;seasoncode=2027">05 Dec 2026 Riga LAT EC 2xST</a>
</body></html>`;

const evRow = (raceid, date, codex, label, gender) => `
<div class="table-row"><div class="g-row">
 <a class="g-lg-2" href="https://www.fis-ski.com/DB/general/results.html?sectorcode=FS&amp;raceid=${raceid}"><div class="timezone-date">${date}</div></a>
 <a class="g-lg-2" href="https://live.fis-ski.com/lv-fss${codex}.htm" target="_blank"><span>${codex}</span><span class="live__content" title="review live results">review</span></a>
 <a class="g-lg-10" href="https://www.fis-ski.com/DB/general/results.html?sectorcode=FS&amp;raceid=${raceid}"><div class="clip">${label}</div><div class="split-row__item"><div>${label.includes("Qualification") ? "QUA" : "WC"}</div><div class="gender__item">${gender}</div></div></a>
 <a class="g-lg-3" href="https://www.fis-ski.com/DB/general/results.html?sectorcode=FS&amp;raceid=${raceid}"><span>1st</span><span>18:45</span></a>
</div></div>`;
const ev = evRow(19546, "26 Nov", 8001, "Freeski Big Air Qualification", "W") + evRow(19701, "27 Nov", 8002, "Freeski Big Air", "M") + evRow(19548, "27 Nov", 8003, "Freeski Big Air", "W");

const resRow = (rank, code, name, nat, score, fis, cup, cid) => `
<a class="table-row" href="https://www.fis-ski.com/DB/general/athlete-biography.html?sectorcode=fs&amp;competitorid=${cid}" target="_self">
 <div class="g-row container"><div class="g-row justify-sb">
  <div class="g-lg-1 g-md-1 g-sm-1 g-xs-2 justify-right pr-1 bold">${rank}</div>
  <div class="g-lg-2 g-md-2 g-sm-2 hidden-xs justify-right gray pr-1">${code}</div>
  <div class="g-lg-8 g-md-8 g-sm-8 g-xs-11 justify-left bold">${name}</div>
  <div class="g-lg-2 g-md-2 g-sm-2 g-xs-3 justify-left"><div class="country country_flag"><span class="country__flag"><span class="flag-${nat} flag"></span></span><span class="country__name-short">${nat}</span></div></div>
  <div class="g-lg-2 g-md-2 g-sm-2 g-xs-4 justify-right">${score}</div>
  <div class="g-lg-2 g-md-2 hidden-sm-down justify-right">${fis}</div>
  <div class="g-lg-2 g-md-2 hidden-sm-down justify-right">${cup}</div>
 </div></div>
</a>`;
const res = `
<a href="https://www.fis-ski.com/DB/general/athlete-biography.html?sectorcode=fs&amp;competitorid=211006&amp;type=result"><span>1st</span><span>185.00</span><span>LAPLANTE Cody</span></a>
${resRow(1, 2533484, "LAPLANTE Cody", "USA", "185.00", "1000.00", "100", 211006)}
${resRow(2, 2537178, "TABANELLI Miro", "ITA", "181.25", "828.80", "80", 246495)}
${resRow(17, 2537800, "MAKSYAGIN Viktor Alexander", "SUI", "148.50", "178.80", "14", 256450)}
${resRow(19, 9490277, "LOPEZ SOUSA Unai", "ESP", "141.25", "164.70", "12", 274159)}
${resRow(31, 2537211, "LANDROE Leo", "NOR", "120.00", "91.00", "", 249076)}
<div>Did not start</div>
<a class="table-row" href="https://www.fis-ski.com/DB/general/athlete-biography.html?sectorcode=fs&amp;competitorid=277529"><div>2539778</div><div>WOODRING Walker</div><div><span class="country__name-short">USA</span></div></a>`;

// ── Dates
assert.deepEqual(parseDateRange("26-27 Nov 2026"), { start: "2026-11-26", end: "2026-11-27" });
assert.deepEqual(parseDateRange("30 Dec 2026-02 Jan 2027"), { start: "2026-12-30", end: "2027-01-02" });
assert.deepEqual(parseDateRange("28 Nov-02 Dec 2026"), { start: "2026-11-28", end: "2026-12-02" });
assert.deepEqual(parseDateRange("05 Dec 2026"), { start: "2026-12-05", end: "2026-12-05" });

// ── Calendrier
const events = parseCalendar(cal, "FS");
assert.equal(events.length, 4, "4 étapes WC (la Coupe d'Europe est ignorée)");
assert.deepEqual(events.map((e) => e.place), ["Innsbruck", "Beijing", "Calgary", "Aspen"]);
assert.equal(events[0].nation, "AUT");
assert.equal(events[1].live, true);
assert.equal(events[0].live, false);
assert.deepEqual(events[3].discs, ["HP", "SS"]);

// ── Étape
const races = parseEvent(ev, events[0]);
assert.deepEqual(races, [
  { id: "19701", disc: "BA", gender: "M", date: "2026-11-27" },
  { id: "19548", disc: "BA", gender: "W", date: "2026-11-27" },
]);

// ── Résultats
const rows = parseResults(res);
assert.equal(rows.length, 5, "le top 3 en vignettes et les non-partants sont ignorés");
assert.deepEqual(rows[0], { rank: 1, name: "LAPLANTE Cody", nation: "USA", score: 185, cup: 100 });
assert.equal(rows[2].name, "MAKSYAGIN Viktor Alexander");
assert.equal(rows[3].name, "LOPEZ SOUSA Unai");
assert.equal(rows[4].cup, 0);

// ── Mise à jour complète avec un faux fis-ski.com
const pages = {
  [urls.calendar("FS", "2027")]: cal,
  [urls.calendar("SB", "2027")]: "<html></html>",
  [urls.event("FS", "62853", "2027")]: ev,
  [urls.event("FS", "62854", "2027")]: evRow(19800, "04 Dec", 8010, "Freeski Big Air", "M"),
  [urls.results("FS", "19701")]: res,
  [urls.results("FS", "19548")]: res,
  [urls.results("FS", "19800")]: res,
};
const fakeFetch = async (u) => ({ ok: u in pages, status: u in pages ? 200 : 404, text: async () => pages[u] || "" });
const now = Date.parse("2026-12-04T12:00:00Z");
const snap = await refresh(null, { fetchImpl: fakeFetch, now });
assert.equal(snap.season, "2027");
assert.equal(snap.source, "fis");
assert.equal(Object.keys(snap.races).length, 3);
assert.equal(snap.races["19701"].final, true, "Innsbruck terminé → figé");
assert.equal(snap.races["19800"].final, false, "Beijing en direct → re-vérifié");
assert.equal(snap.races["19800"].rows[0].name, "LAPLANTE Cody");

let calls = 0;
const counting = async (u) => { calls++; return fakeFetch(u); };
await refresh(snap, { fetchImpl: counting, now: now + 60e3 });
assert.ok(calls <= 6, `2e passage léger (${calls} requêtes)`);

let n = 0;
const s3 = await refresh(null, { fetchImpl: async (u) => { n++; return fakeFetch(u); }, now, budget: 3 });
assert.ok(n <= 3, "le budget de requêtes est respecté");
assert.ok(s3.stats.pending > 0);

const down = await refresh(snap, { fetchImpl: async () => ({ ok: false, status: 503, text: async () => "" }), now });
assert.equal(Object.keys(down.races).length, 3, "FIS en panne → données conservées");

console.log("✔ tous les tests du parseur passent");
