/**
 * Agrégats par quartier et par groupe d'usage des rapports (spec 5.4 et 5.6), calculés par le serveur
 * et confiés au client dans une petite graine : le client ne charge jamais le rôle pour un tableau.
 * Règle des 5 unités (`INDICE_MIN_UNITES`) : un quartier de moins de 5 unités garde seulement son nom
 * (et, pour l'Aménagement, ses zones et sa superficie, qui ne viennent pas du rôle) ; ses unités,
 * logements, valeur, assiettes et point restent au serveur, mais comptent dans les totaux de la ville.
 * Seule l'Évaluation reçoit les assiettes du revenu foncier : l'Aménagement n'en montre aucun.
 * L'Aménagement regroupe les zones par le quartier de leur point d'étiquette, l'Évaluation les unités
 * par le leur. Module pur.
 */
import { aggregate, revenueBases, type RevenueBases } from "../evaluation/aggregate";
import type { EvaluationData } from "../evaluation/data";
import type { ZonageData } from "../zonage/data";
import { INDICE_MIN_UNITES, type ZoneBuiltData } from "../zonage/usage";

/** Nom de la rangée des zones ou unités hors de tout quartier (`q = −1`), toujours la dernière. */
export const HORS_QUARTIER = "Hors quartier";

export interface QuartierRow {
  /** indice du quartier ; −1 : hors quartier */
  q: number;
  name: string;
  /** moins de `INDICE_MIN_UNITES` unités : rien du rôle n'est donné */
  small: boolean;
  /** zones dont le point d'étiquette est dans le quartier (Aménagement ; 0 pour l'Évaluation) */
  zones: number;
  /** superficie de ces zones, ha (Aménagement ; 0 pour l'Évaluation) */
  areaHa: number;
  /** null exactement quand `small` */
  units: number | null;
  dwellings: number | null;
  /** valeur foncière totale, $ */
  value: number | null;
  /** point de l'étiquette de figure : médiane des longitudes et des latitudes */
  at: [number, number] | null;
}

/** Rangée d'un quartier de l'Évaluation : avec les assiettes du revenu foncier. */
export interface EvaluationQuartierRow extends QuartierRow {
  /** assiettes du revenu foncier, $ ; null exactement quand `small` */
  bases: RevenueBases | null;
}

export interface AmenagementSeed {
  totals: { zones: number; groups: number; units: number; dwellings: number; indexable: number };
  /** les quartiers dans l'ordre des données, puis « Hors quartier » */
  quartiers: QuartierRow[];
  /** les groupes d'usage dans l'ordre des données */
  groups: { code: string; label: string; zones: number; areaHa: number }[];
}

export interface EvaluationSeed {
  cityTotal: number;
  units: number;
  dwellings: number;
  bases: RevenueBases;
  /** les quartiers dans l'ordre des données, puis « Hors quartier » */
  quartiers: EvaluationQuartierRow[];
}

/** Médiane (nombre pair : moyenne des deux du milieu, sans arrondi) ; null sans valeur. */
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const ha1 = (m2: number) => Math.round(m2 / 1000) / 10;

/** Point médian [lng, lat] ; null sans point. */
function medianPoint(pts: readonly [number, number][]): [number, number] | null {
  const x = median(pts.map((p) => p[0]));
  const y = median(pts.map((p) => p[1]));
  return x === null || y === null ? null : [r6(x), r6(y)];
}

/** Indices des quartiers (0…n−1), puis −1 (hors quartier), avec leur nom. */
const quartierIds = (names: readonly string[]) => [...names.map((name, q) => ({ q, name })), { q: -1, name: HORS_QUARTIER }];

/** Rangée d'un quartier, règle des 5 unités appliquée. */
function row(q: number, name: string, zones: number, areaHa: number, units: number, rest: { dwellings: number; value: number; at: [number, number] | null }): QuartierRow {
  if (units < INDICE_MIN_UNITES) return { q, name, small: true, zones, areaHa, units: null, dwellings: null, value: null, at: null };
  return { q, name, small: false, zones, areaHa, units, ...rest };
}

/**
 * Graine de l'Aménagement : par quartier (point d'étiquette des zones) les zones, leur superficie et
 * ce qui y est construit au rôle (`byZone`) ; par groupe d'usage, les zones et leur superficie.
 */
export function amenagementSeed(z: ZonageData, built: ZoneBuiltData): AmenagementSeed {
  const totals = { zones: z.zones.length, groups: z.groups.length, units: 0, dwellings: 0, indexable: 0 };
  const byQ = new Map<number, { zones: number; area: number; units: number; dwellings: number; value: number; lp: [number, number][] }>();
  const groups = z.groups.map((g) => ({ code: g.code, label: g.label, zones: 0, area: 0 }));
  z.zones.forEach((zone, i) => {
    const b = built.byZone[i];
    const e = byQ.get(zone.q) ?? { zones: 0, area: 0, units: 0, dwellings: 0, value: 0, lp: [] };
    e.zones++;
    e.area += zone.area;
    e.lp.push(zone.lp);
    if (b) {
      e.units += b.units;
      e.dwellings += b.dwellings;
      e.value += b.totalValue;
      totals.units += b.units;
      totals.dwellings += b.dwellings;
      if (b.usage.share !== null) totals.indexable++;
    }
    byQ.set(zone.q, e);
    groups[zone.g].zones++;
    groups[zone.g].area += zone.area;
  });
  const quartiers = quartierIds(z.quartiers).map(({ q, name }) => {
    const e = byQ.get(q) ?? { zones: 0, area: 0, units: 0, dwellings: 0, value: 0, lp: [] };
    return row(q, name, e.zones, ha1(e.area), e.units, { dwellings: e.dwellings, value: e.value, at: q < 0 ? null : medianPoint(e.lp) });
  });
  return { totals, quartiers, groups: groups.map((g) => ({ code: g.code, label: g.label, zones: g.zones, areaHa: ha1(g.area) })) };
}

/** Graine de l'Évaluation : par quartier (celui de chaque unité), unités, logements, valeur, assiettes et point médian. */
export function evaluationSeed(d: EvaluationData): EvaluationSeed {
  const byQ = new Map<number, number[]>();
  for (let i = 0; i < d.n; i++) {
    const list = byQ.get(d.q[i]) ?? [];
    list.push(i);
    byQ.set(d.q[i], list);
  }
  const all = Array.from({ length: d.n }, (_, i) => i);
  const city = aggregate(d, all);
  const quartiers = quartierIds(d.quartiers).map(({ q, name }): EvaluationQuartierRow => {
    const idx = byQ.get(q) ?? [];
    const a = aggregate(d, idx);
    const r = row(q, name, 0, 0, a.units, {
      dwellings: a.dwellings,
      value: a.totalValue,
      at: q < 0 ? null : medianPoint(idx.map((i): [number, number] => [d.x[i] / 1e6, d.y[i] / 1e6])),
    });
    // assiettes : au serveur seulement pour un petit quartier, comme ses autres nombres
    return { ...r, bases: r.small ? null : revenueBases(d, idx) };
  });
  return { cityTotal: city.totalValue, units: city.units, dwellings: city.dwellings, bases: revenueBases(d, all), quartiers };
}
