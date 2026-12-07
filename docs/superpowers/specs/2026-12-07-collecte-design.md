# Environnement « Collecte » (lot 2a) : conception

Date : 7 décembre 2026. Demandé par David. Ville : Trois-Rivières.
Base : `main` après la fusion du lot 1 (PR #4). Branche : `claude/collecte`.
Conception mère : `docs/superpowers/specs/2026-11-25-territoire-design.md`. Ses contraintes, ses
règles d'interface et son budget d'interface s'appliquent ici, sauf mention contraire.

## 1. Intention

Le lot 1 a livré l'accueil, la scène 3D persistante, l'Aqueduc et le Déneigement. La Collecte y
est annoncée « À venir ». David veut une Collecte « un petit peu plus poussée » que l'état par
secteur prévu au départ. Ses mots :

- voir en temps réel, simulé, « la position exacte des personnes qui ramassent les poubelles » ;
- pas un système de punch, mais voir « combien de temps ça a pris faire la run », et comparer
  semaine après semaine la durée et le parcours utilisé ;
- simuler « le parcours le plus efficace selon le ramassage qui doit être fait » ;
- tenir compte des deux côtés de la rue ;
- « prends l'initiative de rajouter des belles fonctionnalités […] c'est de quoi pour s'amuser ».

Le but reste celui de la démo : montrer ce qu'HTML-in-Canvas rend possible dans la gestion
réelle d'un territoire. La Collecte s'y prête particulièrement bien, parce que de l'information
HTML y suit des objets **en mouvement** dans la 3D.

Succès : un visiteur ouvre la Collecte et voit les camions avancer dans les rues réelles, chacun
suivi par sa fiche dans la scène. Il ouvre une tournée, voit son temps et son parcours, les
compare aux semaines précédentes, puis lance « parcours optimal » et voit l'écart en kilomètres,
en temps et en km à vide.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Camions simulés positionnés sur les vraies rues, à l'heure de l'horloge commune.
- Fiche HTML-in-Canvas qui suit chaque camion dans la scène : équipe, avancement, remplissage,
  avance ou retard sur le plan.
- Tournées : durée réelle (simulée), parcours suivi, historique de 8 semaines, comparaison.
- Optimiseur de parcours interactif qui tient compte des deux côtés de la rue et du type de
  camion.
- Les fonctionnalités d'initiative de la section 5.6.

**Non-objectifs**
- Vraies données GPS ou de tournée : elles n'existent pas en données ouvertes ; tout est
  simulé et marqué comme tel.
- Suivi individuel des employés (heures, paie, performance personnelle) : on suit des
  **camions et des tournées**, pas des personnes. Les équipes portent un nom générique
  (« Équipe 3 »).
- Optimiseur exact ou de qualité industrielle : une heuristique honnête et expliquée suffit.
- Zonage, Évaluation, rinçage : lot 2b.

**Anti-objectifs**
- Tout ce qui ressemble à de la surveillance d'employés : classement de personnes, noms
  réalistes, alertes sur un individu.
- Trop de widgets : les règles du lot 1 tiennent (une seule fiche à la sélection, un seul
  chiffre par marquage au sol).
- Un optimiseur qui gèle la page.
- Rapporter un gain irréaliste : le parcours « réel » simulé doit être plausible, pas
  volontairement mauvais.

## 3. Contraintes

- Toutes celles de la conception mère : français, mentions « Simulation », attribution partout,
  « Démo non officielle », règles de `RULES.md`, repli classique, état propre à chaque
  visiteur, aucune clé API, budget d'interface, horloge commune `America/Toronto`.
- Commits en français, propres et atomiques, avec David en co-auteur (les trois lignes finales
  habituelles).
- **Réseau routier : AQréseau (gamme Adresses Québec), MRNF, CC-BY 4.0.** Il est vérifié sur
  l'API CKAN de Données Québec le 7 déc. 2026 (fiche `adresses-quebec` ; le produit évolue vers
  le « Référentiel québécois du transport terrestre », RQTT).
  - Le fichier couvre tout le Québec. Le script le télécharge une fois et ne garde que
    Trois-Rivières.
  - Les tronçons portent le nom de rue et la classe de route. La version gratuite n'a **ni
    plages d'adresses ni sens de circulation** : ces champs sont réservés aux produits payants.
  - Attribution : « Réseau routier : AQréseau, ministère des Ressources naturelles et des
    Forêts, CC-BY 4.0 ».
