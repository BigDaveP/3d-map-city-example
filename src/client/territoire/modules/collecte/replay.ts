/**
 * Horloge de relecture propre à la Collecte (spec 5.6, 5.8) : on rejoue une tournée, une semaine
 * choisie, avec un camion fantôme (une autre semaine, ou le parcours de l'optimiseur) sur la même
 * horloge. L'horloge commune n'est jamais déplacée : la relecture a son heure (`t`), sa vitesse et son
 * curseur ; les exécutions rejouées sont figées au lancement (`at` : l'heure commune d'alors, qui donne
 * le jour et les semaines). Les semaines passées sont rejouées à partir du 7 h d'aujourd'hui : leurs
 * heures se lisent comme des heures de la journée (« 9 h 42 »), jamais comme une date. Cette semaine,
 * la relecture s'arrête à l'heure commune de son lancement : la suite n'a pas encore eu lieu.
 *
 * Vitesse : minutes de tournée par seconde (1 min/s, 10 min/s, 1 h/s). La boucle d'images ne tourne
 * que pendant une lecture active. Sans React ni DOM (testé sous Node) ; `requestAnimationFrame` seulement
 * s'il existe.
 */
import { createStore } from "zustand/vanilla";
import type { Route } from "@/lib/collecte/optimize";
import type { Run } from "@/lib/collecte/run";
import type { EnvAction } from "@/lib/territoire/day";
import { optimisedWeekRun, weekRun, weeksOf, type CollecteModel, type WeekRef } from "./live";

/** Minutes de tournée par seconde de relecture. */
export type ReplaySpeed = 1 | 10 | 60;
export const REPLAY_SPEEDS: { speed: ReplaySpeed; label: string }[] = [
  { speed: 1, label: "1 min/s" },
  { speed: 10, label: "10 min/s" },
  { speed: 60, label: "1 h/s" },
];

/** Fantôme : une autre semaine de la même tournée, ou le parcours de l'optimiseur (heuristique). */
export type Ghost = null | { kind: "week"; week: number } | { kind: "optimise" };

export interface ReplayState {
  active: boolean;
  tourId: string | null;
  /** semaine rejouée : semaines écoulées (0 : cette semaine) */
  week: number;
  /** heure de la relecture (ms, sur la journée d'aujourd'hui) */
  t: number;
  speed: ReplaySpeed;
  ghost: Ghost;
  playing: boolean;
  /** étendue de la relecture : départ, et la plus tardive des fins (camion, fantôme) */
  bounds: [number, number];
  /** heure commune au lancement : jour des exécutions rejouées, semaines de la fiche */
  at: number;
  /** horloge murale (ms) à laquelle `t` a été posée */
  wall: number;
}

const IDLE: ReplayState = { active: false, tourId: null, week: 0, t: 0, speed: 10, ghost: null, playing: false, bounds: [0, 0], at: 0, wall: 0 };

export const replayStore = createStore<ReplayState>()(() => IDLE);

const MIN = 60_000;
const rate = (speed: ReplaySpeed) => speed * 60;
const clamp = (t: number, [a, b]: [number, number]) => Math.min(b, Math.max(a, t));

let raf = 0;
const hasRaf = () => typeof requestAnimationFrame === "function";

/** Image de la boucle : avance l'heure de la relecture selon l'horloge murale. */
function frame() {
  raf = 0;
  const s = replayStore.getState();
  if (!s.active || !s.playing) return;
  const now = Date.now();
  advance(now - s.wall, now);
  if (replayStore.getState().playing) raf = requestAnimationFrame(frame);
}

/** Lance la boucle si une lecture est active (et qu'elle ne tourne pas déjà). */
function loop() {
  const s = replayStore.getState();
  if (!raf && s.active && s.playing && hasRaf()) raf = requestAnimationFrame(frame);
}

function halt() {
  if (raf && hasRaf()) cancelAnimationFrame(raf);
  raf = 0;
}

/** Lance la relecture de `tourId`, semaine `week`, au départ (`bounds[0]`), en lecture. */
export function start(o: { tourId: string; week: number; ghost: Ghost; at: number; bounds: [number, number]; speed?: ReplaySpeed }) {
  halt();
  replayStore.setState({ active: true, tourId: o.tourId, week: o.week, ghost: o.ghost, at: o.at, bounds: o.bounds, t: o.bounds[0], speed: o.speed ?? replayStore.getState().speed, playing: true, wall: Date.now() });
  loop();
}

