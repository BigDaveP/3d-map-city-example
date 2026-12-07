/**
 * Exécution d'une tournée (Simulation) : le parcours planifié, roulé à partir d'une heure de départ, avec
 * des aléas déterministes tirés d'une graine (rue fermée pour deux heures, bacs oubliés, ralentissements,
 * pause), la neige de la nuit précédente et les retours planifiés par le visiteur. Les graines tournent
 * sur 8 semaines (semaine ISO mod 8, décision C5). Position du camion à un instant, semaines (lundi
 * local, semaine ISO, jeux de la fin de semaine, libellés relatifs) et formes des fichiers
 * tournees.json et resume.json. Module pur, utilisable dans un Web Worker.
 */
import { co2Kg, collectDriveSeconds, COSTS, driveSeconds, fuelLitres, serviceSeconds, type Stream } from "./costs";
import { headOf, heading, shortestPath, tailOf, turnKind, type DirEdge, type Graph, type NodeRef } from "./graph";
import type { RouteStep, Side } from "./optimize";
import { atHour, dayStartOf, DAY_TIMES, type EnvAction, type ZoneId } from "../territoire/day";
import { snowPlan, snowSource } from "../territoire/neige";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Semaines de la rotation des aléas : la graine d'une semaine est celle de sa semaine ISO mod 8. */
export const ROTATION = 8;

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
  /** pause de 15 min, après 2 h 45 à 3 h 15 de tournée */
  pauseSeconds: 15 * 60,
  pauseAfterH: [2.75, 3.25] as const,
};

/** Parcours d'une tournée à exécuter : celui de la Ville (`cityRoute`) ou celui de l'optimiseur. */
export interface TourRoute {
  tourId: string;
  stream: Stream;
  steps: RouteStep[];
  /** vidages : avant steps[i] (voir `Route.dumpAt`) */
  dumpAt: number[];
}

/** Conditions du jour : zones ralenties par la neige de la nuit (`snowSlowZones`) et retours planifiés. */
export interface RunConditions {
  slowZones: ZoneId[] | null;
  /** retours sur des bacs oubliés : identifiant « tournée:arête:côté », instant de la décision */
  returns: { bin: string; at: number }[];
  /**
   * false : sans aucun aléa (ni ralentissement, ni fermeture, ni bac oublié, ni pause), le parcours
   * nominal que planifie un répartiteur (décision C6). Par défaut, les aléas de la graine.
   */
  hazards?: boolean;
}

/**
 * Tronçon de l'exécution, de t0 à t1 (ms). Un arrêt (`halt`) se tient à l'arrivée de `de` : vidage au
 * site de dépôt ou pause. `fill0` et `fill1` : remplissage (part de la capacité) au début et à la fin.
 */
export interface Leg {
  t0: number;
  t1: number;
  de: DirEdge;
  serving: boolean;
  /** côté servi par ce passage (une rue servie un côté à la fois se parcourt deux fois) */
  side?: Side;
  fill0: number;
  fill1: number;
  halt?: "vidage" | "pause";
}

export interface RunTotals {
  km: number;
  /** km roulés sans collecter, trajets au site de dépôt, contournements et retours compris */
  deadKm: number;
  /** temps de travail (s), sans l'attente d'un retour planifié après la fin de la tournée */
  seconds: number;
  dumps: number;
  /** bacs ramassés : moins les oubliés, plus les retours */
  bins: number;
  /** carburant (L, estimation) : km roulés, et heures de collecte, de vidage et de pause */
  litres: number;
  co2: number;
}

export interface Run {
  tourId: string;
  start: number;
  end: number;
  legs: Leg[];
  /** bacs oubliés : « tournée:arête:côté » */
  forgotten: string[];
  /** arêtes fermées pendant `closure`, contournées */
  blocked: number[];
  /** fenêtre de fermeture [début, fin) (ms), ou null sans rue fermée */
  closure: [number, number] | null;
  totals: RunTotals;
}

export type TruckState = "avant" | "route" | "collecte" | "vidage" | "pause" | "fini";

