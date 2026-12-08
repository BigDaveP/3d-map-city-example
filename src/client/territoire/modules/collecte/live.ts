/**
 * Modèle en direct de la Collecte (sans React ni MapLibre ; testé sous Node avec les vraies données) :
 * les tournées de tournees.json indexées, les tournées du jour, l'exécution du jour (`liveRun`) et
 * celle d'une semaine passée (`weekRun`), rejouées par `simulateRun` comme les a conçues l'étape des
 * données : départ à 7 h, graine de la case de la rotation, neige de la nuit et retours du visiteur
 * pour aujourd'hui ; sans neige et avec les retours enregistrés pour l'historique. Aussi : l'état de
 * chaque rue servie à l'heure t, le choix des fiches de camion (8 au plus) et la fin projetée affichée.
 */
import { lateMinutes, type TourToday } from "@/lib/collecte/alerts";
import { decodeGraph, turnKind, type DirEdge, type Graph, type NodeRef, type RawRues } from "@/lib/collecte/graph";
import { COSTS, type Stream, type TruckType } from "@/lib/collecte/costs";
import type { Route } from "@/lib/collecte/optimize";
import { snowKey, weekStartOf } from "@/lib/collecte/resume";
import { daySetOf, passLeg, pastWeeks, simulateRun, slotSeed, slownessByEdge, snowSlowZones, unpackSteps, weekSlot, type Run, type RunConditions, type TourneesData, type TourRoute, type TourSlot } from "@/lib/collecte/run";
import { actionsUpTo, atHour, dayStartOf, DAY_TIMES, type EnvAction, type ZoneId } from "@/lib/territoire/day";
import { hourLabel } from "@/lib/territoire/home";

const MIN = 60_000;

type SetDef = TourneesData["daySets"][number];

export interface TourDef {
  id: string;
  stream: Stream;
  truck: TruckType;
  day: SetDef["day"];
  parity: SetDef["parity"];
  /** bacs du secteur (estimation) */
  bins: number;
  /** arêtes du secteur (celles que l'optimiseur doit servir) */
  edges: number[];
  /** capacité du camion (bacs) */
  capacity: number;
  route: TourRoute;
  /** parcours planifié de la Ville : km, km à vide, durée nominale (s), vidages, virages */
  plan: SetDef["tours"][number]["route"];
  slots: (TourSlot | null)[];
}

export interface CollecteModel {
  g: Graph;
  tours: Map<string, TourDef>;
  sets: { day: SetDef["day"]; stream: Stream; parity: SetDef["parity"]; ids: string[] }[];
  /** nœuds du garage et du site de dépôt (simulés) */
  sites: { depot: NodeRef; dump: NodeRef };
}

export function buildModel(raw: RawRues, tournees: TourneesData): CollecteModel {
  const g = decodeGraph(raw);
  const tours = new Map<string, TourDef>();
  const sets: CollecteModel["sets"] = [];
  for (const s of tournees.daySets) {
    sets.push({ day: s.day, stream: s.stream, parity: s.parity, ids: s.tours.map((x) => x.id) });
    for (const x of s.tours)
      tours.set(x.id, {
        id: x.id,
        stream: s.stream,
        truck: s.truck,
        day: s.day,
        parity: s.parity,
        bins: x.bins,
        edges: x.edges,
        capacity: COSTS.capacity[s.stream],
        route: { tourId: x.id, stream: s.stream, steps: unpackSteps(x.route.steps), dumpAt: x.route.dumpAt },
        plan: x.route,
        slots: x.slots,
      });
  }
  return { g, tours, sets, sites: { depot: tournees.sites.depot.node, dump: tournees.sites.dump.node } };
}

/** Départ des tournées du jour de t (7 h). */
export const departOf = (t: number) => atHour(dayStartOf(t), DAY_TIMES.collecteStart);