/** Place l'heure de la relecture à t, bornée à son étendue ; au bout, la lecture s'arrête. */
export function seek(t: number, now = Date.now()) {
  const s = replayStore.getState();
  if (!s.active) return;
  const next = clamp(t, s.bounds);
  replayStore.setState({ t: next, wall: now, playing: s.playing && next < s.bounds[1] });
}

/** Avance l'heure de la relecture de `dtMs` ms murales, à sa vitesse. */
export function advance(dtMs: number, now = Date.now()) {
  const s = replayStore.getState();
  if (!s.active) return;
  seek(s.t + dtMs * rate(s.speed), now);
}

/** Heure de la relecture à l'instant mural `now` (entre deux images : la couche HTML-in-Canvas la relit). */
export function replayNow(now = Date.now()): number {
  const s = replayStore.getState();
  return s.playing ? clamp(s.t + (now - s.wall) * rate(s.speed), s.bounds) : s.t;
}

export function setReplaySpeed(speed: ReplaySpeed, now = Date.now()) {
  replayStore.setState({ t: replayNow(now), wall: now, speed });
}

/** Lecture ou pause ; relancer au bout repart du départ. */
export function setPlaying(playing: boolean, now = Date.now()) {
  const s = replayStore.getState();
  if (!s.active) return;
  const t = playing && s.t >= s.bounds[1] ? s.bounds[0] : replayNow(now);
  replayStore.setState({ t, wall: now, playing });
  if (playing) loop();
  else halt();
}

/** Change de fantôme (l'étendue suit sa fin) sans changer l'heure. */
export function setGhost(ghost: Ghost, bounds: [number, number], now = Date.now()) {
  const s = replayStore.getState();
  if (!s.active) return;
  replayStore.setState({ ghost, bounds, t: clamp(replayNow(now), bounds), wall: now });
}

/** Revient au direct : la relecture s'efface (sa vitesse reste pour la prochaine). */
export function stop() {
  halt();
  replayStore.setState({ ...IDLE, speed: replayStore.getState().speed });
}

/**
 * Semaines proposées en fantôme : les semaines passées de la fiche sauf la semaine rejouée et « il y a
 * 8 semaines » (même case de la rotation que cette semaine : la même tournée).
 */
export function ghostWeeks(m: CollecteModel, id: string, at: number, week: number): WeekRef[] {
  return weeksOf(m, id, at).filter((w) => w.weeksAgo > 0 && w.weeksAgo < 8 && w.weeksAgo !== week).sort((a, b) => a.weeksAgo - b.weeksAgo);
}

/**
 * Exécutions de la relecture : la semaine rejouée et le fantôme (null si absent ou sans parcours
 * optimisé terminé). Le fantôme « optimisé » roule le parcours de l'optimiseur sous les aléas de la
 * semaine rejouée (`optimisedWeekRun`) : une course à armes égales.
 */
export function replayRuns(m: CollecteModel, s: ReplayState, actions: readonly EnvAction[], best: Route | null): { main: Run | null; ghost: Run | null } {
  if (!s.active || !s.tourId) return { main: null, ghost: null };
  const main = weekRun(m, s.tourId, s.at, actions, s.week);
  let ghost: Run | null = null;
  if (s.ghost?.kind === "week") ghost = weekRun(m, s.tourId, s.at, actions, s.ghost.week);
  else if (s.ghost?.kind === "optimise" && best) ghost = optimisedWeekRun(m, s.tourId, best, s.at, actions, s.week);
  return { main, ghost };
}

/**
 * Fin de ce qui s'est passé : cette semaine, l'heure commune au lancement (`at`) ; la suite de la
 * tournée n'a pas encore eu lieu et la relecture ne la montre pas. Une semaine passée : aucune limite.
 */
export const replayLimit = (week: number, at: number) => (week === 0 ? at : Infinity);

/**
 * Étendue d'une relecture : départ du camion, et la plus tardive des fins, bornée à `limit` (voir
 * `replayLimit`).
 */
export const boundsOf = (main: Run, ghost: Run | null, limit = Infinity): [number, number] => [main.start, Math.max(main.start, Math.min(limit, Math.max(main.end, ghost?.end ?? 0)))];

