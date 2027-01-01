/**
 * Étiquettes des figures des rapports (spec 5.4) : lieux des alertes de la Direction générale,
 * quartiers de l'Aménagement et de l'Évaluation, et disposition des boîtes sur l'image. Les
 * inscriptions appartiennent au rapport : les deux modes de la scène posent les mêmes boîtes, aux
 * mêmes positions. Module pur.
 */
import { CITY } from "../aqueduc/city";
import { activeFlush } from "../aqueduc/rincagePlan";
import { moneyShort } from "../evaluation/aggregate";
import { sortAlerts, type Alert, type Severity } from "../territoire/alerts";
import { hourLabel, type EnvAction, type ZoneId } from "../territoire/day";
import { snowPlan, type SnowSource } from "../territoire/neige";
import { int, pct1 } from "./format";
import type { QuartierRow } from "./quartiers";

/** Emprise des unités du rôle (commentaire d'`EVALUATION_CAMERA`) : la ville entière, Pointe-du-Lac comprise. */
export const CITY_BOUNDS: [[number, number], [number, number]] = [
  [-72.774, 46.278],
  [-72.423, 46.465],
];

/** Au plus 12 étiquettes par figure (budget de la spec 5.4). */
export const MAX_LABELS = 12;

/** Largeur d'une boîte d'étiquette (px CSS) : 184 (R25), pour que « 31 adresses touchées (simulé) » tienne entière. */
export const LABEL_W = 184;

/** Hauteur d'une boîte de `lines` lignes (px CSS) : 12 + 14 par ligne. */
export const labelHeight = (lines: number) => 12 + 14 * lines;

export interface FigureLabel {
  key: string;
  /** point [lng, lat] que l'étiquette désigne */
  at: [number, number];
  /** titre d'abord ; 1 ligne sans données, sinon 2 à 4 (R24 : un secteur de l'aqueduc en a 4 avec le bris et un rinçage) */
  lines: string[];
  /** rang de pose (0 : la première posée) */
  rank: number;
}

/** « Critique », « À surveiller », « Info » : gravité d'une alerte, dans les étiquettes et la liste du rapport. */
export const SEVERITY: Record<Severity, string> = { critique: "Critique", attention: "À surveiller", info: "Info" };

/** Graine du secteur `id` de l'aqueduc. */
const seedOf = (id: string) => CITY.sectorSeeds.find((s) => s.id === id)?.at ?? null;

/**
 * Lieux des alertes ouvertes (choix du plan, par identifiant) :
 * - `aqueduc-*` : graine du Centre-ville, le secteur du tronçon du bris (`CITY.breakSegment`) ;
 * - `rincage-*` : graine du secteur du rinçage planifié ;
 * - `neige-vigueur` : une étiquette par zone en vigueur, au point d'étiquette de son polygone ;
 * - toute autre (`neige-decision`, `neige-tardive`, `collecte-*`) : sans lieu, dite dans la légende.
 * Les alertes sont prises par gravité (puis la plus récente) ; au-delà de 12 étiquettes, `overflow`
 * compte celles qui restent hors de la figure.
 */
export function alertPlaces(
  alerts: readonly Alert[],
  t: number,
  actions: readonly EnvAction[],
  source: SnowSource,
  zonePoints: Record<ZoneId, [number, number]>,
): { placed: FigureLabel[]; unplaced: Alert[]; overflow: number } {
  const candidates: Omit<FigureLabel, "rank">[] = [];
  const unplaced: Alert[] = [];
  const when = (a: Alert) => `${SEVERITY[a.severity]} · ${hourLabel(a.at)}`;
  for (const a of sortAlerts(alerts)) {
    const single = (at: [number, number] | null) => (at ? candidates.push({ key: a.id, at, lines: [a.title, when(a)] }) : unplaced.push(a));
    if (a.id.startsWith("aqueduc-")) single(seedOf("centre-ville"));
    else if (a.id.startsWith("rincage-")) single(seedOf(activeFlush(t, actions)?.plan.sectorId ?? ""));
    else if (a.id === "neige-vigueur") {
      const zones = snowPlan(t, actions, source).filter((p) => p.ban === "en-vigueur");
      for (const p of zones) candidates.push({ key: `${a.id}:${p.zone}`, at: zonePoints[p.zone], lines: [`Interdiction en vigueur · Zone ${p.zone}`, when(a)] });
      if (!zones.length) unplaced.push(a);
    } else unplaced.push(a);
  }
  const placed = candidates.slice(0, MAX_LABELS).map((l, rank) => ({ ...l, rank }));
  return { placed, unplaced, overflow: candidates.length - placed.length };
}

/** Légende de la figure de la Direction générale : les alertes sans lieu, puis celles au-delà de 12. */
export function alertLegend(unplaced: readonly Alert[], overflow: number): string[] {
  const out: string[] = [];
  if (unplaced.length) out.push(`Sans lieu sur la carte : ${unplaced.map((a) => a.title).join(" ; ")}`);
  if (overflow > 0) out.push(`Et ${overflow} ${overflow > 1 ? "autres alertes, listées" : "autre alerte, listée"} plus haut.`);
  return out;
}

