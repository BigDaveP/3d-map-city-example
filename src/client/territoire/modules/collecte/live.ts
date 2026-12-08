/**
 * Modèle en direct de la Collecte (sans React ni MapLibre ; testé sous Node avec les vraies données) :
 * les tournées de tournees.json indexées, les tournées du jour, l'exécution du jour (`liveRun`) et
 * celle d'une semaine passée (`weekRun`), rejouées par `simulateRun` comme les a conçues l'étape des
 * données : départ à 7 h, graine de la case de la rotation, neige de la nuit et retours du visiteur
 * pour aujourd'hui ; sans neige et avec les retours enregistrés pour l'historique. Aussi : l'état de
 * chaque rue servie à l'heure t, le choix des fiches de camion (8 au plus) et la fin projetée affichée.
 */
import { lateMinutes, type TourToday } from "@/lib/collecte/alerts";
import { decodeGraph, type Graph, type RawRues } from "@/lib/collecte/graph";
import type { Stream, TruckType } from "@/lib/collecte/costs";
import { snowKey, weekStartOf } from "@/lib/collecte/resume";
import { daySetOf, pastWeeks, simulateRun, slotSeed, snowSlowZones, unpackSteps, weekSlot, type Run, type TourneesData, type TourRoute, type TourSlot } from "@/lib/collecte/run";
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
  route: TourRoute;
  /** parcours planifié de la Ville : km, km à vide, durée nominale (s), vidages, virages */
  plan: SetDef["tours"][number]["route"];
  slots: (TourSlot | null)[];
}

export interface CollecteModel {
  g: Graph;
  tours: Map<string, TourDef>;
  sets: { day: SetDef["day"]; stream: Stream; parity: SetDef["parity"]; ids: string[] }[];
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
        route: { tourId: x.id, stream: s.stream, steps: unpackSteps(x.route.steps), dumpAt: x.route.dumpAt },
        plan: x.route,
        slots: x.slots,
      });
  }
  return { g, tours, sets };
}

/** Départ des tournées du jour de t (7 h). */
export const departOf = (t: number) => atHour(dayStartOf(t), DAY_TIMES.collecteStart);

/** Tournées du jour de t : ordures, puis recyclage de la parité de la semaine ISO (case non vide). */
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

/**
 * Exécution du jour de la tournée `id`, à l'heure t : départ à 7 h, graine de la case de la semaine,
 * neige de la nuit (`snowSlowZones`) et retours décidés avant t. Mémorisée : la même tant que rien ne
 * change (jour, neige, retours).
 */
export function liveRun(m: CollecteModel, id: string, t: number, actions: readonly EnvAction[], slow: ZoneId[] | null = snowSlowZones(t, actions)): Run {
  const tour = m.tours.get(id)!;
  const start = departOf(t);
  const slot = weekSlot(t);
  const returns = returnsOf(id, t, actions);
  const key = `${id}|${start}|${slot}|${snowKey(slow, ["A", "B", "C"])}|${returns.map((r) => `${r.bin}@${r.at}`).join(",")}`;
  return memo(key, () => simulateRun(m.g, tour.route, start, slotSeed(id, slot), { slowZones: slow, returns }));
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
 * Exécution d'une semaine : cette semaine (`weeksAgo` 0), celle du jour ; une semaine passée, rejouée
 * sans neige avec les retours enregistrés de sa case (les heures ne comptent que relativement au
 * départ : on la rejoue à partir du départ d'aujourd'hui). null : semaine hors de la fiche.
 */
export function weekRun(m: CollecteModel, id: string, t: number, actions: readonly EnvAction[], weeksAgo: number): Run | null {
  if (weeksAgo === 0) return liveRun(m, id, t, actions);
  const w = weeksOf(m, id, t).find((x) => x.weeksAgo === weeksAgo);
  const tour = m.tours.get(id)!;
  const slot = w && tour.slots[w.slot];
  if (!w || !slot) return null;
  const start = departOf(t);
  return memo(`${id}|${start}|hist${w.slot}`, () =>
    simulateRun(m.g, tour.route, start, slotSeed(id, w.slot), { slowZones: null, returns: slot.returns.map((r) => ({ bin: r.bin, at: start + (r.atMin - 420) * MIN })) }),
  );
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

/**
 * Fiches de camion : 8 au plus, les plus proches du centre de la vue ; le camion sélectionné toujours.
 * Avec `rect` (emprise de la fiche à l'écran), une fiche qui en recouvrirait une déjà retenue est
 * écartée : la sélectionnée d'abord, puis de la plus proche à la plus lointaine.
 */
export function pickCards(trucks: readonly { id: string; at: [number, number] }[], center: [number, number], selected: string | null, max = 8, rect?: (id: string) => Rect | null): string[] {
  const kx = Math.cos((center[1] * Math.PI) / 180);
  const d = (p: [number, number]) => ((p[0] - center[0]) * kx) ** 2 + (p[1] - center[1]) ** 2;
  const near = [...trucks].sort((a, b) => d(a.at) - d(b.at)).map((x) => x.id);
  const sel = selected && near.includes(selected) ? selected : null;
  const taken: Rect[] = [];
  const fits = (id: string) => {
    const r = rect?.(id);
    if (!r) return true;
    if (taken.some((q) => r[0] < q[2] && q[0] < r[2] && r[1] < q[3] && q[1] < r[3])) return false;
    taken.push(r);
    return true;
  };
  if (sel) fits(sel);
  const out: string[] = [];
  for (const id of near) {
    if (out.length >= max - (sel ? 1 : 0)) break;
    if (id !== sel && fits(id)) out.push(id);
  }
  return sel ? [...out, sel] : out;
}

/**
 * Fin projetée affichée : la minute du plan plus l'écart affiché (`gapLabel`, minute supérieure), pour
 * que « fin − plan » se lise égal à l'écart ; à l'heure, la fin elle-même.
 */
export function endLabel(x: TourToday): string {
  const late = lateMinutes(x.lateMin);
  return late > 0 ? hourLabel(Math.floor(x.planEnd / 60_000) * 60_000 + late * 60_000) : hourLabel(x.end);
}
