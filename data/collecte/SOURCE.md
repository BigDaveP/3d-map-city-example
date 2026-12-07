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
- **Résultat** : 6729 arêtes (5017 locales, 786 collectrices, 926 artères ; 32 dans des giratoires), 4709 nœuds, 1013 km.

## Adresses (réelles) et bacs par côté de rue (estimation, simulation)

- **Jeu de données** : Référentiel québécois des adresses (RQA), ministère des Ressources naturelles et des Forêts
- **Page** : https://www.donneesquebec.ca/recherche/dataset/referentiel-quebecois-des-adresses
- **Fichier téléchargé** : https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/GPKG/RQA_GPKG.zip (table `RQA`, diffusion du 2026-12-01)
- **Licence** : CC-BY 4.0 (attribution : « Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »)
- **Champs lus** : `code_municipalite` (37067), `etat` (« Certifiée »), `date_fin` (vide), `seqodo` (rue), `numero_municipal` et `numero_municipal_suffixe` (numéro civique), `longitude` et `latitude`. Aucun champ n'est conservé dans les données servies, seulement des comptes par côté de rue.
- **Rattachement** : chaque adresse va au segment AQréseau le plus proche à moins de 40 m, du côté (gauche ou droite, dans le sens de numérisation du segment) où elle se trouve. 9198 adresses sur 93577 sont à plus de 40 m et sont écartées. Le rattachement concorde avec le segment et le côté que le RQA donne lui-même (`identifiant_reseau_routier`, `cote_route`) dans 76634 cas sur 84379 (90,8 %).
- **Bacs (simulation)** : les bacs par côté sont une **estimation** tirée des points d'adresse du RQA, et non des tranches d'adresses d'AQréseau (qui n'en porte pas). Nombre de numéros civiques distincts du côté (rue, numéro, suffixe ; les logements d'un même numéro comptent pour un), divisé par 1,6 pour les immeubles à plusieurs logements qui partagent des bacs, puis arrondi. Une artère n'a de bacs que du côté où elle porte des adresses.
- **Résultat** : 58934 numéros civiques rattachés, dont 20 hors du réseau retenu ; 37738 bacs estimés.
