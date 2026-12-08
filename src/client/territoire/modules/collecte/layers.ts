/**
 * Couches MapLibre de la Collecte (sans React ; types MapLibre seulement : testé sous Node avec une
 * carte factice) :
 *  - `cl-streets` → `cl-streets` : les rues servies aujourd'hui, par état (feature-state `state`) :
 *    à faire (gris), en cours (cobalt : un côté fait, ou le camion dessus), faite (vert) ;
 *  - `cl-route` → `cl-route-dead`, `cl-route`, `cl-route-arrows` : le parcours exécuté de la tournée
 *    sélectionnée pour la semaine choisie, un tracé par pas roulé (service en trait plein, à vide en
 *    tirets), en encre, des flèches de sens espacées par la détection de collisions ; les rues du jour
 *    s'atténuent pendant qu'un parcours est tracé ;
 *  - `cl-trucks` → `cl-trucks` : un point par camion en service (Simulation), cerclé d'ambre en retard,
 *    plus gros et cerclé de l'accent s'il est sélectionné. Mis à jour au plus toutes les 250 ms.
 *  - `cl-opt` → `cl-opt-dead`, `cl-opt` : le parcours de l'optimiseur (heuristique) pour la tournée
 *    sélectionnée, en accent, plein en collecte et en tirets à vide, décalé à côté du parcours exécuté ;
 *  - `cl-replay` → `cl-replay` : pendant une relecture, le camion rejoué (encre cerclée de l'accent)
 *    et son fantôme (accent translucide), à l'heure de la relecture ; les camions en direct sont cachés ;
 *  - `cl-slow` → `cl-slow` : la carte des lenteurs (8 semaines), une rue par arête roulée, colorée par
 *    classe de temps perdu (rampe ambre, orange, rouge ; gris sans perte). Éteinte au départ ; allumée,
 *    elle remplace l'état des rues (`cl-streets` caché), jamais les deux à la fois ;
 *  - `cl-bins` → `cl-bins`, `cl-bins-label` : les bacs oubliés signalés sans retour (Simulation), un
 *    point ambre au bord de la rue et un seul chiffre, l'heure du signalement.
 * Couleurs : jetons de territoire/theme.css (lus sur la page, valeurs du thème clair sinon).
 */
import type { ExpressionSpecification, Map as MlMap } from "maplibre-gl";
import type { Graph } from "@/lib/collecte/graph";
import type { Route } from "@/lib/collecte/optimize";
import type { Run } from "@/lib/collecte/run";
import { BUILDINGS } from "../../scene/basemap";
import type { StreetState } from "./live";

/** Ce que les couches demandent à la carte (une carte factice suffit aux tests). */
export type CollecteMap = Pick<MlMap, "addSource" | "addLayer" | "getLayer" | "getSource" | "removeLayer" | "removeSource" | "setFeatureState" | "setPaintProperty" | "setLayoutProperty" | "addImage" | "hasImage" | "removeImage">;

export const COLLECTE_LAYERS = ["cl-replay", "cl-trucks", "cl-bins-label", "cl-bins", "cl-route-arrows", "cl-route", "cl-route-dead", "cl-opt", "cl-opt-dead", "cl-slow", "cl-streets"] as const;
export const COLLECTE_SOURCES = ["cl-replay", "cl-trucks", "cl-bins", "cl-route", "cl-opt", "cl-slow", "cl-streets"] as const;
const ARROW = "cl-arrow";

/** Jetons du thème (theme.css) et leur valeur claire, utilisée hors navigateur. */
const TOKENS = {
  todo: ["--state-off", "#a3adba"],
  current: ["--state-progress", "#0a5cc2"],
  done: ["--state-ok", "#1a7f45"],
  accent: ["--tr-accent", "#0a5cc2"],
  ink: ["--tr-ink", "#142133"],
  late: ["--sev-attention", "#d98a12"],
  surface: ["--tr-surface", "#ffffff"],
  // carte des lenteurs : rampe chaude, du plus faible au plus fort
  slow1: ["--sev-attention", "#d98a12"],
  slow2: ["--state-active", "#e8590c"],
  slow3: ["--sev-critique", "#d23b2b"],
} as const;
export type CollecteColors = Record<keyof typeof TOKENS, string>;

export function collecteColors(): CollecteColors {
  const css = typeof document === "undefined" ? null : getComputedStyle(document.documentElement);
  const out = {} as CollecteColors;
  for (const [k, [name, fallback]] of Object.entries(TOKENS) as [keyof CollecteColors, readonly [string, string]][]) out[k] = css?.getPropertyValue(name).trim() || fallback;
  return out;
}

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [10, 92, 194];
};

