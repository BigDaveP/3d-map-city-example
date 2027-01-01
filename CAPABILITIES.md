# CAPABILITIES.md : HTML-in-Canvas dans un outil de gestion du territoire

Ce que l'API HTML-in-Canvas permet dans un vrai contexte de gestion municipale, environnement par
environnement, avec les preuves. Démo non officielle : données ouvertes réelles de
Trois-Rivières (conduites, zones de stationnement de nuit, réseau routier AQréseau, adresses du RQA,
zonage, rôle d'évaluation foncière 2026 du MAMH, vannes et poteaux d'incendie, météo d'ECCC) et
données simulées, marquées comme telles (voir le
[README](README.md#données-et-licences)).

L'outil affiche les mêmes composants React de deux façons, sur la même carte MapLibre :

- **Classique** : les inscriptions (secteurs, capteurs, zones, fiches des camions, codes de zone, valeur
  d'une unité, équipe de rinçage) sont des marqueurs DOM plats,
  toujours au premier plan, absents du canvas.
- **HTML-in-Canvas** : les mêmes éléments sont montés dans le canvas de la carte, capturés en
  textures et dessinés par une custom layer (`src/client/hic3d/`) qui partage la profondeur des
  bâtiments. Ils restent du vrai HTML : boutons, focus clavier, noms accessibles.

Preuves régénérables par `npm run proofs:territoire` : [`docs/territoire/`](docs/territoire/)
pour l'outil, [`docs/aqueduc/`](docs/aqueduc/) pour le détail de l'Aqueduc, chacun avec son
`proofs.json`. Celles de l'outil (`docs/territoire/`) ont été reprises le 31 décembre 2026 avec le
lot 2b (Zonage, Évaluation, rinçage), et celles du rinçage le 1er janvier 2027 (images et relevé du
même lancement, `lot2b.reprise`) ; celles des rapports des directions (lot 3) le 1er janvier 2027
(section `lot3`, relancée seule, `lot3.reprise`) ; celles du détail de l'Aqueduc datent du 25 novembre 2026.
Toutes **sans GPU** (WebGL logiciel SwiftShader, Chromium 159.0.8154.112 pour l'outil, 1440 × 860),
horloge épinglée sur la journée scénarisée (ou son lendemain, pour la Collecte au centre-ville et la
fin de la visite). Les preuves des lots 2b et 3 sont prises à une densité de 2 (2880 × 1720) ; les autres
gardent la densité de 1 de leur première prise.

## En bref

- **Inscrire l'information là où elle se trouve.** Un état d'interdiction appartient à une zone,
  une pression à un point du réseau, une vanne à une rue : les marquages sont posés au sol ou dans
  la rue, en perspective, et pas par-dessus la ville.
- **Garder du vrai HTML dans la 3D.** Un marquage de zone est un bouton : on le focalise au
  clavier, un lecteur d'écran lit son nom avec la mention « simulé », un clic ouvre la fiche.
- **Respecter la profondeur.** Les bâtiments masquent les inscriptions, clics compris.
- **Exporter ce qu'on voit.** Les vidéos enregistrées depuis le canvas contiennent les
  inscriptions ; en mode classique, elles n'y sont pas.
- **Suivre ce qui bouge.** La fiche d'un camion de collecte est une surface HTML qui le suit
  dans la 3D pendant qu'il roule, passe derrière les immeubles, et s'ouvre d'un clic.
- **Une scène pour toute la ville.** Passer de l'Aqueduc au Déneigement, puis à la Collecte, au
  Zonage et à l'Évaluation, change les surfaces montées dans le même canvas, sans recharger la carte.
- **Écrire sur la ville elle-même.** Les codes de zone sont posés au sol entre les bâtiments, la
  valeur d'une unité au-dessus d'elle, le bilan d'un secteur dans le secteur dessiné.
- **Tirer un document de la scène.** La figure d'un rapport de direction est prise dans la carte 3D
  elle-même, ses inscriptions HTML rendues dans la scène ; en classique, les mêmes boîtes sont
  redessinées sur l'image.

## Matrice : la plateforme

| Capacité | Classique | HTML-in-Canvas | Preuve | Note |
|---|---|---|---|---|
| Une scène, plusieurs environnements | Oui | **Oui, mêmes surfaces remplacées dans le même canvas** | [Aqueduc](docs/territoire/bascule-1-aqueduc.png) → [Déneigement](docs/territoire/bascule-2-deneigement.png) · `bascule`, `sameMapAcrossEnvs: true` | Sélecteur d'environnement : même objet carte (`__id` 1 → 1), même canvas, un seul canvas dans la page, pas de rechargement. Les 12 surfaces de l'Aqueduc sont démontées ; restent `zone:A`, `zone:B`, `zone:C`. |
| Inscriptions dans la vidéo exportée | **Non** (carte seule) | **Oui** | [visite-hic.webm](public/territoire/visite-hic.webm) · images : [accueil](docs/territoire/visite-accueil.png), [bris](docs/territoire/visite-aqueduc.png), [décision](docs/territoire/visite-decision.png), [23 h 30](docs/territoire/visite-nuit.png), [collecte](docs/territoire/visite-collecte.png), [zonage](docs/territoire/visite-zonage.png), [évaluation](docs/territoire/visite-evaluation.png), [rinçage](docs/territoire/visite-rincage.png) | Visite de 22,3 s, WebM VP9 1440 × 994, 2,9 Mo : accueil, Aqueduc (bris), Déneigement (décision, 23 h 30), la Collecte le lendemain matin (×60 : les camions roulent et leurs fiches les suivent), le Zonage (codes au sol, 3,2 s), l'Évaluation (un secteur dessiné et son bilan, 3,1 s), puis le rinçage du lendemain (l'équipe, ses vannes fermées et son poteau ouvert, 4,2 s). Sous l'image de la carte (1440 × 804), le bandeau des crédits (190 px) : les neuf attributions, huit avec leur licence (dont AQréseau, le RQA, le zonage, le rôle, les vannes et poteaux d'incendie) et le fond de carte, qui n'en nomme pas, et les trois mentions de simulation, en cinq entrées. La carte est enregistrée depuis le canvas par `recordMap` (5,2 images/s sans GPU), puis montée sans les arrivées dans chaque environnement ; l'accueil, sans carte, est filmé à part. |
| Accueil et alertes | DOM | DOM | [accueil](docs/territoire/accueil.png) | L'accueil n'a pas de carte : HTML-in-Canvas n'y sert à rien. Ses vignettes sont de vraies captures de la scène (Collecte : camions et fiches à 10 h). À 14 h 05 : le bris, « Tournée mar-ord-3 en retard de 45 min » (« panne de 47 min à 9 h 20 », depuis 9 h 20), « 19 bacs oubliés signalés dans 11 tournées (simulé) » et un camion plein ; carte « 9 camions en tournée · 1 en retard ». La pause étant prévue au plan, une tournée passe en retard sur une panne (rare, 5 % des cases ; la matinée de démo a la sienne, choisie) ou sur des retours planifiés. |
| Sans l'API | Oui | **Oui, par repli** | [sans API](docs/territoire/sans-api.png) · `sans_api` | Chrome avec `--disable-blink-features=CanvasDrawElement` : mode classique, bandeau « Votre navigateur n'active pas HTML-in-Canvas », bouton « Voir la version HTML-in-Canvas en vidéo » (la visite). |

## Matrice : Aqueduc

| Capacité | Classique | HTML-in-Canvas | Preuve | Note |
|---|---|---|---|---|
| Nom de secteur couché au sol, en perspective | Non (étiquette plate) | **Oui** | [Aqueduc à 14 h 05](docs/territoire/aqueduc-hic.png) · [sol](docs/aqueduc/sol-hic.png) | Au bris, « BRIS PROBABLE » et la conduite en cause sont écrits dans la rue. |
| Masqué par les bâtiments | **Non** | **Oui** | [classique](docs/aqueduc/occlusion-classic.png) · [canvas](docs/aqueduc/occlusion-hic.png) | Même caméra : une tour coupe l'étiquette « 4,4 bar » de P-01 ; en classique, l'étiquette Centre-ville est posée sur un bâtiment (`building: true`). Les parties cachées des marquages au sol restent visibles à 45 % (fantôme). |
| Clic bloqué sur la partie masquée | **Non** | **Oui, avec du code** | `occlusion_*` | Classique : le clic sur l'étiquette posée sur le bâtiment sélectionne le secteur. Canvas : clic sur une lettre masquée → la carte reçoit le clic (`passThrough: 1`, aucune sélection) ; sur une lettre dégagée → secteur Centre-ville sélectionné. |
| Focus clavier, Entrée ouvre la fiche | Oui | **Oui, dans la scène** | [focus](docs/aqueduc/focus-hic.png) · `focus_*` | P-01 atteint en 8 Tab (classique) et 11 Tab (canvas, élément dans le canvas). |
| Lecteur d'écran | Oui | **Oui** | `aria_classic`, `aria_hic` | Mêmes noms accessibles, avec la mention de simulation : « Capteur de pression P-01 (simulation) : 4,4 bar, normal », « Secteur Centre-ville (simulé) : 2 417 adresses desservies ». |
| Coupe sous la chaussée, vannes en vrais boutons | Dans la fiche, à plat | **Dans la scène** | [coupe](docs/aqueduc/coupe-hic.png) · `coupe_hic` | Même composant. Étape « Isolation » : conduite 13C1949, bris, pressions, boutons « V-1878 · à fermer » et « V-3573 · à fermer ». |
| Étiquettes parmi les tubes souterrains | Par-dessus tout | **Dans la scène** (même tampon de profondeur) | [souterrain](docs/aqueduc/souterrain-hic.png) | 12 568 instances de tubes (maîtresses et centre-ville), diamètres exagérés ×12, indiqué à l'écran. Les tubes sont du WebGL2 maison, présents dans les deux modes. |
| Export vidéo du scénario de bris | Carte seule | **Avec les inscriptions** | [image à 5 s, classique](docs/aqueduc/video-classic-image-5s.png) · [canvas](docs/aqueduc/video-hic-image-5s.png) | Bouton « Exporter la vidéo » du récit : WebM VP9 1440 × 866, environ 10 s. |

## Matrice : Déneigement

| Capacité | Classique | HTML-in-Canvas | Preuve | Note |
|---|---|---|---|---|
| Marquage de zone couché au sol | Non (étiquette plate) | **Oui** | [23 h 30](docs/territoire/deneigement-2330-hic.png) | Nom, état (« Stationnement interdit · 23 h – 6 h ») et un seul chiffre (avancement, ou feux et leur état). Les zones A et B, décidées à 8 h en deux gestes, sont en vigueur ; C, sans interdiction, montre « 171 feux éteints ». |
| Le marquage suit la décision et l'heure | Oui (DOM) | **Oui, recapturé** | [avant 23 h 30](docs/territoire/visite-decision.png) · [23 h 30](docs/territoire/visite-nuit.png) | Dans la visite, C est retirée de la décision par défaut : « Interdiction ce soir · 171 feux programmés » devient « 171 feux éteints », puis A et B passent à « Stationnement interdit ». Au plus une capture par élément toutes les 2 s (règle de RULES.md). |
| Clic sur le marquage → fiche | Oui | **Oui, dans la scène** | [fiche de la zone A](docs/territoire/deneigement-fiche-zone-a.png) · `fiche_zone_a` | Clic au point projeté du marquage : fiche « Zone A », décidée par vous à 8 h 00, 102 feux allumés, 8 ressources assignées, avancement. |
| Focus clavier, lecteur d'écran | Oui | **Oui** | smoke `deneigement` | Chaque marquage est un `<button>` focalisable, nommé « Zone A : état, chiffre (simulé). Ouvrir la fiche. » |
| Masqué par les bâtiments | Non | Oui, mais peu visible | | À l'échelle de la ville (zoom ≈ 11), presque rien ne dépasse devant les marquages : ici l'apport est le marquage au sol, son interaction et l'export vidéo. |
| Feux d'interdiction (simulés) | Couche de cercles | Couche de cercles | [23 h 30](docs/territoire/deneigement-2330-hic.png) | 427 points : une couche MapLibre ordinaire dans les deux modes, avec clignotement. Ce n'est pas du HTML : HTML-in-Canvas n'est pas utilisé là où il n'apporte rien. |

## Matrice : Collecte

Les rues (AQréseau) et les adresses (RQA) sont réelles ; camions, tournées, aléas et bacs sont
simulés. Ici, HTML-in-Canvas porte une surface qui **bouge** : la fiche de chaque camion
(« Équipe 4 · ordures », un seul chiffre, l'écart au plan) le suit dans la scène pendant qu'il roule.

| Capacité | Classique | HTML-in-Canvas | Preuve | Note |
|---|---|---|---|---|
| Fiche qui suit un camion qui roule | Marqueur DOM replacé toutes les 250 ms | **Surface dans la scène, replacée dès qu'elle bouge** | [10 h](docs/territoire/collecte-1000-hic.png) · `collecte.direct_1000_hic` | 15 camions en tournée à 10 h, 5 fiches (8 au plus, seulement dans la zone libre de la carte, sans se recouvrir ; la sélectionnée, puis celles des camions en retard d'abord). Celle de l'équipe 3, en panne depuis 9 h 20 : « +45 min » et « Panne — arrêt 47 min », fixe tant qu'elle est à l'arrêt. La position est relue à chaque image dessinée (`anchorAt`) ; tant qu'un camion roule, la couche ne redemande une image que si une fiche a bougé d'au moins 0,5 px à l'écran (`MOVE_PX`, rendu à la demande) : 6 rendus/s à 10 h, contre 11,6 quand elle en redemandait une à chaque image. Le contenu n'est recapturé qu'au plus toutes les 2 s (aucune capture en 3 s ici), sauf à la sélection d'un camion : son cadre est recapturé tout de suite. Le HTML capturé ne s'anime pas seul : seule la position bouge. |
| Masquée par les immeubles | **Non** : le marqueur reste devant | **Oui**, clics compris | [canvas](docs/territoire/collecte-masque-hic.png) · [classique](docs/territoire/collecte-masque-classic.png) · `collecte.masque_*` | Le lendemain (mercredi) à 10 h 35, l'équipe 10 collecte au centre-ville ; vue basse (pitch 75, zoom 18, cap 167,5°). 51 % du fond de la fiche est caché par un immeuble, mesuré dans l'image rendue (sans GPU, SwiftShader). Clic sur la partie cachée : il traverse vers la carte (`passThrough: 1`, aucune fiche) ; sur la partie dégagée : fiche « Équipe 10 · ordures ». En classique, à la même caméra et à la même heure, le marqueur est posé devant l'immeuble. |
| Clic sur la fiche → fiche de la tournée | Oui | **Oui, dans la scène** | [fiche de tournée](docs/territoire/collecte-fiche-tournee.png) · `collecte.fiche_tournee` | Clic au point courant de la première fiche dégagée, ici celle de l'équipe 3, arrêtée par sa panne : fiche « Équipe 3 · ordures », « Panne — arrêt 47 min, reprise vers 10 h 07 », fin prévue et écart au plan (« +45 min · panne de 47 min à 9 h 20 »), durées de cette semaine et des 8 précédentes (9 barres), puis « Prévision de la journée » (aléas de la semaine compris, fin de tournée simulée) : km, km à vide, vidages, bacs, retours, carburant et CO₂ (estimation). La fiche du camion sélectionné est encadrée dans la scène. |
| Focus clavier, lecteur d'écran | Oui | **Oui** | `TruckCard` (`aria-label`) | Chaque fiche est un `<button>` nommé « Équipe 4 · ordures : +6 min sur le plan, 44 %, bac 58 % (simulé). Ouvrir la fiche de la tournée. » |
| Course fantôme dans la scène | Marqueur DOM | **Une seule fiche, sur l'horloge de la relecture** | [fantôme](docs/territoire/collecte-fantome.png) · `collecte.fantome` | Relecture de l'équipe 7 contre le parcours optimisé roulé sous les aléas de la même semaine : « en avance de 5 min à avancement égal » (au même temps écoulé, la part du travail prévu accomplie, en minutes du plan), et « +5 min · écart au fantôme » sur la fiche du camion rejoué. L'écart est continu : au pire 1,3 min de variation par minute de tournée sur 20 tournées, contre des sauts jusqu'à 67,6 min quand il se mesurait au nombre de bacs. La relecture a sa propre horloge ; l'horloge commune n'a pas bougé (×1). Cette semaine, elle s'arrête à l'heure actuelle (« jusqu'à 10 h 00 »). |
| Optimiseur et comparaison | DOM | DOM | [optimiseur](docs/territoire/collecte-optimiseur.png) · `collecte.optimiseur` | Heuristique dans un Web Worker, sans bloquer la page : premier résultat en 239 ms, final en 1,2 s (Chromium sans GPU, WebGL logiciel SwiftShader). Tournée mar-ord-7 : planifié 52,2 km, 6 h 40 (pause prévue comprise), 70 virages à gauche ; optimisé 45,1 km, 6 h 16, 33 virages à gauche ; carburant 45 → 41 L, CO₂ 120 → 109 kg (estimations). « Sans garantie d'optimum. » L'optimiseur part aussi de l'ordre des rues du parcours planifié : sans « éviter les virages à gauche », son premier résultat ne dure jamais plus longtemps que le planifié (vérifié sur les 100 tournées). Le parcours optimisé est tracé sur la carte. |
| Bacs oubliés, « Planifier un retour » | Couche de points | Couche de points | [bacs](docs/territoire/collecte-bacs.png) · `collecte.bacs` | À 10 h 30 : 7 bacs signalés dans 5 tournées (simulé), une seule alerte du jour dans la cloche. Un retour planifié : 2 pas de plus au parcours du camion, un bac de plus ramassé, fin plus tardive ; le bac quitte la carte. Aucune surface HTML de plus : les points restent une couche MapLibre. |
| Carte des lenteurs (8 semaines) | Couche de lignes | Couche de lignes | [lenteurs](docs/territoire/collecte-lenteurs.png) · `collecte.lenteurs` | 1 341 rues tracées, 922 avec du temps perdu ; elle remplace l'état des rues. L'historique est rejoué sans neige : seuls les ralentissements de chaque semaine comptent ; la légende ajoute la classe grise « < 30 s ». Des rues, pas des équipes : ni les pauses ni les vidages n'y comptent. |
| Dans la vidéo exportée | Non | **Oui** | [image de la visite](docs/territoire/visite-collecte.png) | Les fiches des camions, en mouvement, sont dans l'enregistrement du canvas. |

## Matrice : Zonage

Les 1 665 zones de la Ville et le rôle 2026 sont réels ; rien n'est simulé. L'indice d'usage (part
des unités dont l'usage CUBF est attendu dans le groupe de la zone) est calculé, « à vérifier », et
n'est pas calculé sous 5 unités comptées. Captures à une densité de 2.

| Capacité | Classique | HTML-in-Canvas | Preuve | Note |
|---|---|---|---|---|
| Codes de zone posés au sol, en perspective | Étiquettes MapLibre à plat | **Oui, au plus 12, les zones les plus visibles** | [canvas](docs/territoire/zonage-codes-hic.png) · [classique](docs/territoire/zonage-codes-classic.png) · `lot2b.zonage_codes_*` | Code et groupe d'usage, couchés au sol au centre de la zone, orientés au quart de tour le plus proche du cap. Les autres codes restent des étiquettes MapLibre ; un code posé au sol en est retiré. |
| Masqués par les bâtiments, clics compris | **Non** : l'étiquette passe par-dessus | **Oui** | [canvas](docs/territoire/zonage-codes-hic.png) · `lot2b.zonage_codes_hic.clicMasque`, `clicDegage`, `pointeurAuMilieuDesCodes` | Vue basse (zoom 16,8, inclinaison 58°, cap 0°) cherchée cap par cap jusqu'à un code en partie derrière un bâtiment, confirmée au pointeur : PIR-3115, dont le bord gauche passe sous l'angle du toit du grand bâtiment de la zone PIR-3057 (petite part, à peine visible sur la capture). Clic sur ce bord (point 667, 255) : le bouton de PIR-3115 ne le reçoit pas (`clicsSurLeCode: 0`, `passThrough: 1`), la carte le reçoit et ouvre la zone d'en dessous, PIR-3057 ; sur la partie dégagée (779, 255), le bouton le reçoit (`clicsSurLeCode: 1`). Ce qui se voit sur la capture : les codes RES-3063 et RES-3106, en fantôme derrière leurs bâtiments, ne reçoivent pas le pointeur posé en leur milieu ; les 9 autres codes sondés le reçoivent, PIR-3057 compris, bien qu'il paraisse en fantôme sous le toit plat de son bâtiment (limite notée). La partie cachée reste visible en fantôme, comme les marquages de l'Aqueduc. |
| Comparaison de deux zones | Deux marqueurs DOM | **Deux étiquettes au sol, « A · code » et « B · code », sur leurs zones** | [canvas](docs/territoire/zonage-comparaison-hic.png) · [classique](docs/territoire/zonage-comparaison-classic.png) · `lot2b.zonage_comparaison_*` | Clic sur une zone, « Comparer », clic sur la deuxième (ici RES-3648 et PIL-3064) : tableau à deux colonnes, les 9 lignes qui diffèrent soulignées. Les étiquettes `zcmp:A` et `zcmp:B` sont à moins de 1 px du point de leur zone. |
| Fiche, focus clavier, lecteur d'écran | Oui | **Oui** | smoke `zonage` | Chaque code au sol est un `<button>` nommé par son code, son groupe et « Ouvrir la fiche ». La fiche dit ce qui est construit dans la zone (unités, logements, valeur, année médiane, utilisation principale) et l'indice d'usage. |

## Matrice : Évaluation foncière

Les 52 147 unités du rôle 2026 de Trois-Rivières (MAMH) sont réelles ; le rôle est caviardé et sa
licence interdit la réidentification : aucun propriétaire, et aucune liste d'unités par indice. Les
recettes d'un secteur sont estimées aux taux de démo, sans catégories ni exemptions. Captures à une
densité de 2.

| Capacité | Classique | HTML-in-Canvas | Preuve | Note |
|---|---|---|---|---|
| Valeur de l'unité sélectionnée, posée sur elle | Marqueur DOM au point de l'unité | **Étiquette face caméra, relevée de 12 m au-dessus de l'unité** | [canvas](docs/territoire/evaluation-unite-hic.png) · [classique](docs/territoire/evaluation-unite-classic.png) · `lot2b.evaluation_unite_*` | Le 790 rue Saint-Francois-Xavier (graphie du rôle ; 12 logements, 925 200 $), seul à son point. Vue du dessus : le milieu du bas de l'étiquette tombe sur `point(mat)` (écart mesuré : 0 px, tolérance 4 px). En biais (inclinaison 55°), le bas de l'étiquette est à 0 px de la projection du point relevé de 12 m, calculée à part avec la matrice de la même image. |
| Bilan d'un secteur dessiné, dans la scène | Marqueur DOM | **Fiche posée dans le secteur** | [canvas](docs/territoire/evaluation-secteur-hic.png) · [classique](docs/territoire/evaluation-secteur-classic.png) · `lot2b.evaluation_secteur_*` | « Dessiner un secteur », quatre clics et un double-clic : 96 unités, 46,2 M$, médiane 272 700 $, recettes estimées 587 563 $/an, mêmes nombres que `sector()` et que le panneau. Le cercle au clavier (« Cercle autour du centre ») donne le même bilan. |
| Coloration de 52 147 unités | Couche de cercles | Couche de cercles | [vignette](public/territoire/mini-evaluation.webp) | Valeur au m² de terrain (par défaut), valeur totale ou année : 7 classes de même effectif. Ce sont des points : une couche MapLibre ordinaire dans les deux modes. |

## Matrice : rinçage de secteur (Aqueduc)

La séquence est calculée sur le vrai réseau, de la source vers les extrémités, avec les vannes et les
poteaux d'incendie réels de la Ville et les adresses du RQA (à moins de 40 m). Durées, volumes,
débits, baisses de pression et saison sont des règles de démo, listées dans « À propos ». Le scénario
de bris garde ses vannes simulées ; les vannes et poteaux réels de la Ville servent seulement au
rinçage, et le contrôle de chevauchement compare des conduites.

| Capacité | Classique | HTML-in-Canvas | Preuve | Note |
|---|---|---|---|---|
| Plan d'une journée de campagne | DOM et couches | DOM et couches | [canvas](docs/territoire/rincage-plan.png) · [classique](docs/territoire/rincage-plan-classic.png) · `lot2b.rincage_plan_*` | À 13 h 20 : Centre-ville, journée 7 sur 9, celle qui rince la conduite du bris ; départ proposé à 14 h 00. 17 étapes, 5 h 59, 279 m³ (estimé), 305 adresses touchées, avis d'eau colorée de 14 h 00 à 21 h 58. Note de conflit : « Chevauche le bris de conduite 13C1949 (14 h à 18 h 43) sur 1 étape : départ proposé à 18 h 45 », avec le bouton ; note de saison (24 novembre). « Planifier » reste actif. La tranche, numérotée, est tracée sur la carte. |
| Fiche de l'équipe qui suit sa route | Marqueur DOM | **Surface mobile dans la scène** | [canvas](docs/territoire/rincage-equipe-hic.png) · [classique](docs/territoire/rincage-equipe-classic.png) · `lot2b.rincage_equipe_*` | Journée 1, départ 9 h 00, étape 6 sur 14 (poteau 13P1184, vannes 13V4100 et 13V4262). Pendant 4 s à ×60, l'équipe roule du poteau précédent au sien : la fiche suit (10 déplacements sur 11 échantillons, 64 px ; le marqueur du mode classique, 15 sur 16, 60 px), son contenu recapturé au plus toutes les 2 s. |
| États des vannes et du poteau, dans la scène | Marqueurs DOM | **Étiquettes « Fermée » et « Ouvert » à leur point** | même preuve, `aT0Plus16` | À t0 + 16 min : phase rinçage, « 2 vannes fermées · poteau 13P1184 ouvert », « Rinçage · 60 L/s » ; les étiquettes `valve:13V4100`, `valve:13V4262` (« Fermée ») et `hydrant:13P1184` (« Ouvert ») sont des surfaces du canvas. |
| Couverture honnête | Oui | Oui | panneau du plan | Le Centre-ville rince 18 km sur ses 29 km : une conduite sans poteau en aval ne se rince pas dans un seul sens. 4 étapes sur 17 de la journée 7 n'ont aucune vanne à moins de 150 m : rinçage sans isolation, dit tel quel. Sur toute la ville, environ 697 km sur 940 km. |

**Limites connues du lot 2b.**

- Les vannes à plus de 150 m d'un poteau ne sont pas cherchées : l'étape est faite sans isolation.
- Caméra peu inclinée ou éloignée : les étiquettes des vannes et du poteau peuvent se chevaucher
  (et les numéros d'étape, une couche MapLibre, passent par-dessus) ; les codes de zone au sol n'ont
  pas de règle de collision, deux codes voisins peuvent se toucher.
- Une unité sans bâtiment au rôle est affichée « Aucun bâtiment au rôle » (valeur du bâtiment 0) ;
  les logements non inscrits, « Non inscrits au rôle ».
- L'indice d'usage est « à vérifier » : droits acquis, usages complémentaires et exceptions ne sont
  pas dans les données ; il n'est pas calculé sous 5 unités comptées.
- Pendant une capture en cours (une étiquette qui vient d'apparaître, une fiche qui change à ×300),
  une image de la vidéo peut montrer l'ancienne texture ou une texture partielle : le HTML capturé
  ne s'anime pas seul.
- Un code de zone au sol posé sous le toit plat d'un grand bâtiment (PIR-3057 dans la preuve) est
  dessiné en fantôme mais reçoit le pointeur en son milieu : le rendu et le test du pointeur ne
  tranchent pas toujours de la même façon sous un toit. Les codes derrière un mur (RES-3063,
  RES-3106) ne le reçoivent pas.

## Matrice : Rapports des directions

Quatre rapports imprimables (« Rapports » dans la barre), calculés dans l'onglet de minuit à l'heure
simulée de leur ouverture. Preuves à 15 h 00 de la journée de référence, après l'isolation du bris
(14 h 23, étape « Isolation » du scénario) et un rinçage du Centre-ville planifié à 14 h 50, à une
densité de 2 et **sans GPU** (SwiftShader) ; section `lot3` de `proofs.json`. Chaque capture montre le
rapport par-dessus la scène, défilé jusqu'à sa figure. Chaque PDF est lu par poppler : format
`pdfinfo` « 612 x 792 pts (letter) », le pied « Démo non officielle — données ouvertes et simulations
· <période> » sur chaque page (`pdftotext`), et sur l'image de chaque page, rien d'autre que lui dans
sa bande (un pied posé sur du texte s'extrairait quand même : d'où l'image). Dans chaque figure, la
bande #1f3a5f et l'intérieur blanc de chaque boîte sont relevés aux places disposées, dans les deux
modes, avec chaque ligne plus large que sa boîte (`lignesCoupees`). Le script sort en erreur si une
vérification échoue.

| Rapport | Sans JavaScript | Vivant (par-dessus la scène) | Figure HTML-in-Canvas | Figure classique | Impression | CSV |
|---|---|---|---|---|---|---|
| **Direction générale** | Oui, sans décision ni figure, une page (smoke `rapportsSsr`, `rapportsPrint`) | 7 chiffres clés, 3 décisions (10 h 00 direction, 14 h 23 et 14 h 50 vous), 5 alertes | [capture](docs/territoire/rapport-direction-generale-hic.png) · 1600 × 900, 3 étiquettes (réparation, rinçage, avis d'eau colorée), une capture par surface ; légende « Sans lieu sur la carte : » avec les 2 alertes de la Collecte | [capture](docs/territoire/rapport-direction-generale-classic.png) · mêmes 3 boîtes, aux mêmes places, redessinées | 2 pages lettre : la synthèse d'une page en page 1 (en-tête, chiffres clés, décisions, alertes), la figure en page 2 (R23) ; pied seul dans sa bande sur les 2 | Aucun tableau |
| **Travaux publics** | Oui (smoke `rapportsSsr`) | 5 chiffres clés (bris : 6 adresses sans eau ; rinçage : 14 étapes, 18,1 km sur 29,0 km, 502 m³, estimé), 3 décisions | [capture](docs/territoire/rapport-travaux-publics-hic.png) · 10 secteurs, 10 surfaces, une capture chacune ; le Centre-ville en 4 lignes entières : nom, état, « 6 adresses touchées (simulé) », « rinçage planifié » (R24) | [capture](docs/territoire/rapport-travaux-publics-classic.png) · 10 boîtes redessinées | [PDF](docs/territoire/rapport-travaux-publics.pdf) · [page 1](docs/territoire/rapport-travaux-publics-p1.png) : 3 pages, figure en page 2, pied seul dans sa bande sur les 3 | 3 tableaux ; [secteurs de l'aqueduc](docs/territoire/rapport-travaux-publics-secteurs-aqueduc.csv) (12 lignes), zones de stationnement (5), tournées (17) ; BOM, CRLF, première ligne « # Rapport Travaux publics — Journée simulée du mardi 24 novembre 2026, de 0 h 00 à 15 h 00 — … » |
| **Aménagement et urbanisme** | Oui (smoke `rapportsSsr`) | 3 chiffres clés (réel, indice), aucune décision (le Zonage se consulte) | [capture](docs/territoire/rapport-amenagement-hic.png) · 12 quartiers, 12 surfaces | [capture](docs/territoire/rapport-amenagement-classic.png) · 12 boîtes redessinées | 3 pages, figure en page 1, pied seul dans sa bande | quartiers (32 lignes : 29 quartiers, « Hors quartier »), groupes d'usage (27) |
| **Évaluation et finances** | Oui (smoke `rapportsSsr`) | 3 chiffres clés (23,6 G$ réel ; revenu 292,9 M$, taux de démo) | [capture](docs/territoire/rapport-evaluation-finances-hic.png) · 12 quartiers, 12 surfaces | [capture](docs/territoire/rapport-evaluation-finances-classic.png) · 12 boîtes redessinées | 3 pages, figure en page 1, pied seul dans sa bande | quartiers (32 lignes) |

Ce qu'apporte HTML-in-Canvas ici : les inscriptions de la figure sont de vraies surfaces HTML, posées au
sol dans la scène et capturées avec elle (« — inscriptions rendues dans la scène ») ; le mode classique
n'a pas de surfaces dans le canvas, il redessine les mêmes boîtes sur l'image (« — inscriptions
redessinées sur l'image »). Le contenu des rapports est le même dans les deux modes.

**Limites connues des rapports.**

- La règle des 5 unités (« moins de 5 ») n'est pas exercée par les vraies données : aucun quartier
  n'a moins de 5 unités (18 au moins pour l'Aménagement, 29 pour l'Évaluation et finances) ; elle
  est vérifiée par des tests unitaires.
- Une ligne plus large que la boîte d'étiquette (170 px) finit par « … ». Dans les preuves, ce sont
  des titres : « Notre-Dame-des-Sept-Allégresses » (Travaux publics), « Vieilles-Forges / Saint-Jean »
  (Aménagement, Évaluation et finances) et deux alertes du rinçage (Direction générale) ; le script
  des preuves les relève (`lignesCoupees`) et échoue si une autre ligne l'est. Une seule autre ligne
  le serait : avant l'isolement du bris, « 31 adresses touchées (simulé) » dépasse de 3 px. Le
  Centre-ville du bris isolé avec un rinçage planifié tient en 4 lignes entières (R24).
- La Direction générale imprime sur deux pages quand sa figure est prise : la synthèse d'une page est
  la première ; sans JavaScript, pas de figure, une seule page.
- Les figures sont prises sans GPU dans ces preuves (SwiftShader) ; une machine plus lente peut
  atteindre le délai de 10 s, et le rapport dit alors « Figure indisponible : délai de 10 s dépassé ».

## Ce qui n'est pas propre à HTML-in-Canvas

**Le texte au sol seul.** MapLibre pose déjà du texte à plat sur le sol avec une couche de
symboles (`text-pitch-alignment: "map"`). La différence réelle est que la scène contient du
**HTML** : interactif, focalisable, accessible, et masqué par les bâtiments, clics compris. Le
mode classique affiche les mêmes composants React en étiquettes plates, pour que la comparaison
porte sur le même contenu.

**Fantôme à 45 % (`GROUND_GHOST`).** La partie d'un marquage au sol cachée par un bâtiment n'est
pas effacée mais dessinée à 45 % d'opacité, pour que le chiffre d'un secteur reste lisible
derrière un immeuble. Les clics sur la partie cachée restent bloqués. Les étiquettes des capteurs,
elles, sont masquées complètement.

**Hit testing avec occlusion.** Le hit testing de l'API suit `canvasTransform` (matrice
projective 4×4 comprise) mais ignore la profondeur WebGL : sans rien faire, une étiquette cachée
derrière un immeuble reçoit quand même les clics. À chaque déplacement du pointeur, la surface
sous le curseur est trouvée par homographie inverse, puis redessinée sur ce seul pixel (scissor
1×1) dans une requête d'occlusion WebGL2 ; le verdict règle `pointer-events` de la surface. Au
`pointerdown`, sans verdict récent au même endroit, l'évènement est bloqué (échec fermé). Une
surface masquée reste dans l'ordre de tabulation ; quand elle reçoit le focus, la caméra se
recentre et elle est dessinée au travers des bâtiments. Code : `src/client/hic3d/HicHost.tsx`,
`occlusion.ts` et `panelLayer.ts`.

## Mesures, sans GPU (SwiftShader)

Section secondaire : la démo vise les possibilités de l'API, pas les chiffres. Ces mesures datent
du 25 novembre 2026 (`bench/results/aqueduc-meta.json`) et ont été prises sur la démo du réseau
d'eau seule, avant le passage à l'outil de territoire ; elles portent sur les mêmes couches et
étiquettes que l'environnement Aqueduc. Le banc vise maintenant `/carte/aqueduc` et tourne
toujours (essai `npm run bench:aqueduc -- --quick`, une configuration par mode, 41 s le
8 décembre 2026, sans erreur), mais la campagne complète n'a pas été refaite.

**Machine sans GPU** : WebGL2 = ANGLE + SwiftShader (logiciel), Chromium 158.0.8127.36 headless,
Intel Xeon 2,1 GHz × 4, vue 1280×800, DPR 1, 2 répétitions, environ 12 min
(`bench/results/aqueduc.csv`, section « Réseau d'eau » de `/bench`). Valeurs = moyennes des deux
répétitions.

Le banc force 20, 60 ou 120 étiquettes : les capteurs réels de la zone, puis des points de
mesure supplémentaires **simulés**, sans le filtre de pertinence ni le plafond de 8 de l'usage
normal. La caméra de départ n'en montre qu'une partie :

| Étiquettes (nominal) | 20 | 60 | 120 |
|---|---:|---:|---:|
| À l'écran, classique | 11 | 34 | 36 |
| À l'écran, HTML-in-Canvas | 12 | 37 | 38 |

(mesuré une fois, dans une passe séparée ; ces nombres varient de quelques étiquettes d'un
chargement à l'autre)

### Rotation de 90° en 8 s

| Étiquettes | Mode | FPS | Frame p95 | JS / image p95 |
|---:|---|---:|---:|---:|
| 20 | Classique | 12,2 | 100 ms | 0,9 ms |
| 20 | HTML-in-Canvas | 12,3 | 100 ms | 1,6 ms |
| 60 | Classique | 12,0 | 108 ms | 1,1 ms |
| 60 | HTML-in-Canvas | 11,3 | 108 ms | 4,2 ms |
| 120 | Classique | 11,7 | 108 ms | 1,1 ms |
| 120 | HTML-in-Canvas | 11,7 | 108 ms | 4,5 ms |

### Caméra immobile, horloge ×60 (12 s)

| Étiquettes | Mode | FPS | Frame p95 | JS / mise à jour p95 / max | Captures / min | Latence p50 * | p95 * | Échantillons |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 20 | Classique | 53,6 | 17 ms | 3,4 / 5,0 ms | 0 | 112 ms | 1 067 ms | 78 |
| 20 | HTML-in-Canvas | 45,6 | 67 ms | 3,5 / 8,9 ms | 390 | 644 ms | 1 169 ms | 51 |
| 60 | Classique | 53,6 | 17 ms | 3,3 / 6,5 ms | 0 | 79 ms | 1 066 ms | 174 |
| 60 | HTML-in-Canvas | 44,5 | 75 ms | 3,8 / 7,2 ms | 504 | 174 ms | 1 130 ms | 67 |
| 120 | Classique | 53,1 | 17 ms | 4,8 / 7,5 ms | 0 | 103 ms | 1 102 ms | 312 |
| 120 | HTML-in-Canvas | 41,0 | 83 ms | 4,8 / 10,6 ms | 970 | 167 ms | 1 135 ms | 112 |

### Lecture du scénario (5 étapes et fermeture des vannes, 3 s chacune)

| Étiquettes | Mode | FPS | Frame p95 | Captures / min | Latence p50 * | p95 * |
|---:|---|---:|---:|---:|---:|---:|
| 20 | Classique | 32,2 | 83 ms | 0 | 225 ms | 2 158 ms |
| 20 | HTML-in-Canvas | 29,7 | 83 ms | 352 | 443 ms | 1 963 ms |
| 60 | Classique | 33,2 | 83 ms | 0 | 207 ms | 2 037 ms |
| 60 | HTML-in-Canvas | 28,8 | 83 ms | 695 | 588 ms | 2 118 ms |
| 120 | Classique | 31,8 | 83 ms | 0 | 286 ms | 1 726 ms |
| 120 | HTML-in-Canvas | 25,9 | 92 ms | 1 631 | 509 ms | 1 989 ms |

### Vue souterraine (HTML-in-Canvas, 60 étiquettes)

| Tubes | Instances | FPS rotation | Frame p95 rotation | FPS immobile | Frame p95 immobile |
|---|---:|---:|---:|---:|---:|
| aucun (vue normale) | 0 | 11,3 | 108 ms | 44,5 | 75 ms |
| maîtresses et centre-ville | 12 568 | 10,4 | 117 ms | 44,0 | 83 ms |
| tout le réseau | 41 823 | 7,2 | 167 ms | 28,8 | 142 ms |

Requêtes d'occlusion (HTML-in-Canvas, survol de 10 étiquettes visibles, 5 seulement à
20 étiquettes, caméra immobile) : 88 à 98 ms en moyenne entre survol et verdict, 98 ms avec les
tubes des maîtresses, 143 ms avec tout le réseau, soit une à deux images de cette machine.

\* **Latence lecture → pixel** : de la réception SSE d'une lecture à l'image qui l'affiche
(classique : image qui suit la mise à jour du marqueur ; HTML-in-Canvas : dessin qui suit
l'upload de la texture), étiquettes à l'écran seulement, hors première capture. Moyenne
**pondérée par le nombre d'échantillons** des répétitions qui en ont. Trois réserves :

- **La cadence de 2 s fixe le p95.** Les étiquettes se mettent à jour au plus toutes les 2 s dans
  les deux modes (`useThrottled`) : le p95 (≈ 1,1 s immobile, ≈ 2 s pendant le scénario) mesure
  surtout cette attente, pas le pipeline.
- **Regroupement en HTML-in-Canvas.** Une capture compte pour un échantillon ; une lecture
  remplacée avant sa capture n'est pas comptée. D'où moins d'échantillons qu'en classique pour
  autant d'étiquettes à l'écran (112 contre 312 à 120 étiquettes), et des chiffres un peu
  optimistes pour le mode canvas.
- **Petits échantillons, forte variance.** Le p50 de 644 ms à 20 étiquettes (canvas, immobile)
  pondère deux répétitions très différentes (1 113 ms et 258 ms). Pendant la rotation (horloge
  ×1), il n'y a presque aucun échantillon (de 0 à 15) : ces latences ne sont pas reprises ici.

**Lecture.**

- **Rotation : pas de différence de FPS.** Sans GPU, le rendu 3D de la carte plafonne les deux
  modes à 11-12 images/s. Le JS par image est 2 à 4 fois plus haut en canvas (placement et
  géométrie de chaque surface) mais reste sous 5 ms.
- **Au repos, le canvas perd des images, et de plus en plus avec les étiquettes.** 45,6 → 44,5
  → 41,0 images/s pour 20, 60 et 120 étiquettes, contre ≈ 53 en classique quel que soit le
  nombre ; frame p95 de 67 à 83 ms contre 17 ms. Les captures (390 à 970 par minute, horloge ×60)
  et les redessins qu'elles déclenchent coûtent cher en WebGL logiciel.
- **Scénario : 2,5 à 6 images/s de moins en canvas**, l'écart grandit avec les étiquettes
  (jusqu'à 1 631 captures par minute à 120).
- **JS par mise à jour de données** (message du flux, rendu des étiquettes, captures) : p95 de
  3,3 à 4,8 ms dans les deux modes, maximum un peu plus haut en canvas (jusqu'à 10,6 ms contre
  7,5 ms).
- **Latence p50 plus haute en canvas** : 167-174 ms contre 79-103 ms au repos à 60 et 120
  étiquettes, 443-588 ms contre 207-286 ms pendant le scénario. Le p95, dominé par la cadence de 2 s,
  est équivalent.
- **Tubes** : les maîtresses (12 568 instances) coûtent peu ; tout le réseau (41 823) fait
  tomber la rotation à 7 images/s et le repos à 29 images/s : d'où le réglage par défaut.

À refaire sur une machine avec GPU (`npm run bench:aqueduc` ; la méta indique `"gpu"`) avant de
conclure sur les FPS : ici, tout redessin est payé par le CPU.

## Conclusion

**Dans un outil de gestion du territoire, l'approche tient ses promesses fonctionnelles.** La
carte 3D est le produit : un état d'interdiction appartient à une zone, une pression à un point
du réseau, une vanne à une rue. HTML-in-Canvas permet de les inscrire dans la scène en gardant du
vrai HTML : boutons focalisables, noms accessibles avec leur mention de simulation, clics bloqués
derrière les immeubles, fiches ouvertes depuis la scène, et des vidéos exportées qui contiennent
les inscriptions. Une surface peut aussi suivre un objet qui bouge : la fiche d'un camion de collecte
reste accrochée à lui, passe derrière les immeubles et s'ouvre d'un clic. On peut aussi écrire sur la
ville elle-même : les codes de zone couchés au sol entre les bâtiments, la valeur d'une unité du rôle
au-dessus d'elle, le bilan d'un secteur dans le secteur dessiné. Une même scène porte
plusieurs services de la ville : changer d'environnement remplace les surfaces dans le même canvas. Le mode classique montre la même information, mais
par-dessus la ville, sans profondeur, et rien de tout cela n'apparaît dans les vidéos.

**Le bon usage reste sobre.** Peu d'éléments dans la scène, choisis par environnement, par
couche active et par état (au plus 8 fiches de camion, 12 codes de zone) ; tout le reste (panneau, fiche, frise,
accueil, alertes, optimiseur) en DOM ordinaire. Les feux du déneigement, les bacs oubliés, la carte
des lenteurs et les 52 147 unités du rôle, de simples points et lignes, restent des couches MapLibre. Les captures
ont un coût réel sans GPU (mesures ci-dessus), et le mode classique reste indispensable : l'API
est expérimentale (flag ou Origin Trial) et chaque visiteur sans elle y bascule.
