# Source des données de la collecte

## Réseau routier (réel)

- **Jeu de données** : AQréseau (gamme Adresses Québec), ministère des Ressources naturelles et des Forêts
- **Page** : https://www.donneesquebec.ca/recherche/dataset/adresses-quebec
- **Fichier téléchargé** : https://diffusion.mern.gouv.qc.ca/Diffusion/RGQ/Vectoriel/Carte_Topo/Local/AQReseau/OGC(GPKG)/AQreseau_GPKG.zip (table `AQ_ROUTES`, version AQ20261201)
- **Licence** : CC-BY 4.0 (attribution : « Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »)
- **Extraction** : 2026-12-07, par `npm run collecte:data` (archives gardées hors du dépôt, dans `COLLECTE_CACHE`)
- **Champs conservés** : `IdRte` (identifiant du segment), `NomRte` (nom de la rue), `ClsRte` (classe de route), `CaractRte` (caractéristique), géométrie (MTQ Lambert, EPSG:3798, reprojetée en WGS84 et arrondie à 5 décimales).
- **Classes** : Locale et accès aux ressources → `local` ; Collectrice municipale, Collectrice, Collectrice de transit → `collectrice` ; Artère, Régionale, Nationale → `artere`. Autoroutes, rues piétonnes, segments sans classe, bretelles, voies de desserte, routes fermées, projetées, privées et autres aménagements spéciaux sont écartés.
- **Sens uniques** : AQréseau ne porte pas le sens de circulation. Toutes les rues sont donc à double sens, sauf les carrefours giratoires, parcourus dans le sens antihoraire (déduit de leur géométrie).
- **Périmètre** : segments qui portent des adresses de Trois-Rivières (code municipal 37067), segments à moins de 400 m d'une de ces adresses qui les relient, sans les culs-de-sac sans adresse, puis la plus grande composante fortement connexe.
- **Résultat** : 6716 arêtes (5005 locales, 785 collectrices, 926 artères ; 32 dans des giratoires), 4696 nœuds, 1014.9 km.

## Adresses (réelles) et bacs par côté de rue (estimation, simulation)

