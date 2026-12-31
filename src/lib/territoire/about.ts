/**
 * Contenu de « À propos » (spec 5.1 ; lot 2b, spec 5.7) : avertissement « non officielle », sources et
 * licences, attributions affichées, réel et simulé par environnement, constantes de la journée de démo,
 * de la collecte, du zonage, de l'évaluation et du rinçage, table CUBF × groupe d'usage, limites
 * connues. Module pur : la page, l'accueil et les tests le lisent.
 */
import { CITY, SIM_CREDIT } from "../aqueduc/city";
import { RINCAGE } from "../aqueduc/rincage";
import { breakAt, scenarioSteps, SCENARIO_DAY } from "../aqueduc/scenario";
import { COSTS, HAZARDS } from "../collecte/costs";
import { ROTATION } from "../collecte/resume";
import { DEMO_RATES, FAMILY_LABEL, type CubfFamily } from "../evaluation/aggregate";
import { COMPATIBLE, INDICE_MIN_UNITES, NEUTRAL } from "../zonage/usage";
import { DAY_TIMES, hourLabel } from "./day";
import type { EnvId } from "./envs";
import { METEO_ATTRIBUTION, SNOW_THRESHOLD_CM } from "./meteo";
import { REF_TOTALS } from "./refTotals";

/** Phrase exigée par la spec, mot pour mot. */
export const NON_OFFICIAL =
  "Démo non officielle. Ni la Ville de Trois-Rivières ni aucune autre municipalité n'a produit, vérifié ou approuvé cette démo.";

export const ZONES_ATTRIBUTION = "Zones de stationnement de nuit : Ville de Trois-Rivières, Données Québec, CC-BY 4.0";
export const BASEMAP_ATTRIBUTION = "Fond de carte : OpenFreeMap / OpenMapTiles / OpenStreetMap";

/** Zonage de la Ville (Zonage, résumé sans JavaScript, « À propos »). */
export const ZONAGE_ATTRIBUTION = "Zonage : Ville de Trois-Rivières, Données Québec, CC-BY 4.0";
/**
 * Rôle d'évaluation foncière 2026 du MAMH (Évaluation, recherche, résumé sans JavaScript), publié sur
 * Données Québec sous CC-BY 4.0 (page du jeu : data/evaluation/SOURCE.md).
 */
export const ROLE_ATTRIBUTION = "Rôle d'évaluation foncière 2026 : ministère des Affaires municipales et de l'Habitation, Données Québec, CC-BY 4.0";
/**
 * Vannes et poteaux d'incendie réels de la Ville : montrés seulement par le rinçage (planification et
 * exécution, spec 5.3) ; le scénario de bris garde ses vannes simulées.
 */
export const RINCAGE_CREDIT = "Vannes et poteaux : Ville de Trois-Rivières";
/** Les attributions du lot 2b affichées dans la démo (Zonage, Évaluation, rinçage), listées dans « À propos ». */
export const REF_ATTRIBUTIONS = [ZONAGE_ATTRIBUTION, ROLE_ATTRIBUTION, RINCAGE_CREDIT] as const;
/** Vannes réelles et vannes simulées (spec 5.3) : la phrase de « À propos ». */
export const FLUSH_VALVES_NOTE =
  "Le scénario de bris garde ses vannes simulées ; les vannes et poteaux réels de la Ville servent seulement au rinçage, et le contrôle de chevauchement compare des conduites.";

/**
 * Crédits des vignettes de l'accueil : ce sont de vraies captures du fond de carte, des conduites, des
 * zones de stationnement de nuit, des rues de la collecte (avec ses camions simulés), du zonage et des
 * unités du rôle, donc leurs attributions s'affichent sous les cartes.
 */
export const THUMBS_CREDIT = `Vignettes : ${BASEMAP_ATTRIBUTION} · Conduites et zones : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 · Rues et adresses de la collecte : AQréseau et RQA, MRNF, CC-BY 4.0 ; camions simulés · ${ZONAGE_ATTRIBUTION} · Unités du rôle d'évaluation foncière 2026 : MAMH, Données Québec, CC-BY 4.0`;

/** Les quatre lignes d'attribution affichées là où les données apparaissent. */
export const ATTRIBUTIONS = [CITY.attribution.split(" · ")[0], ZONES_ATTRIBUTION, METEO_ATTRIBUTION, BASEMAP_ATTRIBUTION] as const;

