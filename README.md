# Territoire · Trois-Rivières : gestion du territoire en 3D avec HTML-in-Canvas

> **Démo non officielle.** Ni la Ville de Trois-Rivières ni aucune autre municipalité n'a
> produit, vérifié ou approuvé cette démo. Elle combine des données ouvertes réelles et des
> données simulées, toujours marquées « Simulation » ou « simulé ».

Un outil de gestion du territoire municipal, côté administration : une même scène 3D de
Trois-Rivières où chaque service de la ville est un **environnement**. Le gestionnaire voit les
alertes en arrivant, entre dans un environnement, fait une opération (isoler un bris, planifier le
rinçage d'un secteur, décréter une interdiction de stationner, planifier le retour d'un camion de
collecte, comparer deux zones, dessiner un secteur pour sa valeur foncière), puis passe à un autre
environnement sans que la carte se recharge.

C'est surtout une démonstration de l'API expérimentale **HTML-in-Canvas** (Chrome/Edge) dans un
vrai contexte de gestion : du vrai HTML (boutons, focus clavier, noms pour les lecteurs d'écran)
dessiné **dans** la scène WebGL, posé au sol (codes de zone, secteurs) ou accroché à un camion ou
à une équipe qui roule, masqué par les bâtiments, et présent dans les vidéos exportées. Sans l'API, tout reste utilisable en mode classique
(étiquettes DOM plates).

![Déneigement à 23 h 30 : les zones A et B en vigueur, marquages posés au sol dans la scène](docs/territoire/deneigement-2330-hic.png)

Bilan des possibilités, environnement par environnement : **[CAPABILITIES.md](CAPABILITIES.md)**.
Règles d'emploi de l'API : **[RULES.md](RULES.md)**. Vidéo de la visite (22 s, accueil → Aqueduc →
Déneigement → Collecte → Zonage → Évaluation → rinçage) :
[`public/territoire/visite-hic.webm`](public/territoire/visite-hic.webm).

## Pages

| URL | Page |
|---|---|
| `/` | Accueil : alertes actives, météo réelle, prochains événements, les cinq environnements |
| `/carte/aqueduc` | Vue 3D de l'environnement Aqueduc |
| `/carte/deneigement` | Vue 3D de l'environnement Déneigement |
| `/carte/collecte` | Vue 3D de l'environnement Collecte |
| `/carte/zonage` | Vue 3D de l'environnement Zonage |
| `/carte/evaluation` | Vue de l'environnement Évaluation foncière |
| `/carte/rapports` | Rapports des directions : index, une carte par direction |
| `/carte/rapports/direction-generale`, `/travaux-publics`, `/amenagement`, `/evaluation-finances` | Rapport d'une direction, par-dessus la scène (lisible sans JavaScript) ; tout autre nom : 404 |
| `/a-propos` | Démo non officielle, sources et licences, réel et simulé, constantes de démo, limites connues, crédits |
| `/bench` | Banc de mesures classique vs HTML-in-Canvas (lien discret depuis « À propos ») |

Les vues `/carte/*` partagent une seule scène MapLibre : le sélecteur d'environnement (en bas à
gauche) fait voler la caméra, remplace les couches et les inscriptions, et met l'URL à jour, sans
recharger la carte. Le mode se force par `?mode=classic` ou `?mode=hic`.

**Rendu.** Les pages sont rendues par le serveur à chaque requête : le layout racine est dynamique
(`force-dynamic`), parce qu'il ajoute le jeton d'Origin Trial lu à l'exécution : aucune page n'est
prérendue au build. Les données versionnées passent par des API statiques (`force-static`, générées
au build), servies avec `cache-control: public, max-age=86400` sous une adresse marquée de leur
empreinte (`?v=`) ; la météo, la série et le flux de l'aqueduc restent dynamiques.

## Les cinq environnements

