/**
 * Exécution d'une tournée (Simulation) : le parcours planifié, roulé à partir d'une heure de départ, avec
 * des aléas déterministes tirés d'une graine (rue fermée pour deux heures, bacs oubliés, ralentissements,
 * heure de la pause prévue), la neige de la nuit précédente et les retours planifiés par le visiteur. Les graines tournent
 * sur 8 semaines (compte continu des semaines mod 8, décisions C5 et C13). Position du camion à un instant et forme du fichier
 * tournees.json. Le calendrier (semaines, jeux, libellés) et le résumé (resume.json, `plannedFor`,
 * `nominalFor`) sont dans resume.ts, réexportés ici. Module pur, utilisable dans un Web Worker.
 */
import { co2Kg, collectDriveSeconds, COSTS, driveSeconds, fuelLitres, HAZARDS, RETURN_PASS_TOLERANCE_MS, serviceSeconds, type Stream } from "./costs";
import { headOf, heading, shortestPath, tailOf, turnKind, type DirEdge, type Graph, type NodeRef } from "./graph";
import type { RouteStep, Side } from "./optimize";
import { atHour, dayStartOf, DAY_TIMES, type ZoneId } from "../territoire/day";
import { weekSlot } from "./resume";

// calendrier et résumé : déplacés dans resume.ts (léger, sans graphe), réexportés pour les appelants
export { daySetOf, nominalFor, pastWeeks, plannedFor, ROTATION, snowKey, snowSlowZones, weekLabel, weekSlot, weekIndex, weekStartOf } from "./resume";
export type { ResumeData, ResumeSlot, ResumeTimes } from "./resume";
/** Aléas d'une exécution : constantes dans costs.ts, réexportées */
export { HAZARDS, RETURN_PASS_TOLERANCE_MS } from "./costs";

const HOUR = 3_600_000;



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
   * false : sans aucun aléa (ni ralentissement, ni fermeture, ni bac oublié), le parcours nominal que
   * planifie un répartiteur (décision C6), avec la pause prévue à 3 h 00 de tournée (C12). Par défaut,
   * les aléas de la graine.
   */
  hazards?: boolean;
  /**
   * Aléas imposés au lieu de ceux que la graine tire sur ce parcours : les bacs oubliés (« tournée:
   * arête:côté ») et les rues fermées pendant `closure`, tels qu'ils se sont produits une semaine donnée
   * sur un autre parcours de la même tournée (la course fantôme roule le parcours optimisé sous les
   * aléas de la semaine rejouée). Les ralentissements (par rue) et la pause (par durée de tournée)
   * viennent toujours de la graine : ils ne dépendent pas du parcours. Une rue fermée que ce parcours
   * emprunte pendant la fermeture est contournée ; s'il n'existe aucun contournement, elle est roulée.
   */
  imposed?: { forgotten: readonly string[]; blocked: readonly number[]; closure: [number, number] | null };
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
  halt?: Halt;
  /**
   * Travail prévu accompli pendant ce tronçon (s) : la durée nominale de son pas du parcours (sans aléa
   * ni neige, virage compris, tous ses bacs), d'un vidage (12 min) ou de la pause (15 min) ; un pas
   * contourné répartit la sienne sur son contournement ; un retour sur un bac oublié n'en accomplit
   * aucun. La somme sur une exécution vaut la durée du plan nominal (C12), quels que soient les aléas :
   * c'est l'avancement que compare la course fantôme (`gapMinutes`).
   */
  work: number;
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
  /** panne (C14) : [début, fin) de l'arrêt (ms), ou null */
  breakdown: [number, number] | null;
  totals: RunTotals;
}

/** Arrêt : vidage au site de dépôt, pause prévue, ou panne (aléa rare, C14). */
export type Halt = "vidage" | "pause" | "panne";

export type TruckState = "avant" | "route" | "collecte" | "vidage" | "pause" | "panne" | "fini";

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

/**
 * Panne de la graine `seed` (décision C14), ou null : avec une chance de `HAZARDS.breakdown.chance`,
 * un arrêt de 30 à 60 min (à la minute) qui commence au premier pas après `afterS` secondes de tournée,
 * une part de 15 à 85 % de `plannedSeconds` (durée du plan nominal). Tirages sans état, salés à part :
 * les autres aléas de la graine n'en dépendent pas.
 */