- **Jeu de données** : Référentiel québécois des adresses (RQA), ministère des Ressources naturelles et des Forêts
- **Page** : https://www.donneesquebec.ca/recherche/dataset/referentiel-quebecois-des-adresses
- **Fichier téléchargé** : https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/GPKG/RQA_GPKG.zip (table `RQA`, diffusion du 2026-12-01)
- **Licence** : CC-BY 4.0 (attribution : « Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »)
- **Champs lus** : `code_municipalite` (37067), `etat` (« Certifiée »), `date_fin` (vide), `seqodo` (rue), `numero_municipal` et `numero_municipal_suffixe` (numéro civique), `identifiant_reseau_routier` et `cote_route` (segment et côté), `longitude` et `latitude`. Aucun champ n'est conservé dans les données servies, seulement des comptes par côté de rue.
- **Rattachement** : chaque adresse va d'abord au segment et au côté que le RQA lui donne (`identifiant_reseau_routier`, `cote_route` : G gauche, D droite, dans le sens de numérisation du segment) : 93547 adresses sur 93577. Quand ce lien manque ou vise un segment hors du réseau retenu, l'adresse va au segment retenu le plus proche à moins de 40 m, du côté où elle se trouve : 0 adresses. Les 30 autres sont écartées. Contrôle : sur 93577 liens lus, le côté du RQA est aussi le côté géométrique de l'adresse dans 93572 cas ; 10157 de ces adresses sont à plus de 40 m de leur segment (retrait, grand terrain) et comptent quand même.
- **Bacs (simulation)** : les bacs par côté sont une **estimation** tirée des points d'adresse du RQA, et non des tranches d'adresses d'AQréseau (qui n'en porte pas). Nombre de numéros civiques distincts du côté (rue, numéro, suffixe ; les logements d'un même numéro comptent pour un), divisé par 1,6 pour les immeubles à plusieurs logements qui partagent des bacs, puis arrondi. Une artère n'a de bacs que du côté où elle porte des adresses.
- **Résultat** : 62602 numéros civiques distincts rattachés au réseau retenu ; 40012 bacs estimés.

## Secteurs et tournées (simulation)

- **Fichier** : `tournees.json`, produit par `npm run collecte:data -- secteurs` à partir de `rues.json` (extraction du 2026-12-07).
- **Jeux de jours** : les rues résidentielles (celles qui ont des bacs) sont partagées en 5 régions, une par jour de lundi à vendredi, d'ouest en est. Chaque région est partagée en 10 tournées d'ordures (chargement arrière, chaque semaine). Pour le recyclage (bras automatisé, aux deux semaines), elle est coupée en deux moitiés, semaines ISO paires et impaires, chacune partagée en 5 tournées. La fin de semaine reprend lundi et mardi.
- **Partage** : croissance de régions équilibrée depuis des germes éloignés par le réseau, appliquée récursivement, sur le temps de service estimé (bacs × temps d'arrêt, plus les passages qui servent à 15 km/h) ; chaque tournée est à ±15 % de la moyenne de son jeu, et les tournées rurales ont donc moins de bacs. 98 tournées sur 100 sont d'un seul tenant par leurs rues et les rues sans bacs ; les autres comptent au plus 4 morceaux, reliés par les rues d'une tournée voisine.
- **Sites (simulés)** : « Garage municipal (simulé) » et « Site de dépôt (simulé) », placés dans des zones industrielles plausibles et rattachés au nœud le plus proche. Ce ne sont pas les emplacements réels.

Durée planifiée : parcours de proche en proche (simulation du parcours de la Ville), roulage à vide, service, virages, trajets au site de dépôt et 12 min sur place compris.

| Jour | Matière | Semaines | Tournées | Bacs par tournée | Service estimé | Écart max. du service à la moyenne | Km de rues | Durée planifiée |
|---|---|---|---|---|---|---|---|---|
| lundi | ordures | toutes | 10 | 496 à 892 | 4,4 à 4,7 h | 4,3 % | 15,8 à 35,5 | 6,1 à 7,3 h |
| mardi | ordures | toutes | 10 | 472 à 921 | 4,5 à 4,7 h | 2,3 % | 13,3 à 30,6 | 5,9 à 7,3 h |
| mercredi | ordures | toutes | 10 | 798 à 967 | 4,5 à 4,6 h | 1,7 % | 10,0 à 20,2 | 6,2 à 6,7 h |
| jeudi | ordures | toutes | 10 | 519 à 854 | 4,5 à 4,6 h | 1,9 % | 17,5 à 28,9 | 6,7 à 7,8 h |
| vendredi | ordures | toutes | 10 | 599 à 990 | 4,5 à 4,6 h | 0,9 % | 10,0 à 25,1 | 6,5 à 7,6 h |
| lundi | recyclage | paires | 5 | 443 à 716 | 4,4 à 4,4 h | 0,8 % | 20,7 à 29,7 | 6,3 à 7,5 h |
| lundi | recyclage | impaires | 5 | 857 à 963 | 4,4 à 4,5 h | 1,4 % | 17,1 à 18,3 | 5,8 à 6,4 h |
| mardi | recyclage | paires | 5 | 436 à 949 | 4,1 à 4,2 h | 0,4 % | 14,2 à 29,1 | 5,6 à 6,3 h |
| mardi | recyclage | impaires | 5 | 763 à 975 | 4,1 à 4,2 h | 2,5 % | 15,0 à 20,8 | 5,7 à 6,1 h |
| mercredi | recyclage | paires | 5 | 707 à 1048 | 3,9 à 3,9 h | 0,9 % | 11,0 à 18,6 | 5,2 à 5,6 h |
| mercredi | recyclage | impaires | 5 | 725 à 1014 | 3,9 à 3,9 h | 0,5 % | 12,6 à 21,8 | 5,7 à 5,9 h |
| jeudi | recyclage | paires | 5 | 420 à 847 | 4,3 à 4,6 h | 4,5 % | 20,3 à 25,7 | 6,5 à 7,6 h |
| jeudi | recyclage | impaires | 5 | 725 à 889 | 4,3 à 4,7 h | 4,3 % | 18,2 à 22,9 | 6,2 à 7,4 h |
| vendredi | recyclage | paires | 5 | 717 à 1250 | 3,9 à 4,0 h | 1,8 % | 7,0 à 18,3 | 5,6 à 6,0 h |
| vendredi | recyclage | impaires | 5 | 499 à 905 | 3,9 à 4,0 h | 2,6 % | 14,8 à 21,8 | 5,7 à 6,3 h |
