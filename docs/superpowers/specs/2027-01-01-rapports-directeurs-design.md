# Lot 3 « Rapports pour les directeurs » : conception

Date : 1er janvier 2027. Demandé par David (« Les rapports sont pour les directeurs, ensuite tu
peux commencer ça » ; approbation de cette conception : « Vas-y »). Ville : Trois-Rivières.
Base : la branche `claude/jolly-cannon-ua3td4` après le lot 2b (commit 5e28855). Même branche.
Conception mère : `docs/superpowers/specs/2026-11-25-territoire-design.md`. Ses contraintes, ses
anti-objectifs et son budget d'interface s'appliquent ici, sauf mention contraire. Le lot 2b
(`2026-12-31-zonage-evaluation-rincage-design.md`, 5.6) a gardé le quartier de chaque unité et de
chaque zone, et des fonctions d'agrégat pures, pour ce lot.

## 1. Intention

Les cinq environnements sont des vues de **gestionnaire** : on y opère sur la carte. Un
**directeur** ne manipule pas la scène. Il veut un document court, qu'il lit à l'écran ou apporte
en réunion : ce qui s'est passé aujourd'hui, les décisions prises, les chiffres qui comptent, et
où, dans la ville.

Ce que la démo doit montrer : on passe de l'outil opérationnel au document de direction **sans
ressaisie**. Les décisions prises par le visiteur dans les environnements (interdiction de
stationner, rinçage planifié, isolement, retour de bac) apparaissent dans le rapport, avec leur
heure. Et la figure du rapport est **une vue de la scène 3D elle-même**, inscriptions
HTML-in-Canvas comprises : ces inscriptions sont des pixels du canvas, donc elles sont dans
l'image, là où des étiquettes DOM ne le seraient pas.

Succès : un visiteur fait deux ou trois opérations dans les environnements, ouvre « Rapports »,
choisit une direction, voit ses décisions dans le bilan de la journée, une figure de la ville à
l'heure simulée, un tableau par quartier, puis imprime le rapport (ou l'enregistre en PDF) et
exporte un tableau en CSV.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Une entrée « Rapports » sur l'accueil et dans la barre du haut.
- **Quatre rapports**, un par destinataire :
  - **Direction générale** : synthèse d'une page de toute la ville ;
  - **Travaux publics** : Aqueduc, Déneigement, Collecte ;
  - **Aménagement et urbanisme** : Zonage ;
  - **Évaluation et finances** : Évaluation foncière.
- La **période** est la **journée simulée**, de minuit à l'heure simulée courante (choix approuvé :
  le bilan de la journée, honnête avec les données qu'on a, sans nouvelle simulation).
- Chaque rapport : chiffres clés, décisions du jour, alertes ouvertes, un tableau par unité
  naturelle (quartier, secteur, zone de stationnement, tournée), une figure de la ville.
- **Imprimer / PDF** par l'impression du navigateur ; **CSV** pour chaque tableau.
- La Collecte seule compare à ses semaines précédentes, puisque seule elle a un historique.

**Non-objectifs**
- Une période autre que la journée (semaine, mois) : il faudrait inventer un historique pour
  l'Aqueduc, le Déneigement, le Zonage et l'Évaluation.
- Un rapport généré côté serveur, un PDF produit par une bibliothèque, l'envoi par courriel.
- La conservation des rapports ou des décisions d'une visite à l'autre (pas de base de données,
  comme partout dans la démo).
- La modification de données depuis un rapport : un rapport se lit.

**Anti-objectifs**
- **Un tableau de bord de plus.** Un rapport est un document qui se lit de haut en bas, pas une
  grille de widgets. Pas de graphique décoratif : un chiffre, un tableau ou une figure de la ville
  doivent chacun mériter leur place.
- **Laisser croire à des chiffres réels qui ne le sont pas.** Chaque chiffre dit s'il est réel,
  estimé ou simulé.
- **Réidentifier des propriétaires** : aucune unité d'évaluation listée dans un rapport ; les
  agrégats par quartier suivent la règle des 5 unités du lot 2b.
