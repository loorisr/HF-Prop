# Revue de code — bugs et améliorations

## Revue du 2026-12-23

Cette revue couvre aussi le code ITU de `engine/vendor/`, exclu de la précédente.

| Point | État | Problème et correctif |
|---|---|---|
| B.1 | ✅ | 🔴 **SSN automatique environ 1,7 fois trop élevé** (`solar.js`). La NOAA publie le SSN en version 2, les cartes ITU attendent la version 1. Conversion `v1 = v2 × 0,6` (Rec. ITU-R P.371-9, annexe 1, éq. 2). En mode manuel, une note rappelle l'échelle attendue ; les SSN déjà enregistrés ou présents dans un lien partagé ne sont pas convertis. Pour décembre 2026 : 49 au lieu de 81, soit une MUF 12 à 19 % plus basse en moyenne sur 4 trajets depuis Paris. |
| B.2 | ✅ | 🟠 **Mois saisi à la main non validé** (`app.js`) dans les navigateurs sans sélecteur de mois : « 12/2026 » provoquait une erreur. Voir `parseMonth()`. |
| B.3 | ✅ | 🟠 **Curseur d'heure et limite de `replaceState()`** : Safari lève une exception après 100 appels en 30 s, ce qui interrompait la mise à jour. L'URL est écrite au plus toutes les 400 ms. |
| B.4 | ✅ | 🟠 **Point épinglé** : le message « grid ready » remplaçait ses valeurs après chaque calcul. |
| B.5 | ✅ | 🟠 **Interpolation inversée au sud et à l'ouest dans le code ITU** (foF2 et M(3000)F2, jusqu'à 0,5 MHz sur foF2, saut à chaque maille de 1,5°). Corrigé dans `engine/fast/CalculateCPParameters.c`, `vendor/` reste intact. À signaler à l'ITU. |
| B.6 | ✅ | 🟠 **Puissance inférieure à 1 W** : ramenée à 1 W sans avertissement par le moteur (limite de `ValidatePath()`). Désormais prise en compte à partir de 10 mW (WSPR à 0,2 W). |

### Temps de calcul

- `engine/fast/` : champ magnétique calculé une fois par point au lieu de 24, points de
  contrôle partagés entre les heures et les bandes. Résultats identiques au bit près au
  code ITU (`tests/compare.mjs`), hors correctif B.5.
- Cache de grilles en tableaux plats (`GridStore`) au lieu d'une `Map` à clés texte.
- Dessin des tuiles accéléré et réparti sur plusieurs images.

Dans Chromium avec 3 workers, sur écran haute densité : carte 1,5° en 1,3 s au lieu de
6,4 s, carte 0,75° en 2,9 s au lieu de 19,4 s.

### Compilation

Le build est reproductible (ordre des fichiers et horodatage fixés), et la CI vérifie que
`p533.wasm` correspond aux sources. README, CI et binaire utilisent tous wasi-sdk 35.

### Non corrigé

`FindfoE()` (`vendor/CalculateCPParameters.c:495`) teste `lat < 72.5622°` au lieu de
`lat < -72.5622°` pour la nuit polaire australe. Le cas s'applique donc presque partout la
nuit de mai à juillet. Effet mesuré négligeable (MUF : 0,1 MHz au plus ; fiabilité sur
40 m : 3 points au plus) : à signaler à l'ITU.

---

# Revue du 2026-12-12

Revue du 2026-12-12 (commit `23c51cf`). Tout le code du projet a été relu
(`web/js/*`, `engine/ohp.c`, `engine/build.sh`, `scripts/`, `tests/`, workflows),
mais pas le code ITU de `engine/vendor/`. `node tests/smoke.mjs` passe.

Légende : 🔴 bug réel · 🟠 bug mineur / cas limite · 🔵 amélioration · ✅ corrigé

---

## État des correctifs — 2026-12-12

Tous les bugs de la section 1 sont corrigés, ainsi que les améliorations
rapides de la section 2. Le moteur WASM a été reconstruit avec wasi-sdk 34
(`web/engine/p533.wasm`).

