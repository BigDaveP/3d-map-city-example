# Lot 2b « Zonage, Évaluation, rinçage » : conception

Date : 31 décembre 2026. Demandé par David (« J'aimerais que tu fasses les autres lots »). Ville :
Trois-Rivières.
Base : `main` après la fusion du lot 2a (PR #5, commit db18dda). Branche :
`claude/jolly-cannon-ua3td4`.
Conception mère : `docs/superpowers/specs/2026-11-25-territoire-design.md`. Ses contraintes, ses
règles d'interface et son budget d'interface s'appliquent ici, sauf mention contraire. Les choix
de la Collecte (`2026-12-07-collecte-design.md`) servent de précédent pour le ton, la manière de
marquer ce qui est simulé et la documentation.

## 1. Intention

Le lot 1 a livré l'accueil, la scène 3D persistante, l'Aqueduc et le Déneigement. Le lot 2a a
livré la Collecte. Restent trois choses :
- deux environnements annoncés « À venir » sur l'accueil, **Zonage** et **Évaluation foncière** ;
- l'opération « planifier un rinçage de secteur » de l'Aqueduc, prévue par la conception mère
  (5.4) mais pas livrée au lot 1.

Après ce lot, les cinq environnements sont ouverts. Le lot 3 (« Rapports ») est confirmé par
David : **les rapports sont pour les directeurs**. Il aura sa propre conception, hors de ce
document ; ce lot ne fait que garder les données utiles aux rapports faciles à agréger (voir 5.6).

David a laissé l'initiative, comme pour la Collecte (« prends des initiatives pertinentes »,
« barre open »). Il a approuvé ce plan d'ensemble :

- **Zonage**
  - zones et codes posés au sol ;
  - fiche de zone et comparaison de deux zones ;
  - et ce qui est réellement construit dans chaque zone, d'après le rôle.
- **Évaluation**
  - valeur au mètre carré ;
  - fiche d'unité ;
  - secteur dessiné à la main, avec son total, sa répartition et ses recettes estimées.
- **Rinçage**
  - une séquence proposée sur le vrai réseau ;
  - les adresses touchées et un avis d'eau colorée ;
  - le déroulement sur l'horloge commune.

Le but reste celui de la démo : montrer ce qu'HTML-in-Canvas rend possible dans la gestion
réelle d'un territoire.
- Zonage et Évaluation montrent de l'information de référence **posée dans la ville** : codes au
  sol masqués par les bâtiments, fiches de valeur attachées à la bonne unité.
- Le rinçage montre une **opération planifiée** qui se déroule dans la scène.

**Succès :**
- **Zonage.** Un directeur ouvre le Zonage, clique une zone du centre-ville et lit son code, son
  usage et ce qui y est réellement construit. Il la compare à une zone voisine, côte à côte dans
  la scène.
- **Évaluation.** Il passe à l'Évaluation, dessine un quadrilatère autour d'un quartier et lit sa
  valeur totale, sa répartition par usage et ses recettes estimées.
- **Aqueduc.** Il planifie le rinçage d'un secteur pour l'après-midi, puis voit l'équipe
  avancer de borne en borne quand l'horloge y arrive.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Ouvrir **Zonage** et **Évaluation** sur l'accueil et dans la scène, au même niveau de finition
  que la Collecte : panneau, fiche, inscriptions dans la scène, recherche, « À propos », preuves.
- Les données de référence sont **réelles** : zonage de la Ville et rôle 2026 du MAMH, tous deux
  sous CC-BY 4.0. Ce qui est calculé ou simulé le dit (recettes estimées, indices d'usage,
  rinçage).
- Planifier un **rinçage** sur les vraies conduites, vannes et poteaux d'incendie de la Ville. Le
  plan s'exécute sur l'horloge commune, avec alertes et avis.
- Rendre **tout le territoire cherchable par adresse** : une adresse mène à sa zone et à son unité
  d'évaluation.

**Non-objectifs**
- **Modification du zonage ou du rôle** : consultation seulement (conception mère).
- **Les usages permis réels.** Ils sont dans la grille de spécifications du règlement, qui n'est
  pas dans les données ; la fiche le dit et renvoie au règlement.
- **Les rapports** : c'est le lot 3.
- **L'envoi réel d'avis aux résidents.** On compte les adresses touchées et on montre l'avis
  qu'on enverrait, sans rien envoyer (conception mère : pas de courriel simulé).
- **Un modèle hydraulique** : l'Aqueduc garde son modèle simplifié du lot 1.

**Anti-objectifs** (ce qui ferait échouer la démo même si elle fonctionne)
- **Tout ce qui pointe un propriétaire.**
  - Le rôle ouvert est caviardé, et sa licence interdit la réidentification. Aucune
    fonctionnalité ne doit croiser les données dans ce but.
  - Les indices d'usage (5.1) sont présentés comme des **indices statistiques d'une zone**, jamais
    comme une liste d'immeubles « non conformes ». La fiche d'une unité n'affiche jamais l'indice.
- **Des chiffres financiers qui ont l'air officiels.** Les recettes sont estimées à partir d'un
  taux choisi et marquées comme telles. Le taux par défaut est un taux de démo, nommé ainsi.
- **Trop de widgets.** Les règles du lot 1 tiennent :
  - une seule fiche à la sélection, deux en comparaison ;
  - un chiffre par marquage au sol ;
  - le budget de captures d'HTML-in-Canvas (RULES.md).
- **1 665 codes de zone en HTML.** Seules les zones proches et visibles portent une inscription
  HTML ; le reste est du texte de carte.

## 3. Contraintes

1. **Next 16 a des changements incompatibles** : lire `node_modules/next/dist/docs/` avant
   d'écrire (AGENTS.md).
2. **Sources, licences, tailles** (vérifiées le 31 décembre 2026, toutes accessibles depuis
   l'environnement de développement) :

   | Jeu | Producteur | Licence | Contenu |
   |---|---|---|---|
   | Zonage (`zonage-v3r`) | Ville de Trois-Rivières | CC-BY 4.0 | 1 665 zones ; GeoJSON environ 5,3 Mo ; dictionnaire PDF |
   | Rôle d'évaluation foncière 2026 | MAMH | CC-BY 4.0 ; caviardé ; réidentification interdite | Rôle de Trois-Rivières (`RL37067_2026.xml`, environ 97 Mo, sans géométrie) ; rôle géoréférencé du Québec (`ROLE2026_GEOPACKAGE.zip`, 573 Mo) |
   | Vannes de réseau (`vanne-reseau-v3r`) | Ville de Trois-Rivières | CC-BY 4.0 | Points ; GeoJSON 4,8 Mo |
   | Poteaux d'incendie (`poteaux-incendie-v3r`) | Ville de Trois-Rivières | CC-BY 4.0 | Points ; GeoJSON 2 Mo |
   | Conduites d'eau potable | Ville de Trois-Rivières | CC-BY 4.0 | Déjà dans `data/aqueduc` |
   | Adresses (RQA) | MRNF | CC-BY 4.0 | Déjà téléchargées par `collecte:data` ; pas versionnées en dehors des agrégats |
   | Quartiers (`quartier-nom-populaire-v3r`) et districts électoraux | Ville de Trois-Rivières | CC-BY 4.0 | Polygones ; optionnels, pour la recherche et le lot 3 |

   Les jeux de la Ville ont aussi des vannes de contrôle de débit, de réduction de pression et
   de maintien de pression. Le constructeur les prend s'ils servent le rinçage.
3. **Données prétraitées, versionnées, compactes**, par un script `npm run …:data`, comme les
   lots précédents :
   - le site ne télécharge rien à l'exécution ;
   - aucune clé d'API.

   Budget visé : **zonage ≤ 1,5 Mo gzip, évaluation ≤ 3 Mo gzip, rinçage ≤ 0,5 Mo gzip**.
   - Le constructeur simplifie les géométries du zonage, qui doivent rester justes à l'échelle
     de la rue.
   - Il garde seulement les champs du rôle dont l'interface a besoin.
4. **Les fichiers sources volumineux ne sont pas versionnés.** Le paquet géoréférencé de 573 Mo
   se télécharge dans un cache local ignoré par git, comme les archives du lot 2a. Le script doit
   tourner sur une machine sans GPU et sans outils SIG installés. GDAL n'est pas acquis : lire le
   GeoPackage en SQLite depuis Node est permis.
5. **Projection et précision** : WGS84, 6 décimales au plus, comme les autres jeux.
6. **Les deux modes de la scène.** HTML-in-Canvas et classique restent équivalents en fonction.
   Le mode classique utilise des éléments DOM et des étiquettes MapLibre.
7. **Accessibilité et langue** :
   - interface en français, termes du métier (rôle, unité d'évaluation, matricule, CUBF) ;
   - clavier ;
   - contrastes du système visuel du lot 1.
8. **Aucun envoi** : ni courriel, ni API externe à l'exécution.
9. **Commits** atomiques, en français, avec David en co-auteur (voir le plan).

## 4. Approches envisagées

1. **Consultation seule** : ce qu'annonçait la conception mère (fiches, comparaison, secteur
   dessiné). Sûr, mais en retrait de la Collecte : David veut que les environnements « aillent
   plus loin ».
2. **Consultation et croisements entre environnements** : zonage × rôle, rôle × secteur dessiné,
   aqueduc × adresses. **Retenue** : chaque croisement répond à une vraie question de directeur,
   et les données réelles le permettent.
3. **Interpréter le règlement**, c'est-à-dire extraire la grille des usages permis des PDF. Rejeté :
   - c'est hors des données ouvertes structurées ;
   - le risque d'erreur juridique est réel ;
   - le règlement fait foi.

Rinçage : séquence unidirectionnelle calculée sur le graphe des conduites (retenue), plutôt
qu'un ordre fixe simulé. Les vannes et poteaux réels rendent l'opération crédible.

## 5. Ce qui est décidé

### 5.1 Zonage

**Ce qu'on voit**
- Les 1 665 zones, remplies par **groupe d'usage** (`GROUPEUSAGE`), avec une palette lisible et
  une légende repliable.
- Les contours apparaissent au zoom.
- Les **codes de zone** (`ZONAGEMUNICIPALID`, par exemple `CNA-1027`) :
  - **posés au sol en perspective** en mode HTML-in-Canvas, masqués par les bâtiments ;
  - au plus une douzaine de zones proches et visibles portent une inscription HTML, choisies
    par la caméra avec hystérésis ;
  - les autres codes sont des étiquettes MapLibre.
- Un **filtre par groupe d'usage** : cliquer un groupe dans la légende assombrit les autres.

**Fiche de zone**, à la sélection
- Code, groupe d'usage, description (`V_DESCRIPTION`), statut, date d'entrée en vigueur,
  superficie.
- Ce que la fiche ne sait pas : « Les usages permis et les normes sont dans la grille de
  spécifications du règlement de zonage, qui fait foi », avec un lien vers la page du règlement
  de la Ville si le constructeur en trouve une stable.

**« Ce qui est construit ici »** (initiative), dans la fiche. C'est le croisement de la zone avec
les unités du rôle dont le point tombe dans la zone. Il donne :
- le nombre d'unités et de logements ;
- la répartition par **utilisation** (famille CUBF à un chiffre, par exemple « 1 Résidentiel »,
  « 5 Commercial », en barres) ;
- la valeur totale et la valeur médiane ;
- l'année de construction médiane.

**« Indice d'usage »** (initiative prudente)
- C'est la part des unités dont la famille CUBF ne correspond pas au groupe d'usage de la zone.
  La table de correspondance est faite par le constructeur, documentée et marquée approximative.
- Elle s'affiche en pourcentage avec le libellé « Indice, à vérifier : droits acquis, usages
  complémentaires et exceptions ne sont pas dans les données ».
- Jamais de liste ni de mise en évidence des unités concernées.

**Comparer deux zones**
- Un bouton « Comparer » dans la fiche, puis un clic sur une deuxième zone.
- Deux fiches compactes, côte à côte dans le panneau. En mode HTML-in-Canvas, chacune a aussi une
  étiquette au sol sur sa zone.
- Les mêmes lignes alignées ; les différences sont soulignées.
- « Fermer la comparaison » revient à une fiche.

**Recherche** : un code de zone, ou une adresse, qui donne la zone qui la contient.

### 5.2 Évaluation foncière

**Ce qu'on voit**
- Les **unités d'évaluation** (environ cinquante mille attendues), colorées par **valeur au mètre
  carré de terrain**. Une bascule permet de colorer plutôt par valeur totale, ou par année de
  construction.
- La forme visuelle est laissée au constructeur : points ou petites colonnes extrudées.
- Contrainte de lisibilité : on distingue un quartier cher d'un quartier modeste au zoom de la
  ville, et une unité d'une autre au zoom de la rue.
- Échelle de couleur par quantiles, légende avec les bornes en dollars.

**Fiche d'unité**, à la sélection
- Adresse, matricule, utilisation (code et libellé CUBF), nombre de logements.
- Valeurs : terrain, bâtiment, totale.
- Année de construction, superficie du terrain, étages, si le rôle les a.
- Aucune donnée caviardée n'est reconstituée, et aucun lien vers un registre externe.

En mode HTML-in-Canvas, la **valeur de l'unité sélectionnée** est posée dans la scène sur
l'unité. Un seul chiffre, la valeur totale ; le reste est dans la fiche.

**Secteur dessiné à la main**
- Un bouton « Dessiner un secteur » : clic, clic, clic, double-clic ou Entrée pour fermer, Échap
  pour annuler. Au clavier, un repli dessine un cercle autour du centre de la vue, de rayon
  réglable. Un seul secteur à la fois.
- Résultat dans le panneau, et posé dans la scène en mode HTML-in-Canvas :
  - nombre d'unités et de logements ;
  - valeur totale et médiane ;
  - répartition par utilisation ;
  - âge médian ;
  - part de la valeur foncière de la ville.

**Recettes estimées** (initiative)
- Deux champs de taux, en dollars par 100 $ d'évaluation : résiduel (résidentiel) et
  non résidentiel.
- Les valeurs par défaut sont des **taux de démo**, nommés ainsi. Si la Ville publie ses taux
  2026 d'une manière vérifiable, on cite la source ; sinon non.
- Le résultat est « Recettes foncières estimées : X $ par an (taux de démo, sans catégories
  d'immeubles ni exemptions) ».

**Recherche** : une adresse ou un matricule donne l'unité.

### 5.3 Rinçage d'un secteur (opération de l'Aqueduc)

**Ce qui existe**
- La couche « Rinçage 2026 » colore les secteurs simulés de l'Aqueduc par période de deux
  semaines (`FLUSHING_2026`).
- Il n'y a aucune opération.

**Ce qu'on ajoute**
- Une opération **« Planifier un rinçage »** dans le panneau de l'Aqueduc. On choisit un secteur,
  soit l'un des secteurs simulés existants, soit un secteur dessiné ; le constructeur choisit, en
  gardant la cohérence avec la couche existante.
- L'outil calcule une **séquence de rinçage unidirectionnel** sur le vrai graphe des conduites,
  en partant de la source et en allant vers les extrémités. Chaque étape comprend :
  - les **vannes réelles à fermer** ;
  - le **poteau d'incendie réel à ouvrir** ;
  - les conduites rincées ;
  - la durée et le volume.
- Les règles de calcul (vitesse cible, nombre de volumes de conduite) sont des constantes nommées
  et sourcées autant que possible. Ce sont des valeurs de démo si aucune source n'est vérifiable.
- **Résumé** :
  - nombre d'étapes, durée totale, volume d'eau ;
  - **adresses touchées**, comptées avec les adresses RQA proches des conduites rincées ;
  - **fenêtre d'avis d'eau colorée**.
- **Planifier** : choisir l'heure de départ **dans la journée simulée en cours** (voir
  « Horloge » ci-dessous). Le plan devient une action du visiteur sur l'horloge commune, comme
  les décisions du Déneigement et les retours de la Collecte ; il est rejouable et annulable.
- **Horloge** (choix du concepteur, après la relecture). L'horloge commune couvre une seule
  journée et remet les actions à zéro à minuit (conception mère, 5.2). Le rinçage reste donc
  dans la journée :
  - l'heure de départ va de l'heure courante à 23 h ; par défaut, la prochaine heure pleine
    après 8 h ;
  - si la séquence finit après minuit, le plan l'affiche (« se termine à 0 h 40 : la journée
    simulée s'arrête à minuit ») sans empêcher de planifier ;
  - beaucoup de villes rincent de jour, et la démo le fait aussi ;
  - on n'étend pas l'horloge à plusieurs jours dans ce lot.
- **Pendant l'exécution**, sur l'horloge commune :
  - l'équipe avance d'étape en étape ;
  - l'étape en cours est mise en évidence dans la scène ;
  - les vannes fermées et le poteau ouvert portent leur état ;
  - une **fiche d'équipe mobile** suit l'équipe, en réutilisant les surfaces mobiles d'HTML-in-Canvas
    de la Collecte.
- **Alertes**, sur le moteur du lot 1 :
  - « Rinçage en cours dans le secteur X » (info) ;
  - « Avis d'eau colorée : N adresses » (info), du moment où le plan est fait jusqu'à la fin ;
  - une **baisse de pression simulée** sur une étape où le modèle simplifié la prévoit (attention) ;
  - un **conflit** si le rinçage chevauche un bris ou une isolation en cours (attention, et le
    plan le signale avant de le planifier).
- **Réalisme** : un rinçage qui chevauche un bris actif ou l'isolation du scénario est signalé
  dans le plan, avec une heure de départ proposée après la remise en eau. Ne pas **bloquer** une
  action : David a refusé « Trop tard pour ce soir ». On signale et on propose, on n'empêche pas.
- **Saison** (choix du concepteur). La campagne de la Ville (couche « Rinçage 2026 ») va de mai
  à octobre, et la journée de démo est en novembre, avec de la neige le soir. Le plan affiche une
  note non bloquante : « Hors de la saison habituelle (mai à octobre) : risque de gel des poteaux
  d'incendie ; à éviter un soir d'opération de déneigement ». « À propos » dit que c'est un
  artifice de démo.
- **Vannes réelles et vannes simulées** (choix du concepteur). Le scénario de bris du lot 1 garde
  ses vannes simulées : on ne rouvre pas le lot 1, ni ses preuves ni sa vidéo.
  - Les vannes et les poteaux **réels** de la Ville apparaissent seulement dans l'opération de
    rinçage (planification et exécution), avec le libellé « Vannes et poteaux : Ville de
    Trois-Rivières ».
  - Le contrôle de chevauchement compare des **conduites** (conduites rincées contre conduites
    isolées ou en bris), pas des vannes : les deux modèles ne se contredisent donc jamais.
  - « À propos » le dit en une phrase.

### 5.4 Accueil, recherche, alertes, navigation

- **Accueil.** Les cartes Zonage et Évaluation deviennent actives, avec une vignette réelle et
  leur résumé :
  - Zonage : nombre de zones et de groupes d'usage ;
  - Évaluation : valeur foncière totale et nombre d'unités.

  La notion « À venir » disparaît pour ces deux environnements.
- **Recherche de la barre.** Les adresses mènent à la zone et à l'unité. Choix du plan : ce
  sont les adresses du rôle lui-même, liées à leur unité par le matricule, sans jointure
  spatiale ; le RQA sert au compte des adresses touchées par un rinçage. Les codes de zone et
  les matricules sont cherchables. Le constructeur choisit l'index ; il doit rester rapide et
  tenir dans le budget de données.
- **Alertes.** Zonage et Évaluation n'en ont pas (conception mère) ; le rinçage en a (5.3).
- **Passage entre environnements.** Si une adresse est sélectionnée, passer du Zonage à
  l'Évaluation garde l'adresse sélectionnée quand c'est possible (initiative).

### 5.5 HTML-in-Canvas : ce que ce lot ajoute à la démonstration

| Environnement | Inscription | Ce qu'elle démontre |
|---|---|---|
| Zonage | Codes de zone au sol en perspective, masqués par les bâtiments | Texte HTML (police, accessibilité) dans le plan du sol |
| Zonage | Deux étiquettes de comparaison sur deux zones | Plusieurs surfaces liées à une interaction |
| Évaluation | Valeur de l'unité sélectionnée | Ancrage précis sur un objet du rôle |
| Évaluation | Bilan du secteur dessiné | Surface créée par le visiteur |
| Aqueduc | Fiche d'équipe de rinçage mobile, états des vannes et du poteau | Réutilisation des surfaces mobiles |

Les règles de RULES.md s'appliquent telles quelles : captures au plus toutes les 2 s, 8 envois
par image au plus, la carte qui a le focus exemptée, test d'occlusion. Le repli classique est
équivalent.

### 5.6 En vue du lot 3 (rapports pour les directeurs)

Ce lot ne fait aucun rapport. Il garde les agrégats faciles à recalculer par quartier et par
district :
- le constructeur garde le quartier (nom populaire) ou le district de chaque unité et de chaque
  zone s'il l'obtient à faible coût ;
- les fonctions d'agrégat (secteur dessiné, zone) sont pures et réutilisables.

### 5.7 Lot, visiteur sans l'API, documentation

- Une PR pour le lot 2b, sur la branche de travail.
- Repli classique et bandeau sans l'API inchangés.
- La **vidéo de visite** passe par le Zonage (codes au sol), l'Évaluation (secteur dessiné) et un
  rinçage en cours, dans le même budget de durée et de taille (environ 20 s, moins de 3 Mo) ;
  le constructeur peut raccourcir les passages existants.
- Documentation à mettre à jour :
  - **README** ;
  - **CAPABILITIES** (matrices Zonage, Évaluation, rinçage) ;
  - **/a-propos** : sources, licences, ce qui est calculé ou simulé, taux de démo, table CUBF ×
    groupe d'usage, constantes de rinçage ;
  - un **`SOURCE.md`** par jeu (`data/zonage`, `data/evaluation`, et le complément de
    `data/aqueduc` pour les vannes et les poteaux).
- Preuves (`scripts/territoire-proofs.ts`) pour chaque inscription du tableau 5.5, avec l'horloge
  fixée comme avant.

## 6. Laissé au constructeur

- Le découpage des fichiers et des modules, en suivant l'interface `EnvModule` existante
  (`src/client/territoire/modules/types.ts`).
- Comment extraire Trois-Rivières du rôle géoréférencé, et au besoin le joindre au XML municipal
  par matricule. Comment obtenir un point par unité, ou un polygone si le paquet en a.
- Le format compact des données et l'index de recherche.
- La table de correspondance CUBF × groupe d'usage. Elle doit être documentée et marquée
  approximative.
- L'algorithme de séquence de rinçage. Il doit être unidirectionnel, à partir de la source, sur
  le graphe réel, avec des vannes et des poteaux réels.
- Les palettes, dans le système visuel du lot 1.