- **Ressembler à un document officiel de la Ville** : aucun logo, aucun en-tête municipal. Chaque
  page imprimée porte « Démo non officielle — données ouvertes et simulations ».
- **Bloquer le visiteur.** Un rapport s'affiche toujours, même sans décision, même sans la scène,
  même hors ligne pour la météo. Il dit ce qui manque au lieu de refuser.

## 3. Contraintes

- Celles de la conception mère et du lot 2b, inchangées : Next.js 16 (lire
  `node_modules/next/dist/docs/` avant d'écrire du code Next), TypeScript, Zustand, MapLibre GL,
  règles HTML-in-Canvas de `RULES.md`, mode classique équivalent, aucun secret, rien de téléchargé à
  l'exécution, textes en français avec les termes du métier, commits en français avec les trois
  lignes de co-auteur.
- L'état du visiteur (journal `actions`, horloge simulée, taux saisis) vit dans le store Zustand du
  client, en mémoire. Un rechargement le perd. Le serveur rend toujours avec `actions = []`.
- Toutes les figures d'un rapport viennent de fonctions pures déjà écrites, appelées avec
  `(t, actions, …)` : `homeSnapshot`, `allAlerts`, `sectorStats`, `incidentImpact`, `snowPlan`,
  `toursOn`, `forgottenOpen`, `pastWeeks`, `flushCampaign`/`planSummary`, `zoneBuilt`, `aggregate`,
  `estimateRevenue`. Un rapport n'invente aucun calcul métier nouveau ; il agrège.

## 4. Approches envisagées

**A. Page `/rapports` séparée, figure figée produite à part.** Une page hors de `/carte`, avec sa
propre petite carte MapLibre non interactive par figure. Simple à isoler, mais la figure n'est pas
la scène : pas d'inscriptions HTML-in-Canvas des modules, il faudrait tout redessiner. Et quitter
`/carte` détruit la scène. Écartée : elle perd ce que la démo veut montrer.

**B. Rapports dans la mise en page `/carte`, figure capturée de la scène persistante (retenue).**
`/carte/rapports/[direction]` est une route sœur des environnements, sous la même mise en page :
la carte et son contexte WebGL survivent, comme entre deux environnements. Le rapport est un
document qui recouvre la scène ; pour chaque figure, il monte le module voulu hors de la vue du
visiteur, place la caméra, attend que la scène soit stable, et lit le canvas, comme le fait déjà
l'export vidéo de l'Aqueduc (`client/aqueduc/video.ts`). L'image contient les couches WebGL et, en
mode HTML-in-Canvas, les inscriptions au sol. C'est la démonstration voulue.

**C. Rapport comme panneau dans chaque environnement.** Un bouton « Rapport » par
environnement. Écartée : un directeur veut son périmètre (Travaux publics couvre trois
environnements) et une synthèse de la ville, pas cinq rapports techniques.

## 5. Ce qui est décidé

### 5.1 Routes et navigation

- `/carte/rapports` : l'index des rapports (quatre cartes, une par destinataire, avec une phrase
  sur ce que chacun contient). `/carte/rapports/[direction]`, avec `direction` parmi
  `direction-generale`, `travaux-publics`, `amenagement`, `evaluation-finances`. Toute autre valeur
  donne la page 404 de l'application.
- `rapports` n'est **pas** un `EnvId` : pas d'entrée dans le sélecteur d'environnements, pas de
  module de scène permanent. La scène reconnaît ce segment et ne monte aucun module tant que le
  rapport ne lui en demande pas un pour une figure.
- Entrées : un lien « Rapports » dans l'en-tête de l'accueil, dans la barre du haut (`AppBar`) et
  dans la barre du rendu serveur (`SsrBar`). La navigation reste côté client (`Link`), pour garder
  le store, donc les décisions du jour.
- Chaque page de rapport a un rendu serveur lisible sans JavaScript (comme les résumés des
  environnements) : chiffres du moment sans décision du visiteur, avec la mention « Les décisions
  prises pendant la visite apparaissent une fois la page chargée ».