/**
 * Flèche de sens (chevron pointé vers +x, l'axe que suit une icône placée sur une ligne) : trait de la
 * couleur `hex` bordé de blanc, 20 × 20 px, anticrénelée. Calculée pixel par pixel (pas de canvas).
 */
export function arrowImage(hex: string, size = 20): { width: number; height: number; data: Uint8Array } {
  const [r, g, b] = rgb(hex);
  const data = new Uint8Array(size * size * 4);
  const s = size / 20;
  // chevron : (6, 4) → (14, 10) → (6, 16)
  const segs: [number, number, number, number][] = [
    [6 * s, 4 * s, 14 * s, 10 * s],
    [14 * s, 10 * s, 6 * s, 16 * s],
  ];
  const dist = (x: number, y: number) =>
    Math.min(
      ...segs.map(([ax, ay, bx, by]) => {
        const dx = bx - ax;
        const dy = by - ay;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
        return Math.hypot(x - ax - u * dx, y - ay - u * dy);
      }),
    );
  const cover = (d: number, w: number) => Math.max(0, Math.min(1, w - d + 0.5));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = dist(x + 0.5, y + 0.5);
      const ink = cover(d, 1.6 * s);
      const halo = cover(d, 3.1 * s);
      const i = (y * size + x) * 4;
      // trait coloré sur un liseré blanc
      data[i] = Math.round(r * ink + 255 * (1 - ink));
      data[i + 1] = Math.round(g * ink + 255 * (1 - ink));
      data[i + 2] = Math.round(b * ink + 255 * (1 - ink));
      data[i + 3] = Math.round(255 * halo);
    }
  return { width: size, height: size, data };
}

const streetState: ExpressionSpecification = ["coalesce", ["feature-state", "state"], "todo"];
const STREETS_OPACITY: ExpressionSpecification = ["match", streetState, "done", 0.75, "current", 0.95, 0.7];
/**
 * Parcours optimisé décalé à droite de son sens (px) : à côté du parcours exécuté, qu'il emprunte
 * souvent, plutôt que dessous.
 */
const OPT_OFFSET: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 11, 2, 14, 3.5, 17, 6.5];
/** Rues du jour atténuées quand un parcours est tracé : le parcours se lit d'abord. */
const STREETS_DIM = 0.3;

