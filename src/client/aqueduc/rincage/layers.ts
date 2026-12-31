/**
 * Couches MapLibre du rinçage (`aq-flush-*`) : la tranche planifiée ou en préparation, conduites
 * numérotées par étape, poteaux d'incendie (numéro de l'étape) et vannes réelles à fermer ; puis, sur
 * l'horloge commune, l'étape en cours, les étapes finies, les vannes fermées et le poteau ouvert
 * (feature-state). Les couches sont les mêmes dans les deux modes de la scène. Aucun import de
 * MapLibre à l'exécution (types seulement) : le module se teste sous Node.
 */
import type { FeatureCollection, LineString, Point } from "geojson";
import type { ExpressionSpecification, Map as MlMap } from "maplibre-gl";
import type { FlushPlan, FlushState } from "@/lib/aqueduc/rincagePlan";
import { segment, type NetIndex } from "../net";

/** Ce que les couches demandent à la carte (une carte factice suffit aux tests). */
export type FlushMap = Pick<MlMap, "addSource" | "getSource" | "removeSource" | "addLayer" | "getLayer" | "removeLayer" | "setFeatureState" | "removeFeatureState">;

/**
 * Couleurs : violet de la couche « Rinçage 2026 », plus soutenu pour ressortir sur les conduites
 * colorées ; bleu de l'eau qui coule ; rouge d'une vanne fermée.
 */
const FLUSH_COLOR = "#6240c8";
const CURRENT = "#1f5fa8";
const CLOSED = "#d23b2b";
const OPEN = "#2f9bd6";
const INK = "#142133";

export const FLUSH_LAYERS = ["aq-flush-casing", "aq-flush-pipes", "aq-flush-valves", "aq-flush-hydrants", "aq-flush-num"] as const;
const SOURCES = ["aq-flush-pipes", "aq-flush-points"] as const;
/** Les conduites passent sous les bâtiments, comme les autres conduites ; les points restent dessus. */
const BEFORE = "building-3d";

interface Shown {
  /** conduites de chaque étape (index de segment) */
  steps: number[][];
  /** états écrits : conduites, vannes et poteau */
  fait: Set<number>;
  cur: Set<number>;
  fermee: Set<string>;
  ouvert: string | null;
}
const shown = new WeakMap<FlushMap, Shown>();

const flag = (key: string): ExpressionSpecification => ["boolean", ["feature-state", key], false];

/** Conduites de la tranche : une ligne par conduite, avec le rang de son étape (0 pour la première). */
function pipesOf(net: NetIndex, plan: FlushPlan): FeatureCollection<LineString, { step: number }> {
  return {
    type: "FeatureCollection",
    features: plan.steps.flatMap((s, k) => s.segs.map((si) => ({ type: "Feature" as const, id: si, geometry: segment(net, si).geometry, properties: { step: k } }))),
  };
}

/** Vannes (une fois chacune, à leur première étape) puis poteaux, numérotés de 1 à N. */
function pointsOf(plan: FlushPlan, valveAt: Readonly<Record<string, [number, number]>>): FeatureCollection<Point, { id: string; kind: "vanne" | "poteau"; step: number; n: string }> {
  const seen = new Set<string>();
  const valves = plan.steps.flatMap((s, k) =>
    s.valves.flatMap((label) => {
      const at = valveAt[label];
      if (!at || seen.has(label)) return [];
      seen.add(label);
      return [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: at }, properties: { id: `v:${label}`, kind: "vanne" as const, step: k, n: "" } }];
    }),
  );
  const hydrants = plan.steps.map((s, k) => ({
    type: "Feature" as const,
    geometry: { type: "Point" as const, coordinates: s.at },
    properties: { id: `h:${s.hydrant}`, kind: "poteau" as const, step: k, n: String(k + 1) },
  }));
  return { type: "FeatureCollection", features: [...valves, ...hydrants] };
}

