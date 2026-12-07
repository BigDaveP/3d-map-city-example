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
- **Jeux de jours** : les rues résidentielles (celles qui ont des bacs) sont partagées en 5 régions, une par jour de lundi à vendredi, d'ouest en est. Chaque région est partagée en 8 tournées d'ordures (chargement arrière) et, séparément, en 4 tournées de recyclage (bras automatisé). La fin de semaine reprend lundi et mardi.
- **Partage** : croissance de régions équilibrée depuis des germes éloignés par le réseau, appliquée récursivement ; chaque tournée a ses bacs à ±15 % de la moyenne de son jeu. 59 tournées sur 60 sont d'un seul tenant par leurs rues et les rues sans bacs ; l'autre compte 3 morceaux, reliés par les rues d'une tournée voisine.
- **Sites (simulés)** : « Garage municipal (simulé) » et « Site de dépôt (simulé) », placés dans des zones industrielles plausibles et rattachés au nœud le plus proche. Ce ne sont pas les emplacements réels.

| Jour | Matière | Tournées | Bacs par tournée | Écart max. à la moyenne | Km de rues |
|---|---|---|---|---|---|
| lundi | ordures | 8 | 977 à 1017 | 2,2 % | 17,3 à 54,2 |
| mardi | ordures | 8 | 974 à 1027 | 2,7 % | 13,8 à 48,0 |
| mercredi | ordures | 8 | 993 à 1015 | 1,4 % | 9,9 à 26,3 |
| jeudi | ordures | 8 | 981 à 1027 | 2,5 % | 20,5 à 49,9 |
| vendredi | ordures | 8 | 981 à 1016 | 1,8 % | 10,3 à 32,1 |
| lundi | recyclage | 4 | 1994 à 2010 | 0,6 % | 38,1 à 81,3 |
| mardi | recyclage | 4 | 1959 à 2053 | 2,7 % | 34,1 à 71,7 |
| mercredi | recyclage | 4 | 1997 à 2010 | 0,4 % | 22,9 à 50,6 |
| jeudi | recyclage | 4 | 1964 à 2042 | 2,0 % | 42,9 à 79,2 |
| vendredi | recyclage | 4 | 1991 à 2012 | 0,7 % | 20,9 à 59,4 |