| Point | État | Correctif appliqué |
|---|---|---|
| 1.1 | ✅ | `worker.js` : `enginePromise` remis à `null` après un échec de chargement. |
| 1.2 | ✅ | `engine.js` remet `month = 0` avant décodage ; `ohp.c` met `month_loaded = -1` ; `worker.js` invalide `cfgKey` si la configuration échoue. |
| 1.3 | ✅ | `ohp_ion_size()` exporté et taille vérifiée avant écriture dans le tas ; mois borné à 1–12 côté C. |
| 1.4 | ✅ | `deviceMemory` absent (Firefox/Safari) n’est plus confondu avec 4 Go. |
| 1.5 | ✅ | Écoute de `hashchange` : le lien collé est relu et appliqué via `setView()`. |
| 1.6 | ✅ | `applyHash()` force `ssnAuto = !h.get('ssn')` dès qu’un hash est présent. |
| 1.7 | ✅ | `subsolar()` gère les heures décimales sans troncature ; terminator dessiné à `state.hour` et année de `state.ym` utilisée. |
| 1.8 | ✅ | `toLocator()` borne 180°/90° ; `setPos()` normalise la longitude ; `JN1812` est rejeté. |
| 1.9 | ✅ | HUD `→ —` quand le FOT est absent ; message explicite au-delà de ±84°. |
| 1.10 | ✅ | Progression calculée sur la grille finale uniquement (points présents dans le cache), plus de double comptage. |
| 1.11 | ✅ | Cache NOAA partiel limité à 15 min ; `lastObs` inutilisé supprimé. |
| 1.12 | ✅ | Invalidation de la grille par clé, `renderMapFromCache()` dans `setView()`, couleur de `gcLine` mise à jour au changement de thème. |

### Améliorations traitées

- ✅ **Calcul en double au démarrage** : `refreshSsn()` ne relance path/carte que si le SSN arrondi change.
- ✅ **Cache de données versionné** : hash des fichiers généré par `scripts/pack_data.py` dans `web/js/data-version.js`, cache `hfprop-data-<hash>`, purge des anciens caches au démarrage.
- ✅ **Worker planté** : terminaison et recréation du worker, gestion de `onmessageerror`.
- ✅ **Thème** : bascule de la classe `map-dark` sans recréer la couche OSM.
- ✅ **Bornes SSN** : 1–311 partout (UI, `engineCfg`, moteur).
- ✅ **Accessibilité** : onglets au clavier, heatmap focalisable avec navigation aux flèches, `aria-live` sur le HUD et le résumé.
- ✅ **Nettoyage HTML** : lignes vides supprimées dans `index.html`.
- ✅ **Tests et CI** : `tests/unit.mjs`, assertions dans `tests/smoke.mjs`, tests lancés par `pages.yml` et par `build-engine.yml` (déclenché aussi sur les PR touchant `engine/`).

### Non traité (évolutions plus lourdes de la section 2)

- Refonte mémoire du cache de grilles (Map → `Float32Array` + bitmap).
- Préchargement du mois suivant en arrière-plan.
- PWA / service worker.
- Affichage OPMUF, modes numériques `DIGITAL`, long path, graphique de gain d’antenne.

Fichiers principaux modifiés : `engine/ohp.c`, `web/engine/p533.wasm`,
`web/js/{app,engine,worker,pool,geo,solar,charts}.js`, `web/index.html`,
`scripts/pack_data.py`, `tests/{unit,smoke}.mjs`, workflows CI, `README.md`.

### Vérification des correctifs (commit `9b5bac8`)

Relecture complète du diff des correctifs :

- `node tests/unit.mjs` et `node tests/smoke.mjs` passent.
- `p533.wasm` recompilé avec wasi-sdk 34 : binaire identique octet pour octet
  au fichier commité, donc synchronisé avec `engine/ohp.c` (export `ohp_ion_size`).
- `DATA_VERSION` (`2e88970526e3`) correspond bien au hash des fichiers de `web/data/`.

Deux régressions introduites par les correctifs ont été corrigées :

