/**
 * Couches MapLibre de l'Évaluation (sans React ; types MapLibre seulement : testé sous Node avec une
 * carte factice) :
 *  - `ev-units` → `ev-units` (cercles) et `ev-sel` : un point par unité du rôle (feature `id` = indice
 *    de l'unité), coloré en 7 classes de quantiles sur la mesure choisie, gris quand elle est inconnue ;
 *    rayon de 1,5 px au zoom 11 à 7 px au zoom 17 ; l'unité sélectionnée est cerclée (filtre par id) ;
 *  - `ev-sector` → `ev-sector-fill`, `ev-sector-line` : le secteur (polygone dessiné, ou cercle) ;
 *  - `ev-draft` → `ev-draft-line`, `ev-draft-pts` : le brouillon pendant le dessin, retiré dès qu'il
 *    est vide (Échap, secteur fermé, environnement quitté).
 * Rampe : un seul ton de bleu, du clair au foncé, validée (ordinale, sept pas, écart de clarté ≥ 0,06,
 * le plus clair à 2:1 sur blanc) ; inconnu : le gris « éteint » du thème.
 */
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { unitMetric, type ColorBy } from "@/lib/evaluation/aggregate";
import { unitAt, type UnitColumns } from "@/lib/evaluation/data";
import type { Polygon } from "@/lib/territoire/geo";

/** Ce que les couches demandent à la carte (une carte factice suffit aux tests). */
export type EvaluationMap = Pick<MlMap, "addSource" | "addLayer" | "getLayer" | "getSource" | "removeLayer" | "removeSource" | "setFilter" | "setPaintProperty">;

export const EVALUATION_LAYERS = ["ev-draft-pts", "ev-draft-line", "ev-sel", "ev-units", "ev-sector-line", "ev-sector-fill"] as const;
export const EVALUATION_SOURCES = ["ev-draft", "ev-units", "ev-sector"] as const;

/** Nombre de classes de couleur (quantiles). */
export const CLASSES = 7;
/** Sept pas d'un bleu, du clair au foncé (interpolés en OKLab de #84b9f3 à #0a2550). */
export const RAMP = ["#84b9f3", "#6e9ed6", "#5884ba", "#436b9e", "#2f5383", "#1c3b69", "#0a2550"] as const;
/** Mesure inconnue (« Non inscrit au rôle »). */
export const UNKNOWN_COLOR = "#a3adba";

const ACCENT = "#0a5cc2";
const INK = "#142133";

/** Une classe de la légende : [from, to[ (null : ouverte), sa couleur. */
export interface ColorClass {
  from: number | null;
  to: number | null;
  color: string;
}

/**
 * Classes de couleur pour des bornes de quantiles (k − 1 bornes, croissantes) : une borne répétée
 * (beaucoup d'unités de la même année) fusionne deux classes, car une expression `step` exige des
 * bornes strictement croissantes. La couleur d'une classe reste celle de son rang dans les sept : la
 * classe la plus haute est toujours la plus foncée.
 */
export function colorClasses(breaks: readonly number[]): ColorClass[] {
  if (!breaks.length) return [{ from: null, to: null, color: RAMP[CLASSES - 1] }];
  const out: ColorClass[] = [{ from: null, to: breaks[0], color: RAMP[0] }];
  breaks.forEach((b, j) => {
    const next = breaks.slice(j + 1).find((x) => x > b) ?? null;
    if (j > 0 && b === breaks[j - 1]) return;
    // rang de la classe : celui de la dernière borne égale à b
    const rank = breaks.lastIndexOf(b) + 1;
    out.push({ from: b, to: next, color: RAMP[Math.round((rank * (CLASSES - 1)) / breaks.length)] });
  });
  return out;
}

/** Couleur d'une mesure (propriété `by`, −1 si inconnue) selon les classes. */
function colorExpression(by: ColorBy, classes: readonly ColorClass[]): ExpressionSpecification {
  const v: ExpressionSpecification = ["get", by];
  const step = classes.length > 1 ? (["step", v, classes[0].color, ...classes.slice(1).flatMap((c) => [c.from!, c.color])] as unknown as ExpressionSpecification) : classes[0].color;
  return ["case", ["<", v, 0], UNKNOWN_COLOR, step] as unknown as ExpressionSpecification;
}

const metric = (c: UnitColumns, i: number, by: ColorBy) => {
  const m = unitMetric(c, i, by);
  return m === null ? -1 : by === "m2" ? Math.round(m * 100) / 100 : m;
};

