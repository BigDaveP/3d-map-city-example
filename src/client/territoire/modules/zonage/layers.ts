/**
 * Couches MapLibre du Zonage (sans React ; types MapLibre seulement : testé sous Node avec une carte
 * factice) :
 *  - `zn-zones` → `zn-fill`, `zn-line`, `zn-sel-line` : les 1 665 zones réelles, remplies par groupe
 *    d'usage (palette par famille de groupes, tirée des jetons du lot 1), contours dès le zoom 14,
 *    contour épais des zones sélectionnées ou comparées (filtre) ;
 *  - `zn-points` → `zn-codes` : le code de chaque zone à son point d'étiquette, dès le zoom 13. Les
 *    codes qui portent une inscription HTML (au sol en HTML-in-Canvas, ou marqueur de comparaison)
 *    en sont exclus par un filtre : aucun code n'apparaît deux fois.
 * Le filtre par groupe d'usage atténue les autres groupes à 0,15 d'opacité.
 * Couleurs : jetons de territoire/theme.css (lus sur la page, valeurs du thème clair sinon).
 */
import type { ExpressionSpecification, FilterSpecification, Map as MlMap } from "maplibre-gl";
import { zonesGeoJSON, type ZonageData } from "@/lib/zonage/data";
import { BUILDINGS } from "../../scene/basemap";

/** Ce que les couches demandent à la carte (une carte factice suffit aux tests). */
export type ZonageMap = Pick<MlMap, "addSource" | "addLayer" | "getLayer" | "getSource" | "removeLayer" | "removeSource" | "setFilter" | "setPaintProperty">;

export const ZONAGE_LAYERS = ["zn-codes", "zn-sel-line", "zn-line", "zn-fill"] as const;
export const ZONAGE_SOURCES = ["zn-points", "zn-zones"] as const;

/** Familles de groupes d'usage : une teinte chacune (jeton du thème), nuancée d'un groupe à l'autre. */
export const GROUP_FAMILIES = [
  { id: "res", label: "Résidentiel", token: ["--sev-attention", "#d98a12"], groups: ["RES", "RSA", "RSR", "NOV"] },
  { id: "com", label: "Commercial", token: ["--sev-critique", "#d23b2b"], groups: ["COL", "COR", "CLI"] },
  { id: "ind", label: "Industriel", token: ["--env-evaluation", "#b8478f"], groups: ["IND", "IDF", "INA", "INR", "IRV"] },
  { id: "pub", label: "Public et institutionnel", token: ["--sev-info", "#2f7fd6"], groups: ["PIL", "PIR", "AEP"] },
  { id: "ver", label: "Parcs, loisirs et conservation", token: ["--state-ok", "#1a7f45"], groups: ["PEV", "REC", "AER", "CNA", "ZTP"] },
  { id: "rur", label: "Rural, agricole et extraction", token: ["--env-zonage", "#b5711c"], groups: ["RUR", "AGD", "AGF", "EXA", "EXT"] },
] as const;

/** Couleur des groupes hors des familles connues. */
const OTHER: readonly [string, string] = ["--state-off", "#a3adba"];

/** Opacité du remplissage : commune, puis groupe retenu et autres groupes quand un filtre est actif. */
export const FILL_OPACITY = 0.32;
export const FILL_FOCUS = 0.5;
export const DIMMED = 0.15;

function token([name, fallback]: readonly [string, string]): string {
  const css = typeof document === "undefined" ? null : getComputedStyle(document.documentElement);
  const v = css?.getPropertyValue(name).trim() ?? "";
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback;
}

