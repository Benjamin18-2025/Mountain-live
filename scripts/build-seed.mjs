// Régénère data/seed.json depuis fis-ski.com, sans limite de requêtes.
// Utile en cours de saison pour que le site démarre avec des données à jour :
//   node scripts/build-seed.mjs     (Node 18+)
import { readFile, writeFile } from "node:fs/promises";
import { refresh } from "../lib/fis.js";

const FILE = new URL("../data/seed.json", import.meta.url);
let prev = null;
try { prev = JSON.parse(await readFile(FILE, "utf8")); } catch {}

let snap = prev;
for (let pass = 1; pass <= 6; pass++) {
  snap = await refresh(snap, { budget: 200, log: (...a) => console.log("  ⚠", ...a) });
  console.log(`passe ${pass} : ${snap.stats.ok} pages lues, ${snap.stats.failed} erreurs`);
  if (!snap.stats.pending || !snap.stats.ok) break;
}
if (!snap.stats.ok) { console.log("FIS injoignable : seed inchangé."); process.exit(1); }
snap.source = "seed";
const out = JSON.stringify(snap, null, 1) + "\n";
await writeFile(FILE, out);
await writeFile(new URL("../public/data/seed.json", import.meta.url), out);
console.log(`✔ data/seed.json : ${Object.keys(snap.races).length} épreuves`);
