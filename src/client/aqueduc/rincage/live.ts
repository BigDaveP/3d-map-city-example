/**
 * Rinçage en cours sur l'horloge commune (module pur, sans React ni MapLibre : testé sous Node) :
 * l'état à l'heure t, le contenu de la fiche de l'équipe et
 * les étiquettes de l'étape en cours (vannes fermées, poteau ouvert). Les mêmes contenus servent aux
 * surfaces HTML-in-Canvas et aux marqueurs DOM du mode classique. La carte (`setFlushStates`) suit la
 * même horloge, toutes les secondes, dans `mount.ts`.
 */
import { activeFlush, flushAt, type ActiveFlush, type FlushPlanStep, type FlushState } from "@/lib/aqueduc/rincagePlan";
import type { EnvAction } from "@/lib/territoire/day";

const MIN = 60_000;
/** Étiquettes au plus (vannes et poteau de l'étape en cours) : au-delà, la fiche dit « +N ». */
export const FLUSH_TAG_MAX = 8;
/** Vannes nommées au plus sur la fiche de l'équipe (264 × 118 px) : au-delà, « … +N ». */
export const CREW_VALVES_MAX = 3;

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const M3 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 });

/** Rinçage du jour à l'heure t et son état ; null sans plan posé à cette heure. */
export function liveFlush(t: number, actions: readonly EnvAction[]): { f: ActiveFlush; s: FlushState } | null {
  const f = activeFlush(t, actions);
  return f ? { f, s: flushAt(f, t) } : null;
}

/**
 * « 4,2 m³ (estimé) · vannes 13V3170, 13V2420 » : volume et vannes d'une étape (P40). `max` : vannes
 * nommées au plus, puis « … +N » (la fiche de l'équipe) ; la liste des étapes les nomme toutes.
 */
export function stepVolume(st: Pick<FlushPlanStep, "volumeM3" | "valves">, max = Infinity): string {
  const v = `${M3.format(st.volumeM3)} m³ (estimé)`;
  const n = st.valves.length;
  if (!n) return v;
  const names = st.valves.slice(0, max).join(", ") + (n > max ? ` … +${n - max}` : "");
  return `${v} · ${n > 1 ? "vannes" : "vanne"} ${names}`;
}

export interface FlushTag {
  /** clé de la surface : `valve:<libellé>` ou `hydrant:<poteau>` */
  key: string;
  kind: "valve" | "hydrant";
  id: string;
  at: [number, number];
  text: "Fermée" | "Ouvert";
}

/**
 * Étiquettes de l'étape en cours : le poteau ouvert d'abord, puis les vannes fermées les plus proches
 * du poteau, `FLUSH_TAG_MAX` en tout. `more` : vannes fermées sans étiquette (au-delà, ou sans
 * position connue).
 */
export function stepTags(f: ActiveFlush, s: FlushState, valveAt: Readonly<Record<string, [number, number]>>, max = FLUSH_TAG_MAX): { tags: FlushTag[]; more: number } {
  if (s.step === null || (s.phase !== "manoeuvre" && s.phase !== "rincage")) return { tags: [], more: 0 };
  const st = f.plan.steps[s.step];
  const tags: FlushTag[] = s.open ? [{ key: `hydrant:${s.open}`, kind: "hydrant", id: s.open, at: st.at, text: "Ouvert" }] : [];
  const kx = Math.cos((st.at[1] * Math.PI) / 180);
  const d = (p: [number, number]) => Math.hypot((p[0] - st.at[0]) * kx, p[1] - st.at[1]);
  const placed = s.closed.flatMap((id) => (valveAt[id] ? [{ id, at: valveAt[id] }] : [])).sort((a, b) => d(a.at) - d(b.at));
  const room = Math.max(0, max - tags.length);
  for (const v of placed.slice(0, room)) tags.push({ key: `valve:${v.id}`, kind: "valve", id: v.id, at: v.at, text: "Fermée" });
  return { tags, more: s.closed.length - (tags.length - (s.open ? 1 : 0)) };
}

export interface CrewView {
  /** rang de l'étape et nombre d'étapes */
  step: number;
  steps: number;
  title: string;
  /** le seul chiffre : temps restant de l'étape, « 12 min » */
  remaining: string;
  phase: string;
  /** « 3 vannes fermées · poteau 61P0223 ouvert » */
  state: string;
  /** « 4,2 m³ (estimé) · vannes … » */
  volume: string;
  /** vannes fermées sans étiquette dans la scène */
  more: number;
  /** change seulement à une minute ou à une phase : le HTML de la fiche n'est rendu qu'alors */
  key: string;
}

/** Fiche de l'équipe à l'heure t : null hors d'une étape (planifié, fini, annulé). */
export function crewView(f: ActiveFlush, t: number, valveAt: Readonly<Record<string, [number, number]>>): CrewView | null {
  const s = flushAt(f, t);
  if (s.step === null || s.crew === null) return null;
  const st = f.plan.steps[s.step];
  const n = st.valves.length;
  const left = Math.max(1, Math.ceil((st.t1 - t) / MIN));
  const phase = s.phase === "deplacement" ? "Déplacement" : s.phase === "manoeuvre" ? "Manœuvre des vannes" : `Rinçage · ${Math.round(st.flowLs)} L/s`;
  const valves = n === 0 ? "aucune vanne à fermer" : s.phase === "deplacement" ? `${plural(n, "vanne", "vannes")} à fermer` : `${plural(n, "vanne fermée", "vannes fermées")}`;
  const state = `${valves} · poteau ${st.hydrant} ${s.phase === "rincage" ? "ouvert" : "fermé"}`;
  const { more } = stepTags(f, s, valveAt);
  return {
    step: s.step,
    steps: f.plan.steps.length,
    title: `Équipe de rinçage · étape ${s.step + 1} sur ${f.plan.steps.length}`,
    remaining: `${left} min`,
    phase,
    state,
    volume: stepVolume(st, CREW_VALVES_MAX),
    more,
    key: `${s.step}|${s.phase}|${left}|${more}`,
  };
}

