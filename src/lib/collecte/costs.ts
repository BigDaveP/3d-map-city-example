/**
 * Constantes de la collecte (spec 5.1, 5.6, 5.8), source unique : vitesses, temps d'arrêt, pénalités
 * de virage, capacité, vidage, flotte, jeux de jours, carburant et CO₂. Ce sont des valeurs de
 * simulation, documentées dans « À propos ». Module pur.
 */
import type { StreetClass } from "./graph";

export type TruckType = "bras" | "arriere";
export type Stream = "ordures" | "recyclage";

export const COSTS = {
  /** vitesse de roulage par classe de rue (km/h) */
  driveKmh: { local: 25, collectrice: 35, artere: 45 } satisfies Record<StreetClass, number>,
  /** vitesse pendant la collecte (km/h) */
  serviceKmh: 8,
  /** temps d'arrêt par bac (s) : bras automatisé, chargement arrière */
  stopSeconds: { bras: 9, arriere: 14 } satisfies Record<TruckType, number>,
  /** pénalité d'un virage à gauche (s) */
  leftTurnSeconds: 20,
  /** pénalité d'un demi-tour (s), permis seulement au bout d'un cul-de-sac */
  uTurnSeconds: 45,
  /** capacité d'un camion (bacs) */
  capacity: { ordures: 750, recyclage: 1100 } satisfies Record<Stream, number>,
  /** vidage, aller-retour du secteur au site de dépôt compris (s) */
  unloadSeconds: 25 * 60,
  /** camions par jour */
  fleet: { ordures: 8, recyclage: 4 } satisfies Record<Stream, number>,
  /** type de camion par matière */
  truck: { ordures: "arriere", recyclage: "bras" } satisfies Record<Stream, TruckType>,
  /** jeux de secteurs : lundi à vendredi (0 à 4) ; samedi reprend lundi, dimanche reprend mardi */
  daySets: 5,
  weekendDaySet: { samedi: 0, dimanche: 1 },
  /** recyclage aux deux semaines, les semaines ISO paires */
  recyclageIsoWeekParity: 0,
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
} as const;

const mps = (kmh: number) => kmh / 3.6;

/** Temps de roulage (s) sur `meters` d'une rue de classe `cls`. `slow` multiplie le temps (neige : COSTS.snow.driveSlow). */
export function driveSeconds(cls: StreetClass, meters: number, slow = 1): number {
  return (meters / mps(COSTS.driveKmh[cls])) * slow;
}

/** Temps de roulage (s) sur `meters` pendant la collecte, à la vitesse de service. */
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
