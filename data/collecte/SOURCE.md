# Source des données de la collecte

## Réseau routier (réel)

- **Jeu de données** : AQréseau (gamme Adresses Québec), ministère des Ressources naturelles et des Forêts
- **Page** : https://www.donneesquebec.ca/recherche/dataset/adresses-quebec
- **Fichier téléchargé** : https://diffusion.mern.gouv.qc.ca/Diffusion/RGQ/Vectoriel/Carte_Topo/Local/AQReseau/OGC(GPKG)/AQreseau_GPKG.zip (table `AQ_ROUTES`, version AQ20261201)
- **Licence** : CC-BY 4.0 (attribution : « Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »)
- **Extraction** : 2026-12-07, par `npm run collecte:data` (archives gardées hors du dépôt, dans `COLLECTE_CACHE`)
- **Champs conservés** : `IdRte` (identifiant du segment), `NomRte` (nom de la rue), `ClsRte` (classe de route), `CaractRte` (caractéristique), géométrie (MTQ Lambert, EPSG:3798, sur NAD83), reprojetée en longitude et latitude NAD83, prises telles quelles pour du WGS84 (les deux diffèrent de moins de 2 m à Trois-Rivières, sans effet à 5 décimales près), puis arrondie à 5 décimales.
- **Classes** : Locale et accès aux ressources → `local` ; Collectrice municipale, Collectrice, Collectrice de transit → `collectrice` ; Artère, Régionale, Nationale → `artere`. Les autoroutes et leurs bretelles sont écartées (aucune adresse, aucun bac à y ramasser), comme les rues piétonnes, les segments sans classe, les voies de desserte, les routes fermées, projetées, privées et les autres aménagements spéciaux.
- **Sens uniques** : AQréseau ne porte pas le sens de circulation. Toutes les rues sont donc à double sens, sauf les carrefours giratoires, parcourus dans le sens antihoraire (déduit de leur géométrie).
- **Périmètre** : segments qui portent des adresses de Trois-Rivières (code municipal 37067), segments à moins de 400 m d'une de ces adresses qui les relient, sans les culs-de-sac sans adresse, puis la plus grande composante fortement connexe.
- **Résultat** : 6716 arêtes (5005 locales, 785 collectrices, 926 artères ; 32 dans des giratoires), 4696 nœuds, 1014.9 km.

## Adresses (réelles) et bacs par côté de rue (estimation, simulation)