| Point | État | Problème et correctif |
|---|---|---|
| R.1 | ✅ | 🔴 **Boucle infinie de recréation des workers** (`pool.js`). `_crash()` recréait un worker immédiatement. Si le module `worker.js` ne se charge pas (hors ligne, 404), le nouveau worker plante aussitôt, et ainsi de suite, même sans tâche en attente : création de workers et requêtes réseau sans fin. **Correctif :** recréation paresseuse dans `_pump()`, seulement quand des tâches attendent et que le pool est sous sa taille cible. Chaque échec de chargement rejette une tâche, donc les tentatives sont bornées par la file. `pool.size` renvoie la taille cible. |
| R.2 | ✅ | 🟠 **Perte du focus clavier dans la heatmap** (`charts.js`). Entrée/Espace choisit l'heure, ce qui redessine la heatmap : le focus retombait sur `<body>`. Il y avait aussi 13 arrêts de tabulation (un par bande) au lieu d'un seul pour un *roving tabindex*. **Correctif :** la cellule qui a le focus est retrouvée et refocalisée après le redessin, et il n'y a qu'un seul `tabindex="0"`. |

À noter (comportement voulu, pas un bug) : comme la grille affichée est
maintenant invalidée dès que sa clé ne correspond plus (point 1.12), la carte
devient transparente pendant le recalcul, y compris quand on fait glisser le
curseur d'heure. Avant, l'ancienne carte restait affichée, avec des valeurs périmées.

---

## 1. Bugs

### ✅ 1.1 Un worker reste cassé pour toujours si le moteur ne se charge pas
`web/js/worker.js:29`

```js
const eng = await (enginePromise ||= createEngine({ fetchBytes }));
```

Si `createEngine` échoue une fois (coupure réseau sur `p533.wasm` ou
`P1239-3.txt.gz`, erreur HTTP transitoire), `enginePromise` garde une promesse
rejetée, qui reste « truthy ». Toutes les tâches suivantes de ce worker échouent
alors avec la même erreur jusqu'au rechargement de la page.

**Correctif :** remettre `enginePromise = null` en cas d'échec :
```js
enginePromise ||= createEngine({ fetchBytes }).catch((e) => { enginePromise = null; throw e; });
```

### ✅ 1.2 Données d'un mois mélangées à celles d'un autre si `loadMonth` échoue à mi-parcours
`web/js/engine.js:50-64`, `engine/ohp.c:220-244`

`ohp_load_month()` écrase d'abord `foF2`/`M3kF2` avec le nouveau mois, puis lit
`COEFFmmW.txt`. Si cette lecture échoue, la fonction renvoie une erreur, mais les
tableaux ionosphériques contiennent déjà le nouveau mois alors que la variable JS
`month` garde l'ancien. Au prochain appel avec l'ancien mois,
`if (m === month) return;` ne fait rien : les calculs utilisent l'ionosphère du
mauvais mois avec le bruit de l'ancien.

**Correctif :** mettre `month = 0` avant de décoder (côté JS), et/ou
`month_loaded = -1` au début de `ohp_load_month` (côté C).

### ✅ 1.3 Pas de contrôle de taille du buffer ionosphère (écriture hors limites dans le tas WASM)
`web/js/engine.js:58-59`

```js
new Uint8Array(X.memory.buffer, ptr, ion.length).set(ion);
```