| Environnement | Lot | Ce qu'on y fait | Réel | Simulé |
|---|---|---|---|---|
| **Aqueduc** | 1, 2b | Pressions, qualité, âge, rinçage ; scénario guidé du bris de 14 h (coupe sous la rue, vannes à fermer) ; vue souterraine ; planifier le rinçage unidirectionnel d'un secteur (journée de la campagne, heure de départ) et suivre l'équipe d'étape en étape, vannes fermées et poteau ouvert dans la scène | Tracé des 24 137 conduites ; pour le rinçage, les vannes et les poteaux d'incendie de la Ville et les adresses du RQA | Capteurs, mesures, secteurs, adresses, débits, bris (et ses vannes) ; durées, volumes, débits et baisses de pression du rinçage (règles de démo) |
| **Déneigement** | 1 | Décider l'interdiction de stationner de la nuit par zone (cocher, décider) ; assigner des ressources ; suivre l'avancement | Les 3 zones de stationnement de nuit ; la prévision d'ECCC quand elle annonce de la neige | Feux d'interdiction (inspirés du système de la Ville de Québec), ressources, avancement, neige quand la prévision réelle n'en annonce pas assez |
| **Collecte** | 2a | Suivre les camions de la journée sur les vraies rues, chacun avec sa fiche dans la scène ; ouvrir la fiche d'une tournée (cette semaine et les 8 précédentes) ; optimiser un parcours (heuristique dans un Web Worker) et le comparer au parcours planifié ; rejouer une tournée contre un fantôme ; planifier le retour d'un camion pour un bac oublié ; voir une tournée en retard après une panne ; carte des lenteurs ; carburant et CO₂ estimés ; collecte ralentie le matin après une nuit d'interdiction | Réseau routier (AQréseau) et adresses (RQA) de Trois-Rivières | Camions, secteurs, tournées, parcours, aléas de chaque semaine (dont de rares pannes), bacs par côté de rue (estimés à partir des adresses), bacs oubliés (signalements 311), garage et site de dépôt |
| **Zonage** | 2b | Voir les zones par groupe d'usage, leurs codes posés au sol entre les bâtiments ; ouvrir la fiche d'une zone (ce qui y est construit, indice d'usage « à vérifier ») ; comparer deux zones ; chercher un code | Les 1 665 zones de la Ville ; le rôle 2026 pour ce qui y est construit | Rien : l'indice d'usage est calculé (table CUBF × groupe approximative) |
| **Évaluation foncière** | 2b | Colorer les 52 147 unités du rôle (valeur au m² de terrain, valeur totale, année) ; ouvrir la fiche d'une unité, sa valeur posée sur elle dans la scène ; dessiner un secteur ou un cercle autour du centre : unités, valeur, recettes estimées | Rôle d'évaluation foncière 2026 (MAMH), caviardé ; quartiers de la Ville | Rien : les recettes sont estimées aux taux de démo, sans catégories ni exemptions |

![Collecte à 10 h : les camions sur les vraies rues, chacun suivi par sa fiche HTML dans la scène](docs/territoire/collecte-1000-hic.png)

## Rapports des directions

« Rapports » dans la barre ouvre quatre rapports imprimables, un par direction, calculés dans
l'onglet à partir de la journée simulée et des décisions du visiteur : **Direction générale**
(synthèse d'une page de la ville entière), **Travaux publics** (Aqueduc, Déneigement, Collecte),
**Aménagement et urbanisme** (Zonage) et **Évaluation et finances** (Évaluation foncière). Chacun
couvre la journée de minuit à l'heure simulée de son ouverture (figée ; « Mettre à jour » dès 15 min
d'écart) et donne ses chiffres clés, les décisions du jour, les alertes ouvertes, une **figure prise
dans la scène 3D** (inscriptions rendues dans la scène en HTML-in-Canvas, redessinées sur l'image en
classique), des tableaux avec un bouton « CSV » (sauf la Direction générale, qui n'en a pas), ses
sources et ses limites. « Imprimer / PDF » sort
du papier lettre, avec le pied « Démo non officielle — données ouvertes et simulations » et la période
sur chaque page. La synthèse d'une page de la Direction générale est sa première page imprimée ;
avec une figure prise, la figure commence la page 2 (sans JavaScript, pas de figure : une seule page).
Chaque chiffre dit sa nature (« réel », « estimé », « simulé », « taux de démo » ou « taux saisis »,
« indice ») ; un quartier de moins de 5 unités n'est pas détaillé ; rien n'est conservé, et seules l'heure du
rapport et celle de l'isolement du bris partent au serveur (chiffres de l'aqueduc des Travaux publics),
sans donnée personnelle.
Dans la figure, les étiquettes (boîtes de 184 px) gardent leurs lignes entières ; seul un titre trop long
(« Notre-Dame-des-Sept-Allégresses », un long titre d'alerte) finit par « … », donné en entier dans
les tableaux et la liste des alertes. Détails, constantes et limites : « À propos », section « Rapports ».

![Rapport des Travaux publics à 15 h, bris isolé et rinçage planifié : la figure prise dans la scène, ses 10 secteurs inscrits en HTML-in-Canvas](docs/territoire/rapport-travaux-publics-hic.png)

Preuves : les quatre rapports dans les deux modes (`docs/territoire/rapport-*-{hic,classic}.png`), le
[PDF des Travaux publics](docs/territoire/rapport-travaux-publics.pdf) (page 1 :
[PNG](docs/territoire/rapport-travaux-publics-p1.png)) et un
[CSV d'exemple](docs/territoire/rapport-travaux-publics-secteurs-aqueduc.csv) ; relevé dans la section
`lot3` de `docs/territoire/proofs.json`.

**Horloge commune.** Toute la ville suit une horloge simulée, en heure de Trois-Rivières. Elle part
de la date et de l'heure réelles, et chaque jour rejoue la même journée scénarisée : prévision de
neige à 7 h 30, départ de toutes les tournées de collecte à 7 h (chaque jour, fin de semaine
comprise), décision par défaut de la direction à 10 h si le visiteur n'a pas décidé, bris de
conduite à 14 h, heure conseillée pour décider à 15 h (plus tard, la décision reste possible, avec
une mise en garde), interdiction en vigueur de 23 h à 6 h. La frise de 24 h permet d'aller à
n'importe quelle heure ; les alertes et les états suivent. La date fixe du 24 novembre 2026
(`SCENARIO_DAY`) ne fixe que les tests, le banc et les preuves ; le serveur s'en sert aussi comme
jour de référence pour les chiffres du rapport du bris, les mêmes chaque jour.

Chaque visiteur a son propre état (décisions, scénario), en mémoire dans son onglet, sans base de
données : ce qu'un visiteur décide n'apparaît pas chez les autres.

## Lancer

```bash
npm install
```

```bash
npm run dev
```

Ouvrir <http://localhost:3000/> : HTML-in-Canvas si le navigateur l'active, sinon mode classique.
Aucune base de données ni clé n'est nécessaire. Les conduites, les zones, les feux simulés, les rues
et les tournées de la collecte, les zones de zonage, les unités du rôle, les vannes et les poteaux sont
versionnés dans `data/`. Le serveur appelle en direct la météo d'Environnement Canada ; le
navigateur charge les tuiles OpenFreeMap. Sans JavaScript, l'accueil et chaque vue 3D affichent un
résumé rendu par le serveur.

Sans l'API, la vue reste en mode classique et un bandeau propose « Voir la version HTML-in-Canvas
en vidéo » (la vidéo de la visite) et « Comment l'activer ».

## Données et licences

| Données | Éditeur | Licence | Utilisation | Provenance |
|---|---|---|---|---|
| Conduites d'eau potable | Ville de Trois-Rivières | CC-BY 4.0 | Tracé des conduites (Aqueduc) ; emplacements des feux simulés | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/7ad4ea4e-cfc5-417b-9eb8-6e7f379a8f6e), extrait le 24 nov. 2026 : [data/aqueduc/SOURCE.md](data/aqueduc/SOURCE.md) |
| Stationnement de nuit | Ville de Trois-Rivières | CC-BY 4.0 | Zones A, B et C (Déneigement) | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/63037f5c-f592-4538-89b2-8a850e758b97), extrait le 25 nov. 2026 : [data/territoire/SOURCE.md](data/territoire/SOURCE.md) |
| Météo de la ville (citypageweather) | Environnement et Changement climatique Canada | [Licence du gouvernement ouvert – Canada](https://ouvert.canada.ca/fr/licence-du-gouvernement-ouvert-canada) | Conditions, prévision et neige des 36 h à venir (accueil, Déneigement) | [API GéoMet](https://api.weather.gc.ca/collections/citypageweather-realtime), appelée en direct par le serveur, **sans clé API**, cache de 30 min (un échec est gardé 90 s, les appels simultanés partagent une requête) ; en cas de panne, la dernière prévision reçue, marquée comme telle, sinon « Météo indisponible » et la neige simulée |
| Réseau routier AQréseau (Adresses Québec) | Ministère des Ressources naturelles et des Forêts | CC-BY 4.0 | Rues, classes et noms de rue de la Collecte (6 716 arêtes) | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/adresses-quebec), extrait le 7 déc. 2026 : [data/collecte/SOURCE.md](data/collecte/SOURCE.md) |
| Référentiel québécois des adresses (RQA) | Ministère des Ressources naturelles et des Forêts | CC-BY 4.0 | Adresses de Trois-Rivières, d'où la Collecte estime les bacs de chaque côté de rue | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/referentiel-quebecois-des-adresses), extrait le 7 déc. 2026 : [data/collecte/SOURCE.md](data/collecte/SOURCE.md) |
| Zonage | Ville de Trois-Rivières | CC-BY 4.0 | Les 1 665 zones et leur groupe d'usage (Zonage) | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/zonage-v3r) : [data/zonage/SOURCE.md](data/zonage/SOURCE.md) |
| Rôle d'évaluation foncière du Québec, géoréférencé 2026 | Ministère des Affaires municipales et de l'Habitation | CC-BY 4.0 | Les 52 147 unités de Trois-Rivières (Évaluation ; ce qui est construit dans chaque zone). Rôle caviardé : aucun propriétaire, et la licence interdit la réidentification | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/roles-d-evaluation-fonciere-du-quebec), archive de 573 Mo : [data/evaluation/SOURCE.md](data/evaluation/SOURCE.md) |
| Vannes de réseau | Ville de Trois-Rivières | CC-BY 4.0 | Vannes fermées par le rinçage (Aqueduc). Le scénario du bris garde ses vannes simulées | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/vanne-reseau-v3r) : [data/aqueduc/SOURCE.md](data/aqueduc/SOURCE.md) |
| Poteaux d'incendie | Ville de Trois-Rivières | CC-BY 4.0 | Poteaux ouverts par le rinçage (Aqueduc) | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/poteaux-incendie-v3r) : [data/aqueduc/SOURCE.md](data/aqueduc/SOURCE.md) |
| Quartiers (nom populaire) | Ville de Trois-Rivières | CC-BY 4.0 | Quartier de chaque unité du rôle (recherche, fiche) ; tableaux et figures par quartier des rapports | [Données Québec](https://www.donneesquebec.ca/recherche/dataset/quartier-nom-populaire-v3r) : [data/zonage/SOURCE.md](data/zonage/SOURCE.md) |
| Fond de carte (style « liberty ») | OpenFreeMap, OpenMapTiles, contributeurs OpenStreetMap | ODbL (données OSM) | Rues, bâtiments 3D, noms de lieux | [openfreemap.org](https://openfreemap.org) |

L'attribution est affichée partout où les données apparaissent : contrôle d'attribution de la
carte, légende et fiche du Déneigement, panneau de la Collecte (en version courte), carte météo, crédit des vignettes de
l'accueil, « À propos », et le bandeau de crédits des vidéos exportées (le contrôle de MapLibre est du
DOM, absent du canvas enregistré) :

- « Conduites : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 » ;
- « Zones de stationnement de nuit : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 » ;
- « Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 » ;
- « Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 » ;
- « Zonage : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 » ;
- « Rôle d'évaluation foncière 2026 : ministère des Affaires municipales et de l'Habitation, Données Québec, CC-BY 4.0 » ;
- « Vannes et poteaux d'incendie : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 » (rinçage) ;
- « Météo : Environnement et Changement climatique Canada (Licence du gouvernement ouvert – Canada) » ;
- « Fond de carte : OpenFreeMap / OpenMapTiles / OpenStreetMap ».

Dans le contrôle d'attribution de la carte, faute de place, les deux lignes de la Collecte tiennent en
une : « Réseau routier (AQréseau) et adresses (RQA) : ministère des Ressources naturelles et des Forêts,
CC-BY 4.0 », suivie de « Camions, tournées et bacs : simulation ». Le pied du panneau de la Collecte,
pour laisser voir les tournées du jour, n'en garde qu'une ligne courte : « Simulation · AQréseau et RQA
(MRNF), CC-BY 4.0 ». Les lignes complètes sont dans « À propos » et dans le bandeau de la vidéo de la
visite.

Les conditions d'OpenFreeMap autorisent l'intégration gratuite mais interdisent la collecte
automatisée : le banc, les preuves et les vignettes chargent la carte quelques dizaines de fois,
pas plus (profil Chromium avec cache HTTP).

**Ce qui est simulé.** Dans l'Aqueduc : capteurs, mesures, secteurs, adresses desservies, débits,
vannes et le bris de conduite. Dans le Déneigement : les feux d'interdiction (Trois-Rivières n'en a
pas à notre connaissance), leurs emplacements, les ressources, l'avancement, la décision par
défaut de la direction et la neige de la journée scénarisée quand la prévision réelle n'en
annonce pas. Dans la Collecte : tout sauf les rues et les adresses, c'est-à-dire les camions, les
secteurs, les tournées et leurs parcours, les aléas de chaque semaine (rues fermées, bacs oubliés,
ralentissements, heure de la pause prévue, pannes), les bacs par côté de rue (estimés à partir des
adresses), les signalements de bacs oubliés, le garage et le site de dépôt ; aucun jeu ouvert de
collecte n'a été trouvé. Les
constantes (vitesses, temps d'arrêt, capacités, carburant, CO₂) sont dans « À propos ». Dans le Zonage
et l'Évaluation, rien n'est simulé : l'indice d'usage, les agrégats et les recettes sont calculés et
nommés comme tels (« indice, à vérifier », « estimé », « taux de démo »). Dans le rinçage, la séquence
est calculée sur les vraies conduites, vannes et poteaux ; ses durées, volumes, débits et baisses de
pression sont des valeurs de démo. Le scénario de bris garde ses vannes simulées ; les vannes et poteaux
réels de la Ville servent seulement au rinçage, et le contrôle de chevauchement compare des conduites.
Toutes ces constantes sont dans « À propos ». Pour toute la ville : l'horloge et le déroulé de la
journée scénarisée, rejoué chaque jour, collecte comprise.

## Commandes

Le banc, les preuves et les vignettes visent un serveur de production ; `BASE_URL` vaut
`http://localhost:3300` par défaut :

```bash
npm run build
```

```bash
npx next start -p 3300
```

| Commande | Effet |
|---|---|
| `npm run territoire:data` | Retélécharge les zones de stationnement de nuit, régénère les feux simulés et réécrit `data/territoire/` (dont `SOURCE.md`). Inutile pour lancer la démo. |
| `npm run aqueduc:data` | Retélécharge les conduites et réécrit `data/aqueduc/trois-rivieres.json` et `SOURCE.md` (la section des seuils est conservée). Inutile pour lancer la démo. |
| `npm run collecte:data` | Télécharge AQréseau et le RQA (80 Mo et 1 Go, gardés hors du dépôt dans `COLLECTE_CACHE`), puis réécrit `data/collecte/` : rues et bacs estimés (`rues.json`), zone de nuit de chaque rue, secteurs, parcours, historique (`tournees.json`), résumé lu par les alertes (`resume.json`) et `SOURCE.md`. Une étape seule : `npm run collecte:data -- tournees` (étapes `rues`, `zones`, `secteurs`, `tournees`). Inutile pour lancer la démo. Les navigateurs gardent ces fichiers un jour, sous une adresse marquée de leur empreinte (`?v=`, calculée au démarrage par `next.config.ts`) : après une régénération, relancez `next dev` (ou refaites `npm run build`) pour en obtenir une nouvelle. |
| `npm run reference:data` | Prépare les données du lot 2b, par étapes : `zonage` (zones simplifiées, `data/zonage/zones.json`), `evaluation` (unités du rôle 2026 de Trois-Rivières et index de la recherche, `data/evaluation/`), `rincage` (vannes, poteaux et adresses du RQA par conduite, `data/aqueduc/rincage.json`), `agregats` (ce qui est construit dans chaque zone et son indice d'usage, `data/zonage/construit.json`) ; chacune réécrit son `SOURCE.md`. Une partie : `npm run reference:data -- zonage evaluation` (dans l'ordre donné). Les sources sont téléchargées une fois dans `COLLECTE_CACHE`, hors du dépôt : le rôle géoréférencé du Québec est une archive de **573 Mo** (GeoPackage de 2,8 Go), le RQA 1 Go. Comme pour la Collecte, relancez `next dev` ou refaites `npm run build` après une régénération : l'empreinte `?v=` change. Inutile pour lancer la démo. |
| `npm run thumbs:territoire` | Régénère les cinq vignettes de l'accueil (`public/territoire/mini-*.webp`), vraies captures de la scène à une densité de 2 (Zonage : codes au sol en HTML-in-Canvas ; Évaluation : unités colorées). `ONLY=zonage,evaluation` pour certaines seulement. |
| `npm run proofs:territoire` | Régénère les preuves : `docs/territoire/` (accueil, Aqueduc, Déneigement à 23 h 30, fiche de zone, passage d'un environnement à l'autre, Collecte : camions et fiches, fiche masquée par un immeuble, optimiseur, course fantôme, bacs oubliés, carte des lenteurs ; lot 2b à une densité de 2 : codes de zone masqués par un bâtiment, comparaison de deux zones, valeur d'une unité, secteur dessiné, rinçage planifié, équipe de rinçage ; lot 3 à une densité de 2 : les quatre rapports dans les deux modes, le PDF des Travaux publics et sa page 1, un CSV ; sans l'API, images de la vidéo, `proofs.json`), la vidéo de la visite `public/territoire/visite-hic.webm`, et les preuves détaillées de l'Aqueduc dans `docs/aqueduc/`. Environ 15 min (10 min pour `ONLY=territoire`) ; demande `ffmpeg` et `ffprobe`, et poppler (`pdfinfo`, `pdftotext`, `pdftoppm`, `pdfimages`) pour les PDF des rapports. `ONLY=territoire` ou `ONLY=aqueduc` pour une seule série ; `STEPS=zonage,evaluation,rincage,lot3,visite…` pour quelques preuves : `proofs.json` n'est pas réécrit, sauf les preuves des lots 2b (`zonage`, `evaluation`, `rincage`) et 3 (`lot3`, environ 3 min) relancées, qui y remplacent les anciennes avec leurs images (sections `lot2b` et `lot3`, chacune avec sa `reprise`) ; les autres sections restent telles quelles. `proofs:aqueduc` en est l'alias. |
| `npm run bench:aqueduc` | Banc classique vs HTML-in-Canvas de l'environnement Aqueduc (20, 60, 120 étiquettes ; rotation, caméra immobile, scénario ; vue souterraine). Écrit `bench/results/aqueduc.csv` et `aqueduc-meta.json`, affichés sur `/bench`. Environ 12 min. Variables : `REPEAT`, `TAGS`, `MODES`, `SCALE`, `UNDERGROUND=0`. |
| `npm run bench:aqueduc -- --quick` | Essai rapide du banc (une configuration par mode, phases courtes, environ 40 s) ; écrit dans le dossier temporaire du système, jamais dans `bench/results/`. |

Derrière un proxy TLS, les scripts de données ont besoin de `NODE_EXTRA_CA_CERTS`.

## Tests et vérification

Tests unitaires (journée et horloge, alertes, déneigement, météo, navigation, simulation et
graphe de l'aqueduc, géométrie, export vidéo…) et vérification des types :

```bash
npm test
```

```bash
npm run typecheck
```

Vérification de bout en bout (Chromium de Playwright) contre un serveur de production : accueil
avec et sans JavaScript, cloche des alertes, « À propos », changement d'environnement sans
rechargement, Déneigement (décision, feux, fiche, nuit), panne de la météo, deux modes, vue
souterraine, scénario, Collecte (camions et fiches mobiles, fiche de tournée, optimiseur en worker,
relecture et course fantôme, bacs oubliés et retours, carte des lenteurs, neige de la nuit), Zonage
(codes au sol, fiche, comparaison, recherche), Évaluation (fiche d'une unité, secteur dessiné, cercle
au clavier), rinçage (plan, conflit avec le bris, équipe en route), rapports des directions (sans
JavaScript, arrivée directe, rapport vivant, figure prise dans la scène, impression, CSV), 390 px,
bandeau sans l'API, repli, `/bench` :

```bash
BASE_URL=http://localhost:3300 npx tsx tests/e2e/smoke.ts
```

`ONLY` limite le parcours à certaines de ses fonctions, par leur nom dans `tests/e2e/smoke.ts`
(par exemple `ONLY=zonage,evaluation` ou `ONLY=rincagePlan,rincageRun,aboutPage`). Les rapports :
`rapportsSsr`, `rapportsDirect`, `rapportsLive`, `rapportsFigure`, `rapportsPrint`, `rapportsLater`,
`rapportsBoundary`, `rapportsRincage`, `rapportsNature`. `rapportsPrint` demande poppler (`pdftotext`, `pdftoppm`,
`pdfimages`) : son absence y est un échec ; `RAPPORTS_PDF=dossier` garde ses PDF.

« Aucune erreur console » compte toute exception et toute erreur console de la démo. Une erreur qui
ne vise que le fond de carte externe (`tiles.openfreemap.org` : style, sprites, polices, tuiles, qui
échouent parfois sur le réseau) est dite sur une ligne `NOTE`, non comptée (`tests/e2e/console.ts`) ;
`ONLY=consoleFilter` le montre dans une vraie page.

Un test unitaire, « advance : la vitesse compte… » (`tests/collecte-replay.test.ts`), dépend de
l'horloge réelle : il peut échouer sur une machine très chargée ; il passe quand on le relance seul.

Variables facultatives de captures (`SHOT_HOME`, `SHOT_DN_2330`, `SHOT_NOAPI`…) : voir l'en-tête
de `tests/e2e/smoke.ts`.

## Activer l'API

| Navigateur | Comment |
|---|---|
| Chrome Canary / Dev | `chrome://flags/#canvas-draw-element` → *Enabled*, relancer |
| Ligne de commande (Playwright, CI) | `--enable-blink-features=CanvasDrawElement` |
| Simuler un Chrome **sans** l'API | `--disable-blink-features=CanvasDrawElement` |
| Production | jeton d'Origin Trial : variable d'environnement `HIC_ORIGIN_TRIAL_TOKEN` |

**Jeton d'Origin Trial.** Si `HIC_ORIGIN_TRIAL_TOKEN` est définie à l'exécution, le layout ajoute
`<meta http-equiv="origin-trial" content="…">` à toutes les pages (`src/lib/origin-trial.ts`) ;
sans jeton, rien ne change. Le jeton est lié au domaine d'hébergement : en demander un pour ce
domaine, puis par exemple `docker run -e HIC_ORIGIN_TRIAL_TOKEN=… …` (en local : copier
`.env.example` en `.env`). Aucun jeton n'est fourni ici, et aucune clé ni aucun secret n'est
versionné : toute clé future passera par une variable d'environnement lue côté serveur.

Constat : le Chromium 158 fourni avec Playwright 1.63 expose déjà l'API **sans flag** ;
`--disable-blink-features=CanvasDrawElement` la retire bien. Le banc et les preuves passent tout
de même `--enable-blink-features=CanvasDrawElement` pour rester valables sur les versions où elle
est désactivée par défaut.

Testez sur `localhost`, jamais dans un iframe sandboxé : l'API peut y être détectée sans
transmettre aucun pixel (texture noire). La démo le détecte (lecture de texels après upload) et
bascule en mode classique avec la raison affichée.

## Docker / Coolify

```bash
docker build -t territoire-3d .
```

```bash
docker run -p 3000:3000 territoire-3d
```

Ou, avec le même `Dockerfile` :

```bash
docker compose up --build
```

Image `node:22-alpine`, build standalone, utilisateur non root, `HEALTHCHECK` sur
`/api/aqueduc/series`. Les données versionnées (`data/aqueduc`, `data/territoire`, `data/collecte`,
`data/zonage`, `data/evaluation`, par `outputFileTracingIncludes`), les résultats du banc, les vignettes et la vidéo de
`public/territoire/` y sont inclus. Le conteneur doit pouvoir joindre `api.weather.gc.ca` en
HTTPS pour la météo (sinon « Météo indisponible »). Seule variable, facultative :
`HIC_ORIGIN_TRIAL_TOKEN`. Sur Coolify : déployer le `Dockerfile` et renseigner le jeton si besoin.

## Architecture

- **Routes** (Next.js 16, App Router) : l'accueil `src/app/page.tsx` ; la scène persistante dans
  `src/app/carte/layout.tsx`, qui survit à la navigation entre `/carte/[env]` ; les API
  `src/app/api/aqueduc/*` (réseau, série, flux SSE des capteurs), `src/app/api/territoire/*`
  (zones et feux, météo), `src/app/api/collecte/*` (rues, tournées, résumé), `src/app/api/zonage/*`
  (zones, ce qui y est construit), `src/app/api/evaluation/*` (unités, recherche) et
  `/api/aqueduc/rincage` (campagnes, vannes et poteaux) ; ces API de données sont statiques. Les
  rapports (`src/app/carte/rapports/`) sont rendus par le serveur sans décision, puis refaits par la
  scène avec celles du visiteur ; leur seule API, `/api/rapports/aqueduc` (chiffres des secteurs à
  une heure donnée), est dynamique, sans cache.
- **Rapports** (`src/lib/rapports/`, `src/client/territoire/rapports/`) : modules purs pour les
  chiffres, le journal, les étiquettes et le CSV ; la figure est prise dans la carte persistante
  (couches de l'environnement seules, lecture du canvas pendant un `render`), puis la carte est rendue
  telle quelle.
- **Environnements** (`src/client/territoire/modules/`) : chaque module apporte son cadrage, ses
  couches, ses surfaces HTML-in-Canvas, son panneau, sa fiche et son attribution ; il est monté à
  l'arrivée et démonté sans fuite au départ. Horloge, actions du visiteur et alertes sont communes
  (`src/client/territoire/store.ts`, `src/lib/territoire/`).
- **Collecte** (`src/lib/collecte/`, `src/client/territoire/modules/collecte/`) : graphe des rues,
  simulation des tournées et de leurs aléas, optimiseur (heuristique dans un Web Worker, jamais sur
  le fil principal), relecture sur une horloge propre à la Collecte (l'horloge commune n'est jamais
  déplacée). Les alertes et l'accueil lisent un résumé à part, sans charger les rues.
- **HTML-in-Canvas** (`src/client/hic3d/`) : les inscriptions sont de vrais éléments React montés
  dans le canvas de MapLibre (`content="drawable"`), capturés dans le handler `paint`
  (`texElementSubImage2D`, en **restaurant l'état GL** que MapLibre garde en cache) et dessinés
  par une custom layer en `renderingMode: "3d"` qui partage le **tampon de profondeur** des
  bâtiments. `updateElementGeometry` reçoit une matrice projective 4×4 : le hit testing suit la
  perspective ; des requêtes d'occlusion WebGL2 le complètent (voir CAPABILITIES.md). Une surface
  mobile (la fiche d'un camion) relit sa position à chaque image dessinée et ne redemande une image
  que si elle a bougé d'au moins 0,5 px à l'écran ; son contenu n'est recapturé qu'au plus toutes
  les 2 s, sauf à la sélection (recapture immédiate).
- **Pièges** : dans la custom layer, la matrice à utiliser est
  `defaultProjectionData.mainMatrix` ; le worker de MapLibre 6 est servi tel quel par
  `/maplibre/[file]` (`setWorkerUrl`), Turbopack le réécrivait et relançait le rechargement à
  chaud en boucle.

## Limites connues de l'API (constatées sur Chromium 158)

Détails et mesures dans [RULES.md](RULES.md#pièges-et-écarts-entre-la-documentation-et-le-comportement-réel).

- `captureElementImage()` renvoie un `ElementImage` qui **n'expose pas sa taille** (seulement
  `close()`) : il faut la calculer (`offsetWidth × canvas.width / canvas.clientWidth`).
- La capture est en **pixels du backing store** ; une texture plus petite que la capture donne
  `INVALID_VALUE` et **rien n'est copié** (texture noire, sans exception).
- `texElementSubImage2D` hors d'un paint lève « No cached paint record for element » tant que
  l'élément n'a jamais été peint ; il faut uploader dans le handler `paint`.
- `canvasTransform` de `updateElementGeometry` est en **px CSS** du canvas (et non en pixels
  du backing store), y compris avec un DPR de 2.
- `updateElementGeometry` lève une exception pour un élément qui n'est plus enfant du canvas :
  au démontage d'un environnement, une image peut être dessinée entre le retrait du DOM et le
  nettoyage de la couche ; la couche saute donc les éléments détachés.
- Sans géométrie, tous les enfants `drawable` sont à l'origine du canvas pour le hit testing :
  ils interceptent les clics dans ce coin.
- Le hit testing suit `canvasTransform` mais **ignore la profondeur WebGL** : une surface cachée
  derrière un bâtiment reçoit les clics tant qu'on ne la neutralise pas soi-même.
- `texElementImage2D` (ancienne API d'upload) est absent de Chrome 158, alors que
  `getElementTransform` existe encore à côté de `updateElementGeometry`. Le chemin de repli
  « ancienne API » est codé mais n'a pas pu être exécuté de bout en bout ici.
- Aucune mipmap automatique : les marquages au sol, vus en biais, génèrent les leurs après
  chaque capture.

## Crédits

- Interface revue avec la méthode [unslop](https://github.com/heydamir/unslop) de Damir
  Sokolovsky, licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.fr).
- Icônes de la météo : tracés de [Lucide](https://lucide.dev), licence
  [ISC](https://github.com/lucide-icons/lucide/blob/main/LICENSE) (© Lucide Contributors, et
  © Cole Bemis pour les parties issues de Feather, licence MIT), selon les codes d'icônes d'ECCC ;
  avis de droit d'auteur et de permission complets dans [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Polices Inter et JetBrains Mono (paquets Fontsource), licence SIL Open Font License.