/** Réseau routier et adresses de la Collecte (MRNF, CC-BY 4.0), affichés avec ses données. */
export const ROADS_ATTRIBUTION = "Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0";
export const ADDRESSES_ATTRIBUTION = "Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0";
/** Les attributions de la Collecte, en plus du fond de carte (lignes de « À propos » et du contrôle de la carte). */
export const COLLECTE_ATTRIBUTIONS = [ROADS_ATTRIBUTION, ADDRESSES_ATTRIBUTION] as const;
/** Ligne courte du pied du panneau de la Collecte (la complète : attribution de la carte, « À propos »). */
export const COLLECTE_SHORT_ATTRIBUTION = "AQréseau et RQA (MRNF), CC-BY 4.0";
/**
 * Les deux attributions de la Collecte en une ligne, pour le contrôle d'attribution de la carte : en
 * entier, elles débordent sur deux lignes à 1440 px et passent sous le sélecteur d'environnement. Les
 * lignes complètes restent dans « À propos » et dans le bandeau de la vidéo de la visite ; le pied du
 * panneau de la Collecte n'en garde que la ligne courte (`COLLECTE_SHORT_ATTRIBUTION`).
 */
export const COLLECTE_MAP_ATTRIBUTION = "Réseau routier (AQréseau) et adresses (RQA) : ministère des Ressources naturelles et des Forêts, CC-BY 4.0";
/** Mention des données simulées de la collecte, courte, pour le contrôle d'attribution de la carte. */
export const COLLECTE_MAP_SIM_CREDIT = "Camions, tournées et bacs : simulation";
/** Mention des données simulées de la collecte. */
export const COLLECTE_SIM_CREDIT = "Camions, tournées, aléas et bacs par côté de rue : simulation";

/** Mention des données simulées du déneigement (contrôle d'attribution, vidéo de la visite). */
export const SNOW_SIM_CREDIT = "Feux, ressources et avancement : simulation";

/**
 * Crédits de la vidéo de la visite (accueil, Aqueduc, Déneigement, Collecte, Zonage, Évaluation,
 * rinçage) : l'union des attributions affichées pendant la visite (réseau routier et adresses de la
 * Collecte en entier ; zonage, rôle, vannes et poteaux), puis les mentions de simulation. Bandeau sous
 * l'image et légende de la vidéo du visiteur sans l'API.
 */
export const VISIT_CREDITS = [
  `${ATTRIBUTIONS[0]} · ${ZONES_ATTRIBUTION} · ${ZONAGE_ATTRIBUTION}`,
  `${ROLE_ATTRIBUTION} · ${RINCAGE_CREDIT}`,
  `${METEO_ATTRIBUTION} · ${BASEMAP_ATTRIBUTION}`,
  `${ROADS_ATTRIBUTION} · ${ADDRESSES_ATTRIBUTION}`,
  `${SIM_CREDIT} · ${SNOW_SIM_CREDIT} · ${COLLECTE_MAP_SIM_CREDIT}`,
] as const;

export interface Source {
  dataset: string;
  publisher: string;
  licence: string;
  licenceHref: string;
  href: string;
  linkLabel: string;
  use: string;
}

const CC_BY = "https://creativecommons.org/licenses/by/4.0/deed.fr";
const nf = (n: number) => n.toLocaleString("fr-CA");

