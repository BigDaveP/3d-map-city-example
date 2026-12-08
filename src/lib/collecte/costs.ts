/**
 * Constantes de la collecte (spec 5.1, 5.6, 5.8, décision C3), source unique : vitesses, temps
 * d'arrêt, pénalités de virage, capacité, vidage, flotte, jeux de jours, carburant et CO₂. Ce sont des
 * valeurs de simulation, documentées dans « À propos ». Module pur.
 */
import type { StreetClass } from "./graph";

export type TruckType = "bras" | "arriere";
export type Stream = "ordures" | "recyclage";

export const COSTS = {
  /** vitesse de roulage par classe de rue (km/h) */
  driveKmh: { local: 25, collectrice: 35, artere: 45 } satisfies Record<StreetClass, number>,
  /** vitesse en roulant d'un arrêt à l'autre, seulement sur les passages qui servent un côté (km/h) */
  serviceKmh: 15,
  /** temps d'arrêt par bac (s) : bras automatisé, chargement arrière */
  stopSeconds: { bras: 9, arriere: 14 } satisfies Record<TruckType, number>,
  /** pénalité d'un virage à gauche (s) */
  leftTurnSeconds: 20,
  /** pénalité d'un demi-tour (s), permis seulement au bout d'un cul-de-sac */
  uTurnSeconds: 45,
  /** capacité d'un camion (bacs) */
  capacity: { ordures: 750, recyclage: 1100 } satisfies Record<Stream, number>,
  /** temps sur place au site de dépôt (s) ; l'aller et le retour se roulent par le réseau */
  unloadOnSiteSeconds: 12 * 60,
  /** camions par jour (recyclage : par jour et par parité de semaine) */
  fleet: { ordures: 10, recyclage: 5 } satisfies Record<Stream, number>,
  /** type de camion par matière */
  truck: { ordures: "arriere", recyclage: "bras" } satisfies Record<Stream, TruckType>,
  /** jeux de secteurs : lundi à vendredi (0 à 4) ; samedi reprend lundi, dimanche reprend mardi */
  daySets: 5,
  weekendDaySet: { samedi: 0, dimanche: 1 },
  /**
   * recyclage aux deux semaines : chaque jour a deux jeux, semaines paires (0) et impaires (1) du compte
   * continu des semaines (C13),
   * qui couvrent chacun la moitié des rues du jour
   */
  recyclageParities: 2,
  /** retard qui déclenche l'alerte (min) */
  lateAlertMinutes: 20,
  /** carburant : par km roulé, et par heure au ralenti ou en collecte (L) */
  fuel: { litresPerKm: 0.55, litresPerHour: 3.0 },
  /** CO₂ par litre de diesel (kg) */
  co2KgPerLitre: 2.68,
  /**
   * Neige de la nuit précédente : vitesses × 0,8 et temps d'arrêt × 1,15 dans les zones touchées,
   * jusqu'à 11 h. `driveSlow` est le facteur de temps de roulage correspondant (1 / 0,8).
   */
  snow: { speedFactor: 0.8, stopFactor: 1.15, untilHour: 11, driveSlow: 1 / 0.8 },
  /**
   * Pause de l'équipe (décision C12) : du travail prévu, pas un aléa. Le plan nominal la place au
   * premier pas après 3 h 00 de tournée (le milieu de la fenêtre de 2 h 45 à 3 h 15 où l'équipe la
   * prend, `HAZARDS.pauseAfterH`).
   */
  pause: { seconds: 15 * 60, plannedAfterH: 3 },
} as const;

const mps = (kmh: number) => kmh / 3.6;

/** Temps de roulage (s) sur `meters` d'une rue de classe `cls`. `slow` multiplie le temps (neige : COSTS.snow.driveSlow). */
export function driveSeconds(cls: StreetClass, meters: number, slow = 1): number {
  return (meters / mps(COSTS.driveKmh[cls])) * slow;
}

/** Temps de roulage (s) sur `meters` d'un passage qui sert un côté, à la vitesse de service. */
export function collectDriveSeconds(meters: number, slow = 1): number {
  return (meters / mps(COSTS.serviceKmh)) * slow;
}

/** Temps d'arrêt (s) pour `bins` bacs. `slow` multiplie le temps (neige : COSTS.snow.stopFactor). */
export function serviceSeconds(bins: number, truck: TruckType, slow = 1): number {
  return bins * COSTS.stopSeconds[truck] * slow;
}

/** Carburant (L) : `km` roulés et `hours` au ralenti ou en collecte (estimation). */
export function fuelLitres(km: number, hours: number): number {
  return km * COSTS.fuel.litresPerKm + hours * COSTS.fuel.litresPerHour;
}

/** CO₂ (kg) émis par `litres` de diesel (estimation). */
export function co2Kg(litres: number): number {
  return litres * COSTS.co2KgPerLitre;
}

/**
 * Garde des retours : un retour sur un bac oublié décidé jusqu'à une minute avant la fin du passage
 * signalé du camion sur son côté compte encore (les décisions de l'historique sont datées à la minute) ;
 * plus tôt, il est ignoré (le bac n'était pas encore signalé).
 */
export const RETURN_PASS_TOLERANCE_MS = 60_000;

/** Aléas d'une exécution (Simulation) : bornes et durées (décision C5). */
export const HAZARDS = {
  /** rues fermées (travaux) : de 0 à 2, contournées par le plus court chemin pendant la fermeture */
  maxBlocked: 2,
  /** un contournement plus long que cela (m) fait choisir une autre rue */
  maxDetourM: 2000,
  /** fermeture : une seule fenêtre de 2 h par exécution, qui commence dans les 5 premières heures */
  closureSeconds: 2 * 3600,
  closureStartWithinH: 5,
  /** bacs oubliés : de 0 à 3 */
  maxForgotten: 3,
  /**
   * ralentissements : une part des rues de 5 à 25 % selon la semaine, le plus souvent près de 5 % (tirage
   * au cube : quelques semaines chargées), chacune ralentie de 5 à 15 % (le même facteur à chaque passage)
   */
  slowShare: [0.05, 0.25] as const,
  slowFactor: [0.05, 0.15] as const,
  /**
   * pause de 15 min (prévue au plan à 3 h 00, `COSTS.pause`) : l'équipe la prend au premier pas après
   * 2 h 45 à 3 h 15 de tournée, selon la semaine
   */
  pauseSeconds: COSTS.pause.seconds,
  pauseAfterH: [2.75, 3.25] as const,
  /**
   * panne (bris mécanique, décision C14) : rare, sur 4 % des exécutions environ ; le camion s'arrête de
   * 30 à 60 min (à la minute) au premier pas après une part de 15 à 85 % de la durée de son plan nominal.
   * Tirée de la graine avec un sel à part (`salt`), sans toucher aux autres tirages ; le sel est choisi
   * pour que la matinée de démo documentée ait sa panne (voir data/collecte/SOURCE.md).
   */
  breakdown: { chance: 0.04, minutes: [30, 60] as const, atShare: [0.15, 0.85] as const, salt: 40 },
};
