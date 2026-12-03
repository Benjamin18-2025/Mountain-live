# ❄️ FREESTYLE//LIVE

Application web qui suit **en direct la Coupe du monde FIS de ski freestyle et de snowboard** dans les disciplines park & pipe : **slopestyle, halfpipe et big air**, hommes et femmes.

- Onglets **Ski freestyle / Snowboard**, puis **Slopestyle / Halfpipe / Big Air** et **Hommes / Femmes**
- Leader du classement en grand, compte à rebours vers la prochaine étape de la discipline
- Panneau **EN DIRECT** qui apparaît tout seul pendant une étape, avec les résultats des finales
- Classement Coupe du monde animé, podium de la dernière manche, force des nations
- Calendrier complet de la saison (avec les Mondiaux de Montafon en mars 2027), fil d'actu et bandeau « FLASH »
- Alertes à l'écran et notifications du navigateur à chaque nouveau résultat
- Thème hivernal : neige qui tombe, aurore boréale, cartes givrées, intro « DROP IN »

## ⚙️ Comment ça se met à jour tout seul

Un **Worker Cloudflare** lit les pages publiques de fis-ski.com (calendrier, étapes, résultats) :

- à chaque visite, si les données ont plus de 4 minutes (90 secondes pendant une étape en direct) ;
- et toutes les 5 minutes grâce à une tâche planifiée (cron).

Les épreuves terminées sont gardées en mémoire, seules les étapes en cours sont relues. La page ouverte se rafraîchit elle-même (toutes les 60 s, toutes les 25 s pendant un direct).

Les classements sont calculés à partir des points Coupe du monde de chaque manche (100 pour une victoire, 80 pour la 2e…).

## 🚀 Mise en ligne (GitHub + Cloudflare)

1. **Crée un nouveau dépôt** sur GitHub (par ex. `freestyle-live`).
2. **Envoie le contenu du zip** à la racine du dépôt : *Add file → Upload files*, glisse **tout ce qu'il y a dans le zip** (`public`, `lib`, `data`, `worker.js`, `wrangler.toml`…), puis *Commit changes*. `wrangler.toml` doit être à la racine du dépôt, pas dans un sous-dossier.
3. Dans Cloudflare : **Workers & Pages → Créer → onglet Workers → Importer un dépôt** (*Import a repository*), choisis le dépôt.
   - Framework : **Aucun**
   - Commande de build : **vide**
   - Commande de déploiement : `npx wrangler deploy`
4. Une fois le déploiement terminé, ouvre `https://freestyle-live.<ton-nom>.workers.dev/api/health`. Tu dois voir `"ok":true` et, après une minute environ, `"source":"fis"`.

Ensuite, chaque modification envoyée sur GitHub est republiée automatiquement.

### ➕ Recommandé : mémoire permanente (KV), 2 minutes

Sans KV, le Worker garde les données en mémoire et dans le cache Cloudflare, mais il peut les perdre et doit alors les relire (il le fait en 2 ou 3 visites). Avec KV, elles sont conservées pour de bon :

1. Cloudflare → **Stockage et bases de données → KV → Créer un espace de noms**, nomme-le `freestyle-live`.
2. Copie son **identifiant** (ID).
3. Dans `wrangler.toml`, enlève les `#` devant les 3 lignes `[[kv_namespaces]]`, `binding` et `id`, puis colle l'identifiant.
4. Envoie le fichier modifié sur GitHub. `/api/health` affichera `"kv":true`.

## 🗂️ Structure

```
worker.js              Worker : API /api/data, cron, fichiers du site
lib/fis.js             lecture des pages fis-ski.com → données JSON
data/seed.json         données de départ (calendrier 2026/27 + résultats d'Innsbruck)
public/                le site : index.html, style.css, app.js, icônes
scripts/build-seed.mjs régénère data/seed.json depuis fis-ski.com
test/parser.test.mjs   tests du lecteur de pages FIS
wrangler.toml          configuration Cloudflare
```

## 🔧 Personnaliser / vérifier

- **Fréquence** : `MAX_AGE` et `MAX_AGE_LIVE` en haut de `worker.js`, `POLL_MS` et `POLL_LIVE_MS` en haut de `public/app.js`, le `cron` dans `wrangler.toml`.
- **Couleurs** : variables CSS en haut de `public/style.css`.
- **Tester en local** : `npm install` puis `npx wrangler dev` → http://localhost:8787
- **Tests** : `node test/parser.test.mjs`
- **Données de départ à jour** (utile en cours de saison) : `node scripts/build-seed.mjs`, puis envoie `data/seed.json` sur GitHub.

## ℹ️ Notes

- fis-ski.com n'a pas d'API publique : l'app lit ses pages web. Si la FIS change la mise en page, le Worker garde les dernières données valides et le site continue de s'afficher ; il faudra alors adapter `lib/fis.js`.
- Le plan gratuit Cloudflare limite chaque mise à jour à 50 requêtes : le Worker en utilise au plus 40 et complète au passage suivant si besoin.
- Les Championnats du monde (Montafon, mars 2027) sont affichés dans le calendrier mais ne comptent pas pour le classement Coupe du monde.
- Projet non officiel, sans lien avec la FIS.
