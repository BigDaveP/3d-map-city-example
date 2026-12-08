/**
 * Résumé de la collecte (data/collecte/resume.json) et calendrier des tournées, sans les rues ni le
 * parcours : semaines (lundi local, compte continu des semaines, case de la rotation, jeux de la fin de semaine,
 * libellés relatifs), ralentissement par la neige de la nuit, forme de resume.json et lectures du plan
 * (`plannedFor`, `nominalFor`). Module pur et léger, sans `graph` ni `run` : la cloche, l'accueil et
 * les alertes de la collecte n'importent que lui. `run.ts` le réexporte.
 */
import { COSTS, type Stream } from "./costs";
import { atHour, dayStartOf, DAY_TIMES, type EnvAction, type ZoneId } from "../territoire/day";
import { snowPlan, snowSource } from "../territoire/neige";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Semaines de la rotation des aléas : la graine d'une semaine est celle de son compte mod 8 (C13). */
export const ROTATION = 8;

/** Jour de la semaine local (0 dimanche … 6 samedi) de l'instant t. */
const localWeekday = (t: number) => new Date(dayStartOf(t) + 12 * HOUR).getUTCDay();

/** Minuit local du lundi de la semaine de t (America/Toronto). */
export function weekStartOf(t: number): number {
  const back = (localWeekday(t) + 6) % 7;
  return dayStartOf(dayStartOf(t) + 12 * HOUR - back * DAY);
}

/** Lundi de référence du compte des semaines (C13) : lundi 1er janvier 2024, heure locale. */
const EPOCH_MONDAY = weekStartOf(Date.UTC(2024, 0, 1, 17));

/**
 * Compte continu des semaines (décision C13) : nombre de lundis entre le lundi de référence (1er janvier
 * 2024) et le lundi de la semaine de t, heure locale. Contrairement au numéro ISO, il avance d'une unité
 * chaque semaine, même au passage d'une année de 53 semaines ; négatif avant la référence.
 */
export function weekIndex(t: number): number {
  // arrondi : la semaine du changement d'heure dure une heure de plus ou de moins
  return Math.round((weekStartOf(t) - EPOCH_MONDAY) / (7 * DAY));
}

/** Case de la rotation de la semaine de t : compte des semaines mod 8 (0 à 7, même avant la référence). */
export const weekSlot = (t: number) => ((weekIndex(t) % ROTATION) + ROTATION) % ROTATION;

/**
 * Jeu de secteurs du jour de t (spec 5.8) : lundi à vendredi, 0 à 4 ; samedi reprend lundi et dimanche
 * mardi. Recyclage : parité du compte des semaines (0 paire, 1 impaire ; C13).
 */
export function daySetOf(t: number): { day: 0 | 1 | 2 | 3 | 4; parity: 0 | 1 } {
  const wd = localWeekday(t);
  const day = wd === 6 ? COSTS.weekendDaySet.samedi : wd === 0 ? COSTS.weekendDaySet.dimanche : wd - 1;
  return { day: day as 0 | 1 | 2 | 3 | 4, parity: (((weekIndex(t) % 2) + 2) % 2) as 0 | 1 };
}

/** Libellé relatif d'une semaine : « cette semaine », « semaine dernière », « il y a 3 semaines ». */
export function weekLabel(weeksAgo: number): string {
  return weeksAgo === 0 ? "cette semaine" : weeksAgo === 1 ? "semaine dernière" : `il y a ${weeksAgo} semaines`;
}

/** Lundi local `n` semaines avant le lundi `w` (on vise le mercredi, à l'abri du changement d'heure). */
const weeksBefore = (w: number, n: number) => weekStartOf(w - n * 7 * DAY + 2 * DAY);

/**
 * Historique relatif à `now` : les 8 semaines précédentes (ordures, `parity` null) ou les 4 passages
 * précédents de la parité `parity` du compte des semaines (recyclage), de la plus ancienne à la plus récente, avec
 * leur lundi réel, leur case de la rotation et leur libellé.
 */
export function pastWeeks(now: number, parity: 0 | 1 | null): { weekStart: number; slot: number; weeksAgo: number; label: string }[] {
  const current = weekStartOf(now);
  const out: { weekStart: number; slot: number; weeksAgo: number; label: string }[] = [];
  for (let n = 1; out.length < (parity === null ? 8 : 4); n++) {
    const w = weeksBefore(current, n);
    if (parity === null || daySetOf(w).parity === parity) out.push({ weekStart: w, slot: weekSlot(w), weeksAgo: n, label: weekLabel(n) });
  }
  return out.reverse();
}

/**
 * Zones ralenties le matin du jour de t par la neige de la nuit précédente (spec 5.8) : celles dont
 * l'interdiction de stationner était en vigueur cette nuit-là, d'après `snowPlan` lu à 05:59 (la nuit
 * appartient à l'opération de la veille, R10), ou plus tôt si t est encore dans la nuit. null : aucune.
 * Le ralentissement s'arrête à 11 h ; `simulateRun` l'applique.
 */
