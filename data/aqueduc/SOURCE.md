# Source des données d'aqueduc

Autres données de l'outil (zones de stationnement de nuit réelles, feux d'interdiction simulés) : [data/territoire/SOURCE.md](../territoire/SOURCE.md).

- **Jeu de données** : Conduites d'eau potable, Ville de Trois-Rivières
- **Page** : https://www.donneesquebec.ca/recherche/dataset/7ad4ea4e-cfc5-417b-9eb8-6e7f379a8f6e
- **Fichier téléchargé** : https://www.donneesquebec.ca/recherche/dataset/7ad4ea4e-cfc5-417b-9eb8-6e7f379a8f6e/resource/d55f59ee-a9be-4f38-a78e-c13ebe3ca7b3/download/conduites-eau-potable-v3r.json
- **Licence** : CC-BY 4.0 (attribution : « Conduites : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »)
- **Extraction** : 2026-11-24, par `npm run aqueduc:data`
- **Champs conservés** : LABEL (identifiant du tronçon), START_NODE et STOP_NODE (nœuds), DIAMETER (mm), MATERIAL (normalisé en six valeurs), INSTALLATION_YEAR, CLASSE_FONCT (normalisée en quatre classes), LENGTH__SCALED_ (m), géométrie (WGS84, 6 décimales).
- **Écartés** : 5 tronçons de classe « -Inconnu- » ; tous les autres champs.
- **Tronçons conservés** : 24137

## Seuils affichés

Seuils de `THRESHOLDS` (`src/lib/aqueduc/sim.ts`). Une valeur au-delà d'un seuil met le capteur en « alerte » ; les mesures elles-mêmes sont simulées.

Référence réglementaire : *Règlement sur la qualité de l'eau potable* du Québec, RLRQ c. Q-2, r. 40 (texte en vigueur sur LégisQuébec). Aucun numéro d'article n'est cité ci-dessous : le texte n'a pas pu être consulté pendant la rédaction (LégisQuébec et CanLII ont refusé l'accès depuis l'environnement de développement). Les rapprochements avec le règlement sont donc **à vérifier**.

| Seuil | Valeur | Nature | Commentaire |
|---|---|---|---|
| Chlore résiduel libre, minimum (`chloreMin`) | 0,2 mg/L | Valeur de démo, inspirée de la pratique | Le règlement exige un désinfectant résiduel dans l'eau distribuée ; la valeur exacte et l'endroit où elle s'applique (sortie de l'usine, réservoir ou réseau) sont à vérifier dans le texte. 0,2 mg/L est la cible que la spécification de la démo demandait. |
| Chlore résiduel, maximum (`chloreMax`) | 4,0 mg/L | Choix de démo | Pas de norme du règlement connue de nous ; valeur courante comme plafond de désinfectant (même ordre que la limite américaine de l'EPA), non vérifiée. |
| Turbidité, maximum (`turbidityMax`) | 1,0 UTN | Choix opérationnel de démo | Plus strict que la norme de turbidité de l'eau distribuée du règlement (de mémoire 5 UTN, à vérifier) ; choisi pour que la remise en eau du scénario déclenche une attention visible. |
| pH (`phMin`, `phMax`) | 6,5 à 8,5 | Choix de démo | À notre connaissance, le pH n'est pas une norme du règlement mais un objectif esthétique ou opérationnel ; 6,5-8,5 est la plage esthétique classique. Santé Canada recommande aujourd'hui une autre plage (de mémoire 7,0 à 10,5, à vérifier). |
| Pression minimale (`pressureMin`) | 2,0 bar (200 kPa) | Choix opérationnel de démo | Ce n'est pas un paramètre de qualité de l'eau : le règlement ne le couvre pas. Valeur plausible de service minimal ; l'« attention » commence sous 2,5 bar. |

Seuils d'« attention » propres à la démo (sans source) : chlore sous 0,3 mg/L, turbidité au-dessus de 0,5 UTN, pression sous 2,5 bar.

## Vannes et poteaux d'incendie (rinçage)

Écrite par `npm run reference:data -- rincage` (fichier `rincage.json`) ; `npm run aqueduc:data` la garde telle quelle.

- **Vannes de réseau (réelles)** : jeu « Vannes de réseau », Ville de Trois-Rivières, https://www.donneesquebec.ca/recherche/dataset/vanne-reseau-v3r, fichier https://www.donneesquebec.ca/recherche/dataset/0231b8b9-f461-4c1c-8db2-ccc7151d81c9/resource/40610789-245d-4c94-bd2e-a6c68f45af99/download/vanne-reseau-v3r.json. Licence CC-BY 4.0 (attribution : « Vannes : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »). Extraction 2026-12-31.
  - 12590 vannes lues ; 6859 conservées : type « Réseau », propriétaire « Ville », et `REFERENCED_PIPE` qui est un segment de `trois-rivieres.json`. Écartées : 4976 d'un autre type (poteau d'incendie, purge, inconnu), 114 d'un autre propriétaire (privée, abandonnée, APTR), 0 sans point, 641 dont la conduite n'est pas au réseau.
  - Champs conservés : `LABEL`, `REFERENCED_PIPE` (segment), `DIAMETER__VALVE_` (mm), et le nœud : l'extrémité de la conduite la plus proche du point de la vanne (mètres MTQ). Écartés : le point, `OBJECTID`, `TYPE`, `PROPRIETAIRE`, `PARTIELLEMENT_FERMEE` (1 « Oui » parmi toutes les vannes lues).
- **Poteaux d'incendie (réels)** : jeu « Poteaux d'incendie », Ville de Trois-Rivières, https://www.donneesquebec.ca/recherche/dataset/poteaux-incendie-v3r, fichier https://www.donneesquebec.ca/recherche/dataset/1fdb895a-d8ea-4b5f-af2f-e060e48af530/resource/cb3f20dc-92c1-4554-99bd-9a6c9531e627/download/poteaux-incendies-v3r.json. Licence CC-BY 4.0 (attribution : « Poteaux d'incendie : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »). Extraction 2026-12-31.
  - 4947 poteaux lus (4947 identifiants) ; 4943 conservés : ceux dont `ID_POT_INC` est un nœud du réseau, chacun au bout (degré 1) d'un branchement. 4 écartés, hors du réseau.
  - Champ conservé : `ID_POT_INC` (le nœud). Écartés : le point (celui du nœud sert), le modèle, les sorties, l'année, le propriétaire.
- **Adresses touchées (réelles, rattachement calculé)** : Référentiel québécois des adresses (RQA), MRNF, https://www.donneesquebec.ca/recherche/dataset/referentiel-quebecois-des-adresses, fichier https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/GPKG/RQA_GPKG.zip (diffusion du 2027-01-01), CC-BY 4.0 (attribution : « Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »). Requête de la collecte : Trois-Rivières (37067), « Certifiée », en vigueur, avec un numéro ; 93641 lignes, 62647 adresses distinctes (rue, numéro, suffixe), chacune comptée une fois au segment de distribution ou de conduite maîtresse le plus proche à moins de 40 m (mètres MTQ ; points NAD83 pris pour du WGS84, moins de 2 m d'écart ici) : 57833 rattachées, 4814 trop loin d'une conduite. `adr` donne le compte par segment, dans l'ordre de `trois-rivieres.json` ; aucune adresse n'est conservée.
- **Taille** : `rincage.json` 347 ko brut, 76 ko gzip.