export function applyCollecteLayers(map: CollecteMap, c: CollecteColors = collecteColors()) {
  // rues et parcours sous les bâtiments 3D (qui les masquent) ; camions au-dessus de tout
  const before = map.getLayer(BUILDINGS) ? BUILDINGS : undefined;
  const empty = { type: "FeatureCollection" as const, features: [] };
  map.addSource("cl-streets", { type: "geojson", promoteId: "id", data: empty });
  map.addSource("cl-route", { type: "geojson", data: empty });
  map.addSource("cl-trucks", { type: "geojson", data: empty });
  map.addSource("cl-opt", { type: "geojson", data: empty });
  map.addSource("cl-replay", { type: "geojson", data: empty });
  map.addSource("cl-slow", { type: "geojson", data: empty });
  map.addSource("cl-bins", { type: "geojson", data: empty });
  if (!map.hasImage(ARROW)) map.addImage(ARROW, arrowImage(c.ink), { pixelRatio: 2 });
  map.addLayer(
    {
      id: "cl-streets",
      type: "line",
      source: "cl-streets",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["match", streetState, "done", c.done, "current", c.current, c.todo],
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.2, 14, 2.8, 17, 5.5],
        "line-opacity": STREETS_OPACITY,
      },
    },
    before,
  );
  map.addLayer(
    {
      id: "cl-slow",
      type: "line",
      source: "cl-slow",
      layout: { "line-join": "round", "line-cap": "round", visibility: "none" },
      paint: {
        "line-color": ["match", ["get", "cls"], 3, c.slow3, 2, c.slow2, 1, c.slow1, c.todo],
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, ["match", ["get", "cls"], 0, 1, 1.8], 14, ["match", ["get", "cls"], 0, 2, ["+", 2.2, ["get", "cls"]]], 17, ["match", ["get", "cls"], 0, 4, ["+", 4.5, ["*", 1.5, ["get", "cls"]]]]],
        "line-opacity": ["match", ["get", "cls"], 0, 0.45, 0.95],
      },
    },
    before,
  );
  map.addLayer(
    {
      id: "cl-opt-dead",
      type: "line",
      source: "cl-opt",
      filter: ["==", ["get", "serving"], false],
      layout: { "line-join": "round" },
      paint: { "line-color": c.accent, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.2, 14, 2, 17, 3.5], "line-offset": OPT_OFFSET, "line-dasharray": [1.5, 1.5], "line-opacity": 0.85 },
    },
    before,
  );
  map.addLayer(
    {
      id: "cl-opt",
      type: "line",
      source: "cl-opt",
      filter: ["==", ["get", "serving"], true],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": c.accent, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.5, 14, 2.5, 17, 4.5], "line-offset": OPT_OFFSET, "line-opacity": 0.9 },
    },
    before,
  );
  map.addLayer(
    {
      id: "cl-route-dead",
      type: "line",
      source: "cl-route",
      filter: ["==", ["get", "serving"], false],
      layout: { "line-join": "round" },
      paint: { "line-color": c.ink, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.2, 14, 2, 17, 3.5], "line-dasharray": [2, 1.6], "line-opacity": 0.75 },
    },
    before,
  );
  map.addLayer(
    {
      id: "cl-route",
      type: "line",
      source: "cl-route",
      filter: ["==", ["get", "serving"], true],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": c.ink, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2, 14, 3.5, 17, 6] },
    },
    before,
  );
  map.addLayer(
    {
      id: "cl-route-arrows",
      type: "symbol",
      source: "cl-route",
      // une flèche au milieu de chaque pas ; la détection de collisions les espace
      layout: { "symbol-placement": "line-center", "icon-image": ARROW, "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.7, 15, 1, 17, 1.3], "icon-rotation-alignment": "map", "icon-padding": 18, "icon-allow-overlap": false },
    },
    before,
  );
  map.addLayer({
    id: "cl-bins",
    type: "circle",
    source: "cl-bins",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3, 14, 5, 17, 7],
      "circle-color": c.late,
      "circle-stroke-color": c.surface,
      "circle-stroke-width": 1.5,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "cl-bins-label",
    type: "symbol",
    source: "cl-bins",
    minzoom: 13.5,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 11,
      "text-offset": [0, -1.1],
      "text-anchor": "bottom",
      "text-optional": true,
      "text-padding": 4,
    },
    paint: { "text-color": c.ink, "text-halo-color": c.surface, "text-halo-width": 1.5 },
  });
  map.addLayer({
    id: "cl-trucks",
    type: "circle",
    source: "cl-trucks",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, ["case", ["get", "selected"], 6, 4], 14, ["case", ["get", "selected"], 8.5, 6], 17, ["case", ["get", "selected"], 12, 9]],
      "circle-color": c.ink,
      "circle-stroke-color": ["case", ["get", "selected"], c.accent, ["get", "late"], c.late, c.surface],
      "circle-stroke-width": ["case", ["get", "selected"], 3, ["get", "late"], 2.5, 2],
      "circle-pitch-alignment": "viewport",
    },
  });
  map.addLayer({
    id: "cl-replay",
    type: "circle",
    source: "cl-replay",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 6, 14, 8.5, 17, 12],
      "circle-color": ["case", ["get", "ghost"], c.accent, c.ink],
      "circle-opacity": ["case", ["get", "ghost"], 0.45, 1],
      "circle-stroke-color": ["case", ["get", "ghost"], c.surface, c.accent],
      "circle-stroke-width": ["case", ["get", "ghost"], 2, 3],
      "circle-stroke-opacity": ["case", ["get", "ghost"], 0.8, 1],
      "circle-pitch-alignment": "viewport",
    },
  });
}

type Data = { setData(d: GeoJSON.FeatureCollection): void };
const sourceOf = (map: CollecteMap, id: string) => map.getSource(id) as unknown as Data | undefined;

/** Rues servies aujourd'hui (une par arête, id = arête) : posées au changement de jour. */
export function setStreets(map: CollecteMap, edges: readonly { e: number; geom: [number, number][] }[]) {
  sourceOf(map, "cl-streets")?.setData({
    type: "FeatureCollection",
    features: edges.map(({ e, geom }) => ({ type: "Feature", geometry: { type: "LineString", coordinates: geom }, properties: { id: e } })),
  });
}

/**
 * État de chaque rue (feature-state `state`) ; avec `prev` (les états déjà posés), seulement ceux qui
 * changent. Renvoie les états posés, à repasser à l'appel suivant.
 */
export function setStreetStates(map: CollecteMap, states: ReadonlyMap<number, StreetState>, prev?: Map<number, StreetState>): Map<number, StreetState> {
  const applied = prev ?? new Map<number, StreetState>();
  for (const [e, state] of states) {
    if (applied.get(e) === state) continue;
    map.setFeatureState({ source: "cl-streets", id: e }, { state });
    applied.set(e, state);
  }
  return applied;
}

export interface TruckDot {
  id: string;
  at: [number, number];
  late: boolean;
  selected: boolean;
}

/** Camions en service (ceux qui sont avant leur départ ou rentrés n'y sont pas). */
export function setTrucks(map: CollecteMap, trucks: readonly TruckDot[]) {
  sourceOf(map, "cl-trucks")?.setData({
    type: "FeatureCollection",
    features: trucks.map((x) => ({ type: "Feature", geometry: { type: "Point", coordinates: x.at }, properties: { id: x.id, late: x.late, selected: x.selected } })),
  });
}