export const SOURCES: Source[] = [
  {
    dataset: "Conduites d'eau potable",
    publisher: "Ville de Trois-Rivières",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/7ad4ea4e-cfc5-417b-9eb8-6e7f379a8f6e",
    linkLabel: "Données Québec",
    use: "Tracé des 24 137 tronçons de l'environnement Aqueduc",
  },
  {
    dataset: "Stationnement de nuit",
    publisher: "Ville de Trois-Rivières",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/63037f5c-f592-4538-89b2-8a850e758b97",
    linkLabel: "Données Québec",
    use: "Zones A, B et C de l'environnement Déneigement",
  },
  {
    dataset: "Météo de la ville (GéoMet, citypageweather)",
    publisher: "Environnement et Changement climatique Canada",
    licence: "Licence du gouvernement ouvert – Canada",
    licenceHref: "https://ouvert.canada.ca/fr/licence-du-gouvernement-ouvert-canada",
    href: "https://api.weather.gc.ca/collections/citypageweather-realtime",
    linkLabel: "API GéoMet",
    use: "Conditions actuelles, prévision et neige des prochaines 36 h (accueil, Déneigement)",
  },
  {
    dataset: "Réseau routier AQréseau (Adresses Québec)",
    publisher: "Ministère des Ressources naturelles et des Forêts",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/adresses-quebec",
    linkLabel: "Données Québec",
    use: "Rues, classes de rue et noms de rue de l'environnement Collecte",
  },
  {
    dataset: "Référentiel québécois des adresses (RQA)",
    publisher: "Ministère des Ressources naturelles et des Forêts",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/referentiel-quebecois-des-adresses",
    linkLabel: "Données Québec",
    use: "Adresses de Trois-Rivières, d'où la Collecte estime le nombre de bacs de chaque côté de rue ; adresses touchées par un rinçage (à moins de 40 m d'une conduite rincée)",
  },
  {
    dataset: "Zonage",
    publisher: "Ville de Trois-Rivières",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/zonage-v3r",
    linkLabel: "Données Québec",
    use: `Les ${nf(REF_TOTALS.zones)} zones du règlement de zonage, leur groupe d'usage et leur date d'entrée en vigueur (Zonage)`,
  },
  {
    dataset: "Rôle d'évaluation foncière du Québec, géoréférencé 2026",
    publisher: "Ministère des Affaires municipales et de l'Habitation",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/roles-d-evaluation-fonciere-du-quebec",
    linkLabel: "Données Québec",
    use: `Les ${nf(REF_TOTALS.units)} unités d'évaluation de Trois-Rivières (Évaluation, « Ce qui est construit ici » du Zonage, recherche par adresse et par matricule) ; rôle caviardé, aucun champ de propriétaire`,
  },
  {
    dataset: "Vannes de réseau",
    publisher: "Ville de Trois-Rivières",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/vanne-reseau-v3r",
    linkLabel: "Données Québec",
    use: "Vannes réelles fermées à chaque étape d'un rinçage de secteur (Aqueduc)",
  },
  {
    dataset: "Poteaux d'incendie",
    publisher: "Ville de Trois-Rivières",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/poteaux-incendie-v3r",
    linkLabel: "Données Québec",
    use: "Poteaux réels ouverts à chaque étape d'un rinçage de secteur (Aqueduc)",
  },
  {
    dataset: "Quartiers (nom populaire)",
    publisher: "Ville de Trois-Rivières",
    licence: "CC-BY 4.0",
    licenceHref: CC_BY,
    href: "https://www.donneesquebec.ca/recherche/dataset/quartier-nom-populaire-v3r",
    linkLabel: "Données Québec",
    use: "Quartier de chaque zone et de chaque unité, gardé pour des agrégats par quartier (aucun affichage)",
  },
  {
    dataset: "Fond de carte (style « liberty »)",
    publisher: "OpenFreeMap, OpenMapTiles, contributeurs OpenStreetMap",
    licence: "ODbL (données OpenStreetMap)",
    licenceHref: "https://www.openstreetmap.org/copyright",
    href: "https://openfreemap.org",
    linkLabel: "openfreemap.org",
    use: "Rues, bâtiments 3D et noms de lieux de toutes les vues",
  },
];

/** Réel et simulé, environnement par environnement (spec 5.4). */
export const REALITY: Record<EnvId, { real: string; simulated: string }> = {
  aqueduc: {
    real: "Le tracé des conduites (diamètre, matériau, année de pose, classe) ; pour le rinçage, les vannes et les poteaux d'incendie de la Ville, et les adresses (RQA) proches des conduites rincées.",
    simulated:
      "Capteurs, mesures, secteurs, adresses desservies, débits et le bris de conduite de 14 h ; les durées, volumes, débits et baisses de pression du rinçage, estimés par des règles de démo.",
  },
  deneigement: {
    real: "Les trois zones de stationnement de nuit ; la prévision d'Environnement Canada quand elle annonce de la neige.",
    simulated: "Feux d'interdiction (inspirés du système de la Ville de Québec), ressources, avancement, neige quand la prévision réelle n'en annonce pas assez.",
  },
  collecte: {
    real: "Le réseau routier (AQréseau) et les adresses (RQA) de Trois-Rivières. Aucun jeu ouvert de collecte n'a été trouvé : rien d'autre n'est réel.",
    simulated:
      "Camions, secteurs, tournées et parcours ; aléas de chaque semaine (rues fermées, bacs oubliés, ralentissements, heure de la pause prévue, panne rare) ; bacs par côté de rue, estimés à partir des adresses ; sites du garage et de dépôt ; rotation des aléas sur 8 semaines ; la collecte a lieu chaque jour dans la démo.",
  },
  zonage: {
    real: `Les ${nf(REF_TOTALS.zones)} zones du règlement de zonage en vigueur (code, groupe d'usage, date) ; ce qui est construit dans chaque zone vient du rôle 2026.`,
    simulated:
      "Rien n'est simulé. Calculés : la superficie, « Ce qui est construit ici » et l'indice d'usage, approximatif (table CUBF × groupe d'usage faite pour la démo, « à vérifier »).",
  },
  evaluation: {
    real: `Les ${nf(REF_TOTALS.units)} unités du rôle d'évaluation foncière 2026 (valeurs, utilisation, logements, année, superficie, étages), caviardé : aucun propriétaire, aucune réidentification.`,
    simulated: "Rien n'est simulé. Calculés ou estimés : le bilan d'un secteur dessiné et les recettes foncières, aux taux de démo, sans catégories d'immeubles ni exemptions.",
  },
};