- **Jeu de données** : Référentiel québécois des adresses (RQA), ministère des Ressources naturelles et des Forêts
- **Page** : https://www.donneesquebec.ca/recherche/dataset/referentiel-quebecois-des-adresses
- **Fichier téléchargé** : https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/GPKG/RQA_GPKG.zip (table `RQA`, diffusion du 2026-12-01)
- **Licence** : CC-BY 4.0 (attribution : « Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »)
- **Champs lus** : `code_municipalite` (37067), `etat` (« Certifiée »), `date_fin` (vide), `seqodo` (rue), `numero_municipal` et `numero_municipal_suffixe` (numéro civique), `identifiant_reseau_routier` et `cote_route` (segment et côté), `longitude` et `latitude` (NAD83, prises pour du WGS84 comme le réseau). Aucun champ n'est conservé dans les données servies, seulement des comptes par côté de rue.
- **Rattachement** : chaque adresse va d'abord au segment et au côté que le RQA lui donne (`identifiant_reseau_routier`, `cote_route` : G gauche, D droite, dans le sens de numérisation du segment) : 93547 adresses sur 93577. Quand ce lien manque ou vise un segment hors du réseau retenu, l'adresse va au segment retenu le plus proche à moins de 40 m, du côté où elle se trouve : 0 adresses. Les 30 autres sont écartées. Contrôle : sur 93577 liens lus, le côté du RQA est aussi le côté géométrique de l'adresse dans 93572 cas ; 10157 de ces adresses sont à plus de 40 m de leur segment (retrait, grand terrain) et comptent quand même.
- **Bacs (simulation)** : les bacs par côté sont une **estimation** tirée des points d'adresse du RQA, et non des tranches d'adresses d'AQréseau (qui n'en porte pas). Nombre de numéros civiques distincts du côté (rue, numéro, suffixe ; les logements d'un même numéro comptent pour un), divisé par 1,6 pour les immeubles à plusieurs logements qui partagent des bacs, puis arrondi. Une artère n'a de bacs que du côté où elle porte des adresses.
- **Résultat** : 62602 numéros civiques distincts rattachés au réseau retenu ; 40012 bacs estimés.

## Secteurs et tournées (simulation)

- **Fichier** : `tournees.json`, produit par `npm run collecte:data -- secteurs` à partir de `rues.json` (extraction du 2026-12-07).
- **Jeux de jours** : les rues résidentielles (celles qui ont des bacs) sont partagées en 5 régions, une par jour de lundi à vendredi, d'ouest en est. Chaque région est partagée en 10 tournées d'ordures (chargement arrière, chaque semaine). Pour le recyclage (bras automatisé, aux deux semaines), elle est coupée en deux moitiés, semaines paires et impaires (compte continu des semaines depuis le lundi 1er janvier 2024), chacune partagée en 5 tournées. La fin de semaine reprend lundi et mardi.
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

## Exécutions, historique et résumé (simulation)

- **Fichiers** : `tournees.json` (parcours et historique, ajoutés à chaque tournée) et `resume.json`, produits par `npm run collecte:data -- tournees` ; la zone de chaque arête vient de l'étape `zones`.
- **Zones de nuit** : chaque arête de `rues.json` porte la zone de stationnement de nuit (A, B, C, ou aucune) qui contient son milieu (`data/territoire/stationnement-nuit.json`, Ville de Trois-Rivières). Elle sert au ralentissement de la collecte après une nuit d'interdiction : vitesses × 0,8 et temps d'arrêt × 1,15 dans les zones touchées, jusqu'à 11 h.
- **Parcours planifié (simulation)** : celui de la Ville, de proche en proche (`cityRoute`), en étapes compactes : (2 × arête + sens) × 4 + côté servi (0 aucun, 1 gauche, 2 droite, 3 les deux).
- **Exécution (simulation)** : le parcours roulé à partir de 7 h, avec des aléas tirés d'une graine par tournée et par case de rotation : 0 à 2 rues fermées pendant une même fenêtre de 2 h et contournées, 0 à 3 bacs oubliés, 5 à 25 % des rues (le plus souvent près de 5 %, quelques semaines chargées) ralenties de 5 à 15 %. Rarement, une panne (bris mécanique, décision C14) : 30 des 600 cases (5,0 %), un arrêt de 30 à 60 min (à la minute) au premier pas après 15 à 85 % de la durée du plan nominal, sans travail prévu accompli. La pause de 15 min est du travail prévu, pas un aléa : le plan la place à 3 h 00 de tournée, l'équipe la prend entre 2 h 45 et 3 h 15 selon la semaine. Vidage : 12 min sur place.
- **Panne de la matinée de démo (choix délibéré)** : la panne est tirée de la graine de la case avec un sel à part (`HAZARDS.breakdown.salt` = 40), sans toucher aux autres aléas. Ce sel a été choisi parmi les premiers qui donnent 3,5 à 7 % de cases en panne et une seule panne le mardi de la case 7, celle de la journée de démo documentée (mardi 24 novembre 2026, preuves et vidéo), commencée entre 8 h 20 et 9 h 40 sur une équipe d'ordures visible dans « Aujourd'hui » : `mar-ord-3` en panne de 9 h 21 à 10 h 08 (47 min), avec la neige de la nuit. Le retard se déclare au début de la panne et dure jusqu'à la fin de la tournée.
- **Rotation des semaines** : on compte les semaines sans interruption depuis le lundi 1er janvier 2024 (heure locale), et la graine d'une semaine est celle de ce compte modulo 8 ; la parité du recyclage est ce compte modulo 2. Un numéro de semaine ISO ferait se suivre deux semaines de même case au passage d'une année de 53 semaines (2026 en a 53). Les fichiers portent les 8 cases (recyclage : les 4 de sa parité). La semaine en cours prend la case de la date réelle, et l'historique les semaines précédentes, avec des libellés relatifs (« cette semaine », « semaine dernière », « il y a 3 semaines »).
- **Historique** : chaque case, telle qu'elle s'est passée, sans neige : totaux (km, km à vide, durée, vidages, bacs, carburant et CO₂ estimés) et retours, chaque bac oublié ayant eu son retour en chemin, décidé 15 min après le passage (au plus tard au départ du dernier vidage) et fait au point du parcours restant le plus proche du bac. Le client rejoue une semaine depuis le parcours, la graine et les retours.
- **Résumé** (`resume.json`) : pour chaque case, sans retour : départ et fin prévue (minutes depuis minuit), bacs oubliés (rue, passage, minutes qu'ajoute un retour), première rue fermée et sa fenêtre, fenêtres de vidage ; et les mêmes moments avec la neige de chaque combinaison des zones qui ralentissent la tournée. Plus la fin du parcours nominal, sans aucun aléa (ni ralentissement, ni fermeture, ni bac oublié), avec la pause de 15 min prévue à 3 h 00 de tournée (décision C12), sans neige et avec chaque combinaison : c'est le plan du répartiteur, qui tient compte de la neige connue à 7 h ; une tournée est en retard quand la fin projetée de son exécution le dépasse de plus de 20 min (5,0 % des cases sans neige ni retour, toutes sur une panne : les autres aléas d'une semaine restent sous ce seuil). Les alertes et l'accueil le lisent sans charger `rues.json`.
- **Identifiants des bacs oubliés** : « tournée:arête:côté » (par exemple `mar-ord-7:5722:L`), où l'arête est son **indice** dans `rues.json` (et non l'`IdRte` d'AQréseau) et le côté L (gauche) ou R (droite) dans le sens de l'arête, de a vers b. Régénérer `rues.json` change ces indices : `tournees.json` et `resume.json` doivent alors être régénérés avec lui (`npm run collecte:data`).
- **Carburant et CO₂ (estimation)** : 0,55 L par km roulé, plus 3,0 L par heure de collecte, de vidage ou de pause ; 2,68 kg de CO₂ par litre.
- **Écart de l'exécution au planifié** (plan nominal, pause prévue comprise ; 600 exécutions de l'historique) : médiane 7,8 min, de 0,5 à 74,3 min ; sans panne, au plus 30,2 min ; exécution la plus longue 8,96 h. Bornes de la décision C5 : médiane au plus 25 min, écart au plus 60 min, exécution au plus 9 h ; elles tiennent, sauf l'écart d'une exécution en panne, que la panne peut porter jusqu'à 60 + 60 min.

| Jour | Matière | Semaines | Durée exécutée (historique) | Écart au planifié | Neige de la nuit (toutes ses zones) | CO₂ par exécution |
|---|---|---|---|---|---|---|
| lundi | ordures | toutes | 6,4 à 8,1 h | 1 à 61 min | 25 à 40 min | 103 à 204 kg |
| mardi | ordures | toutes | 6,2 à 8,5 h | 1 à 54 min | 26 à 42 min | 109 à 182 kg |
| mercredi | ordures | toutes | 6,5 à 7,9 h | 2 à 69 min | 29 à 36 min | 109 à 138 kg |
| jeudi | ordures | toutes | 7,0 à 8,8 h | 1 à 74 min | 29 à 40 min | 154 à 205 kg |
| vendredi | ordures | toutes | 6,8 à 9,0 h | 1 à 73 min | 23 à 37 min | 114 à 195 kg |
| lundi | recyclage | paires | 6,6 à 8,7 h | 2 à 56 min | 30 à 39 min | 156 à 212 kg |
| lundi | recyclage | impaires | 6,1 à 6,8 h | 2 à 11 min | 35 à 38 min | 121 à 139 kg |
| mardi | recyclage | paires | 5,9 à 6,9 h | 1 à 35 min | 31 à 40 min | 116 à 184 kg |
| mardi | recyclage | impaires | 6,1 à 6,6 h | 1 à 26 min | 28 à 37 min | 119 à 139 kg |
| mercredi | recyclage | paires | 5,5 à 6,8 h | 3 à 62 min | 29 à 36 min | 99 à 131 kg |
| mercredi | recyclage | impaires | 6,0 à 6,7 h | 2 à 49 min | 31 à 37 min | 114 à 136 kg |
| jeudi | recyclage | paires | 6,8 à 8,3 h | 1 à 35 min | 31 à 41 min | 172 à 219 kg |
| jeudi | recyclage | impaires | 6,5 à 8,2 h | 1 à 34 min | 31 à 38 min | 145 à 189 kg |
| vendredi | recyclage | paires | 5,9 à 6,4 h | 1 à 15 min | 32 à 36 min | 115 à 147 kg |
| vendredi | recyclage | impaires | 6,0 à 6,9 h | 1 à 43 min | 33 à 39 min | 131 à 194 kg |