- Le paramètre `?mode` (classique / HTML-in-Canvas) est gardé, comme ailleurs.
- **Arrivée directe** (lien « Rapports » de l'accueil, qui est l'entrée principale) : la scène
  démarre quand même, cachée derrière le rapport, au cadrage de la ville entière, sans module. Cela
  coûte le fond de carte et un contexte WebGL, mais la figure est toujours possible (mon choix :
  sans cela, le scénario de succès donnerait « Figure indisponible » au premier essai).

### 5.2 Période et horloge

- Un rapport porte sur la journée simulée, de 00 h 00 à l'heure simulée courante `t`. Son titre
  dit : « Bilan de la journée simulée du <date>, à <heure> ».
- L'horloge continue de tourner pendant la lecture. Le rapport est **figé à l'ouverture** sur `t0`
  (chiffres, décisions, figures) et affiche « Mettre à jour (il est maintenant <heure>) » quand
  l'heure simulée a avancé d'au moins 15 minutes. Un rapport ne bouge pas sous les yeux de son
  lecteur, et une impression correspond à ce qui est affiché.
- La frise (`Timeline`) reste disponible : reculer l'heure puis mettre à jour donne le bilan à cette
  heure-là.

### 5.3 Contenu commun à chaque rapport

De haut en bas, dans cet ordre :
1. **En-tête** : destinataire, période, mention « Démo non officielle — données ouvertes et
   simulations », mode de la scène (classique ou HTML-in-Canvas).
2. **Chiffres clés** : de 3 à 5, chacun avec une étiquette de nature : « réel », « estimé »,
   « simulé », « taux de démo » ou « indice », selon sa source (voir 5.5).
3. **Décisions du jour** : le journal `actions` filtré sur le périmètre, dans l'ordre, avec l'heure
   simulée, l'opération en mots du métier, son objet (zone, tournée, secteur), et qui a décidé
   (« vous, pendant la visite » ; pour le Déneigement, la décision automatique de la direction à
   l'heure prévue apparaît aussi, avec « direction (simulé) »). Un rinçage annulé apparaît barré,
   suivi de son annulation. Sans décision : « Aucune décision aujourd'hui. » et une ligne qui dit
   que les décisions ne sont gardées que dans cet onglet.
4. **Alertes ouvertes à <heure>** : celles de `allAlerts` sur le périmètre, par gravité. Sans
   alerte : « Aucune alerte ouverte. »
5. **Figure** : une image de la ville (5.4), avec une légende qui dit ce qu'elle montre et à quelle
   heure.
6. **Tableau(x)** par unité naturelle (5.6), chacun avec son bouton « CSV ».
7. **Sources et limites** : les attributions des jeux utilisés (constantes de `about.ts`) et deux
   ou trois limites propres au rapport.

Barre d'actions en haut : « Imprimer / PDF », « Mettre à jour », « Ouvrir <environnement> » (un lien
par environnement du périmètre).

### 5.4 Figures : la scène capturée

- **Les inscriptions d'une figure appartiennent au rapport**, pas aux modules (mon choix, après la
  relecture : à l'échelle de la ville, les inscriptions des modules disparaissent — un code de zone
  n'est posé que si sa zone fait au moins 140 px à l'écran — et l'Évaluation n'en a presque pas).
  Une figure se compose :
  - d'un **fond** : le module de l'environnement monté en « mode figure » pour ses couches WebGL et
    MapLibre seulement (ses propres inscriptions et marqueurs cachés), ou aucun module ;
  - d'au plus **12 étiquettes de figure**, des surfaces HTML-in-Canvas posées par le rapport, chacune
    avec un nom et un chiffre tiré du tableau du rapport. C'est le même budget que les étiquettes de
    zone du lot 2b.