- **Adresses : Référentiel québécois des adresses (RQA), MRNF, CC-BY 4.0**, en fichier
  téléchargeable. Les adresses de Trois-Rivières sont rattachées à leur tronçon et à leur côté
  de rue, d'abord par le lien du RQA, sinon au tronçon le plus proche (40 m) (règles C1 et C2).
  - Bacs par côté = numéros civiques distincts ÷ 1,6 : une estimation simulée, dite comme
    telle.
  - Attribution : « Adresses : Référentiel québécois des adresses, ministère des Ressources
    naturelles et des Forêts, CC-BY 4.0 ».
- Sens uniques : aucun dans les données ouvertes ; seuls les carrefours giratoires en ont un,
  déduit de leur géométrie.
- Taille des données servies : budget de quelques Mo compressés au plus ; chargées seulement
  quand la Collecte est ouverte.
- Calcul dans le navigateur : l'optimiseur tourne dans un Web Worker et ne bloque jamais
  l'interface plus d'une image.

## 4. Approches envisagées

**A. Tout précalculé.** Le script calcule secteurs, tournées, historique et parcours optimal ;
le navigateur rejoue. Simple et déterministe, mais l'optimisation n'est qu'un résultat figé.

**B. Hybride (retenue ; David a laissé le choix).**
- Le script prépare une fois le graphe des rues (côtés gauche et droit), les bacs par côté, les
  secteurs, les tournées planifiées et 8 semaines d'historique simulé.
- Le client calcule les positions en direct à partir de l'horloge.
- L'optimiseur tourne à la demande dans un Web Worker, avec des paramètres.

Interactif, amusant, serveur sans état.

**C. Optimiseur côté serveur.** Écartée : charge serveur sans gain par rapport à B.

## 5. Ce qui est décidé

### 5.1 Modèle de la collecte

- **Graphe.** Les nœuds et les arêtes viennent des tronçons AQréseau de Trois-Rivières. Chaque
  arête a deux **côtés de service** (gauche et droit), avec leur nombre de bacs estimé. Les sens
  uniques sont respectés si les données les portent.
- **Types de camion** (choix réaliste, confirmé à David : il avait raison pour les deux côtés,
  avec une nuance) :
  - *bras automatisé* : ne ramasse que du côté droit, donc chaque côté avec des bacs est un
    passage obligatoire ;
  - *chargement arrière* : sur une rue locale, il ramasse les deux côtés en un seul passage
    (zigzag des équipiers) ; sur une artère, il faut deux passages, un par côté.
- **Secteurs et jours.** Les rues résidentielles sont réparties en secteurs, un par camion et
  par jour de semaine, par partition du graphe. La collecte commence à 7 h (`DAY_TIMES`).
- **Temps.** Temps de roulage par classe de rue, temps d'arrêt par bac, pénalité pour un virage
  à gauche et pour un demi-tour.
- **Capacité.** Le camion se remplit ; plein, il va vider au site de dépôt puis revient (la
  localisation du site est simulée).
- **Parcours « réel ».** Le parcours planifié de la Ville est simulé par une heuristique
  raisonnable, pas optimale. L'exécution réelle de chaque semaine ajoute des aléas
  déterministes (graine par semaine) : rue bloquée, bac oublié, ralentissements, pause.