/** Constantes de la journée de démo, documentées (spec 5.2) ; heures locales de Trois-Rivières. */
export const DEMO_CONSTANTS: { label: string; value: string }[] = [
  { label: "Levée automatique de l'interdiction de la nuit", value: DAY_TIMES.banEnd },
  { label: "Début de la collecte : départ de toutes les tournées du jour", value: DAY_TIMES.collecteStart },
  { label: "Prévision de neige et alerte « décider l'interdiction »", value: DAY_TIMES.forecastAt },
  { label: "Décision par défaut de la direction (simulé), si le visiteur n'a pas décidé", value: DAY_TIMES.defaultDecisionAt },
  { label: "Bris de conduite au centre-ville (scénario de l'aqueduc)", value: DAY_TIMES.breakAt },
  { label: "Heure conseillée pour décider l'interdiction du soir ; plus tard, la décision reste possible", value: DAY_TIMES.decisionDeadline },
  { label: "Début de la neige simulée", value: DAY_TIMES.snowStart },
  { label: "Interdiction en vigueur, feux allumés, équipes sur le terrain", value: DAY_TIMES.banStart },
  { label: "Seuil de neige réelle qui déclenche l'alerte (prochaines 36 h)", value: `${SNOW_THRESHOLD_CM} cm` },
  { label: "Neige simulée quand la prévision n'en annonce pas assez", value: "12 cm" },
];

/** Pistes pour essayer la démo. */
export const TRY_IT = [
  "Ouvrir une alerte de l'accueil : la vue 3D de son environnement s'ouvre sur l'objet en cause.",
  "Dans l'Aqueduc, lancer le scénario de bris et fermer les vannes dans la coupe sous la rue.",
  "Passer de l'Aqueduc au Déneigement avec le sélecteur : la carte ne se recharge pas.",
  "Déplacer le curseur de la frise de 24 h : alertes et états suivent l'heure simulée.",
  "Dans la Collecte, à 10 h : cliquer la fiche d'un camion dans la scène, lancer l'optimiseur, puis rejouer la tournée contre le fantôme du parcours optimisé.",
  "Dans le Zonage : cliquer un code posé au sol, puis « Comparer » et une deuxième zone ; chercher une adresse dans la barre, puis passer à l'Évaluation : la même adresse reste sélectionnée.",
  "Dans l'Évaluation : « Dessiner un secteur » (clics, puis double-clic) pour son bilan et ses recettes estimées aux taux de démo.",
  "Dans l'Aqueduc : « Planifier un rinçage », puis avancer la frise : l'équipe va de poteau en poteau, vannes fermées et poteau ouvert dans la scène.",
];

const pct = (x: number) => `${Math.round(x * 100)} %`;

/**
 * Ce que la Collecte simule, en phrases (spec 5.8) : chaque phrase porte « Simulation ».
 */