/** Tournées du jour de t : ordures, puis recyclage de la parité du compte des semaines (case non vide). */
export function todayIds(m: CollecteModel, t: number): string[] {
  const { day, parity } = daySetOf(t);
  const slot = weekSlot(t);
  return m.sets.filter((s) => s.day === day && (s.parity === null || s.parity === parity)).flatMap((s) => s.ids.filter((id) => m.tours.get(id)!.slots[slot]));
}

/**
 * Emprise [ouest, sud, est, nord] des secteurs d'ordures du jour de t, sans les rues isolées : du 5e au
 * 95e centile des milieux des rues servies (null : aucune tournée).
 */
export function sectorBounds(m: CollecteModel, t: number): [number, number, number, number] | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const id of todayIds(m, t)) {
    const tour = m.tours.get(id)!;
    if (tour.stream !== "ordures") continue;
    for (const st of tour.route.steps) {
      if (!st.serve) continue;
      const geom = m.g.edges[st.de.e].geom;
      const [x, y] = geom[geom.length >> 1];
      xs.push(x);
      ys.push(y);
    }
  }
  if (!xs.length) return null;
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const q = (v: number[], f: number) => v[Math.min(v.length - 1, Math.floor(f * v.length))];
  return [q(xs, 0.05), q(ys, 0.05), q(xs, 0.95), q(ys, 0.95)];
}

/** Retours planifiés par le visiteur sur les bacs de la tournée `id`, déjà décidés à t. */
const returnsOf = (id: string, t: number, actions: readonly EnvAction[]) =>
  actionsUpTo(actions, t)
    .filter((a): a is Extract<EnvAction, { kind: "retour" }> => a.kind === "retour" && a.bin.startsWith(`${id}:`))
    .map((a) => ({ bin: a.bin, at: a.at }));

// exécutions mémorisées : une par tournée, jour et conditions (quelques dizaines au plus)
const cache = new Map<string, Run>();
function memo(key: string, make: () => Run): Run {
  let r = cache.get(key);
  if (!r) {
    if (cache.size > 96) cache.clear();
    cache.set(key, (r = make()));
  }
  return r;
}

/** Conditions d'exécution d'une semaine : départ, graine de sa case, neige et retours. */
interface WeekSetup {
  key: string;
  start: number;
  seed: number;
  cond: RunConditions;
}

/** Conditions de cette semaine (le jour de t) : graine de la case, neige de la nuit, retours décidés avant t. */
function liveSetup(id: string, t: number, actions: readonly EnvAction[], slow: ZoneId[] | null): WeekSetup {
  const start = departOf(t);
  const slot = weekSlot(t);
  const returns = returnsOf(id, t, actions);
  const key = `${id}|${start}|${slot}|${snowKey(slow, ["A", "B", "C"])}|${returns.map((r) => `${r.bin}@${r.at}`).join(",")}`;
  return { key, start, seed: slotSeed(id, slot), cond: { slowZones: slow, returns } };
}

/**
 * Exécution du jour de la tournée `id`, à l'heure t : départ à 7 h, graine de la case de la semaine,
 * neige de la nuit (`snowSlowZones`) et retours décidés avant t. Mémorisée : la même tant que rien ne
 * change (jour, neige, retours).
 */
export function liveRun(m: CollecteModel, id: string, t: number, actions: readonly EnvAction[], slow: ZoneId[] | null = snowSlowZones(t, actions)): Run {
  const s = liveSetup(id, t, actions, slow);
  return memo(s.key, () => simulateRun(m.g, m.tours.get(id)!.route, s.start, s.seed, s.cond));
}

/** Exécutions du jour de toutes les tournées du jour (la neige de la nuit lue une fois). */
export function runsToday(m: CollecteModel, t: number, actions: readonly EnvAction[]): Run[] {
  const slow = snowSlowZones(t, actions);
  return todayIds(m, t).map((id) => liveRun(m, id, t, actions, slow));
}

export interface WeekRef {
  /** 0 : cette semaine */
  weeksAgo: number;
  weekStart: number;
  /** case de la rotation */
  slot: number;
  label: string;
}