/** La relecture s'arrête-t-elle avant la fin des exécutions (cette semaine, tournée en cours) ? */
export const cutShort = (s: Pick<ReplayState, "bounds">, main: Run, ghost: Run | null) => s.bounds[1] < Math.max(main.end, ghost?.end ?? 0);

// --- écart au fantôme : au même avancement du travail prévu

/**
 * Courbe du travail prévu accompli (`Leg.work`, s) : instants et cumuls aux bornes des tronçons qui en
 * accomplissent (croissante ; plate pendant un retour, ou en attendant un retour après la fin).
 */
interface Curve {
  t: number[];
  w: number[];
  /** travail prévu de toute l'exécution : la durée du plan nominal de son parcours (s) */
  total: number;
}

const curves = new WeakMap<Run, Curve>();

function curveOf(run: Run): Curve {
  let c = curves.get(run);
  if (c) return c;
  c = { t: [run.start], w: [0], total: 0 };
  for (const l of run.legs) {
    if (!(l.work > 0)) continue;
    c.t.push(l.t0, l.t1);
    c.w.push(c.total, (c.total += l.work));
  }
  curves.set(run, c);
  return c;
}

/** Travail prévu accompli à l'instant t (s), interpolé pendant un tronçon. */
function workAt(c: Curve, t: number): number {
  const n = c.t.length;
  if (t <= c.t[0]) return 0;
  if (t >= c.t[n - 1]) return c.w[n - 1];
  // dernier point à t ou avant (recherche dichotomique)
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (c.t[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  const span = c.t[lo + 1] - c.t[lo];
  return span > 0 ? c.w[lo] + ((c.w[lo + 1] - c.w[lo]) * (t - c.t[lo])) / span : c.w[lo + 1];
}

/**
 * Avancement d'une exécution après `elapsed` ms depuis son départ, en ms du plan de référence (`ref`,
 * ms) : la part de son travail prévu déjà accomplie, rapportée à `ref` ; une fois l'exécution
 * finie, il continue d'une minute par minute (le temps écoulé depuis sa fin).
 */
function progressOf(run: Run, elapsed: number, ref: number): number {
  const c = curveOf(run);
  const done = c.total > 0 ? workAt(c, run.start + elapsed) / c.total : 1;
  return ref * done + Math.max(0, elapsed - (run.end - run.start));
}

/**
 * Écart (min) entre le camion rejoué et le fantôme à l'heure t, au même temps écoulé depuis le départ :
 * la différence de leurs avancements (> 0 : le fantôme est en avance ; < 0 : en retard). L'avancement
 * d'une exécution est la part du travail prévu de son parcours qu'elle a accomplie (`Leg.work` :
 * roulage, collecte, vidages et pause, à leur durée nominale ; rien pendant un contournement ou un
 * retour sur un bac oublié), convertie en minutes au même taux pour les deux, la durée du plan
 * nominal du camion rejoué ; une exécution finie avance d'une minute par minute. Par construction :
 * - continu, et jamais plus d'environ une minute d'écart par minute (un tronçon n'accomplit pas plus
 *   de travail que sa durée nominale : un aléa ralentit, il n'accélère pas) ;
 * - nul pour deux exécutions identiques ; un camion parti X min plus tard sur le même parcours est à
 *   X min dès qu'il roule ; quand les deux ont fini, l'écart de leurs fins ;
 * - sans regarder l'avenir : seul ce qui a eu lieu avant t compte (le travail prévu total est celui du
 *   plan, connu d'avance).
 * Le fantôme « optimisé » a son propre parcours : on compare la part du travail prévu de chacun.
 */
export function gapMinutes(main: Run, ghost: Run, t: number): number {
  const elapsed = t - main.start;
  if (elapsed <= 0) return 0;
  const ref = curveOf(main).total * 1000;
  return (progressOf(ghost, elapsed, ref) - progressOf(main, elapsed, ref)) / MIN;
}

/** « +4 min » (le fantôme est en avance), « −3 min », « à égalité » : arrondi à la minute. */
export function gapText(gap: number): string {
  const n = Math.round(gap);
  return n === 0 ? "à égalité" : `${n > 0 ? "+" : "−"}${Math.abs(n)} min`;
}