- **Météo.** Neige (vraie prévision ou neige simulée de la journée) ou déneigement en cours :
  ralentissement documenté.
- **Historique.** 8 semaines passées, générées de façon déterministe, avec durée, km, km à vide,
  vidages, retours et parcours.

### 5.2 Optimiseur

- Problème : routage sur arcs avec arcs obligatoires (les côtés avec des bacs), variante du
  postier chinois / CARP avec capacité.
- Heuristique honnête : construction gloutonne (path-scanning), puis amélioration locale
  bornée dans le temps ; un résultat partiel s'affiche dès qu'il est disponible.
- Paramètres : type de camion, éviter les virages à gauche, interdire les demi-tours sauf
  cul-de-sac, capacité.
- Résultat : parcours, km, km à vide, durée estimée, nombre de vidages, virages à gauche,
  comparés au parcours réel de la semaine choisie.
- Le texte dit « heuristique » et « simulation » ; il ne promet pas l'optimum.

### 5.3 Ce qu'on voit dans la scène

- Rues du secteur du jour colorées par état : à faire, faite, en cours.
- Camions en direct (couche WebGL ou symboles MapLibre), position interpolée le long du
  parcours selon l'horloge commune.
- **Fiche HTML-in-Canvas par camion**, qui suit le camion dans la 3D (surface mobile ; HicHost
  sait déjà gérer `moving`). Elle est masquée par les bâtiments et cliquable.
  - Contenu : « Équipe 3 · 62 % · bac 71 % · +12 min ».
  - Un seul chiffre mis en avant ; le reste est en petit.
  - Les règles de capture (2 s) et de pertinence s'appliquent : au plus 8 fiches, les plus
    proches du centre de la vue.
  - En mode classique : marqueurs DOM équivalents.
- Parcours sélectionné : tracé fléché ; course fantôme en superposition (5.6).

### 5.4 Panneau et fiche

- Panneau :
  - **Aujourd'hui** : tournées du jour, chacune avec son avancement, son heure prévue de fin et
    son écart au plan ;
  - **Tournée** : une tournée sélectionnée ;
  - **Optimiser** : paramètres, bouton, résultat comparé.