/** Semaines de la fiche d'une tournée : les 8 précédentes (recyclage : 4 passages), puis cette semaine. */
export function weeksOf(m: CollecteModel, id: string, t: number): WeekRef[] {
  const tour = m.tours.get(id)!;
  const past = pastWeeks(t, tour.parity === null ? null : (daySetOf(t).parity as 0 | 1));
  return [...past, { weekStart: weekStartOf(t), slot: weekSlot(t), weeksAgo: 0, label: "cette semaine" }];
}

/**
 * Conditions d'une semaine de la fiche : cette semaine (`weeksAgo` 0), celles du jour ; une semaine
 * passée, sans neige avec les retours enregistrés de sa case (les heures ne comptent que relativement
 * au départ : on la rejoue à partir du départ d'aujourd'hui). null : semaine hors de la fiche.
 */
function weekSetup(m: CollecteModel, id: string, t: number, actions: readonly EnvAction[], weeksAgo: number): WeekSetup | null {
  if (weeksAgo === 0) return liveSetup(id, t, actions, snowSlowZones(t, actions));
  const w = weeksOf(m, id, t).find((x) => x.weeksAgo === weeksAgo);
  const slot = w && m.tours.get(id)!.slots[w.slot];
  if (!w || !slot) return null;
  const start = departOf(t);
  return { key: `${id}|${start}|hist${w.slot}`, start, seed: slotSeed(id, w.slot), cond: { slowZones: null, returns: slot.returns.map((r) => ({ bin: r.bin, at: start + (r.atMin - 420) * MIN })) } };
}

/** Exécution d'une semaine de la fiche (voir `weekSetup`) ; null : semaine hors de la fiche. */
export function weekRun(m: CollecteModel, id: string, t: number, actions: readonly EnvAction[], weeksAgo: number): Run | null {
  const s = weekSetup(m, id, t, actions, weeksAgo);
  return s && memo(s.key, () => simulateRun(m.g, m.tours.get(id)!.route, s.start, s.seed, s.cond));
}

// carte des lenteurs : par tournée (selon les cases de ses semaines passées), puis la journée
const slowByTour = new Map<string, Map<number, number>>();
let slowDay: { key: string; lost: Map<number, number> } | null = null;

/** Semaines passées d'une tournée qui ont eu lieu, et la clé de leur combinaison de cases. */
function slowWeeks(m: CollecteModel, id: string, t: number) {
  const tour = m.tours.get(id)!;
  const weeks = weeksOf(m, id, t).filter((w) => w.weeksAgo > 0 && tour.slots[w.slot]);
  return { tour, weeks, key: `${id}|${weeks.map((w) => w.slot).join(",")}` };
}

/**
 * Temps perdu par rue (s) d'une tournée sur ses 8 semaines passées (recyclage : 4 passages), rejouées
 * comme dans la fiche (sans neige, retours enregistrés) sans passer par la mémoire des exécutions du
 * jour (`slownessByEdge`). Une quinzaine de millisecondes ; calculé une fois par combinaison de cases
 * (elle change chaque semaine), puis mémorisé.
 */
export function slownessOfTour(m: CollecteModel, id: string, t: number): Map<number, number> {
  const { tour, weeks, key } = slowWeeks(m, id, t);
  let lost = slowByTour.get(key);
  if (!lost) {
    const start = departOf(t);
    const runs = weeks.map((w) => simulateRun(m.g, tour.route, start, slotSeed(id, w.slot), { slowZones: null, returns: tour.slots[w.slot]!.returns.map((r) => ({ bin: r.bin, at: start + (r.atMin - 420) * MIN })) }));
    if (slowByTour.size > 60) slowByTour.clear();
    slowByTour.set(key, (lost = slownessByEdge(m.g, runs)));
  }
  return lost;
}

/**
 * Carte des lenteurs du jour de t : le temps perdu de chaque tournée du jour (`slownessOfTour`),
 * additionné par rue. Le même objet tant que les tournées du jour et leurs semaines passées ne changent
 * pas (une fois par jour).
 */