function addLayers(map: FlushMap) {
  const before = map.getLayer(BEFORE) ? BEFORE : undefined;
  const width = (k: number): ExpressionSpecification => ["interpolate", ["exponential", 1.6], ["zoom"], 12, 1.5 * k, 15, 4 * k, 18, 9 * k];
  map.addLayer(
    {
      id: "aq-flush-casing",
      type: "line",
      source: "aq-flush-pipes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": width(2.6), "line-opacity": ["case", flag("fait"), 0.35, 0.95] },
    },
    before,
  );
  map.addLayer(
    {
      id: "aq-flush-pipes",
      type: "line",
      source: "aq-flush-pipes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["case", flag("cur"), CURRENT, FLUSH_COLOR],
        "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 12, ["case", flag("cur"), 3, 2], 15, ["case", flag("cur"), 8, 6], 18, ["case", flag("cur"), 16, 12]],
        "line-opacity": ["case", flag("fait"), 0.3, 1],
      },
    },
    before,
  );
  map.addLayer({
    id: "aq-flush-valves",
    type: "circle",
    source: "aq-flush-points",
    filter: ["==", ["get", "kind"], "vanne"],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 2.5, 16, 6],
      "circle-color": ["case", flag("fermee"), CLOSED, "#ffffff"],
      "circle-stroke-color": ["case", flag("fermee"), "#ffffff", INK],
      "circle-stroke-width": 1.5,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "aq-flush-hydrants",
    type: "circle",
    source: "aq-flush-points",
    filter: ["==", ["get", "kind"], "poteau"],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 3.5, 15, 9.5, 18, 12],
      "circle-color": ["case", flag("ouvert"), OPEN, FLUSH_COLOR],
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "aq-flush-num",
    type: "symbol",
    source: "aq-flush-points",
    filter: ["==", ["get", "kind"], "poteau"],
    minzoom: 14.5,
    layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true, "text-ignore-placement": true },
    paint: { "text-color": "#ffffff" },
  });
}

/**
 * Tranche affichée (planifiée ou en préparation) : ses conduites numérotées par étape, ses poteaux et
 * ses vannes (`valveAt` : position de chaque vanne utilisée). Remplace la précédente ; null retire tout.
 */
export function setFlushPreview(map: FlushMap, net: NetIndex, plan: FlushPlan | null, valveAt: Readonly<Record<string, [number, number]>>) {
  if (!plan) return removeFlushLayers(map);
  const pipes = pipesOf(net, plan);
  const points = pointsOf(plan, valveAt);
  const src = map.getSource("aq-flush-pipes") as { setData(d: unknown): void } | undefined;
  if (src) {
    // nouvelles données : les états de l'ancienne tranche ne valent plus
    for (const id of SOURCES) map.removeFeatureState({ source: id });
    src.setData(pipes);
    (map.getSource("aq-flush-points") as unknown as { setData(d: unknown): void }).setData(points);
  } else {
    map.addSource("aq-flush-pipes", { type: "geojson", data: pipes, attribution: "" });
    map.addSource("aq-flush-points", { type: "geojson", data: points, promoteId: "id", attribution: "" });
    addLayers(map);
  }
  shown.set(map, { steps: plan.steps.map((s) => s.segs), fait: new Set(), cur: new Set(), fermee: new Set(), ouvert: null });
}

/** Écrit un drapeau sur exactement `want` (et l'efface ailleurs) ; seuls les changements sont écrits. */
function sync<K extends string | number>(map: FlushMap, source: string, key: string, had: Set<K>, want: Set<K>, id: (k: K) => string | number) {
  for (const k of had) if (!want.has(k)) map.setFeatureState({ source, id: id(k) }, { [key]: false });
  for (const k of want) if (!had.has(k)) map.setFeatureState({ source, id: id(k) }, { [key]: true });
}

/**
 * État du rinçage à l'heure de l'horloge (`flushAt`) : étape en cours mise en évidence, étapes finies
 * atténuées (toutes une fois le rinçage fini), vannes fermées, poteau ouvert. null (ou annulé) : la
 * tranche redevient un aperçu.
 */
export function setFlushStates(map: FlushMap, s: FlushState | null) {
  const st = shown.get(map);
  if (!st || !map.getSource("aq-flush-pipes")) return;
  const live = s && s.phase !== "annule" ? s : null;
  const fait = new Set<number>();
  const cur = new Set<number>();
  st.steps.forEach((segs, k) => {
    const done = live?.phase === "fini" || (live?.step != null && k < live.step);
    for (const si of segs) {
      if (done) fait.add(si);
      if (live?.step === k) cur.add(si);
    }
  });
  const fermee = new Set(live?.closed ?? []);
  sync(map, "aq-flush-pipes", "fait", st.fait, fait, (k) => k);
  sync(map, "aq-flush-pipes", "cur", st.cur, cur, (k) => k);
  sync(map, "aq-flush-points", "fermee", st.fermee, fermee, (k) => `v:${k}`);
  const ouvert = live?.open ?? null;
  if (st.ouvert !== ouvert) {
    if (st.ouvert) map.setFeatureState({ source: "aq-flush-points", id: `h:${st.ouvert}` }, { ouvert: false });
    if (ouvert) map.setFeatureState({ source: "aq-flush-points", id: `h:${ouvert}` }, { ouvert: true });
  }
  Object.assign(st, { fait, cur, fermee, ouvert });
}

/** Retire couches et sources du rinçage ; sans effet si absentes. */
export function removeFlushLayers(map: FlushMap) {
  for (const id of [...FLUSH_LAYERS].reverse()) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of SOURCES) if (map.getSource(id)) map.removeSource(id);
  shown.delete(map);
}