export const COLLECTE_SIMULATED = [
  "Simulation : la collecte a lieu chaque jour dans la démo, de 7 h à la fin des tournées. Les secteurs suivent cinq jeux, de lundi à vendredi ; samedi reprend lundi et dimanche reprend mardi.",
  "Simulation : les camions, les secteurs et les parcours de la Ville. Le parcours planifié est une heuristique de proche en proche, raisonnable mais pas optimale. L'optimiseur (heuristique, sans garantie d'optimum) part aussi de l'ordre des rues de ce parcours, roulé au plus court en temps : sans « éviter les virages à gauche », son résultat ne dure jamais plus longtemps que le parcours planifié ; les sites du garage et de dépôt sont placés dans des zones industrielles plausibles, pas aux emplacements réels.",
  "Simulation : les bacs par côté de rue sont estimés à partir des adresses du RQA (numéros civiques distincts du côté, divisés par 1,6).",
  `Simulation : les aléas de chaque semaine, tirés d'une graine par tournée : de 0 à ${HAZARDS.maxBlocked} rues fermées pendant ${HAZARDS.closureSeconds / 3600} h, de 0 à ${HAZARDS.maxForgotten} bacs oubliés, ${pct(HAZARDS.slowShare[0])} à ${pct(HAZARDS.slowShare[1])} des rues ralenties de ${pct(HAZARDS.slowFactor[0])} à ${pct(HAZARDS.slowFactor[1])}, et rarement une panne (bris mécanique) : une chance de ${pct(HAZARDS.breakdown.chance)} par tournée et par semaine (30 des 600 cases de la rotation), le camion s'arrête de ${HAZARDS.breakdown.minutes[0]} à ${HAZARDS.breakdown.minutes[1]} min à un moment de sa tournée (« Panne — arrêt 47 min » sur sa fiche). Le tirage de la panne est salé pour que la matinée de démo de référence, le mardi 24 novembre 2026, en ait une (data/collecte/SOURCE.md). La pause de ${COSTS.pause.seconds / 60} min de l'équipe n'est pas un aléa : elle est prévue au plan à ${COSTS.pause.plannedAfterH} h 00 de tournée, et l'équipe la prend entre 2 h 45 et 3 h 15 selon la semaine. Les graines tournent sur ${ROTATION} semaines : on compte les semaines sans interruption depuis le lundi 1er janvier 2024, et la case est ce compte modulo ${ROTATION} (un numéro de semaine ISO ferait se suivre deux semaines de même case au passage d'une année de 53 semaines) ; « il y a ${ROTATION} semaines » tombe sur la case de cette semaine et en reprend les aléas ; la fiche le montre dans l'historique, la course fantôme ne le propose pas.`,
  "Simulation : la relecture et la course fantôme ont leur propre horloge (1 min/s, 10 min/s ou 1 h/s de tournée par seconde) et ne déplacent jamais l'horloge commune. Pour cette semaine, la relecture s'arrête à l'heure actuelle : la suite n'a pas encore eu lieu. Le fantôme est la même tournée une autre semaine (même matière, même secteur ; le recyclage à deux semaines d'écart), ou le parcours optimisé roulé sous les aléas de la semaine rejouée : mêmes rues ralenties, même pause, mêmes bacs oubliés et mêmes rues fermées pendant la même fenêtre. L'écart se mesure en minutes, à avancement égal : au même temps écoulé depuis le départ, la part du travail prévu (roulage, collecte, vidages et pause, à leur durée nominale ; rien pendant un contournement, un retour ou une panne) que chaque camion a accomplie, comptée en minutes du plan du camion rejoué. Il varie au plus d'environ une minute par minute et vaut l'écart des fins une fois les deux camions rentrés.",
  "Simulation : les bacs oubliés sont des signalements citoyens simulés (311), datés du passage du camion sur leur côté de rue. « Planifier un retour » n'est possible qu'après ce passage : le camion y retourne en chemin, ce qui allonge sa tournée.",
  "Simulation : la carte des lenteurs additionne, rue par rue, le temps perdu sur les 8 semaines simulées de chaque tournée du jour (4 passages en recyclage), par rapport au passage le plus rapide de la même rue dans le même sens et du même côté. L'historique est rejoué sans neige : seuls les ralentissements tirés pour chaque semaine y comptent. Ni un bac oublié, ni un contournement, ni les arrêts (pauses des équipes, vidages) n'y comptent : la carte montre des rues lentes, pas des équipes. Écart voulu à la conception, qui parlait d'arrêts longs : aucun classement des équipes.",
  `Simulation : les retards. Une tournée est en retard quand sa fin projetée (aléas et retours planifiés compris) dépasse de plus de ${COSTS.lateAlertMinutes} min la fin de son plan nominal : le parcours sans aléa, avec la pause de ${COSTS.pause.seconds / 60} min prévue à ${COSTS.pause.plannedAfterH} h 00 de tournée et la neige de la nuit connue à 7 h. La pause étant prévue, les aléas d'une semaine seuls restent sous ce seuil, sauf une panne : une tournée en panne passe en retard au début de la panne (avant, personne ne la connaît), soit 5 % des cases de la rotation. Des retours planifiés sur des bacs oubliés peuvent aussi le faire passer. Les exécutions restent plausibles (décision C5) : écart au plan nominal médian de 8 min, jamais plus de 60 min sans panne, aucune au-delà de 9 h ; une panne peut ajouter jusqu'à ${HAZARDS.breakdown.minutes[1]} min à cet écart (74 min au plus dans l'historique).`,
] as const;