const empty = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] });

export function applyEvaluationLayers(map: EvaluationMap, c: UnitColumns) {
  const features: GeoJSON.Feature[] = [];
  for (let i = 0; i < c.n; i++)
    features.push({ type: "Feature", id: i, geometry: { type: "Point", coordinates: unitAt(c, i) }, properties: { m2: metric(c, i, "m2"), total: metric(c, i, "total"), annee: metric(c, i, "annee") } });
  map.addSource("ev-units", { type: "geojson", data: { type: "FeatureCollection", features } });
  map.addSource("ev-sector", { type: "geojson", data: empty() });
  map.addLayer({ id: "ev-sector-fill", type: "fill", source: "ev-sector", paint: { "fill-color": ACCENT, "fill-opacity": 0.08 } });
  map.addLayer({
    id: "ev-sector-line",
    type: "line",
    source: "ev-sector",
    layout: { "line-join": "round" },
    paint: { "line-color": ACCENT, "line-width": 2.5, "line-dasharray": [3, 1.5] },
  });
  const radius: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 11, 1.5, 17, 7];
  map.addLayer({
    id: "ev-units",
    type: "circle",
    source: "ev-units",
    paint: {
      "circle-radius": radius,
      "circle-color": UNKNOWN_COLOR,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 13, 0, 15, 0.8],
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "ev-sel",
    type: "circle",
    source: "ev-units",
    filter: ["==", ["id"], -1],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 5, 17, 12],
      "circle-color": "rgba(0, 0, 0, 0)",
      "circle-stroke-color": INK,
      "circle-stroke-width": 3,
      "circle-pitch-alignment": "map",
    },
  });
}

export function removeEvaluationLayers(map: EvaluationMap) {
  for (const id of EVALUATION_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of EVALUATION_SOURCES) if (map.getSource(id)) map.removeSource(id);
}

/** Coloration par la mesure `by`, aux bornes de quantiles `breaks`. */
export function setColorBy(map: EvaluationMap, by: ColorBy, breaks: readonly number[]) {
  if (map.getLayer("ev-units")) map.setPaintProperty("ev-units", "circle-color", colorExpression(by, colorClasses(breaks)));
}

/** Unité sélectionnée (indice), ou aucune. */
export function setSelectedUnit(map: EvaluationMap, i: number | null) {
  if (map.getLayer("ev-sel")) map.setFilter("ev-sel", ["==", ["id"], i ?? -1] as FilterSpecification);
}

/** Secteur affiché (anneaux [lng, lat]), ou aucun. */
export function setSector(map: EvaluationMap, poly: Polygon | null) {
  const src = map.getSource("ev-sector") as GeoJSONSource | undefined;
  src?.setData(poly ? { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: poly } } : empty());
}

/** Brouillon du dessin : la ligne des sommets (et du pointeur) ; vide, les couches sont retirées. */
export function setDraft(map: EvaluationMap, vertices: readonly [number, number][]) {
  if (!vertices.length) {
    for (const id of ["ev-draft-pts", "ev-draft-line"]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource("ev-draft")) map.removeSource("ev-draft");
    return;
  }
  const data: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: [
      ...(vertices.length > 1 ? [{ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: vertices.map((v) => [...v]) } }] : []),
      ...vertices.map((v) => ({ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: [...v] } })),
    ],
  };
  const src = map.getSource("ev-draft") as GeoJSONSource | undefined;
  if (src) return void src.setData(data);
  map.addSource("ev-draft", { type: "geojson", data });
  map.addLayer({ id: "ev-draft-line", type: "line", source: "ev-draft", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": ACCENT, "line-width": 2.5 } });
  map.addLayer({
    id: "ev-draft-pts",
    type: "circle",
    source: "ev-draft",
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 4.5, "circle-color": "#ffffff", "circle-stroke-color": ACCENT, "circle-stroke-width": 2 },
  });
}

/** Cercle [lng, lat] de rayon `radiusM` en polygone (n sommets), pour l'afficher. */
export function circlePolygon(center: [number, number], radiusM: number, n = 64): Polygon {
  const dLat = radiusM / 111_320;
  const dLng = dLat / Math.cos((center[1] * Math.PI) / 180);
  const ring: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    const t = (2 * Math.PI * k) / n;
    ring.push([center[0] + dLng * Math.cos(t), center[1] + dLat * Math.sin(t)]);
  }
  ring[n] = ring[0];
  return [ring];
}