- Fiche d'une tournée :
  - durée de cette semaine et des 8 précédentes (un seul petit graphique, sobre, une couleur
    d'accent) ;
  - km, km à vide, vidages, bacs, retours ;
  - choix de la semaine pour afficher son parcours.
- Pas de classement de personnes (anti-objectif).

### 5.5 Alertes (moteur du lot 1)

- Tournée en retard de plus de 20 min sur son plan (attention).
- Camion plein loin du dépôt (info).
- Bac oublié signalé (attention, 5.6).
- Neige qui ralentit la collecte (info).

Elles apparaissent dans la cloche et sur l'accueil. La carte Collecte de l'accueil devient
active, avec une vraie vignette.

### 5.6 Fonctionnalités d'initiative (David : « barre open »)

1. **Course fantôme.** On rejoue la tournée de la semaine choisie contre celle d'une autre
   semaine, ou contre le parcours optimal. Un camion fantôme translucide avance sur la même
   frise, et l'écart s'affiche en minutes.
2. **Bacs oubliés.** Des signalements citoyens simulés (311) apparaissent sur la carte.
   Opération : « Planifier un retour » sur une tournée ; le retour modifie le parcours et la
   durée.
3. **Carte des lenteurs.** Rues colorées par le temps perdu sur 8 semaines (arrêts longs,
   ralentissements).
4. **Km à vide, carburant et CO₂ estimés** pour chaque parcours, réel et optimal. Les facteurs
   sont documentés et marqués « estimation ».
5. **Lien avec le Déneigement.** Neige ou opération de déneigement : collecte ralentie, et le
   panneau le dit.
6. **Replay accéléré.** Ce sont ×1 et ×60 de l'horloge commune, plus un bouton « rejouer la
   tournée » qui la place au départ.

### 5.7 Lots, visiteur sans l'API, documentation

- Lot 2a (ce document) avec sa PR ; le lot 2b (Zonage, Évaluation, rinçage) suivra avec sa
  propre conception.
- Repli classique et bandeau sans l'API inchangés. La vidéo de visite est complétée par un
  passage dans la Collecte.
- README, CAPABILITIES (matrice Collecte : surfaces HTML mobiles masquées par les bâtiments),
  `/a-propos` (sources et simulations), `data/collecte/SOURCE.md`.

### 5.8 Choix du concepteur après la relecture (David a laissé l'initiative)

- **Collecte tous les jours de la journée scénarisée.** La journée de démo se répète chaque
  jour, collecte comprise : un visiteur qui arrive un samedi voit aussi des camions entre 7 h
  et la fin des tournées.
  - Les secteurs suivent cinq jeux qui tournent selon la date (lundi à vendredi ; la fin de
    semaine reprend lundi et mardi).
  - « À propos » le dit (« Simulation : la collecte a lieu chaque jour dans la démo »).
- **Hors des heures de collecte,** la vue ne reste pas vide :
  - le panneau montre les tournées du jour (terminées ou à venir) ;
  - un bouton bien visible, « Revoir la tournée », lance la relecture (point suivant).
- **Relecture et course fantôme : une horloge de relecture propre à la Collecte.** L'horloge
  commune n'est jamais déplacée par une relecture.
  - L'état « Relecture · semaine du … » est clair dans le panneau et sur la frise. Il porte
    son propre curseur et un bouton « Revenir au direct ».
  - Pendant une relecture, les camions en direct sont cachés et les fantômes affichés. Les
    autres environnements et les alertes ne bougent pas.
  - « Rejouer la tournée » utilise cette horloge.
- **Lien avec le Déneigement :** il se déclenche sur **la neige tombée la nuit précédente**,
  et non sur une opération en cours. Si le plan de déneigement de la nuit précédente avait une
  interdiction (donc de la neige), la collecte du matin est ralentie sur les rues des zones
  encore en cours ou mal dégagées. Le calcul lit le plan de la veille via `neige.ts`.
- **Matières :** ordures ménagères chaque semaine, recyclage aux deux semaines, avec des
  camions distincts. Pas de matières organiques (YAGNI).
  - « La même tournée d'une semaine à l'autre » se compare dans la même matière et le même
    secteur. Le recyclage se compare à deux semaines d'écart.
  - L'historique couvre 8 semaines d'ordures et 4 passages de recyclage par secteur.
- **Alertes sans charger la Collecte.** Un petit résumé statique par jeu de secteurs (durées
  prévues, aléas de la journée) est servi à part et lu par le moteur d'alertes, l'accueil et
  la cloche. Les actions du visiteur (« Planifier un retour ») passent par le store commun, et
  les alertes en tiennent compte.
- **Surfaces HTML-in-Canvas mobiles : travail neuf.** Le drapeau `moving` de HicHost n'est
  qu'un réglage du test d'occlusion. Le suivi par image (ancrage relu à chaque image, carte
  redessinée pendant le mouvement) est à construire et à tester. Les règles de `RULES.md`
  tiennent :
  - le HTML capturé ne s'anime pas tout seul ;
  - une capture au plus toutes les 2 s ;
  - seule la position bouge à chaque image.

## 6. Laissé au constructeur

- Les champs exacts d'AQréseau et la façon d'estimer les bacs par côté.
- Le format compact du graphe et de l'historique ; le budget de taille.
- Les constantes de temps (vitesse, arrêt par bac, pénalités), documentées dans « À propos ».
- La partition en secteurs et le nombre de camions (de l'ordre de 6 à 10 camions par jour).
- La forme exacte de l'heuristique et de son budget de temps.
- Le rendu des camions (couche WebGL, symboles) et du tracé fléché.