/**
 * Étiquettes des quartiers : les 12 premiers par nombre de zones (« 233 zones · 4 512 logements ») ou
 * par valeur (« 3,4 G$ · 14,2 % de la ville »), égalités par nom ; jamais un quartier de moins de
 * 5 unités, jamais « Hors quartier ».
 */
export function quartierLabels(rows: readonly QuartierRow[], by: "zones" | "value", cityTotal = 0): FigureLabel[] {
  const metric = (r: QuartierRow) => (by === "zones" ? r.zones : (r.value ?? 0));
  return rows
    .filter((r): r is QuartierRow & { at: [number, number] } => !r.small && r.q >= 0 && r.at !== null)
    .sort((a, b) => metric(b) - metric(a) || a.name.localeCompare(b.name, "fr"))
    .slice(0, MAX_LABELS)
    .map((r, rank) => ({
      key: `q:${r.q}`,
      at: r.at,
      lines: [
        r.name,
        by === "zones"
          ? `${int(r.zones)} ${r.zones > 1 ? "zones" : "zone"} · ${int(r.dwellings ?? 0)} ${(r.dwellings ?? 0) > 1 ? "logements" : "logement"}`
          : `${moneyShort(r.value ?? 0)} · ${pct1(cityTotal > 0 ? (r.value ?? 0) / cityTotal : 0)} de la ville`,
      ],
      rank,
    }));
}

type Box = [x: number, y: number, w: number, h: number];

/** Marge au bord de l'image, et écart entre deux boîtes (px CSS). */
const EDGE = 8;
const GAP = 4;
/** Anneaux de repli : 24, 48 … 168 px du point. */
const RINGS = [24, 48, 72, 96, 120, 144, 168];
/** Les 8 directions : haut, bas, droite, gauche, puis les diagonales. */
const DIRS: [number, number][] = [
  [0, -1],
  [0, 1],
  [1, 0],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

/**
 * Boîte de largeur w et hauteur h posée du côté (dx, dy) du point [px, py] : son bord (ou son coin,
 * en diagonale) le plus proche est au point ; (0, −1) : au-dessus, le milieu du bas sur le point.
 */
function side([px, py]: [number, number], dx: number, dy: number, w: number, h: number): Box {
  const x = dx < 0 ? px - w : dx > 0 ? px : px - w / 2;
  const y = dy < 0 ? py - h : dy > 0 ? py : py - h / 2;
  return [x, y, w, h];
}

const inImage = ([x, y, w, h]: Box, [W, H]: [number, number]) => x >= EDGE && y >= EDGE && x + w <= W - EDGE && y + h <= H - EDGE;
const clears = (a: Box, b: Box) => a[0] + a[2] + GAP <= b[0] || b[0] + b[2] + GAP <= a[0] || a[1] + a[3] + GAP <= b[1] || b[1] + b[3] + GAP <= a[1];
const holds = ([x, y, w, h]: Box, [px, py]: [number, number]) => px >= x && px <= x + w && py >= y && py <= y + h;

/**
 * Disposition gloutonne, dans l'ordre des rangs (choix du plan, la même dans les deux modes) :
 * candidates au-dessus du point, au-dessous, à droite, à gauche, puis les 8 directions à 24, 48 …
 * 168 px. La première candidate dans l'image (marge 8 px) qui s'écarte de 4 px des boîtes déjà posées
 * est gardée. Sinon, l'étiquette n'est pas posée (`placed` faux, R14) : la figure la retire et sa
 * légende la compte et la nomme ; les suivantes ne s'écartent pas de sa boîte. Un trait de rappel est
 * tracé quand la boîte ne contient pas son point. `points` en px CSS de l'image de taille `size`.
 */
export function layoutLabels(points: readonly [number, number][], heights: readonly number[], size: [number, number]): { box: Box; leader: boolean; placed: boolean }[] {
  const out: { box: Box; leader: boolean; placed: boolean }[] = [];
  points.forEach((p, i) => {
    const h = heights[i];
    const cands: Box[] = [...DIRS.slice(0, 4).map(([dx, dy]) => side(p, dx, dy, LABEL_W, h))];
    for (const d of RINGS)
      for (const [dx, dy] of DIRS) {
        const k = dx !== 0 && dy !== 0 ? d / Math.SQRT2 : d;
        cands.push(side([p[0] + dx * k, p[1] + dy * k], dx, dy, LABEL_W, h));
      }
    const free = cands.find((b) => inImage(b, size) && out.every((o) => !o.placed || clears(b, o.box)));
    // sans place libre : la place qu'elle aurait prise, ramenée dans l'image, pour mémoire seulement
    const [x, y] = cands[0];
    const box: Box = free ?? [Math.min(Math.max(x, EDGE), size[0] - EDGE - LABEL_W), Math.min(Math.max(y, EDGE), size[1] - EDGE - h), LABEL_W, h];
    out.push({ box, leader: !holds(box, p), placed: !!free });
  });
  return out;
}