export function breakdownOf(seed: number, plannedSeconds: number): { afterS: number; seconds: number } | null {
  const b = HAZARDS.breakdown;
  const s = (seed ^ Math.imul(b.salt + 1, 0x27d4eb2f)) >>> 0;
  if (hash01(s, 0) >= b.chance) return null;
  const share = b.atShare[0] + (b.atShare[1] - b.atShare[0]) * hash01(s, 1);
  const minutes = b.minutes[0] + Math.floor(hash01(s, 2) * (b.minutes[1] - b.minutes[0] + 1));
  return { afterS: share * plannedSeconds, seconds: minutes * 60 };
}

/** Graine d'une tournée pour une case de la rotation (0 à 7) : FNV-1a de « tournée#case ». */
export function slotSeed(tourId: string, slot: number): number {
  let h = 0x811c9dc5;
  for (const ch of `${tourId}#${slot}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return h >>> 0;
}

/** Graine d'une tournée pour la semaine de `weekStart` : celle de sa case de la rotation. */
export function weekSeed(tourId: string, weekStart: number): number {
  return slotSeed(tourId, weekSlot(weekStart));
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
 * - la pause de 15 min, prévue au plan (décision C12), prise au premier pas après 2 h 45 à 3 h 15 de
 *   tournée selon la semaine ;
 * - rarement, une panne (C14, `breakdownOf`) : 30 à 60 min d'arrêt, sans travail prévu accompli, à un
 *   moment de la tournée qui ne dépend que de la durée (comme la pause, quel que soit le parcours).
 * Avec `hazards: false`, aucun de ces aléas : le parcours nominal (C6) que planifie un répartiteur,
 * pause comprise au premier pas après 3 h 00 de tournée (C12) ; sans neige, il dure `Route.seconds`
 * plus la pause (pour une tournée de plus de 3 h).
 * Temps d'un passage : roulage par classe de rue (à vide) ou à 15 km/h et arrêts par bac (en
 * collecte), virage à gauche ou demi-tour (sauf au départ d'un vidage, comme `Route.seconds`), le tout
 * multiplié par le ralentissement de la rue. Neige : dans `slowZones`, avant 11 h, roulage ÷ 0,8 et
 * arrêts × 1,15. Vidage : 12 min sur place.
 * Retour planifié, en chemin : une fois décidé, le camion le fait au point de son parcours restant le
 * plus proche du bac (à vol d'oiseau) ; il y va par le plus court chemin, roule la rue du bac à sa
 * vitesse avec un seul arrêt, et revient à ce point (plusieurs retours au même point s'enchaînent).
 * Décidé après la fin de la tournée, il repart du garage à l'heure de la décision. Un retour décidé
 * avant le passage signalé du camion sur le côté du bac (celui de l'exécution sans retour, comme
 * `passMin` de resume.json ; à une minute près) est ignoré : le bac n'était pas encore signalé.
 */
export function simulateRun(g: Graph, route: TourRoute, start: number, seed: number, cond: RunConditions): Run {
  const { tourId, steps } = route;
  const truck = COSTS.truck[route.stream];
  const capacity = COSTS.capacity[route.stream];
  const rand = rng(seed);
  // sans aléa (C6) : les tirages ont lieu, mais aucun ne compte
  const on = cond.hazards !== false;
  const share = on ? HAZARDS.slowShare[0] + (HAZARDS.slowShare[1] - HAZARDS.slowShare[0]) * rand() ** 3 : 0;
  // la pause est prévue (C12) : à 3 h 00 au plan nominal, entre 2 h 45 et 3 h 15 selon la semaine
  const pauseAfter = (on ? HAZARDS.pauseAfterH[0] + (HAZARDS.pauseAfterH[1] - HAZARDS.pauseAfterH[0]) * rand() : COSTS.pause.plannedAfterH) * HOUR;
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
  const imposed = on ? cond.imposed : undefined;
  if (imposed) for (const e of imposed.blocked) blocked.add(e);
  else
    for (let tries = 0; blocked.size < nBlocked && tries < 4 * HAZARDS.maxBlocked && candidates.length; tries++) {
      const e = candidates[Math.floor(rand() * candidates.length)];
      if (blocked.has(e)) continue;
      blocked.add(e);
      if (!detoursOk()) blocked.delete(e);
    }
  const closure: [number, number] | null = imposed ? (blocked.size ? imposed.closure : null) : blocked.size ? [closeFrom, closeFrom + HAZARDS.closureSeconds * 1000] : null;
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
  // imposés : les mêmes bacs (le même côté de la même rue), là où ce parcours les sert
  if (imposed) for (const id of imposed.forgotten) forgotten.add(id.split(":").slice(1).join(":"));
  else for (let tries = 0; forgotten.size < nForgotten && tries < 4 * HAZARDS.maxForgotten && sides.length; tries++) forgotten.add(sides[Math.floor(rand() * sides.length)]);

  const slow = new Set(cond.slowZones ?? []);
  const snowEnd = atHour(dayStartOf(start), `${COSTS.snow.untilHour}:00`);
  // garde des retours : seulement sur un côté que le camion a déjà passé à l'heure de la décision, au
  // passage signalé (celui de l'exécution sans retour, comme resume.json), à une minute près ; un
  // retour décidé avant est ignoré (le bac n'était pas encore signalé)
  let signalled: Run | null = null;
  const reported = (r: { bin: string; at: number }) => {
    signalled ??= simulateRun(g, route, start, seed, { ...cond, returns: [] });
    const pass = passLeg(signalled, r.bin);
    return pass !== undefined && r.at >= pass.t1 - RETURN_PASS_TOLERANCE_MS;
  };
  // dans l'ordre des décisions, la garde d'abord, puis le premier retour valable par bac (comme `toursOn`)
  const returns = cond.returns
    .filter((r) => r.bin.split(":")[0] === tourId)
    .sort((a, b) => a.at - b.at)
    .filter(reported)
    .filter((r, i, all) => all.findIndex((x) => x.bin === r.bin) === i);

  const legs: Leg[] = [];
  let clock = start;
  let gapMs = 0;
  let fill = 0;
  let bins = 0;
  let prev: DirEdge | null = null;
  let afterDump = false;
  let paused = false;
  let broken = false;
  let breakdown: [number, number] | null = null;

  const dumps = new Set(route.dumpAt);
  /** Durée nominale du pas i (s) : sans aléa ni neige, tous ses bacs, virage depuis le pas précédent du parcours. */
  const nominalStep = (i: number) => {
    const s = steps[i];
    const e = g.edges[s.de.e];
    const turn = i > 0 && !dumps.has(i) ? turnPenalty(steps[i - 1].de, s.de) : 0;
    return (s.serve ? collectDriveSeconds(e.lenM) + serviceSeconds(sideBins(g, s.de.e, s.serve), truck) : driveSeconds(e.cls, e.lenM)) + turn;
  };

  /**
   * Un pas : à vide (binsHere null), ou en collecte du côté `side` ; un seul bac d'un retour (`single`)
   * se roule à la vitesse de la rue. `work` : travail prévu accompli (voir `Leg.work`).
   */
  const move = (de: DirEdge, binsHere: number | null, side?: Side, single = false, work = 0) => {
    const e = g.edges[de.e];
    const snowy = e.zone != null && slow.has(e.zone) && clock < snowEnd;
    const drive = snowy ? COSTS.snow.driveSlow : 1;
    const turn = prev && !afterDump ? turnPenalty(prev, de) : 0;
    const roll = binsHere === null || single ? driveSeconds(e.cls, e.lenM, drive) : collectDriveSeconds(e.lenM, drive);
    const base = roll + (binsHere === null ? 0 : serviceSeconds(binsHere, truck, snowy ? COSTS.snow.stopFactor : 1));
    const seconds = (base + turn) * slowOf(de.e);
    const fill1 = fill + (binsHere ?? 0) / capacity;
    legs.push(binsHere === null ? { t0: clock, t1: clock + seconds * 1000, de, serving: false, fill0: fill, fill1, work } : { t0: clock, t1: clock + seconds * 1000, de, serving: true, side, fill0: fill, fill1, work });
    clock += seconds * 1000;
    fill = fill1;
    bins += binsHere ?? 0;
    prev = de;
    afterDump = false;
  };
  const halt = (kind: Halt, seconds: number) => {
    // au départ (aucun pas encore), le camion se tient au début du premier pas
    const de = prev ?? { e: steps[0].de.e, dir: (-steps[0].de.dir) as 1 | -1 };
    const fill1 = kind === "vidage" ? 0 : fill;
    // une panne n'accomplit aucun travail prévu ; un vidage ou la pause, toute leur durée
    legs.push({ t0: clock, t1: clock + seconds * 1000, de, serving: false, fill0: fill, fill1, halt: kind, work: kind === "panne" ? 0 : seconds });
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

  // panne (C14) : à une part de la durée du plan nominal (pas, vidages et pause prévue)
  const plannedSeconds = steps.reduce((v, _, i) => v + nominalStep(i), 0) + route.dumpAt.length * COSTS.unloadOnSiteSeconds + HAZARDS.pauseSeconds;
  const failure = on ? breakdownOf(seed, plannedSeconds) : null;

  let nextReturn = 0;
  const planned: { bin: { de: DirEdge; side: "L" | "R" }; at: number }[] = [];
  for (let i = 0; i <= steps.length; i++) {
    if (dumps.has(i)) halt("vidage", COSTS.unloadOnSiteSeconds);
    if (i < steps.length && !paused && clock - start >= pauseAfter) {
      halt("pause", HAZARDS.pauseSeconds);
      paused = true;
    }
    if (i < steps.length && failure && !broken && clock - start >= failure.afterS * 1000) {
      breakdown = [clock, clock + failure.seconds * 1000];
      halt("panne", failure.seconds);
      broken = true;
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
      const d = detourOf(s.de);
      // imposée sans contournement possible (impasse) : la rue est roulée
      if (d.length || !imposed) {
        // le travail prévu du pas, réparti sur son contournement au prorata du temps
        const first = legs.length;
        for (const x of d) move(x, null);
        const span = clock - legs[first]?.t0;
        for (let k = first; k < legs.length; k++) legs[k].work = span > 0 ? (nominalStep(i) * (legs[k].t1 - legs[k].t0)) / span : nominalStep(i) / (legs.length - first);
        // contournement vide (boucle sur un même nœud) : le travail du pas va au tronçon précédent
        if (legs.length === first && first > 0) legs[first - 1].work += nominalStep(i);
        continue;
      }
    }
    if (!s.serve) {
      move(s.de, null, undefined, false, nominalStep(i));
      continue;
    }
    let n = sideBins(g, s.de.e, s.serve);
    for (const side of s.serve === "LR" ? ["L", "R"] : [s.serve]) if (forgotten.has(`${s.de.e}:${side}`)) n--;
    move(s.de, n, s.serve, false, nominalStep(i));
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
    breakdown,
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

/**
 * Carte des lenteurs (spec 5.6, point 3) : temps perdu (s) par rue sur des exécutions de la même
 * tournée (8 semaines d'historique). Chaque passage roulé se compare au plus rapide des passages
 * comparables des mêmes semaines : même arête dans le même sens, même côté servi, même nombre de bacs
 * ramassés, même virage d'entrée (et même départ d'un vidage) ; le plus rapide est le passage nominal
 * dès qu'une semaine n'a pas ralenti la rue. Les écarts s'additionnent par arête : les ralentissements
 * tirés pour chaque semaine (l'historique est rejoué sans neige : `slownessOfTour`) ; ni un bac oublié
 * (un passage plus court), ni un contournement, ni un arrêt (vidage, pause) ne passent pour une
 * lenteur. Chaque arête roulée a une valeur, 0 si elle ne perd rien.
 */
export function slownessByEdge(g: Graph, runs: readonly Run[]): Map<number, number> {
  const passes: { e: number; key: string; s: number }[] = [];
  const best = new Map<string, number>();
  for (const run of runs) {
    let prev: DirEdge | null = null;
    let afterDump = false;
    for (const l of run.legs) {
      if (l.halt) {
        if (l.halt === "vidage") afterDump = true;
        continue;
      }
      const turn = prev && !afterDump ? turnKind(g, prev, l.de) : "start";
      const key = `${l.de.e}:${l.de.dir}:${l.serving ? l.side : "-"}:${Math.round((l.fill1 - l.fill0) * 1e6)}:${turn}`;
      const s = (l.t1 - l.t0) / 1000;
      passes.push({ e: l.de.e, key, s });
      best.set(key, Math.min(best.get(key) ?? Infinity, s));
      prev = l.de;
      afterDump = false;
    }
  }
  const out = new Map<number, number>();
  for (const p of passes) out.set(p.e, (out.get(p.e) ?? 0) + (p.s - best.get(p.key)!));
  return out;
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
 * « pause », « panne ») ; sinon sur la géométrie du pas en cours, au prorata du temps (« collecte » ou « route »).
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