export function slownessToday(m: CollecteModel, t: number): Map<number, number> {
  const ids = todayIds(m, t);
  const key = ids.map((id) => slowWeeks(m, id, t).key).join(";");
  if (slowDay?.key === key) return slowDay.lost;
  const lost = new Map<number, number>();
  for (const id of ids) for (const [e, v] of slownessOfTour(m, id, t)) lost.set(e, (lost.get(e) ?? 0) + v);
  slowDay = { key, lost };
  return lost;
}

/**
 * Point d'un bac oublié (« tournée:arête:côté ») sur la carte : au milieu de la rue, décalé de 6 m de
 * son côté (R : à droite dans le sens de la géométrie, L : à gauche).
 */
export function binPoint(g: Graph, bin: string): [number, number] {
  const [, eStr, side] = bin.split(":");
  const geom = g.edges[Number(eStr)].geom;
  const kx = Math.cos((geom[0][1] * Math.PI) / 180);
  const seg = (i: number) => Math.hypot((geom[i][0] - geom[i - 1][0]) * kx, geom[i][1] - geom[i - 1][1]);
  let total = 0;
  for (let i = 1; i < geom.length; i++) total += seg(i);
  let rest = total / 2;
  let i = 1;
  for (; i < geom.length - 1 && rest > seg(i); i++) rest -= seg(i);
  const [px, py] = geom[i - 1];
  const [qx, qy] = geom[i];
  const len = seg(i) || 1;
  const u = Math.min(1, rest / len);
  // perpendiculaire unitaire à droite du sens (en degrés « est » corrigés de la latitude)
  const ux = ((qx - px) * kx) / len;
  const uy = (qy - py) / len;
  const off = ((side === "R" ? 1 : -1) * 6) / 111_320;
  return [px + (qx - px) * u + (uy * off) / kx, py + (qy - py) * u - ux * off];
}

// parcours optimisés roulés sous les aléas d'une semaine : par parcours, puis par exécution de la semaine
const optWeekRuns = new WeakMap<Route, WeakMap<Run, Run>>();

/**
 * Parcours de l'optimiseur roulé sous les aléas de la semaine `weeksAgo` (course fantôme « optimisé ») :
 * ce qu'aurait fait le meilleur parcours cette semaine-là. Même départ, même neige ; de la graine de la
 * semaine, les ralentissements (les mêmes rues) et la pause (au même temps de tournée) ; imposés tels
 * qu'ils se sont produits sur le parcours de la Ville (`imposed`) : les mêmes bacs oubliés, servis là où
 * le parcours optimisé passe sur leur côté de rue, et les mêmes rues fermées pendant la même fenêtre,
 * contournées seulement si le parcours optimisé les emprunte pendant la fermeture ; les mêmes retours,
 * décidés aux mêmes heures (ou au passage du parcours optimisé sur le bac, s'il y passe plus tard),
 * faits au point du parcours restant le plus proche du bac (règle de `simulateRun`). null : semaine
 * hors de la fiche.
 */
export function optimisedWeekRun(m: CollecteModel, id: string, route: Route, t: number, actions: readonly EnvAction[], weeksAgo: number): Run | null {
  const s = weekSetup(m, id, t, actions, weeksAgo);
  const base = weekRun(m, id, t, actions, weeksAgo);
  if (!s || !base) return null;
  let byBase = optWeekRuns.get(route);
  if (!byBase) optWeekRuns.set(route, (byBase = new WeakMap()));
  let run = byBase.get(base);
  if (!run) {
    const tour = m.tours.get(id)!;
    const imposed = { forgotten: base.forgotten, blocked: base.blocked, closure: base.closure };
    const optRoute: TourRoute = { tourId: id, stream: tour.stream, steps: route.steps, dumpAt: route.dumpAt };
    // un retour ne se décide qu'après le passage sur le bac (garde de `simulateRun`) : décidé avant que
    // le parcours optimisé y passe, il prend effet à son passage
    const pre = simulateRun(m.g, optRoute, s.start, s.seed, { ...s.cond, returns: [], imposed });
    const returns = s.cond.returns.map((r) => ({ bin: r.bin, at: Math.max(r.at, passLeg(pre, r.bin)?.t1 ?? r.at) }));
    byBase.set(base, (run = simulateRun(m.g, optRoute, s.start, s.seed, { ...s.cond, returns, imposed })));
  }
  return run;
}