/** Constantes de la collecte (spec 5.1, 5.8, décisions C3 à C6 et C12), lues dans `COSTS` (source unique). */
export const COLLECTE_CONSTANTS: { label: string; value: string }[] = [
  { label: "Vitesse de roulage : rue locale, collectrice, artère", value: `${COSTS.driveKmh.local}, ${COSTS.driveKmh.collectrice} et ${COSTS.driveKmh.artere} km/h` },
  { label: "Vitesse d'un arrêt à l'autre, sur les passages qui ramassent", value: `${COSTS.serviceKmh} km/h` },
  { label: "Arrêt par bac : bras automatisé (recyclage), chargement arrière (ordures)", value: `${COSTS.stopSeconds.bras} s et ${COSTS.stopSeconds.arriere} s` },
  { label: "Virage à gauche ; demi-tour (seulement au bout d'un cul-de-sac, ou dans un virage en épingle de plus de 165° à un nœud sans autre sortie)", value: `+${COSTS.leftTurnSeconds} s ; +${COSTS.uTurnSeconds} s` },
  { label: "Capacité d'un camion : ordures, recyclage", value: `${nf(COSTS.capacity.ordures)} et ${nf(COSTS.capacity.recyclage)} bacs` },
  { label: "Vidage : aller et retour au site de dépôt par le réseau, plus le temps sur place", value: `${COSTS.unloadOnSiteSeconds / 60} min sur place` },
  { label: "Camions par jour : ordures (chargement arrière), recyclage (bras automatisé)", value: `${COSTS.fleet.ordures} et ${COSTS.fleet.recyclage}` },
  { label: "Recyclage aux deux semaines : un jeu pour les semaines paires du compte depuis le 1er janvier 2024, un pour les impaires", value: `${COSTS.recyclageParities} jeux par jour` },
  { label: "Rotation des aléas", value: `${ROTATION} semaines` },
  { label: "Pause de l'équipe, prévue au plan (pas un aléa)", value: `${COSTS.pause.seconds / 60} min à ${COSTS.pause.plannedAfterH} h 00 de tournée` },
  { label: "Alerte de retard : au-delà du plan nominal, pause prévue et neige de la nuit comprises", value: `+${COSTS.lateAlertMinutes} min` },
  {
    label: `Neige de la nuit, dans les zones dont l'interdiction était en vigueur, jusqu'à ${COSTS.snow.untilHour} h`,
    value: `vitesses × ${String(COSTS.snow.speedFactor).replace(".", ",")}, arrêts × ${String(COSTS.snow.stopFactor).replace(".", ",")}`,
  },
  { label: "Carburant (estimation) : par km roulé, par heure de collecte ou au ralenti", value: `${String(COSTS.fuel.litresPerKm).replace(".", ",")} L/km ; ${String(COSTS.fuel.litresPerHour.toFixed(1)).replace(".", ",")} L/h` },
  { label: "CO₂ (estimation) par litre de diesel", value: `${String(COSTS.co2KgPerLitre).replace(".", ",")} kg` },
];

// ---------------------------------------------------------------------------------------------
// Lot 2b : Zonage, Évaluation, rinçage (spec 5.7)

const dec = (x: number, d?: number) => (d === undefined ? String(x) : x.toFixed(d)).replace(".", ",");
const families = (list: readonly CubfFamily[]) => list.map((f) => `${f} ${FAMILY_LABEL[f]}`).join(", ");
/** Remise en eau du scénario de bris (la même heure chaque jour). */
const RESTORED_AT = scenarioSteps(SCENARIO_DAY).find((s) => s.id === "retablissement")!.at;
const QUARTER = 15 * 60_000;

export interface RefConstant {
  env: "zonage" | "evaluation" | "rincage";
  label: string;
  value: string;
  /** d'où vient la valeur : « choix de la démo », « valeur de démo » (à vérifier), « taux de démo », « artifice de démo », « données » */
  status: string;
}

/**
 * Constantes épinglées du lot 2b (plan, « Pinned constants »), chacune avec sa valeur et son statut.
 * Les valeurs des modules purs sont lues ici ; celles des modules de la carte (codes au sol, couleurs,
 * cercle, caméras) sont recopiées, et tests/territoire-nav.test.ts vérifie qu'elles le sont fidèlement.
 */
