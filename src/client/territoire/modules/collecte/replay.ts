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

// --- écart au fantôme : au même point de la tournée (part des bacs ramassés)

/** Courbe de la part des bacs ramassés : instants et parts aux bornes des pas (croissante). */
interface Curve {
  t: number[];
  p: number[];
}

const curves = new WeakMap<Run, Curve>();

function curveOf(run: Run): Curve {
  let c = curves.get(run);
  if (c) return c;
  const total = run.legs.reduce((v, l) => v + (l.serving ? Math.max(0, l.fill1 - l.fill0) : 0), 0);
  c = { t: [run.start], p: [0] };
  let acc = 0;
  for (const l of run.legs) {
    if (!l.serving) continue;
    const d = Math.max(0, l.fill1 - l.fill0);
    if (d <= 0) continue;
    // plateau jusqu'au début du pas, puis montée linéaire pendant le pas
    c.t.push(l.t0, l.t1);
    c.p.push(acc / total, (acc += d) / total);
  }
  curves.set(run, c);
  return c;
}

/** Part ramassée à l'instant t. */
function shareAt(c: Curve, t: number): number {
  if (t <= c.t[0]) return 0;
  for (let i = 1; i < c.t.length; i++) {
    if (t > c.t[i]) continue;
    const span = c.t[i] - c.t[i - 1];
    return span > 0 ? c.p[i - 1] + ((c.p[i] - c.p[i - 1]) * (t - c.t[i - 1])) / span : c.p[i];
  }
  return c.p[c.p.length - 1];
}

/** Premier instant où la part atteint p (p = 0 : le début du premier pas de service). */
function timeAt(c: Curve, p: number): number {
  for (let i = 1; i < c.p.length; i++) {
    if (c.p[i] < p) continue;
    const dp = c.p[i] - c.p[i - 1];
    return dp > 0 ? c.t[i - 1] + ((c.t[i] - c.t[i - 1]) * (p - c.p[i - 1])) / dp : c.t[i];
  }
  return c.t[c.t.length - 1];
}

/**
 * Écart (min) entre le camion rejoué et le fantôme à l'heure t, au même nombre de bacs, sans regarder
 * l'avenir : à la position du moins avancé des deux (sa part des bacs ramassés, q), le temps écoulé
 * depuis le départ moins le temps qu'il a fallu au plus avancé pour atteindre q. Un arrêt (pause,
 * vidage) que le moins avancé n'a pas encore pris ne compte donc pas avant d'avoir eu lieu. > 0 : le
 * fantôme est en avance ; < 0 : il est en retard ; 0 tant qu'aucun n'a ramassé de bac. À égalité de
 * part (les deux au bout), l'écart des instants où chacun l'a atteinte.
 */
export function gapMinutes(main: Run, ghost: Run, t: number): number {
  const cm = curveOf(main);
  const cg = curveOf(ghost);
  const elapsed = t - main.start;
  const pm = shareAt(cm, t);
  const pg = shareAt(cg, ghost.start + elapsed);
  if (pm <= 0 && pg <= 0) return 0;
  if (pm < pg) return (elapsed - (timeAt(cg, pm) - ghost.start)) / MIN;
  if (pg < pm) return -(elapsed - (timeAt(cm, pg) - main.start)) / MIN;
  return (timeAt(cm, pm) - main.start - (timeAt(cg, pg) - ghost.start)) / MIN;
}

/** « +4 min » (le fantôme est en avance), « −3 min », « à égalité » : arrondi à la minute. */
export function gapText(gap: number): string {
  const n = Math.round(gap);
  return n === 0 ? "à égalité" : `${n > 0 ? "+" : "−"}${Math.abs(n)} min`;
}