Le buffer alloué fait `NION*4` octets. Si un fichier `ionMM.pk.gz` est plus grand
(mauvais re-pack, réponse HTML d'erreur servie avec un code 200 par un proxy…),
l'écriture déborde sur le reste du tas sans erreur. S'il est plus petit, la fin du
mois précédent est décodée en silence.

**Correctif :** `if (ion.length !== 24*241*121*2*4) throw new Error('bad ion file');`
(exporter la taille depuis le C, par exemple avec `ohp_ion_size()`, serait encore mieux).
Ajouter aussi un contrôle `1 <= month <= 12` dans `ohp_load_month`.

### ✅ 1.4 Pool limité à 3 workers sur Firefox et Safari, même sur un PC à 16 cœurs
`web/js/pool.js:6-9`

```js
const mem = navigator.deviceMemory || 4;
n = Math.min(n, mobile || mem <= 4 ? 3 : 6);
```

`navigator.deviceMemory` n'existe que dans Chromium. Ailleurs, la valeur par
défaut de 4 tombe dans le cas `mem <= 4`, donc 3 workers. Sur un PC de bureau
sous Firefox ou Safari, la carte se calcule environ 2× moins vite que possible.

**Correctif :** distinguer « inconnu » de « petit » :
```js
const mem = navigator.deviceMemory; // undefined hors Chromium
const small = mobile || (mem !== undefined && mem <= 4);
n = Math.min(n, small ? 3 : 6);
```

### ✅ 1.5 Coller un lien partagé dans un onglet déjà ouvert n'a aucun effet
`web/js/app.js:76-89`

L'état n'est lu depuis le hash (`#tx=…&rx=…`) qu'au démarrage. Quand seul le hash
change (lien collé dans la barre d'adresse du même onglet), la page ne se recharge
pas et rien ne se passe.

**Correctif :** écouter `hashchange` et ignorer les changements faits par
`saveState()`. `replaceState` ne déclenche pas `hashchange`, donc il n'y a pas de
boucle. Il suffit de relire l'état, puis d'appeler `syncInputs()`,
`updateGeometry()` et `schedule(['path','map'])`.

### ✅ 1.6 Un lien partagé sans `ssn` hérite du SSN manuel du destinataire
`web/js/app.js:77-86`

Le hash est fusionné par-dessus `localStorage`. `ssnAuto` ne passe à `false` que si
`ssn` est présent dans le hash. Si le lien n'a pas de `ssn` (expéditeur en mode
Auto), le destinataire garde son `ssnAuto=false` et son SSN manuel. La prédiction
affichée n'est donc pas celle qui a été partagée.

**Correctif :** quand un hash est présent, faire `s.ssnAuto = !h.get('ssn')`.

### ✅ 1.7 Le terminateur jour/nuit est décalé par rapport à l'heure du calcul (à vérifier)
`web/js/app.js:247`, `engine/ohp.c:324`, `web/js/geo.js:83`

- Le moteur reçoit `path.hour = utc_hour - 1`, et le code ITU s'en sert directement
  comme heure décimale pour la position du soleil (`SolarParameters(…, (double)path->hour)`).
- La carte dessine la nuit à `state.hour + 0.5`.

Pour « 17:00 », la zone de nuit dessinée correspond donc à 17h30, alors que le
calcul ITU travaille sur l'indice 16 (« heure se terminant à 17 h »). L'écart va
de 30 min à 1 h 30. Il faut trancher sur la convention voulue et aligner les deux.
Le plus simple : `nightPolygon(month, state.hour)`.

`subsolar()` utilise aussi l'année courante au lieu de l'année choisie dans
`state.ym`. L'effet est négligeable, mais il suffit de passer `year`.

### ✅ 1.8 Locator invalide à la longitude 180° ou la latitude 90°
`web/js/geo.js:6-18`

`toLocator(0, 180)` renvoie `"SJ…"` (la lettre `S` est hors de la plage A–R des
champs). `parsePosition("0, 180")` est accepté, et `setPos` ne ramène pas la
longitude dans l'intervalle (seul `fixLon` le fait, pour les clics).

**Correctif :** borner `x` à `< 360` et `y` à `< 180` (par exemple
`Math.min(x, 359.9999)`), ou appliquer `fixLon` dans `setPos`.

`parsePosition` accepte aussi `"JN1812"` (sous-carré numérique sans lettres) et
ignore en silence les deux derniers chiffres. Il faudrait rejeter ce cas.

### ✅ 1.9 Le HUD de la carte affiche « below 160m » quand il n'y a pas de donnée
`web/js/app.js:622-623`

Si `v.fot` vaut `NaN` (point sans résultat), `bestBandBelow(NaN)` renvoie `null`
et le HUD affiche `FOT — MHz → below 160m`. Il faudrait afficher `→ —`, ou rien.

Toujours dans `hudAt`, à la ligne 616 : au-delà de ±84° on fait `return` sans
mettre à jour le HUD, qui garde la valeur du dernier point survolé.

### ✅ 1.10 La barre de progression finit vers 94 % puis disparaît
`web/js/app.js:533` et `554`

`total` additionne la taille de tous les niveaux (12°+6°+3°+1,5° = 36 150 points),
alors que chaque niveau réutilise les points du niveau précédent. La formule
`done + (taille du niveau − manquants)` compte en double les points déjà calculés,
et la barre saute à chaque changement de niveau.

**Correctif :** prendre `total = taille de la grille finale` et
`progress = (points de la grille finale présents dans le cache) / total`.

### ✅ 1.11 Cache SSN figé 12 h sur un résultat partiel
`web/js/solar.js:28-47`

Si l'un des deux appels NOAA échoue (par exemple `predicted` en erreur et
`observed` OK), la table partielle est quand même mise en cache 12 h. Les mois
futurs prennent alors le dernier SSN observé et sont affichés comme tels, sans
nouvelle tentative.

