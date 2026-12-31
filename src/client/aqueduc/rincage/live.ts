/**
 * Rinçage en cours sur l'horloge commune (module pur, sans React ni MapLibre : testé sous Node) :
 * l'état à l'heure t, la ligne d'état partagée par le panneau, le contenu de la fiche de l'équipe et
 * les étiquettes de l'étape en cours (vannes fermées, poteau ouvert). Les mêmes contenus servent aux
 * surfaces HTML-in-Canvas et aux marqueurs DOM du mode classique. La carte (`setFlushStates`) suit la
 * même horloge, toutes les secondes, dans `mount.ts`.
 */
import { activeFlush, flushAt, type ActiveFlush, type FlushPlanStep, type FlushState } from "@/lib/aqueduc/rincagePlan";
import { hourLabel, type EnvAction } from "@/lib/territoire/day";

const MIN = 60_000;
/** Étiquettes au plus (vannes et poteau de l'étape en cours) : au-delà, la fiche dit « +N ». */
export const FLUSH_TAG_MAX = 8;

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const M3 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 });

/** Rinçage du jour à l'heure t et son état ; null sans plan posé à cette heure. */
export function liveFlush(t: number, actions: readonly EnvAction[]): { f: ActiveFlush; s: FlushState } | null {
  const f = activeFlush(t, actions);
  return f ? { f, s: flushAt(f, t) } : null;
}

/** État du rinçage planifié, en une ligne (panneau du plan). */
export function flushStateLabel(f: ActiveFlush, t: number): string {
  const s = flushAt(f, t);
  if (s.phase === "planifie") return `Départ à ${hourLabel(f.plan.start)}`;
  if (s.step === null) return "";
  const st = f.plan.steps[s.step];
  const k = `Étape ${s.step + 1} sur ${f.plan.steps.length}`;
  if (s.phase === "deplacement") return `${k} · équipe en route vers le poteau ${st.hydrant} (simulé)`;
  if (s.phase === "manoeuvre") return `${k} · fermeture des vannes (simulé)`;
  return `${k} · poteau ${st.hydrant} ouvert (simulé)`;
}

/** « 4,2 m³ (estimé) · vannes 13V3170, 13V2420 » : volume et vannes d'une étape (P40). */
export function stepVolume(st: Pick<FlushPlanStep, "volumeM3" | "valves">): string {
  const v = `${M3.format(st.volumeM3)} m³ (estimé)`;
  return st.valves.length ? `${v} · ${st.valves.length > 1 ? "vannes" : "vanne"} ${st.valves.join(", ")}` : v;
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
    volume: stepVolume(st),
    more,
    key: `${s.step}|${s.phase}|${left}|${more}`,
  };
}

/** Écart vertical entre deux niveaux d'étiquettes empilées (px CSS). */
export const STACK_GAP_PX = 4;

/**
 * Niveaux d'empilement à l'écran (deux modes) : chaque étiquette, dans l'ordre de `stepTags` (poteau,
 * puis vannes les plus proches), prend le plus bas niveau où elle ne recouvre aucune étiquette déjà
 * posée ; la fiche de l'équipe (`crew`, sa position à l'écran) passe au-dessus de celles qu'elle
 * recouvrirait. Un niveau élève le bas d'une boîte de `h + STACK_GAP_PX` ; `tags` : points à l'écran
 * (px), le bas de chaque boîte posé sur son point au niveau 0.
 */
export function stackLevels(
  tags: readonly { x: number; y: number }[],
  size: { w: number; h: number },
  crew: { x: number; y: number } | null,
  card: { w: number; h: number },
): { levels: number[]; crew: number } {
  const step = size.h + STACK_GAP_PX;
  const box = (p: { x: number; y: number }, s: { w: number; h: number }, level: number) => {
    const y1 = p.y - level * step;
    return { x0: p.x - s.w / 2, x1: p.x + s.w / 2, y0: y1 - s.h, y1 };
  };
  type Box = ReturnType<typeof box>;
  const hits = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const placed: Box[] = [];
  const lowest = (p: { x: number; y: number }, s: { w: number; h: number }) => {
    let level = 0;
    while (level < 32 && placed.some((b) => hits(box(p, s, level), b))) level++;
    return level;
  };
  const levels = tags.map((p) => {
    const level = lowest(p, size);
    placed.push(box(p, size, level));
    return level;
  });
  return { levels, crew: crew ? lowest(crew, card) : 0 };
}