- Cadrage, fond et étiquettes :
  - **Direction générale** : la ville entière, sans module. Étiquettes : les alertes ouvertes qui ont
    un lieu qu'on sait placer avec des données légères — secteur de l'aqueduc (`CITY.sectorSeeds`),
    zone de stationnement (point intérieur du polygone de `stationnement-nuit.json`). Les alertes
    sans lieu (tournées en retard, ralentissement) sont listées dans la légende de la figure ;
  - **Travaux publics** : l'Aqueduc en mode figure, ville entière. Étiquettes : un secteur de
    l'aqueduc chacun (nom, état, adresses touchées s'il y a un incident ; « rinçage planifié » s'il
    y en a un) ;
  - **Aménagement** : le Zonage en mode figure, zones colorées par groupe, ville entière.
    Étiquettes : les 12 quartiers qui comptent le plus de zones (nom, nombre de zones, logements) ;
  - **Évaluation et finances** : l'Évaluation en mode figure, unités colorées par valeur, ville
    entière ; le secteur dessiné, s'il existe, est tracé. Étiquettes : les 12 quartiers de plus
    grande valeur (nom, valeur, part de la ville), règle des 5 unités comprise.
- Le point d'une étiquette de quartier est le point médian (médiane des longitudes et des latitudes)
  des unités du quartier (Évaluation) ou des points d'étiquette de ses zones (Aménagement), calculé
  avec les données déjà chargées : les polygones des quartiers ne sont pas gardés.
- Procédé : le rapport demande la figure à la scène (`SceneCtx`), qui monte le module voulu en mode
  figure, saute au cadrage (pas de vol), pose les étiquettes, attend `idle` de MapLibre et la fin
  des captures HTML-in-Canvas en cours, lit le canvas dans l'image de rendu (comme `video.ts`) et
  rend une image PNG (`toBlob`). Le module et les étiquettes sont ensuite retirés. La taille de
  l'image est fixe (1600 × 900 pixels de rendu), indépendante de la fenêtre.
- Le visiteur voit un emplacement réservé « Figure en préparation… » pendant la capture, puis
  l'image. Plusieurs figures se font une à la fois.
- **Équivalence des modes.** En HTML-in-Canvas, les inscriptions au sol sont dans l'image. En mode
  classique, les marqueurs DOM ne le sont pas : le rapport redessine sur l'image (canvas 2D) les
  mêmes étiquettes de figure, depuis les mêmes données, à la même position projetée. La légende de la figure dit comment elle a été produite (« inscriptions
  rendues dans la scène » ou « inscriptions redessinées sur l'image »). Une vérification de bout en
  bout dans les deux modes contrôle que la figure contient ses inscriptions (échantillonnage de
  pixels aux positions projetées).
- **Si la capture échoue** (pas de WebGL2, carte non démarrée, contexte perdu, délai dépassé de
  10 s) : le rapport s'affiche quand même, avec « Figure indisponible : <raison> » à sa place. Le
  reste du rapport ne dépend pas de la figure.
- Budget HTML-in-Canvas : la capture respecte `RULES.md` (au plus une capture par élément toutes les
  2 s, au plus 8 uploads par `paint`). Si des inscriptions n'ont pas encore été capturées à
  l'échéance, la figure part avec ce qui est prêt et la légende le dit.

### 5.5 Chiffres clés par rapport

Chaque chiffre est un appel aux fonctions existantes, à `t0`, avec les actions du jour.

- **Direction générale** : alertes ouvertes par gravité ; décisions prises aujourd'hui (nombre) ;
  une ligne par environnement (la ligne d'état de `homeSnapshot`) ; un renvoi vers chaque rapport.
- **Travaux publics** :
  - Aqueduc : adresses touchées par l'incident en cours (basse pression, sans eau) (simulé) ;
    rinçage planifié aujourd'hui : étapes, km rincés sur km du secteur, volume estimé (estimé) ;
  - Déneigement : zones sous interdiction, avancement moyen (simulé) ; précipitation du jour
    (réelle si ECCC répond, sinon « simulée ») ;
  - Collecte : tournées en retard, bacs oubliés ouverts et retours planifiés (simulé). Pas de km
    ni de CO₂ du jour : ils demandent de rejouer chaque tournée sur le graphe des rues dans le
    navigateur ; le rapport reste sur `resume.json` (mon choix, après la relecture).
- **Aménagement** : zones, groupes, unités et logements au rôle (réel) ; zones dont l'indice
  d'utilisation est calculable (indice, « à vérifier »). Aucune décision possible dans le Zonage :
  la section dit « Le Zonage se consulte ; aucune opération ».
- **Évaluation et finances** : valeur foncière totale et nombre d'unités (réel) ; revenu foncier
  estimé aux taux en vigueur dans le panneau (taux de démo, ou « taux saisis » si le visiteur les a
  changés) ; si un secteur est dessiné, sa valeur et son revenu estimé, avec sa part de la ville.

### 5.6 Tableaux

- **Direction générale** : aucun tableau ; un renvoi vers chaque rapport.
- **Travaux publics** : secteurs de l'aqueduc (`sectorStats` : adresses desservies, débit, ratio de
  nuit) ; zones de stationnement (`snowPlan` : interdiction, décidée par, avancement) ; tournées
  (`toursOn` : fin prévue, fin projetée, retard, bacs oubliés) avec la comparaison de la fin
  projetée d'aujourd'hui à la moyenne des fins prévues des mêmes tournées les semaines précédentes
  (`plannedEndMin` des créneaux passés de `resume.json`, via `pastWeeks`). Comparaison d'heures de
  fin seulement, calculable aussi côté serveur.
- **Aménagement** : par quartier (29 quartiers, plus « hors quartier ») : zones, superficie,
  unités, logements, valeur. Par groupe de zonage (25) : zones, superficie.
- **Évaluation et finances** : par quartier : unités, logements, valeur totale, part de la ville,
  revenu estimé. **Règle des 5 unités** : un quartier de moins de 5 unités montre « moins de 5 »
  au lieu de ses valeurs, comme le Zonage du lot 2b. Aucun tableau par unité, aucun tri par indice
  d'utilisation.
- Les en-têtes de colonnes portent l'unité et la nature (« Valeur (réel, $) », « Revenu estimé
  (taux de démo, $) »).