export const REF_CONSTANTS: RefConstant[] = [
  { env: "zonage", label: "Simplification du tracé des zones", value: "Douglas-Peucker à 1,5 m (mètres MTQ), au moins 4 points par anneau", status: "choix de la démo" },
  {
    env: "zonage",
    label: "Codes au sol (HTML-in-Canvas)",
    value:
      "12 au plus, les plus proches du centre de l'écran ; un code déjà affiché compte pour 0,8 × sa distance (hystérésis) ; candidat si son point d'étiquette est à l'écran, à 40 px du bord, et si l'emprise de la zone fait au moins 140 px de large ; choix refait à la fin d'un mouvement et toutes les 500 ms pendant",
    status: "choix de la démo",
  },
  { env: "zonage", label: "Orientation des codes au sol", value: "cap de la caméra arrondi à 45°, mis à jour avec le choix des codes (aucune recapture)", status: "choix de la démo" },
  { env: "zonage", label: "Étiquettes MapLibre des codes et contours des zones", value: "codes dès le zoom 13, contours dès le zoom 14", status: "choix de la démo" },
  {
    env: "zonage",
    label: "Familles CUBF (premier chiffre du code)",
    value: ([1, 2, 4, 5, 6, 7, 8, 9] as const).map((f) => (f === 2 ? "2 et 3 Industries manufacturières" : `${f} ${FAMILY_LABEL[f]}`)).join(" · "),
    status: "données (domaine du MAMH)",
  },
  { env: "zonage", label: "Familles neutres de l'indice d'usage", value: `${NEUTRAL.join(" et ")} (réseaux, terrains vacants) : hors du compte, au numérateur comme au dénominateur`, status: "choix de la démo" },
  {
    env: "zonage",
    label: "Indice d'usage",
    value: `calculé à partir de ${INDICE_MIN_UNITES} unités comptées dans la zone ; en deçà, « Non calculable (moins de ${INDICE_MIN_UNITES} unités comptées) », et la ligne « Utilisation » donne des nombres plutôt qu'un pourcentage`,
    status: "choix de la démo",
  },
  { env: "zonage", label: "Caméra d'arrivée", value: "centre-ville, zoom 16, inclinaison 50°", status: "choix de la démo" },
  {
    env: "evaluation",
    label: "Couleurs des unités",
    value: "7 classes par quantiles de la mesure choisie ; points de 1,5 px au zoom 11 à 7 px au zoom 17 ; gris quand la mesure manque au rôle",
    status: "choix de la démo",
  },
  { env: "evaluation", label: "Cercle au clavier", value: `centré sur la vue ; rayon de ${nf(500)} m par défaut, de ${nf(100)} m à ${nf(3000)} m par pas de ${nf(100)} m`, status: "choix de la démo" },
  {
    env: "evaluation",
    label: "Taux de taxe ($ par 100 $ d'évaluation)",
    value: `résiduel ${dec(DEMO_RATES.residuel, 2)} $ ; non résidentiel ${dec(DEMO_RATES.nonResidentiel, 2)} $ ; ordres de grandeur de villes québécoises, sans source revendiquée`,
    status: "taux de démo",
  },
  {
    env: "evaluation",
    label: "Résidentiel ou non résidentiel",
    value: "famille CUBF 1 au taux résiduel, toutes les autres au taux non résidentiel ; sans catégories d'immeubles ni exemptions",
    status: "choix de la démo",
  },
  { env: "evaluation", label: "Caméra d'arrivée", value: "toute la ville, zoom 10,6, vue du dessus", status: "choix de la démo" },
  {
    env: "rincage",
    label: "Vitesse cible dans la conduite rincée",
    value: `${dec(RINCAGE.targetVelocity)} m/s (environ 5 pi/s, le minimum souvent cité pour le rinçage unidirectionnel)`,
    status: "valeur de démo",
  },
  { env: "rincage", label: "Volumes de conduite évacués par étape", value: `${RINCAGE.volumes} volumes (on cite souvent 2 à 3)`, status: "valeur de démo" },
  { env: "rincage", label: "Débit maximal d'un poteau d'incendie", value: `${RINCAGE.hydrantMaxLs} L/s (environ 950 gal US/min, poteau à deux sorties)`, status: "valeur de démo" },
  {
    env: "rincage",
    label: "Préparation et durée d'une étape",
    value: `${RINCAGE.setupMin} min de préparation, dont ${RINCAGE.travelMin} min de déplacement ; rinçage d'au moins ${RINCAGE.minFlushMin} min`,
    status: "valeur de démo",
  },
  { env: "rincage", label: "Journée de travail (tranche)", value: `${RINCAGE.trancheHours} h au plus ; un secteur entier est une campagne de plusieurs jours`, status: "choix de la démo" },
  {
    env: "rincage",
    label: "Baisse de pression simulée (modèle simplifié)",
    value: `quand le débit de l'étape dépasse ${dec(RINCAGE.feedVelocityMax)} m/s dans la conduite qui l'alimente`,
    status: "valeur de démo",
  },
  { env: "rincage", label: "Recherche d'une vanne au-delà d'une branche", value: `${RINCAGE.valveSearchM} m`, status: "choix de la démo" },
  {
    env: "rincage",
    label: "Adresses touchées",
    value: "adresses du RQA à moins de 40 m d'une conduite de distribution ou maîtresse rincée, chacune comptée une fois",
    status: "choix de la démo",
  },
  { env: "rincage", label: "Avis d'eau colorée", value: `du départ jusqu'à ${RINCAGE.noticeAfterH} h après la fin`, status: "choix de la démo" },
  {
    env: "rincage",
    label: "Heure de départ proposée",
    value: "la prochaine heure pleine après maintenant, au moins 8 h, au plus 23 h ; après 23 h, maintenant arrondi à la minute",
    status: "choix de la démo",
  },
  {
    env: "rincage",
    label: "Heures de départ permises",
    value: "de maintenant (à la minute) à 23 h de la journée simulée, ou maintenant passé 23 h ; un plan qui finit après minuit le dit, sans empêcher de planifier",
    status: "choix de la démo",
  },
  {
    env: "rincage",
    label: "Saison du rinçage",
    value: "mai à octobre ; la journée de démo est en novembre, d'où la note « Hors de la saison habituelle », jamais bloquante",
    status: "artifice de démo",
  },
  {
    env: "rincage",
    label: "Chevauchement avec le bris du scénario",
    value: `de ${hourLabel(breakAt(SCENARIO_DAY))} à ${hourLabel(RESTORED_AT)} (remise en eau) : un rinçage qui rince une conduite du bris dans cette fenêtre est signalé, avec un départ proposé au quart d'heure suivant, ${hourLabel(Math.ceil(RESTORED_AT / QUARTER) * QUARTER)}`,
    status: "choix de la démo",
  },
];