/**
 * Parcours planifié de la Ville roulé sans aucun aléa ni neige (décision C6), pause prévue à 3 h 00
 * comprise (C12), à partir du départ du jour de t : la colonne « planifié » de la comparaison, mesurée
 * comme l'optimisé, et le plan de la fiche.
 */
export function planRun(m: CollecteModel, id: string, t: number): Run {
  const tour = m.tours.get(id)!;
  const start = departOf(t);
  return memo(`${id}|${start}|plan`, () => simulateRun(m.g, tour.route, start, 0, { slowZones: null, returns: [], hazards: false }));
}

// exécutions des parcours de l'optimiseur : une par parcours et par départ
const optRuns = new WeakMap<Route, Map<number, Run>>();

/**
 * Parcours de l'optimiseur roulé sans aléa ni neige, pause prévue comprise, comme le plan (`planRun`), à partir du départ du
 * jour de t : des totaux comparables à ceux du plan (carburant compté sur les heures de collecte et
 * d'arrêt, comme pour les autres exécutions).
 */
export function optimisedRun(m: CollecteModel, id: string, route: Route, t: number): Run {
  const tour = m.tours.get(id)!;
  const start = departOf(t);
  let byStart = optRuns.get(route);
  if (!byStart) optRuns.set(route, (byStart = new Map()));
  let run = byStart.get(start);
  if (!run) byStart.set(start, (run = simulateRun(m.g, { tourId: id, stream: tour.stream, steps: route.steps, dumpAt: route.dumpAt }, start, 0, { slowZones: null, returns: [], hazards: false })));
  return run;
}

/**
 * Virages à gauche d'une exécution, comptés comme ses pénalités : entre deux pas roulés, sauf au départ
 * d'un vidage (une pause ne coupe pas l'enchaînement).
 */
export function leftTurnsOf(g: Graph, run: Run): number {
  let n = 0;
  let prev: DirEdge | null = null;
  let afterDump = false;
  for (const l of run.legs) {
    if (l.halt) {
      if (l.halt === "vidage") afterDump = true;
      continue;
    }
    if (prev && !afterDump && turnKind(g, prev, l.de) === "left") n++;
    prev = l.de;
    afterDump = false;
  }
  return n;
}

export type CompareKey = "km" | "deadKm" | "seconds" | "dumps" | "leftTurns" | "litres" | "co2";

export interface CompareRow {
  key: CompareKey;
  real: number;
  plan: number;
  /** null : pas encore de résultat de l'optimiseur */
  opt: number | null;
  /** optimisé moins planifié (les deux sans aléa) ; null sans résultat */
  diff: number | null;
}

const COMPARE_KEYS: CompareKey[] = ["km", "deadKm", "seconds", "dumps", "leftTurns", "litres", "co2"];

/**
 * Comparaison des parcours : réel (l'exécution de cette semaine, avec ses aléas), planifié et optimisé
 * (tous deux sans aléa) ; km, km à vide, durée (s), vidages, virages à gauche, carburant (L) et CO₂ (kg),
 * ces deux derniers estimés. L'écart est
 * celui de l'optimisé au planifié : on montre des différences, pas une note.
 */
export function comparison(g: Graph, real: Run, plan: Run, opt: Run | null): CompareRow[] {
  const value = (r: Run, k: CompareKey) => (k === "leftTurns" ? leftTurnsOf(g, r) : r.totals[k]);
  return COMPARE_KEYS.map((key) => {
    const p = value(plan, key);
    const o = opt ? value(opt, key) : null;
    return { key, real: value(real, key), plan: p, opt: o, diff: o === null ? null : o - p };
  });
}