**Correctif :** ne mettre en cache que si les deux requêtes ont réussi, ou garder
une durée de cache courte (≈15 min) pour un résultat partiel.

`lastObs` est calculé et stocké mais n'est jamais lu. On peut le supprimer, ou
s'en servir pour afficher « dernier observé : … ».

### ✅ 1.12 Petits décalages d'état transitoires sur la carte
- Dans `setView('map')` (`app.js:341`), `coverage.addTo(map)` redessine avec un
  `mapScale` qui peut être périmé (mode, thème ou style changé pendant qu'on était
  sur l'onglet Path), jusqu'à la fin de `computeMap`. Appeler `renderMapFromCache()`
  à cet endroit règle le problème.
- Quand on change de bande (`map-band`), le HUD et les nouvelles tuiles (au pan)
  affichent le nom de la nouvelle bande sur les valeurs de l'ancienne grille,
  jusqu'à l'arrivée du premier niveau à 12°.
- La couleur de `gcLine` (`app.js:175`) est lue une seule fois au chargement et ne
  suit pas le passage clair/sombre.

---

## 2. Améliorations

### Performance

- 🔵 **Calcul en double au démarrage et au changement de mois.** `refreshSsn()`
  appelle `afterChange(['path','map'])` même quand le SSN n'a pas changé. Au
  premier chargement (sans cache NOAA), on calcule avec l'ancien SSN puis une
  seconde fois après la réponse. Il faudrait ne relancer le calcul que si
  `Math.round(r.ssn) !== state.ssn`.
- 🔵 **Mémoire du cache de grilles** (`app.js:505`). Chaque point est stocké dans
  une `Map` avec une clé texte `"lat,lon"` et un objet `subarray`. À 0,75°, cela
  fait environ 108 000 entrées par configuration, soit plusieurs dizaines de Mo
  pour les 6 configurations. Une seule `Float32Array` par configuration, indexée
  sur la grille la plus fine (remplie de `NaN`) avec un bitmap « calculé »,
  diviserait la mémoire par environ 10 et supprimerait les `toFixed(2)` dans les
  boucles.
- 🔵 **`setTiles()` au changement de thème** (`app.js:158`) recrée toute la
  couche OSM, ce qui recharge les tuiles. Basculer seulement la classe
  `map-dark` suffit.
- 🔵 **Précharger le mois suivant** en arrière-plan, et ne télécharger que le
  mois choisi quand on fait défiler les mois.

### Robustesse et données

- 🔵 **Invalidation du cache de données.** Le nom de cache `hfprop-data-v1` est
  en dur à deux endroits (`app.js:400`, `worker.js:5`) et n'est jamais purgé. Si
  les fichiers `ionMM.pk.gz` sont re-packés, les visiteurs garderont les anciens
  pour toujours, et un format incompatible déclencherait le bug 1.3. Il faudrait
  partager une constante versionnée (par exemple un hash des données généré par
  `pack_data.py`) et supprimer les anciens caches au démarrage.
- 🔵 **Worker planté** (`pool.js:69`). `_crash` remet le worker dans la liste
  `idle`. Si le module ne se charge pas, ou si le WASM est corrompu après un trap,
  il restera en échec. Il vaudrait mieux le terminer et en recréer un, et gérer
  aussi `onmessageerror`.
- 🔵 **Mode hors ligne (PWA).** Le site est 100 % statique et les données sont déjà
  dans Cache Storage. Un petit service worker (avec `index.html`, JS, CSS,
  `p533.wasm` et Leaflet) plus un manifest rendraient l'app utilisable hors ligne
  et installable, ce qui est utile en portable ou en expédition.
- 🔵 **Bornes SSN incohérentes.** L'UI limite à 1–300 (`app.js:110`, `engineCfg`),
  le moteur accepte 1–311 (`ohp.c:257`). Il faut aligner les deux.

### Modèle et affichage

- 🔵 **MUF opérationnelle.** Le moteur renvoie `OPMUF`/`OPMUF90`, mais l'app
  affiche les MUF de base `MUF50`/`MUF90` (`ohp.c:331-332`). P.533 définit la MUF
  opérationnelle comme valeur de référence pour l'exploitation. On pourrait
  proposer les deux, ou au minimum préciser « MUF de base » dans les libellés.
- 🔵 **Modes numériques.** `Modulation = ANALOG` est utilisé partout. P.533 a un
  mode `DIGITAL` (paramètres `A`, `TW`, `FW`, `T0`, `F0`) qui tient compte de la
  dispersion temps/fréquence. Ce serait plus juste pour RTTY, PSK ou FreeDV, au
  moins en option.
- 🔵 **Long path.** `SorL` est fixé à `SHORTPATH`. Un bouton « long path » sur
  l'onglet Path serait simple à ajouter et utile pour le DX.
- 🔵 **Affichage du gain d'antenne.** Le worker gère déjà une tâche `antenna`
  (profil en élévation) que l'UI n'utilise pas. Un petit graphique du diagramme
  vertical aiderait à comprendre l'effet de la hauteur.
- 🔵 **Accessibilité.** Les onglets ont `role="tab"` sans `aria-controls` ni
  navigation au clavier (flèches). Les cellules de la heatmap ne sont pas
  focalisables (pas de `tabindex`, pas de sélection au clavier). Il faut aussi
  ajouter `aria-live` sur `#hud-text` et `#path-summary`.
- 🔵 **Nettoyage HTML.** Il reste plusieurs lignes vides entre les fieldsets dans
  `index.html`, avant `<!-- Map settings -->`.

### Tests et CI

- 🔵 **`tests/smoke.mjs` ne vérifie rien.** Il affiche des valeurs mais ne vérifie
  rien. Il faudrait ajouter des assertions avec des valeurs de référence
  (ITURHFProp natif sur 2 ou 3 trajets), avec une tolérance, pour que les
  régressions moteur ou de re-pack se voient.
- 🔵 **Tests unitaires JS** (Node, sans dépendance) pour `toLocator` et
  `parsePosition` (aller-retour, bords ±180/±90), `normalize`, `sample`
  (antiméridien, `NaN`) et `makeGrid` (chaque `MAP_RES` divise bien 168 et 360).
- 🔵 **CI.** `pages.yml` déploie sans lancer de test. Il faudrait ajouter une étape
  `node tests/smoke.mjs` avant le déploiement. `build-engine.yml` est manuel : un
  job sur les PR qui touchent `engine/` pourrait reconstruire et comparer le hash
  du `.wasm` committé, pour éviter un binaire désynchronisé des sources.

---

## Priorités suggérées

1. 1.1, 1.2, 1.3 : robustesse du worker et du moteur (petits correctifs, gros effet).
2. 1.4 : nombre de workers sur Firefox et Safari (gain de vitesse immédiat).
3. Cache de données versionné, puis 1.5 et 1.6 (liens partagés).
4. 1.7 : trancher la convention horaire.
5. Le reste, selon le temps disponible.

✅ Ces priorités ont été traitées (voir « État des correctifs » en tête de document).