export function snowSlowZones(t: number, actions: readonly EnvAction[]): ZoneId[] | null {
  const day = dayStartOf(t);
  const night = Math.min(t, atHour(day, DAY_TIMES.banEnd) - 60_000);
  const zones = snowPlan(night, actions, snowSource(null))
    .filter((p) => p.ban === "en-vigueur")
    .map((p) => p.zone);
  return zones.length ? zones : null;
}

/** Moments d'une exécution qui bougent avec la neige (minutes depuis minuit local). */
export interface ResumeTimes {
  endMin: number;
  /** vidages : du départ vers le site de dépôt à la fin du vidage ; le dernier est celui de fin de tournée */
  dumps: [startMin: number, endMin: number][];
  /** passage du camion sur chaque bac oublié, dans l'ordre de `hazards.bins` */
  passMin: number[];
  /** panne (C14) : début et fin de l'arrêt ; absente sans panne */
  breakdown?: [startMin: number, endMin: number];
}

/**
 * Résumé d'une case de la rotation pour une tournée (sans retour), lu sans rues.json. Sans neige :
 * `plannedEndMin`, `dumps`, `hazards.bins[].passMin`. Avec la neige de la nuit (décision C5 : le plan
 * du jour en tient compte) : `snow[clé]`, voir `plannedFor`.
 */
export interface ResumeSlot {
  plannedStartMin: number;
  plannedEndMin: number;
  hazards: {
    forgotten: string[];
    blockedEdge: number | null;
    /** fenêtre de fermeture de la rue bloquée (minutes depuis minuit), ou null */
    closure: [startMin: number, endMin: number] | null;
    /** bacs oubliés : rue, passage du camion, et minutes qu'ajoute un retour décidé à ce passage */
    bins: { id: string; street: string; passMin: number; returnMin: number }[];
    /** panne (C14) : début et fin de l'arrêt, sans neige ; absente sans panne */
    breakdown?: [startMin: number, endMin: number];
  };
  dumps: [startMin: number, endMin: number][];
  /**
   * Moments avec la neige, par clé de zones (« A », « AB », « ABC »…), seulement pour les zones qui
   * changent quelque chose à cette tournée (`snowZones`) ; une zone absente n'y change rien.
   */
  snow: Record<string, ResumeTimes>;
  /** fin du parcours nominal, sans aucun aléa ni neige (décision C6), pause prévue à 3 h 00 comprise (C12) */
  nominalEndMin: number;
  /** fin du parcours nominal avec la neige, par clé de zones (voir `nominalFor`) */
  nominalSnow: Record<string, number>;
}

/** data/collecte/resume.json : un jeu par jeu de tournees.json, dans le même ordre. */
export interface ResumeData {
  version: 2;
  daySets: {
    day: 0 | 1 | 2 | 3 | 4;
    stream: Stream;
    parity: 0 | 1 | null;
    tours: {
      id: string;
      /** zones dont la neige ralentit cette tournée avant 11 h */
      snowZones: ZoneId[];
      /** les 8 cases de la rotation ; recyclage : null pour les cases de l'autre parité */
      slots: (ResumeSlot | null)[];
    }[];
  }[];
}

/** Clé des zones ralenties qui comptent pour une tournée : « A », « BC »… ; "" sans neige utile. */
export function snowKey(slowZones: readonly ZoneId[] | null, snowZones: readonly ZoneId[]): string {
  return snowZones.filter((z) => slowZones?.includes(z)).join("");
}

/**
 * Exécution prévue d'une tournée (décision C5) : fin, vidages et passages sur les bacs oubliés, aléas
 * de la case compris, avec la neige de la nuit connue à 7 h (`snowSlowZones`). C'est la projection de
 * l'exécution en direct sans retour, panne comprise (C14 ; `toursOn` ne la compte qu'à partir de son
 * début) ; « en retard » se mesure contre `nominalFor` (C6).
 */
export function plannedFor(slot: ResumeSlot, snowZones: readonly ZoneId[], slowZones: readonly ZoneId[] | null): ResumeTimes {
  const key = snowKey(slowZones, snowZones);
  if (key) return slot.snow[key];
  const base: ResumeTimes = { endMin: slot.plannedEndMin, dumps: slot.dumps, passMin: slot.hazards.bins.map((b) => b.passMin) };
  if (slot.hazards.breakdown) base.breakdown = slot.hazards.breakdown;
  return base;
}

/**
 * Plan du répartiteur (décision C6) : fin du parcours nominal, sans aléa, avec la pause de 15 min
 * prévue à 3 h 00 de tournée (C12) et la neige de la nuit connue à 7 h. Une tournée est en retard quand la fin projetée de son exécution (aléas et retours du
 * visiteur) dépasse cette fin de plus de 20 min (`COSTS.lateAlertMinutes`).
 */
export function nominalFor(slot: ResumeSlot, snowZones: readonly ZoneId[], slowZones: readonly ZoneId[] | null): number {
  const key = snowKey(slowZones, snowZones);
  return key ? slot.nominalSnow[key] : slot.nominalEndMin;
}