export type StreetState = "todo" | "current" | "done";

/** Pour chaque rue servie par l'une des exécutions : début de son premier passage de service et fin du dernier. */
export function streetTimes(runs: readonly Run[]): Map<number, [first: number, last: number]> {
  const out = new Map<number, [number, number]>();
  for (const r of runs)
    for (const l of r.legs) {
      if (!l.serving) continue;
      const cur = out.get(l.de.e);
      if (!cur) out.set(l.de.e, [l.t0, l.t1]);
      else out.set(l.de.e, [Math.min(cur[0], l.t0), Math.max(cur[1], l.t1)]);
    }
  return out;
}

/** État de chaque rue à t : faite après son dernier passage, en cours dès le premier (un côté ou le camion dessus), à faire avant. */
export function streetStates(times: ReadonlyMap<number, [number, number]>, t: number): Map<number, StreetState> {
  const out = new Map<number, StreetState>();
  for (const [e, [first, last]] of times) out.set(e, t >= last ? "done" : t >= first ? "current" : "todo");
  return out;
}

export type Rect = [x0: number, y0: number, x1: number, y1: number];

/** Fiche candidate : distance du camion au centre de la zone libre (px) et emprise de sa fiche à l'écran. */
export interface CardCandidate {
  id: string;
  d: number;
  rect: Rect;
  /** camion en retard (alerte de la cloche) : sa fiche passe avant les autres */
  late?: boolean;
}

const inside = (r: Rect, f: Rect) => r[0] >= f[0] && r[1] >= f[1] && r[2] <= f[2] && r[3] <= f[3];
const overlaps = (r: Rect, q: Rect) => r[0] < q[2] && q[0] < r[2] && r[1] < q[3] && q[1] < r[3];

/**
 * Fiches de camion à monter (8 au plus) :
 * - seulement celles qui tiennent entières dans la zone libre de la carte (`free` : ni sous la frise,
 *   le panneau ou la fiche, ni hors champ) : une fiche qu'on ne voit pas ne prend pas de place dans le
 *   budget ni dans l'ordre de tabulation ;
 * - la sélectionnée d'abord (si elle est dans la zone libre) ;
 * - celles des camions en retard (`late`, l'alerte de la cloche), pour qu'on voie la tournée en cause ;
 * - hystérésis : une fiche déjà montée (`prev`) reste tant qu'elle est dans la zone libre et ne
 *   recouvre ni la sélectionnée ni une autre fiche gardée (la plus proche du centre l'emporte) ;
 * - puis les autres, de la plus proche du centre de la zone libre à la plus lointaine, sans recouvrir
 *   une fiche déjà retenue.
 */
export function pickCards(cands: readonly CardCandidate[], { selected, free, prev = [], max = 8 }: { selected: string | null; free: Rect; prev?: readonly string[]; max?: number }): string[] {
  const shown = cands.filter((c) => inside(c.rect, free)).sort((a, b) => a.d - b.d);
  const out: string[] = [];
  const taken: Rect[] = [];
  const take = (c: CardCandidate) => {
    if (out.length >= max || out.includes(c.id) || taken.some((q) => overlaps(c.rect, q))) return;
    out.push(c.id);
    taken.push(c.rect);
  };
  const sel = shown.find((c) => c.id === selected);
  if (sel) take(sel);
  for (const c of shown) if (c.late) take(c);
  for (const c of shown) if (prev.includes(c.id)) take(c);
  for (const c of shown) take(c);
  return out;
}

/**
 * Fin projetée affichée : la minute du plan plus l'écart affiché (`gapLabel`, minute supérieure), pour
 * que « fin − plan » se lise égal à l'écart ; à l'heure, la fin elle-même.
 */
export function endLabel(x: TourToday): string {
  const late = lateMinutes(x.lateMin);
  return late > 0 ? hourLabel(Math.floor(x.planEnd / 60_000) * 60_000 + late * 60_000) : hourLabel(x.end);
}
