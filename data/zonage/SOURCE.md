# Source des données du zonage

## Zones (réelles)

- **Jeu de données** : Zonage, Ville de Trois-Rivières
- **Page** : https://www.donneesquebec.ca/recherche/dataset/zonage-v3r
- **Fichier téléchargé** : https://www.donneesquebec.ca/recherche/dataset/85fa8f51-28f6-4163-9d96-eab0b185ec10/resource/6073d899-4ff3-488a-a4bf-10334638c4ae/download/zonage-v3r.json (adresse trouvée par l'API CKAN `package_show`, ressource GeoJSON)
- **Licence** : CC-BY 4.0 (attribution : « Zonage : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »)
- **Extraction** : 2026-12-31, par `npm run reference:data -- zonage` (fichier source gardé hors du dépôt, dans `COLLECTE_CACHE`)
- **Zones** : 1665 entités, toutes des `Polygon` de Trois-Rivières (37067), toutes conservées ; statut : « En vigueur » 1665.
- **Champs conservés** : `ZONAGEMUNICIPALID` (code de la zone, `code`), `GROUPEUSAGE` (groupe d'usage, `g`, indice dans `groups`), `V_DESCRIPTION` (libellé du groupe, dans `groups`), `NO_ZONE` (`no`), `STATUT` (`st`), `DATEDEBUT` (date d'entrée en vigueur, `date`, AAAA-MM-JJ), géométrie (`rings`).
- **Champs écartés** : `ID` (identifiant interne), `MUNICIPALITE` (toujours 37067).
- **Groupes d'usage** (25) : AEP Aéroportuaire (1) ; AER Aire écologique et récréative (92) ; AGD Agricole dynamique (15) ; AGF Agroforestière (18) ; CLI Commerciale lourde et industrielle (26) ; CNA Conservation naturelle (38) ; COL Commerciale locale (119) ; COR Commerciale régionale (38) ; EXA Extraction en zone agricole (6) ; EXT Extraction (1) ; IDF Industrielle différée (6) ; INA Industrielle agricole (1) ; IND Industrielle (25) ; INR Industrielle rurale (1) ; IRV Industrie de revalorisation (4) ; NOV Noyau villageois (20) ; PEV Parcs et espaces verts (136) ; PIL Publique et institutionnelle locale (92) ; PIR Publique et institutionnelle régionale (22) ; REC Récréative (13) ; RES Résidentielle (823) ; RSA Résidentielle agricole (21) ; RSR Résidentielle rurale (45) ; RUR Rurale (76) ; ZTP Zone tampon (26).
- **Simplification** : Douglas-Peucker à 1,5 m, calculé en mètres MTQ Lambert (EPSG:3798), sur chaque anneau (contour et trous), au moins 4 points par anneau fermé ; sommets : 110241 avant, 35762 après. Coordonnées WGS84 arrondies à 6 décimales, sommets répétés après l'arrondi retirés.
- **Calculés** : `area`, superficie en m² (formule du lacet en mètres MTQ, trous déduits, sur les anneaux simplifiés) ; `lp`, point de l'étiquette à l'intérieur de la zone simplifiée (`labelPoint`, src/lib/territoire/geo.ts) ; `q`, quartier qui contient `lp` (−1 pour 11 zones hors des quartiers).
- **Taille** : `zones.json` 968 ko brut, 240 ko gzip.

## Quartiers (réels)

- **Jeu de données** : Quartiers (nom populaire), Ville de Trois-Rivières
- **Page** : https://www.donneesquebec.ca/recherche/dataset/quartier-nom-populaire-v3r
- **Fichier téléchargé** : https://www.donneesquebec.ca/recherche/dataset/a7383b8a-4ebf-4e2d-ac31-2c9fa3050f06/resource/7a144527-1c93-4e01-949b-4b78fe4d4288/download/quartier-nom-populaire-v3r.json
- **Licence** : CC-BY 4.0 (attribution : « Quartiers : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »)
- **Champs conservés** : `NOM` seulement, dans `quartiers` (29 noms, triés) ; les polygones servent au calcul de `q` et ne sont pas conservés.