### 5.7 Impression et CSV

- « Imprimer / PDF » appelle `window.print()`. Une feuille `@media print` met le rapport en pages
  lettre US, cache la scène, la barre, la frise et les boutons, garde la figure en image, évite de
  couper un tableau au milieu d'une ligne, et répète en pied de page « Démo non officielle —
  données ouvertes et simulations » et la période.
- « CSV » télécharge le tableau affiché, produit côté client (`Blob`), séparateur point-virgule,
  encodage UTF-8 avec BOM (ouverture correcte dans Excel en français), nombres sans séparateur de
  milliers et avec le point décimal, une première ligne de commentaire qui donne la période et la
  mention de démo. Nom du fichier : `rapport-<direction>-<aaaa-mm-jj>-<hhmm>-<tableau>.csv`.

### 5.8 Lot, visiteur sans l'API, documentation

- Mode classique et HTML-in-Canvas : mêmes rapports, même contenu, figures équivalentes (5.4).
- Le visiteur sans JavaScript lit le rendu serveur de chaque rapport.
- « À propos » gagne une section « Rapports » : période, figures capturées de la scène, nature
  des chiffres, règle des 5 unités, pas de conservation.
- Preuves : captures d'un rapport de chaque direction à l'écran (densité 2, comme le lot 2b), une
  impression en PDF d'un rapport (page 1 en PNG), un CSV d'exemple ; la vidéo de démonstration n'est
  pas refaite.
- **Le secteur dessiné de l'Évaluation survit au départ de l'environnement** (mon choix, après la
  relecture) : aujourd'hui `resetEvaluation()` l'efface au démontage, donc aucun rapport ne pourrait
  le montrer. Il est gardé dans l'état de l'Évaluation, réapparaît quand le visiteur revient, et
  s'efface par le bouton existant. Perdre un dessin en changeant d'environnement était de toute
  façon une frustration.
- Le lot commence par la correction laissée par le lot 2b (décision P44) : le contour de focus d'un
  code de zone estompé par le filtre (`zonage.css`).

## 6. Laissé au constructeur

- La mise en page exacte du document à l'écran (largeur de lecture, typographie), dans le style
  existant de l'application.
- Le choix des inscriptions redessinées en mode classique, pourvu qu'elles correspondent à celles
  du mode HTML-in-Canvas pour la même figure.
- Le découpage du code (un module `lib/rapports/` pur pour les chiffres et les tableaux, la capture
  dans la scène, les pages sous `app/carte/rapports/`) et la manière de tester l'impression.
