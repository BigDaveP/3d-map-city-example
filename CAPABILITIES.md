# CAPABILITIES.md : HTML-in-Canvas dans un outil de gestion du territoire

Ce que l'API HTML-in-Canvas permet dans un vrai contexte de gestion municipale, environnement par
environnement, avec les preuves. Démo non officielle : données ouvertes réelles de
Trois-Rivières (conduites, zones de stationnement de nuit, réseau routier AQréseau, adresses du RQA,
météo d'ECCC) et données simulées, marquées comme telles (voir le
[README](README.md#données-et-licences)).

L'outil affiche les mêmes composants React de deux façons, sur la même carte MapLibre :

- **Classique** : les inscriptions (secteurs, capteurs, zones, fiches des camions) sont des marqueurs DOM plats,
  toujours au premier plan, absents du canvas.
- **HTML-in-Canvas** : les mêmes éléments sont montés dans le canvas de la carte, capturés en
  textures et dessinés par une custom layer (`src/client/hic3d/`) qui partage la profondeur des
  bâtiments. Ils restent du vrai HTML : boutons, focus clavier, noms accessibles.

Preuves régénérables par `npm run proofs:territoire` : [`docs/territoire/`](docs/territoire/)
pour l'outil, [`docs/aqueduc/`](docs/aqueduc/) pour le détail de l'Aqueduc, chacun avec son
`proofs.json`. Celles de l'outil (`docs/territoire/`) ont été reprises le 8 décembre 2026 avec la
Collecte ; celles du détail de l'Aqueduc datent du 25 novembre 2026. Toutes **sans GPU** (WebGL
logiciel SwiftShader, Chromium 158.0.8127.36, 1440 × 860, DPR 1), horloge épinglée sur la journée
scénarisée (ou son lendemain, pour la Collecte au centre-ville et la fin de la visite).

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
- **Une scène pour toute la ville.** Passer de l'Aqueduc au Déneigement, puis à la Collecte,
  change les surfaces montées dans le même canvas, sans recharger la carte.

## Matrice : la plateforme

| Capacité | Classique | HTML-in-Canvas | Preuve | Note |
|---|---|---|---|---|
| Une scène, plusieurs environnements | Oui | **Oui, mêmes surfaces remplacées dans le même canvas** | [Aqueduc](docs/territoire/bascule-1-aqueduc.png) → [Déneigement](docs/territoire/bascule-2-deneigement.png) · `bascule`, `sameMapAcrossEnvs: true` | Sélecteur d'environnement : même objet carte (`__id` 1 → 1), même canvas, un seul canvas dans la page, pas de rechargement. Les 12 surfaces de l'Aqueduc sont démontées ; restent `zone:A`, `zone:B`, `zone:C`. |
| Inscriptions dans la vidéo exportée | **Non** (carte seule) | **Oui** | [visite-hic.webm](public/territoire/visite-hic.webm) · images : [accueil](docs/territoire/visite-accueil.png), [bris](docs/territoire/visite-aqueduc.png), [décision](docs/territoire/visite-decision.png), [23 h 30](docs/territoire/visite-nuit.png), [collecte](docs/territoire/visite-collecte.png) | Visite de 19,0 s, WebM VP9 1440 × 930, 2,6 Mo : accueil, Aqueduc (bris), Déneigement (décision, 23 h 30), puis la Collecte le lendemain matin, horloge ×60 : les camions roulent et leurs fiches les suivent. Sous l'image de la carte (1440 × 804), le bandeau des crédits : les six attributions (dont AQréseau et le RQA) et les trois mentions de simulation. Les parties carte sont enregistrées depuis le canvas par `recordMap` (5,1 images/s sans GPU) ; l'accueil, sans carte, est filmé à part. |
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
| Masquée par les immeubles | **Non** : le marqueur reste devant | **Oui**, clics compris | [canvas](docs/territoire/collecte-masque-hic.png) · [classique](docs/territoire/collecte-masque-classic.png) · `collecte.masque_*` | Le lendemain (mercredi) à 10 h 35, l'équipe 10 collecte au centre-ville ; vue basse (pitch 75, zoom 18, cap 167,5°). 54 % du fond de la fiche est caché par un immeuble, mesuré dans l'image rendue. Clic sur la partie cachée : il traverse vers la carte (`passThrough: 1`, aucune fiche) ; sur la partie dégagée : fiche « Équipe 10 · ordures ». En classique, à la même caméra et à la même heure, le marqueur est posé devant l'immeuble. |
| Clic sur la fiche → fiche de la tournée | Oui | **Oui, dans la scène** | [fiche de tournée](docs/territoire/collecte-fiche-tournee.png) · `collecte.fiche_tournee` | Clic au point courant de la première fiche dégagée, ici celle de l'équipe 3, arrêtée par sa panne : fiche « Équipe 3 · ordures », « Panne — arrêt 47 min, reprise vers 10 h 07 », fin prévue et écart au plan (« +45 min · panne de 47 min à 9 h 20 »), durées de cette semaine et des 8 précédentes (9 barres), puis « Prévision de la journée » (aléas de la semaine compris, fin de tournée simulée) : km, km à vide, vidages, bacs, retours, carburant et CO₂ (estimation). La fiche du camion sélectionné est encadrée dans la scène. |
| Focus clavier, lecteur d'écran | Oui | **Oui** | `TruckCard` (`aria-label`) | Chaque fiche est un `<button>` nommé « Équipe 4 · ordures : +6 min sur le plan, 44 %, bac 58 % (simulé). Ouvrir la fiche de la tournée. » |
| Course fantôme dans la scène | Marqueur DOM | **Une seule fiche, sur l'horloge de la relecture** | [fantôme](docs/territoire/collecte-fantome.png) · `collecte.fantome` | Relecture de l'équipe 7 contre le parcours optimisé roulé sous les aléas de la même semaine : « en avance de 5 min à avancement égal » (au même temps écoulé, la part du travail prévu accomplie, en minutes du plan), et « +5 min · écart au fantôme » sur la fiche du camion rejoué. L'écart est continu : au pire 1,3 min de variation par minute de tournée sur 20 tournées, contre des sauts jusqu'à 67,6 min quand il se mesurait au nombre de bacs. La relecture a sa propre horloge ; l'horloge commune n'a pas bougé (×1). Cette semaine, elle s'arrête à l'heure actuelle (« jusqu'à 10 h 00 »). |
| Optimiseur et comparaison | DOM | DOM | [optimiseur](docs/territoire/collecte-optimiseur.png) · `collecte.optimiseur` | Heuristique dans un Web Worker, sans bloquer la page : premier résultat en 197 ms, final en 1,0 s. Tournée mar-ord-7 : planifié 52,2 km, 6 h 40 (pause prévue comprise), 70 virages à gauche ; optimisé 45,1 km, 6 h 16, 33 virages à gauche ; carburant 45 → 41 L, CO₂ 120 → 109 kg (estimations). « Sans garantie d'optimum. » L'optimiseur part aussi de l'ordre des rues du parcours planifié : sans « éviter les virages à gauche », son premier résultat ne dure jamais plus longtemps que le planifié (vérifié sur les 100 tournées). Le parcours optimisé est tracé sur la carte. |
| Bacs oubliés, « Planifier un retour » | Couche de points | Couche de points | [bacs](docs/territoire/collecte-bacs.png) · `collecte.bacs` | À 10 h 30 : 7 bacs signalés dans 5 tournées (simulé), une seule alerte du jour dans la cloche. Un retour planifié : 2 pas de plus au parcours du camion, un bac de plus ramassé, fin plus tardive ; le bac quitte la carte. Aucune surface HTML de plus : les points restent une couche MapLibre. |
| Carte des lenteurs (8 semaines) | Couche de lignes | Couche de lignes | [lenteurs](docs/territoire/collecte-lenteurs.png) · `collecte.lenteurs` | 1 341 rues tracées, 922 avec du temps perdu ; elle remplace l'état des rues. L'historique est rejoué sans neige : seuls les ralentissements de chaque semaine comptent ; la légende ajoute la classe grise « < 30 s ». Des rues, pas des équipes : ni les pauses ni les vidages n'y comptent. |
| Dans la vidéo exportée | Non | **Oui** | [image de la visite](docs/territoire/visite-collecte.png) | Les fiches des camions, en mouvement, sont dans l'enregistrement du canvas. |

## Lot 2b : à venir

Zonage et Évaluation foncière sont annoncés à l'accueil et dans le sélecteur, « À venir ». Ce que la
conception prévoit d'y inscrire dans la scène :

| Environnement | Dans la scène (HTML-in-Canvas) | Données |
|---|---|---|
| Zonage | Codes de zone posés au sol en perspective, masqués par les bâtiments ; comparaison de deux zones | Réelles (1 666 zones, CC-BY 4.0) |
| Évaluation | Valeur de l'unité sélectionnée et total d'un secteur dessiné à la main | Réelles (rôle 2026, caviardé, sans réidentification) |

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
reste accrochée à lui, passe derrière les immeubles et s'ouvre d'un clic. Une même scène porte
plusieurs services de la ville : changer d'environnement remplace les surfaces dans le même canvas. Le mode classique montre la même information, mais
par-dessus la ville, sans profondeur, et rien de tout cela n'apparaît dans les vidéos.

**Le bon usage reste sobre.** Peu d'éléments dans la scène, choisis par environnement, par
couche active et par état (au plus 8 fiches de camion) ; tout le reste (panneau, fiche, frise,
accueil, alertes, optimiseur) en DOM ordinaire. Les feux du déneigement, les bacs oubliés et la carte
des lenteurs, de simples points et lignes, restent des couches MapLibre. Les captures
ont un coût réel sans GPU (mesures ci-dessus), et le mode classique reste indispensable : l'API
est expérimentale (flag ou Origin Trial) et chaque visiteur sans elle y bascule.