/** Table de correspondance CUBF × groupe d'usage de l'indice d'usage : approximative (choix de la démo). */
export const COMPATIBLE_TABLE: { group: string; families: string }[] = Object.entries(COMPATIBLE).map(([group, list]) => ({
  group,
  families: list.length ? families(list) : "Aucune : toute unité compte comme un écart",
}));

/** Limites connues et reports du lot 2b, dits tels quels dans « À propos ». */
export const REF_LIMITS = [
  "Couverture du rinçage : une conduite sans poteau d'incendie en aval ne peut pas être rincée dans un seul sens. La campagne du Centre-ville rince ainsi 18 km sur 29 km de conduites de distribution et maîtresses ; le résumé du plan donne cette couverture pour chaque secteur.",
  `Isolation : une branche sans vanne à moins de ${RINCAGE.valveSearchM} m n'est pas fermée ; l'étape le dit (« aucune vanne à moins de ${RINCAGE.valveSearchM} m : rinçage sans isolation »). Les vannes plus éloignées ne sont pas cherchées.`,
  "Étiquettes du rinçage : les étiquettes des vannes et du poteau peuvent se chevaucher quand la caméra est peu inclinée ou éloignée ; une étiquette qu'un empilement pousserait hors de l'écran ou élargirait trop reste à sa place.",
  "Codes au sol du Zonage : aucune règle de collision ; deux codes voisins peuvent se toucher.",
  "Valeur du bâtiment : 0 au rôle s'affiche « Aucun bâtiment au rôle » (terrain vacant, le plus souvent, ou valeur absente : le rôle ne les distingue pas).",
  "Logements : le rôle n'inscrit jamais 0 logement ; un nombre absent s'affiche « Non inscrit au rôle », même pour un commerce sans logement.",
  `Indice d'usage : un indice, « à vérifier » (droits acquis, usages complémentaires et exceptions ne sont pas dans les données), jamais calculé sous ${INDICE_MIN_UNITES} unités comptées (« Non calculable (moins de ${INDICE_MIN_UNITES} unités comptées) ») ; la ligne « Utilisation » y donne des nombres. Aucune liste d'unités par indice.`,
  "Noms de rue du rôle : en capitales sans accents à la source ; ils restent sans accents, et la recherche ignore accents, tirets et apostrophes.",
  "Règlement de zonage : aucune adresse stable de la grille de spécifications n'a été trouvée ; la fiche renvoie au règlement sans lien.",
] as const;