export interface TruckPosition {
  at: [number, number];
  /** cap (degrés, 0 = nord, sens horaire) */
  bearing: number;
  /** remplissage, part de la capacité */
  fill: number;
  /** part du temps de la tournée écoulée, de 0 à 1 */
  progress: number;
  state: TruckState;
}

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Valeur dans [0, 1) propre à (graine, n), sans état : le ralentissement d'une rue ne dépend pas de l'ordre de passage. */
function hash01(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Graine d'une tournée pour une case de la rotation (0 à 7) : FNV-1a de « tournée#case ». */
export function slotSeed(tourId: string, slot: number): number {
  let h = 0x811c9dc5;
  for (const ch of `${tourId}#${slot}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return h >>> 0;
}

/** Jour de la semaine local (0 dimanche … 6 samedi) de l'instant t. */
const localWeekday = (t: number) => new Date(dayStartOf(t) + 12 * HOUR).getUTCDay();

/** Minuit local du lundi de la semaine de t (America/Toronto). */
export function weekStartOf(t: number): number {
  const back = (localWeekday(t) + 6) % 7;
  return dayStartOf(dayStartOf(t) + 12 * HOUR - back * DAY);
}

/** Numéro de semaine ISO 8601 de la date locale de t. */
export function isoWeek(t: number): number {
  const noon = new Date(dayStartOf(t) + 12 * HOUR);
  const date = Date.UTC(noon.getUTCFullYear(), noon.getUTCMonth(), noon.getUTCDate());
  const thursday = date + (3 - ((new Date(date).getUTCDay() + 6) % 7)) * DAY;
  const yearStart = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
  return 1 + Math.floor((thursday - yearStart) / (7 * DAY));
}

/** Case de la rotation de la semaine de t : semaine ISO mod 8. */
export const weekSlot = (t: number) => isoWeek(t) % ROTATION;

/** Graine d'une tournée pour la semaine de `weekStart` : celle de sa case de la rotation. */
export function weekSeed(tourId: string, weekStart: number): number {
  return slotSeed(tourId, weekSlot(weekStart));
}

/**
 * Jeu de secteurs du jour de t (spec 5.8) : lundi à vendredi, 0 à 4 ; samedi reprend lundi et dimanche
 * mardi. Recyclage : parité de la semaine ISO réelle (0 paire, 1 impaire).
 */
export function daySetOf(t: number): { day: 0 | 1 | 2 | 3 | 4; parity: 0 | 1 } {
  const wd = localWeekday(t);
  const day = wd === 6 ? COSTS.weekendDaySet.samedi : wd === 0 ? COSTS.weekendDaySet.dimanche : wd - 1;
  return { day: day as 0 | 1 | 2 | 3 | 4, parity: (isoWeek(t) % 2) as 0 | 1 };
}

/** Libellé relatif d'une semaine : « cette semaine », « semaine dernière », « il y a 3 semaines ». */
export function weekLabel(weeksAgo: number): string {
  return weeksAgo === 0 ? "cette semaine" : weeksAgo === 1 ? "semaine dernière" : `il y a ${weeksAgo} semaines`;
}

/** Lundi local `n` semaines avant le lundi `w` (on vise le mercredi, à l'abri du changement d'heure). */
const weeksBefore = (w: number, n: number) => weekStartOf(w - n * 7 * DAY + 2 * DAY);

/**
 * Historique relatif à `now` : les 8 semaines précédentes (ordures, `parity` null) ou les 4 passages
 * précédents de la parité ISO réelle `parity` (recyclage), de la plus ancienne à la plus récente, avec
 * leur lundi réel, leur case de la rotation et leur libellé.
 */
export function pastWeeks(now: number, parity: 0 | 1 | null): { weekStart: number; slot: number; weeksAgo: number; label: string }[] {
  const current = weekStartOf(now);
  const out: { weekStart: number; slot: number; weeksAgo: number; label: string }[] = [];
  for (let n = 1; out.length < (parity === null ? 8 : 4); n++) {
    const w = weeksBefore(current, n);
    if (parity === null || isoWeek(w) % 2 === parity) out.push({ weekStart: w, slot: weekSlot(w), weeksAgo: n, label: weekLabel(n) });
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

const SIDES: (Side | null)[] = [null, "L", "R", "LR"];

/** Étapes compactes pour les fichiers : (2·arête + sens) · 4 + côté servi (0 aucun, 1 L, 2 R, 3 LR). */
export function packSteps(steps: RouteStep[]): number[] {
  return steps.map((s) => (s.de.e * 2 + (s.de.dir === 1 ? 0 : 1)) * 4 + SIDES.indexOf(s.serve));
}

export function unpackSteps(packed: number[]): RouteStep[] {
  return packed.map((v) => {
    const code = Math.floor(v / 4);
    return { de: { e: code >> 1, dir: code & 1 ? -1 : 1 }, serve: SIDES[v % 4] };
  });
}

/** Bacs d'un côté servi d'une arête. */
const sideBins = (g: Graph, e: number, side: Side) => (side === "L" ? g.edges[e].bins[0] : side === "R" ? g.edges[e].bins[1] : g.edges[e].bins[0] + g.edges[e].bins[1]);

/**
 * Exécute un parcours à partir de `start` (ms), avec les aléas de la graine `seed` et les conditions du
 * jour. Tirés de la graine seulement, donc identiques quelles que soient les conditions :
 * - de 0 à 2 rues fermées pendant une même fenêtre de 2 h, parmi les rues roulées à vide que la
 *   tournée ne sert pas : chaque passage pendant la fermeture prend le plus court contournement ;
 * - de 0 à 3 bacs oubliés, parmi les côtés servis : un bac de moins ramassé ;
 * - de 5 à 25 % des rues (le plus souvent près de 5 %) ralenties de 5 à 15 % (le même facteur à
 *   chaque passage) ;
 * - une pause de 15 min, au premier pas après 2 h 45 à 3 h 15 de tournée.
 * Avec `hazards: false`, aucun de ces aléas : le parcours nominal (C6), dont la durée sans neige est
 * celle de `Route.seconds`.
 * Temps d'un passage : roulage par classe de rue (à vide) ou à 15 km/h et arrêts par bac (en
 * collecte), virage à gauche ou demi-tour (sauf au départ d'un vidage, comme `Route.seconds`), le tout
 * multiplié par le ralentissement de la rue. Neige : dans `slowZones`, avant 11 h, roulage ÷ 0,8 et
 * arrêts × 1,15. Vidage : 12 min sur place.
 * Retour planifié, en chemin : une fois décidé, le camion le fait au point de son parcours restant le
 * plus proche du bac (à vol d'oiseau) ; il y va par le plus court chemin, roule la rue du bac à sa
 * vitesse avec un seul arrêt, et revient à ce point (plusieurs retours au même point s'enchaînent).
 * Décidé après la fin de la tournée, il repart du garage à l'heure de la décision.
 */
export function simulateRun(g: Graph, route: TourRoute, start: number, seed: number, cond: RunConditions): Run {
  const { tourId, steps } = route;
  const truck = COSTS.truck[route.stream];
  const capacity = COSTS.capacity[route.stream];
  const rand = rng(seed);
  // sans aléa (C6) : les tirages ont lieu, mais aucun ne compte
  const on = cond.hazards !== false;
  const share = on ? HAZARDS.slowShare[0] + (HAZARDS.slowShare[1] - HAZARDS.slowShare[0]) * rand() ** 3 : 0;
  const pauseAfter = on ? (HAZARDS.pauseAfterH[0] + (HAZARDS.pauseAfterH[1] - HAZARDS.pauseAfterH[0]) * rand()) * HOUR : Infinity;
  const nBlocked = on ? Math.floor(rand() * (HAZARDS.maxBlocked + 1)) : 0;
  const closeFrom = start + rand() * HAZARDS.closureStartWithinH * HOUR;
  const nForgotten = on ? Math.floor(rand() * (HAZARDS.maxForgotten + 1)) : 0;
  const slowOf = (e: number) => (hash01(seed, e) < share ? 1 + HAZARDS.slowFactor[0] + (HAZARDS.slowFactor[1] - HAZARDS.slowFactor[0]) * hash01(seed ^ 0x5bd1e995, e) : 1);

  const turnPenalty = (p: DirEdge, n: DirEdge) => {
    const k = turnKind(g, p, n);
    return k === "left" ? COSTS.leftTurnSeconds : k === "uturn" ? COSTS.uTurnSeconds : 0;
  };
  const blocked = new Set<number>();
  // les rues fermées ne comptent que pendant la fermeture
  let closed = true;
  const pathOpts = { turnPenalty, edgeSeconds: (e: number) => (closed && blocked.has(e) ? Infinity : driveSeconds(g.edges[e].cls, g.edges[e].lenM)) };

  // rues fermées : roulées à vide, jamais servies, avec un contournement raisonnable
  const served = new Set(steps.filter((s) => s.serve).map((s) => s.de.e));
  const candidates = [...new Set(steps.filter((s) => !s.serve && !served.has(s.de.e)).map((s) => s.de.e))].sort((a, b) => a - b);
  // chaque passage d'une rue fermée doit avoir un contournement court, sans passer par une autre rue fermée
  const detoursOk = () =>
    steps.every((s) => {
      if (!blocked.has(s.de.e)) return true;
      const p = shortestPath(g, tailOf(g, s.de), headOf(g, s.de), pathOpts);
      return p.seconds < Infinity && p.meters <= HAZARDS.maxDetourM;
    });
  for (let tries = 0; blocked.size < nBlocked && tries < 4 * HAZARDS.maxBlocked && candidates.length; tries++) {
    const e = candidates[Math.floor(rand() * candidates.length)];
    if (blocked.has(e)) continue;
    blocked.add(e);
    if (!detoursOk()) blocked.delete(e);
  }
  const closure: [number, number] | null = blocked.size ? [closeFrom, closeFrom + HAZARDS.closureSeconds * 1000] : null;
  const detours = new Map<string, DirEdge[]>();
  const detourOf = (de: DirEdge) => {
    const key = `${de.e}:${de.dir}`;
    if (!detours.has(key)) detours.set(key, shortestPath(g, tailOf(g, de), headOf(g, de), pathOpts).edges);
    return detours.get(key)!;
  };

  // bacs oubliés : des côtés servis, dans l'ordre du parcours
  const sides: string[] = [];
  for (const s of steps) {
    if (!s.serve) continue;
    for (const side of s.serve === "LR" ? (["L", "R"] as const) : [s.serve]) if (sideBins(g, s.de.e, side) > 0) sides.push(`${s.de.e}:${side}`);
  }
  const forgotten = new Set<string>();
  for (let tries = 0; forgotten.size < nForgotten && tries < 4 * HAZARDS.maxForgotten && sides.length; tries++) forgotten.add(sides[Math.floor(rand() * sides.length)]);

  const slow = new Set(cond.slowZones ?? []);
  const snowEnd = atHour(dayStartOf(start), `${COSTS.snow.untilHour}:00`);
  const returns = cond.returns
    .filter((r) => r.bin.split(":")[0] === tourId)
    .filter((r, i, all) => all.findIndex((x) => x.bin === r.bin) === i)
    .sort((a, b) => a.at - b.at);

  const legs: Leg[] = [];
  let clock = start;
  let gapMs = 0;
  let fill = 0;
  let bins = 0;
  let prev: DirEdge | null = null;
  let afterDump = false;
  let paused = false;

  /**
   * Un pas : à vide (binsHere null), ou en collecte du côté `side` ; un seul bac d'un retour (`single`)
   * se roule à la vitesse de la rue.
   */
  const move = (de: DirEdge, binsHere: number | null, side?: Side, single = false) => {
    const e = g.edges[de.e];
    const snowy = e.zone != null && slow.has(e.zone) && clock < snowEnd;
    const drive = snowy ? COSTS.snow.driveSlow : 1;
    const turn = prev && !afterDump ? turnPenalty(prev, de) : 0;
    const roll = binsHere === null || single ? driveSeconds(e.cls, e.lenM, drive) : collectDriveSeconds(e.lenM, drive);
    const base = roll + (binsHere === null ? 0 : serviceSeconds(binsHere, truck, snowy ? COSTS.snow.stopFactor : 1));
    const seconds = (base + turn) * slowOf(de.e);
    const fill1 = fill + (binsHere ?? 0) / capacity;
    legs.push(binsHere === null ? { t0: clock, t1: clock + seconds * 1000, de, serving: false, fill0: fill, fill1 } : { t0: clock, t1: clock + seconds * 1000, de, serving: true, side, fill0: fill, fill1 });
    clock += seconds * 1000;
    fill = fill1;
    bins += binsHere ?? 0;
    prev = de;
    afterDump = false;
  };
  const halt = (kind: "vidage" | "pause", seconds: number) => {
    // au départ (aucun pas encore), le camion se tient au début du premier pas
    const de = prev ?? { e: steps[0].de.e, dir: (-steps[0].de.dir) as 1 | -1 };
    const fill1 = kind === "vidage" ? 0 : fill;
    legs.push({ t0: clock, t1: clock + seconds * 1000, de, serving: false, fill0: fill, fill1, halt: kind });
    clock += seconds * 1000;
    fill = fill1;
    if (kind === "vidage") afterDump = true;
  };
  const isClosed = () => closure !== null && clock >= closure[0] && clock < closure[1];
  const here = (): NodeRef => (prev ? headOf(g, prev) : tailOf(g, steps[0].de));
  /** Arête orientée qui sert le côté d'un bac (« tournée:arête:côté »), ou null si l'identifiant est invalide. */
  const binEdge = (bin: string): { de: DirEdge; side: "L" | "R" } | null => {
    const [, eStr, side] = bin.split(":");
    const edge = g.edges[Number(eStr)];
    if (!edge || (side !== "L" && side !== "R")) return null;
    return { de: { e: Number(eStr), dir: edge.oneway !== 0 ? edge.oneway : side === "R" ? 1 : -1 }, side };
  };
  /** Retours sur des bacs, à la suite : de bac en bac par le plus court chemin, puis retour au point de départ. */
  const serveReturns = (bins: { de: DirEdge; side: "L" | "R" }[]) => {
    const from = here();
    for (const { de, side } of bins) {
      closed = isClosed();
      for (const x of shortestPath(g, here(), tailOf(g, de), pathOpts).edges) move(x, null);
      move(de, 1, side, true);
    }
    closed = isClosed();
    for (const x of shortestPath(g, here(), from, pathOpts).edges) move(x, null);
  };
  // nœud du camion à la frontière i (avant steps[i], ou à l'arrivée pour i = steps.length)
  const nodeAt = (i: number) => (i < steps.length ? tailOf(g, steps[i].de) : headOf(g, steps[steps.length - 1].de));
  const kx = Math.cos((g.nodes[nodeAt(0)][1] * Math.PI) / 180);
  /** Frontière restante (à partir de i) la plus proche du bac, à vol d'oiseau. */
  const nearestBoundary = (i: number, { de }: { de: DirEdge }) => {
    const [x, y] = g.nodes[tailOf(g, de)];
    let best = i;
    let bd = Infinity;
    for (let j = i; j <= steps.length; j++) {
      const [nx, ny] = g.nodes[nodeAt(j)];
      const d = ((nx - x) * kx) ** 2 + (ny - y) ** 2;
      if (d < bd) (bd = d), (best = j);
    }
    return best;
  };

  const dumps = new Set(route.dumpAt);
  let nextReturn = 0;
  const planned: { bin: { de: DirEdge; side: "L" | "R" }; at: number }[] = [];
  for (let i = 0; i <= steps.length; i++) {
    if (dumps.has(i)) halt("vidage", COSTS.unloadOnSiteSeconds);
    if (i < steps.length && !paused && clock - start >= pauseAfter) {
      halt("pause", HAZARDS.pauseSeconds);
      paused = true;
    }
    // retours décidés : chacun attend la frontière de son parcours restant la plus proche du bac
    for (; nextReturn < returns.length && returns[nextReturn].at <= clock; nextReturn++) {
      const bin = binEdge(returns[nextReturn].bin);
      if (bin) planned.push({ bin, at: nearestBoundary(i, bin) });
    }
    const due = planned.filter((x) => x.at === i).map((x) => x.bin);
    if (due.length) serveReturns(due);
    if (i === steps.length) break;
    const s = steps[i];
    if (!s.serve && blocked.has(s.de.e) && isClosed()) {
      closed = true;
      for (const x of detourOf(s.de)) move(x, null);
      continue;
    }
    if (!s.serve) {
      move(s.de, null);
      continue;
    }
    let n = sideBins(g, s.de.e, s.serve);
    for (const side of s.serve === "LR" ? ["L", "R"] : [s.serve]) if (forgotten.has(`${s.de.e}:${side}`)) n--;
    move(s.de, n, s.serve);
  }
  // retours décidés après la fin de la tournée : le camion repart du garage à l'heure de la décision
  for (; nextReturn < returns.length; nextReturn++) {
    const r = returns[nextReturn];
    const bin = binEdge(r.bin);
    if (!bin) continue;
    if (r.at > clock) (gapMs += r.at - clock), (clock = r.at);
    serveReturns([bin]);
  }

  const moving = legs.filter((l) => !l.halt);
  const km = moving.reduce((v, l) => v + g.edges[l.de.e].lenM, 0) / 1000;
  const deadKm = moving.filter((l) => !l.serving).reduce((v, l) => v + g.edges[l.de.e].lenM, 0) / 1000;
  const idleHours = legs.filter((l) => l.serving || l.halt).reduce((v, l) => v + (l.t1 - l.t0), 0) / HOUR;
  const litres = fuelLitres(km, idleHours);
  return {
    tourId,
    start,
    end: clock,
    legs,
    forgotten: [...forgotten].map((s) => `${tourId}:${s}`),
    blocked: [...blocked],
    closure,
    totals: { km, deadKm, seconds: (clock - start - gapMs) / 1000, dumps: legs.filter((l) => l.halt === "vidage").length, bins, litres, co2: co2Kg(litres) },
  };
}

/**
 * Passage prévu du camion sur un bac (« tournée:arête:côté ») : le premier pas qui sert ce côté de
 * l'arête (L, R, ou les deux en un passage). Une rue servie un côté à la fois se parcourt deux fois ;
 * seul le passage du bon côté compte.
 */
export function passLeg(run: Run, bin: string): Leg | undefined {
  const [, eStr, side] = bin.split(":");
  const e = Number(eStr);
  return run.legs.find((l) => l.serving && l.de.e === e && (l.side === side || l.side === "LR"));
}

const K = 111_320;

/** Point à la part f (0 à 1) de la longueur d'une arête orientée, et cap du segment où il tombe. */
function along(g: Graph, de: DirEdge, f: number): { at: [number, number]; bearing: number } {
  const geom = de.dir === 1 ? g.edges[de.e].geom : [...g.edges[de.e].geom].reverse();
  const kx = Math.cos((geom[0][1] * Math.PI) / 180);
  const seg = (i: number) => Math.hypot((geom[i][0] - geom[i - 1][0]) * kx, geom[i][1] - geom[i - 1][1]) * K;
  let total = 0;
  for (let i = 1; i < geom.length; i++) total += seg(i);
  let rest = Math.max(0, Math.min(1, f)) * total;
  let i = 1;
  for (; i < geom.length - 1 && rest > seg(i); i++) rest -= seg(i);
  const p = geom[i - 1];
  const q = geom[i];
  const u = seg(i) > 0 ? Math.min(1, rest / seg(i)) : 0;
  const bearing = (((Math.atan2((q[0] - p[0]) * kx, q[1] - p[1]) * 180) / Math.PI + 360) % 360) % 360;
  return { at: [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u], bearing };
}

/**
 * Position du camion à l'instant t : avant le départ, au début du premier pas (« avant ») ; après la
 * fin, à la fin du dernier (« fini ») ; pendant un arrêt, à l'arrivée de son arête (« vidage »,
 * « pause ») ; sinon sur la géométrie du pas en cours, au prorata du temps (« collecte » ou « route »).
 * En attendant un retour planifié après la fin, le camion est à l'arrêt (« pause »).
 */
export function positionAt(g: Graph, run: Run, t: number): TruckPosition {
  const { legs } = run;
  const span = run.end - run.start;
  const progress = span > 0 ? Math.max(0, Math.min(1, (t - run.start) / span)) : 1;
  if (!legs.length || t < run.start) {
    const p = legs.length ? along(g, legs[0].de, 0) : { at: [0, 0] as [number, number], bearing: 0 };
    return { ...p, fill: 0, progress: 0, state: "avant" };
  }
  if (t >= run.end) {
    const last = legs[legs.length - 1];
    return { at: along(g, last.de, 1).at, bearing: heading(g, last.de, true), fill: last.fill1, progress: 1, state: "fini" };
  }
  // dernier pas commencé à t (recherche dichotomique)
  let lo = 0;
  let hi = legs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (legs[mid].t0 <= t) lo = mid;
    else hi = mid - 1;
  }
  const leg = legs[lo];
  if (t >= leg.t1 || leg.halt) {
    const f = t >= leg.t1 ? 1 : (t - leg.t0) / (leg.t1 - leg.t0);
    return { at: along(g, leg.de, 1).at, bearing: heading(g, leg.de, true), fill: leg.fill0 + (leg.fill1 - leg.fill0) * f, progress, state: leg.halt ?? "pause" };
  }
  const f = leg.t1 > leg.t0 ? (t - leg.t0) / (leg.t1 - leg.t0) : 1;
  return { ...along(g, leg.de, f), fill: leg.fill0 + (leg.fill1 - leg.fill0) * f, progress, state: leg.serving ? "collecte" : "route" };
}

/** Totaux d'une exécution, arrondis (km au centième, s à l'unité, L et kg au dixième). */
export interface WeekTotals {
  km: number;
  deadKm: number;
  seconds: number;
  dumps: number;
  bins: number;
  litres: number;
  co2: number;
}

/**
 * Une case de la rotation, telle qu'elle s'est passée dans l'historique : sans neige, chaque bac oublié
 * ayant eu son retour en chemin. On la rejoue avec `simulateRun` : départ à 7 h du jour de la semaine
 * passée, graine `slotSeed(id, case)` (ou `weekSeed`), retours à `atMin` minutes après minuit.
 */
export interface TourSlot {
  returns: { bin: string; atMin: number }[];
  totals: WeekTotals;
}

export interface Site {
  name: string;
  node: NodeRef;
  lngLat: [number, number];
}

/** data/collecte/tournees.json */
export interface TourneesData {
  version: 1;
  rues: { extractedAt: string; edges: number };
  sites: { depot: Site; dump: Site };
  daySets: {
    day: 0 | 1 | 2 | 3 | 4;
    label: string;
    stream: Stream;
    parity: 0 | 1 | null;
    truck: "bras" | "arriere";
    tours: {
      id: string;
      bins: number;
      km: number;
      serviceMin: number;
      edges: number[];
      /** parcours planifié de la Ville (`cityRoute`), étapes compactes (`packSteps`) */
      route: { steps: number[]; dumpAt: number[]; km: number; deadKm: number; seconds: number; dumps: number; leftTurns: number; uTurns: number };
      /** les 8 cases de la rotation ; recyclage : null pour les cases de l'autre parité */
      slots: (TourSlot | null)[];
    }[];
  }[];
}

/** Moments d'une exécution qui bougent avec la neige (minutes depuis minuit local). */
export interface ResumeTimes {
  endMin: number;
  /** vidages : du départ vers le site de dépôt à la fin du vidage ; le dernier est celui de fin de tournée */
  dumps: [startMin: number, endMin: number][];
  /** passage du camion sur chaque bac oublié, dans l'ordre de `hazards.bins` */
  passMin: number[];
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
  };
  dumps: [startMin: number, endMin: number][];
  /**
   * Moments avec la neige, par clé de zones (« A », « AB », « ABC »…), seulement pour les zones qui
   * changent quelque chose à cette tournée (`snowZones`) ; une zone absente n'y change rien.
   */
  snow: Record<string, ResumeTimes>;
  /** fin du parcours nominal, sans aucun aléa ni neige (décision C6) */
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
 * l'exécution en direct sans retour ; « en retard » se mesure contre `nominalFor` (C6).
 */
export function plannedFor(slot: ResumeSlot, snowZones: readonly ZoneId[], slowZones: readonly ZoneId[] | null): ResumeTimes {
  const key = snowKey(slowZones, snowZones);
  return key ? slot.snow[key] : { endMin: slot.plannedEndMin, dumps: slot.dumps, passMin: slot.hazards.bins.map((b) => b.passMin) };
}

/**
 * Plan du répartiteur (décision C6) : fin du parcours nominal, sans aléa, avec la neige de la nuit
 * connue à 7 h. Une tournée est en retard quand la fin projetée de son exécution (aléas et retours du
 * visiteur) dépasse cette fin de plus de 20 min (`COSTS.lateAlertMinutes`).
 */
export function nominalFor(slot: ResumeSlot, snowZones: readonly ZoneId[], slowZones: readonly ZoneId[] | null): number {
  const key = snowKey(slowZones, snowZones);
  return key ? slot.nominalSnow[key] : slot.nominalEndMin;
}