/** Mélange de deux couleurs #rrggbb (t = part de `b`). */
function mix(a: string, b: string, t: number): string {
  const p = (c: string, i: number) => parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(p(a, i) * (1 - t) + p(b, i) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** Nuances d'une teinte, de la plus franche à la plus claire puis la plus sombre. */
const SHADES: readonly [string, number][] = [
  ["#ffffff", 0],
  ["#000000", 0.25],
  ["#ffffff", 0.35],
  ["#000000", 0.45],
  ["#ffffff", 0.55],
];

/** Famille d'un groupe (indice dans GROUP_FAMILIES), −1 hors des familles connues. */
export function familyOfGroup(code: string): number {
  return GROUP_FAMILIES.findIndex((f) => (f.groups as readonly string[]).includes(code));
}

/** Couleur de chaque groupe : teinte de sa famille, nuancée selon son rang dans la famille. */
export function groupPalette(codes: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const code of codes) {
    const fi = familyOfGroup(code);
    if (fi < 0) {
      out[code] = token(OTHER);
      continue;
    }
    const f = GROUP_FAMILIES[fi];
    const [to, t] = SHADES[(f.groups as readonly string[]).indexOf(code) % SHADES.length];
    out[code] = mix(token(f.token), to, t);
  }
  return out;
}

const codeIn = (codes: readonly string[]): ExpressionSpecification => ["in", ["get", "code"], ["literal", [...codes]]];

export function applyZonageLayers(map: ZonageMap, d: ZonageData, palette = groupPalette(d.groups.map((g) => g.code))) {
  // sous les bâtiments 3D (qui masquent les zones) et les noms de rues
  const before = map.getLayer(BUILDINGS) ? BUILDINGS : undefined;
  map.addSource("zn-zones", { type: "geojson", data: zonesGeoJSON(d) });
  map.addSource("zn-points", {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: d.zones.map((z, i) => ({ type: "Feature", id: i, geometry: { type: "Point", coordinates: z.lp }, properties: { code: z.code, g: d.groups[z.g].code } })),
    },
  });
  const color: ExpressionSpecification = ["match", ["get", "g"], ...Object.entries(palette).flat(), token(OTHER)] as unknown as ExpressionSpecification;
  const ink = token(["--tr-ink", "#142133"]);
  const halo = token(["--tr-surface", "#ffffff"]);
  map.addLayer({ id: "zn-fill", type: "fill", source: "zn-zones", paint: { "fill-color": color, "fill-opacity": FILL_OPACITY } }, before);
  map.addLayer(
    {
      id: "zn-line",
      type: "line",
      source: "zn-zones",
      minzoom: 14,
      layout: { "line-join": "round" },
      paint: { "line-color": color, "line-width": ["interpolate", ["linear"], ["zoom"], 14, 0.8, 17, 1.8], "line-opacity": 0.9 },
    },
    before,
  );
  map.addLayer(
    {
      id: "zn-sel-line",
      type: "line",
      source: "zn-zones",
      filter: codeIn([]),
      layout: { "line-join": "round" },
      paint: { "line-color": token(["--tr-accent", "#0a5cc2"]), "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2, 16, 4] },
    },
    before,
  );
  map.addLayer({
    id: "zn-codes",
    type: "symbol",
    source: "zn-points",
    minzoom: 13,
    filter: ["!", codeIn([])],
    layout: {
      "text-field": ["get", "code"],
      "text-font": ["Noto Sans Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 13, 10, 16, 13],
      "text-padding": 4,
      "text-optional": true,
    },
    paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.4 },
  });
}

export function removeZonageLayers(map: ZonageMap) {
  for (const id of ZONAGE_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of ZONAGE_SOURCES) if (map.getSource(id)) map.removeSource(id);
}

/** Un groupe est-il atténué par le filtre de la légende ? (étiquettes MapLibre et codes au sol, P36) */
export const isDimmed = (group: string, filter: string | null) => filter !== null && group !== filter;

/**
 * Filtre par groupe d'usage : les autres groupes atténués à 0,15 ; null : tous pareils. Les codes des
 * zones sélectionnées (`keep`) restent pleins, comme leur code au sol.
 */
export function setGroupFilter(map: ZonageMap, group: string | null, keep: readonly string[] = []) {
  if (!map.getLayer("zn-fill")) return;
  const is: ExpressionSpecification = ["==", ["get", "g"], group ?? ""];
  map.setPaintProperty("zn-fill", "fill-opacity", group ? ["case", is, FILL_FOCUS, DIMMED] : FILL_OPACITY);
  map.setPaintProperty("zn-line", "line-opacity", group ? ["case", is, 0.9, DIMMED] : 0.9);
  map.setPaintProperty("zn-codes", "text-opacity", group ? ["case", ["any", is, codeIn(keep)], 1, 0.35] : 1);
}

/** Zones sélectionnées ou comparées (contour épais de l'accent). */
export function setSelected(map: ZonageMap, codes: readonly string[]) {
  if (map.getLayer("zn-sel-line")) map.setFilter("zn-sel-line", codeIn(codes) as FilterSpecification);
}

/** Codes portés par une inscription HTML : exclus des étiquettes MapLibre. */
export function setHicLabelled(map: ZonageMap, codes: readonly string[]) {
  if (map.getLayer("zn-codes")) map.setFilter("zn-codes", ["!", codeIn(codes)] as FilterSpecification);
}