/** Nom accessible de la fiche : la phase en minuscule initiale seulement (« rinçage · 60 L/s »). */
export function crewLabel(v: CrewView): string {
  const phase = v.phase.charAt(0).toLowerCase() + v.phase.slice(1);
  return `${v.title} : ${v.remaining} restantes, ${phase} ; ${v.state} ; ${v.volume} (simulé). Ouvrir l'étape dans le plan du rinçage.`;
}

/** Écart vertical entre deux niveaux d'étiquettes empilées (px CSS). */
export const STACK_GAP_PX = 4;
/** Une montée d'empilement n'élargit pas une boîte à l'écran au-delà de ce facteur (P42). */
export const STACK_GROW_MAX = 1.25;

/** Boîte à l'écran (px) : gauche, haut, droite, bas. */
export interface ScreenBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Empilement (deux modes) : chaque étiquette, dans l'ordre de `stepTags` (poteau, puis vannes les plus
 * proches), prend le plus bas niveau où sa boîte ne recouvre aucune étiquette déjà posée ; la fiche de
 * l'équipe passe au-dessus de celles qu'elle recouvrirait. `boxAt(i, niveau)` : boîte à l'écran de
 * l'étiquette i à ce niveau, telle que la surface y serait dessinée (en HTML-in-Canvas, la perspective
 * agrandit une surface élevée vers la caméra) ; null : hors de l'écran (niveau 0). Si monter d'un niveau
 * ne la remonte pas à l'écran (vue de dessus), ou au-delà de 32 niveaux, elle reste au niveau 0.
 *
 * Plafond (P42) : une montée qui élargirait la boîte de plus de `STACK_GROW_MAX` fois sa largeur au
 * niveau 0 (perspective, caméra peu inclinée), ou qui la ferait déborder de `view` (écran, px) par un
 * bord plus que la boîte au niveau 0 (déjà coupée par le haut : elle ne monte pas), la laisse au
 * niveau 0 : vue de loin, des étiquettes qui se recouvrent valent mieux qu'une fiche démesurée ou
 * hors de l'écran.
 */
export function stackBoxes(
  n: number,
  boxAt: (i: number, level: number) => ScreenBox | null,
  crewAt: ((level: number) => ScreenBox | null) | null,
  view: { w: number; h: number } | null = null,
): { levels: number[]; crew: number } {
  const hits = (a: ScreenBox, b: ScreenBox) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const width = (b: ScreenBox) => b.x1 - b.x0;
  // débordement hors de l'écran par bord (px) : gauche, haut, droite, bas
  const over = (b: ScreenBox) => (view ? [Math.max(0, -b.x0), Math.max(0, -b.y0), Math.max(0, b.x1 - view.w), Math.max(0, b.y1 - view.h)] : [0, 0, 0, 0]);
  const placed: ScreenBox[] = [];
  const lowest = (at: (level: number) => ScreenBox | null) => {
    const ground = at(0);
    const groundOver = ground ? over(ground) : [];
    let prev: ScreenBox | null = null;
    for (let level = 0; level < 32; level++) {
      const b = level ? at(level) : ground;
      if (!b || !ground) return { level: 0, box: ground };
      // un niveau qui ne monte pas à l'écran (vue de dessus : on monte vers la caméra) n'aide pas
      if (prev && b.y1 > prev.y1 - 1) return { level: 0, box: ground };
      // plafond : trop agrandie par la perspective, ou poussée hors de l'écran
      if (level && (width(b) > STACK_GROW_MAX * width(ground) || over(b).some((o, k) => o > groundOver[k]))) return { level: 0, box: ground };
      if (!placed.some((x) => hits(b, x))) return { level, box: b };
      prev = b;
    }
    return { level: 0, box: ground };
  };
  const levels = Array.from({ length: n }, (_, i) => {
    const r = lowest((level) => boxAt(i, level));
    if (r.box) placed.push(r.box);
    return r.level;
  });
  return { levels, crew: crewAt ? lowest(crewAt).level : 0 };
}

/**
 * `stackBoxes` pour des boîtes de taille fixe à l'écran (marqueurs DOM du mode classique) : `tags`,
 * points à l'écran (px), le bas de chaque boîte posé sur son point au niveau 0 ; un niveau élève le bas
 * d'une boîte de `size.h + STACK_GAP_PX`. `view` : l'écran (px), pour le plafond de `stackBoxes`.
 */
export function stackLevels(
  tags: readonly { x: number; y: number }[],
  size: { w: number; h: number },
  crew: { x: number; y: number } | null,
  card: { w: number; h: number },
  view: { w: number; h: number } | null = null,
): { levels: number[]; crew: number } {
  const step = size.h + STACK_GAP_PX;
  const box = (p: { x: number; y: number }, s: { w: number; h: number }, level: number): ScreenBox => {
    const y1 = p.y - level * step;
    return { x0: p.x - s.w / 2, x1: p.x + s.w / 2, y0: y1 - s.h, y1 };
  };
  return stackBoxes(tags.length, (i, level) => box(tags[i], size, level), crew ? (level) => box(crew, card, level) : null, view);
}