/** Camion rejoué et fantôme pendant une relecture (vide : aucune relecture). */
export function setReplayDots(map: CollecteMap, dots: readonly { at: [number, number]; ghost: boolean }[]) {
  sourceOf(map, "cl-replay")?.setData({
    type: "FeatureCollection",
    // le fantôme d'abord : le camion rejoué se dessine par-dessus quand ils se croisent
    features: [...dots].sort((a, b) => +b.ghost - +a.ghost).map((d) => ({ type: "Feature", geometry: { type: "Point", coordinates: d.at }, properties: { ghost: d.ghost } })),
  });
}

/** Un tracé par pas du parcours de l'optimiseur (service ou à vide), dans le sens parcouru. */
export function optFeatures(g: Graph, route: Route): GeoJSON.Feature<GeoJSON.LineString>[] {
  return route.steps.map((s) => {
    const geom = g.edges[s.de.e].geom;
    return { type: "Feature", geometry: { type: "LineString", coordinates: s.de.dir === 1 ? geom : [...geom].reverse() }, properties: { serving: s.serve !== null } };
  });
}

/** Parcours de l'optimiseur affiché ; null l'efface. */
export function setOptRoute(map: CollecteMap, g: Graph, route: Route | null) {
  sourceOf(map, "cl-opt")?.setData({ type: "FeatureCollection", features: route ? optFeatures(g, route) : [] });
}

/** Un tracé par pas roulé de l'exécution, dans le sens parcouru ; les arrêts (vidage, pause) n'en ont pas. */
export function routeFeatures(g: Graph, run: Run): GeoJSON.Feature<GeoJSON.LineString>[] {
  return run.legs
    .filter((l) => !l.halt)
    .map((l) => {
      const geom = g.edges[l.de.e].geom;
      return { type: "Feature", geometry: { type: "LineString", coordinates: l.de.dir === 1 ? geom : [...geom].reverse() }, properties: { serving: l.serving } };
    });
}

/** Parcours exécuté affiché (tournée sélectionnée, semaine choisie) ; null l'efface. */
export function setRoute(map: CollecteMap, g: Graph, run: Run | null) {
  sourceOf(map, "cl-route")?.setData({ type: "FeatureCollection", features: run ? routeFeatures(g, run) : [] });
  if (map.getLayer("cl-streets")) map.setPaintProperty("cl-streets", "line-opacity", run ? STREETS_DIM : STREETS_OPACITY);
}

/** Seuils de la carte des lenteurs (s perdues sur 8 semaines) : classes 1, 2 et 3 à partir de ces valeurs. */
export const SLOW_STEPS = [30, 90, 240] as const;

/** Classe d'une rue sur la carte des lenteurs : 0 (rien de perdu, ou presque), puis 1 à 3. */
export function slowClass(seconds: number): number {
  return SLOW_STEPS.filter((x) => seconds >= x).length;
}

/**
 * Carte des lenteurs : `lost` (s par arête, `slownessToday`) l'allume à la place de l'état des rues ;
 * null l'éteint et rend l'état des rues. Les données ne sont posées que si `lost` est donné.
 */
export function setSlowness(map: CollecteMap, g: Graph, lost: ReadonlyMap<number, number> | null) {
  if (lost)
    sourceOf(map, "cl-slow")?.setData({
      type: "FeatureCollection",
      features: [...lost].map(([e, v]) => ({ type: "Feature", geometry: { type: "LineString", coordinates: g.edges[e].geom }, properties: { e, cls: slowClass(v) } })),
    });
  if (map.getLayer("cl-slow")) map.setLayoutProperty("cl-slow", "visibility", lost ? "visible" : "none");
  if (map.getLayer("cl-streets")) map.setLayoutProperty("cl-streets", "visibility", lost ? "none" : "visible");
}

export interface BinMark {
  id: string;
  at: [number, number];
  /** le seul chiffre de la marque : l'heure du signalement, « 9 h 42 » */
  label: string;
}

/** Bacs oubliés signalés sans retour (vide : aucun). */
export function setBins(map: CollecteMap, bins: readonly BinMark[]) {
  sourceOf(map, "cl-bins")?.setData({
    type: "FeatureCollection",
    features: bins.map((b) => ({ type: "Feature", geometry: { type: "Point", coordinates: b.at }, properties: { id: b.id, label: b.label } })),
  });
}

export function removeCollecteLayers(map: CollecteMap) {
  for (const id of COLLECTE_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of COLLECTE_SOURCES) if (map.getSource(id)) map.removeSource(id);
  if (map.hasImage(ARROW)) map.removeImage(ARROW);
}
