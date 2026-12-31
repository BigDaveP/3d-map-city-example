/**
 * Zonage de la Ville de Trois-Rivières (data/zonage/zones.json, préparé par `npm run reference:data`) :
 * types du format compact et passages vers GeoJSON. Module pur.
 */
import type { FeatureCollection, Polygon as GeoPolygon } from "geojson";
import type { Polygon } from "@/lib/territoire/geo";

export interface ZoneRec {
  /** code de la zone (ZONAGEMUNICIPALID), par exemple « CNA-1027 » */
  code: string;
  /** indice du groupe d'usage dans `groups` */
  g: number;
  /** numéro de la zone (NO_ZONE) */
  no: number;
  /** statut (STATUT), « En vigueur » */
  st: string;
  /** date d'entrée en vigueur, AAAA-MM-JJ */
  date: string;
  /** superficie, m² */
  area: number;
  /** point de l'étiquette [lng, lat], à l'intérieur de la zone */
  lp: [number, number];
  /** quartier qui contient `lp` (indice dans `quartiers`), −1 sinon */
  q: number;
  /** anneaux, chacun à plat : lng, lat, lng, lat, … ; le premier est le contour, les suivants des trous */
  rings: number[][];
}

export interface ZonageData {
  v: 1;
  extractedAt: string;
  source: string;
  groups: { code: string; label: string }[];
  quartiers: string[];
  zones: ZoneRec[];
}

/** Anneaux d'une zone en paires [lng, lat] (le `Polygon` de geo.ts). */
export function zoneRings(z: ZoneRec): Polygon {
  return z.rings.map((r) => {
    const out: [number, number][] = [];
    for (let i = 0; i < r.length; i += 2) out.push([r[i], r[i + 1]]);
    return out;
  });
}

/** Zones en GeoJSON pour MapLibre ; l'identifiant de chaque entité est l'indice de la zone. */
export function zonesGeoJSON(d: ZonageData): FeatureCollection<GeoPolygon, { i: number; code: string; g: string }> {
  return {
    type: "FeatureCollection",
    features: d.zones.map((z, i) => ({
      type: "Feature",
      id: i,
      properties: { i, code: z.code, g: d.groups[z.g].code },
      geometry: { type: "Polygon", coordinates: zoneRings(z) },
    })),
  };
}

/** Code de zone → indice. */
export function zoneIndex(d: ZonageData): Map<string, number> {
  return new Map(d.zones.map((z, i) => [z.code, i]));
}
