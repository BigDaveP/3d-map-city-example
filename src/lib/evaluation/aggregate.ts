/**
 * Calculs sur les unités du rôle d'évaluation 2026 : agrégats d'un ensemble d'unités (zone, secteur
 * dessiné), mesure de coloration et bornes de quantiles, recettes foncières estimées aux taux de démo,
 * unités dans un polygone, un cercle ou à un point, montants abrégés. Une valeur inconnue du rôle vaut
 * 0 dans les colonnes : les médianes la sautent, aucune ne rend NaN. Module pur.
 */
import { distanceM, pointInPolygon, type Polygon } from "../territoire/geo";
import type { UnitColumns } from "./data";

/** Famille d'utilisation : premier chiffre du code CUBF. */
export type CubfFamily = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** Libellés des familles CUBF (domaine du MAMH) ; 2 et 3 sont les industries manufacturières. */
export const FAMILY_LABEL: Record<CubfFamily, string> = {
  1: "Résidentiel",
  2: "Industries manufacturières",
  3: "Industries manufacturières",
  4: "Transports, communications et services publics",
  5: "Commercial",
  6: "Services",
  7: "Culturel, récréatif et de loisirs",
  8: "Production et extraction de richesses naturelles",
  9: "Immeubles non exploités et étendues d'eau",
};

/** Famille d'un code CUBF, null quand le code est inconnu (0). */
export function familyOf(cubf: number): CubfFamily | null {
  if (!(cubf > 0)) return null;
  return Number(String(Math.trunc(cubf))[0]) as CubfFamily;
}

export interface Aggregate {
  units: number;
  /** logements inscrits au rôle (une valeur inconnue ne compte pas) */
  dwellings: number;
  /** somme des valeurs de l'immeuble, $ */
  totalValue: number;
  /** médiane des valeurs connues de l'immeuble, $ ; null sans valeur connue */
  medianValue: number | null;
  /** médiane des années de construction connues ; null sans année connue */
  medianYear: number | null;
  /** par famille, du plus grand nombre d'unités au plus petit (puis par famille) ; familles vides omises */
  byFamily: { family: CubfFamily; units: number; value: number }[];
  /** unités sans CUBF */
  unknownUse: number;
}

/** Médiane des valeurs (> 0) ; nombre pair : moyenne des deux du milieu, arrondie à l'unité. */
function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = values.sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Agrégat des unités `idx` : nombres, valeurs, médianes et répartition par utilisation. */
export function aggregate(c: UnitColumns, idx: readonly number[]): Aggregate {
  let dwellings = 0;
  let totalValue = 0;
  let unknownUse = 0;
  const values: number[] = [];
  const years: number[] = [];
  const fam = new Map<CubfFamily, { units: number; value: number }>();
  for (const i of idx) {
    dwellings += c.log[i];
    totalValue += c.vi[i];
    if (c.vi[i] > 0) values.push(c.vi[i]);
    if (c.an[i] > 0) years.push(c.an[i]);
    const f = familyOf(c.cubf[i]);
    if (f === null) {
      unknownUse++;
      continue;
    }
    const e = fam.get(f) ?? { units: 0, value: 0 };
    e.units++;
    e.value += c.vi[i];
    fam.set(f, e);
  }
  const byFamily = [...fam].map(([family, e]) => ({ family, units: e.units, value: e.value })).sort((a, b) => b.units - a.units || a.family - b.family);
  return { units: idx.length, dwellings, totalValue, medianValue: median(values), medianYear: median(years), byFamily, unknownUse };
}

/** Âge médian (années) en `year`, null sans année connue. */
export function medianAge(a: Aggregate, year = 2026): number | null {
  return a.medianYear === null ? null : year - a.medianYear;
}

/** Part (0..1) de la valeur foncière de la ville ; 0 si le total de la ville est nul. */
export function cityShare(a: Aggregate, cityTotal: number): number {
  return cityTotal > 0 ? a.totalValue / cityTotal : 0;
}

/** Mesure de coloration : valeur du terrain au m², valeur totale, année de construction. */
export type ColorBy = "m2" | "total" | "annee";

/** Mesure de l'unité i ; null quand un terme est inconnu (0). */
export function unitMetric(c: UnitColumns, i: number, by: ColorBy): number | null {
  if (by === "m2") return c.vt[i] > 0 && c.sup[i] > 0 ? c.vt[i] / c.sup[i] : null;
  if (by === "total") return c.vi[i] > 0 ? c.vi[i] : null;
  return c.an[i] > 0 ? c.an[i] : null;
}

/** Arrondi d'une borne selon la mesure : au dollar (m²), à 1 000 $ (totale), à l'année. */
const ROUND: Record<ColorBy, (v: number) => number> = {
  m2: Math.round,
  total: (v) => Math.round(v / 1000) * 1000,
  annee: Math.round,
};

/**
 * Bornes de k classes par quantiles : k − 1 bornes, la j-ième étant la valeur triée de rang
 * ⌊j·n/k⌋ ; valeurs nulles exclues ; aucune borne sans valeur.
 */
export function quantileBreaks(values: readonly (number | null)[], k: number, by: ColorBy = "m2"): number[] {
  const s = values.filter((v): v is number => v !== null).sort((a, b) => a - b);
  if (!s.length) return [];
  return Array.from({ length: k - 1 }, (_, j) => ROUND[by](s[Math.floor(((j + 1) * s.length) / k)]));
}

/** Taux de taxe foncière, en $ par 100 $ d'évaluation. */
export interface TaxRates {
  residuel: number;
  nonResidentiel: number;
}

/** Taux de démo (choix du plan : ordres de grandeur des villes du Québec, aucune source revendiquée). */
export const DEMO_RATES: TaxRates = { residuel: 0.75, nonResidentiel: 2.6 };

/** Les taux sont-ils les taux de démo ? (sinon : « taux saisis » par le visiteur) */
export const isDemoRates = (r: TaxRates) => r.residuel === DEMO_RATES.residuel && r.nonResidentiel === DEMO_RATES.nonResidentiel;

/** Assiettes du revenu foncier, $ : valeur des unités de la famille CUBF 1, et de toutes les autres (sans CUBF compris). */
export interface RevenueBases {
  residuel: number;
  nonResidentiel: number;
}

/** Assiettes des unités `idx` : la famille CUBF 1 au résiduel, toute autre unité (y compris sans CUBF) au non résidentiel. */
export function revenueBases(c: UnitColumns, idx: readonly number[]): RevenueBases {
  let residuel = 0;
  let nonResidentiel = 0;
  for (const i of idx) {
    if (familyOf(c.cubf[i]) === 1) residuel += c.vi[i];
    else nonResidentiel += c.vi[i];
  }
  return { residuel, nonResidentiel };
}

/** Recettes par an des assiettes `b` aux taux donnés, $ arrondis par assiette. */
export function applyRates(b: RevenueBases, rates: TaxRates): { residuel: number; nonResidentiel: number; total: number } {
  const residuel = Math.round((b.residuel * rates.residuel) / 100);
  const nonResidentiel = Math.round((b.nonResidentiel * rates.nonResidentiel) / 100);
  return { residuel, nonResidentiel, total: residuel + nonResidentiel };
}

/**
 * Recettes foncières estimées par an, $ arrondis : la famille CUBF 1 au taux résiduel, toute autre
 * unité (y compris sans CUBF) au taux non résidentiel ; sans catégories d'immeubles ni exemptions.
 * Les rapports gardent les assiettes (`revenueBases`) et appliquent les taux ensuite (`applyRates`).
 */
export function estimateRevenue(c: UnitColumns, idx: readonly number[], rates: TaxRates): { residuel: number; nonResidentiel: number; total: number } {
  return applyRates(revenueBases(c, idx), rates);
}

/** Unités dont le point est dans le polygone [lng, lat] (trous compris), dans l'ordre des matricules. */
export function unitsInPolygon(c: UnitColumns, poly: Polygon): number[] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of poly[0] ?? []) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  const out: number[] = [];
  for (let i = 0; i < c.n; i++) {
    const p: [number, number] = [c.x[i] / 1e6, c.y[i] / 1e6];
    if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && pointInPolygon(p, poly)) out.push(i);
  }
  return out;
}

/** Unités à au plus `radiusM` mètres du centre [lng, lat], dans l'ordre des matricules. */
export function unitsInCircle(c: UnitColumns, center: [number, number], radiusM: number): number[] {
  // préfiltre en degrés, un peu plus large que le cercle
  const dLat = (radiusM / 111_320) * 1.01;
  const dLng = dLat / Math.cos((center[1] * Math.PI) / 180);
  const out: number[] = [];
  for (let i = 0; i < c.n; i++) {
    const p: [number, number] = [c.x[i] / 1e6, c.y[i] / 1e6];
    if (Math.abs(p[0] - center[0]) <= dLng && Math.abs(p[1] - center[1]) <= dLat && distanceM(p, center) <= radiusM) out.push(i);
  }
  return out;
}

/** Unités au même point exactement que l'unité i (copropriétés), dans l'ordre des matricules. */
export function unitsAtPoint(c: UnitColumns, i: number): number[] {
  const out: number[] = [];
  for (let j = 0; j < c.n; j++) if (c.x[j] === c.x[i] && c.y[j] === c.y[i]) out.push(j);
  return out;
}

const NBSP = "\u00a0";
const nf1 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });

/**
 * Montant abrégé : « 14,2 G$ », « 3,4 M$ », « 312 400 $ » (espaces insécables). Les G$ commencent là
 * où les M$ arrondis au dixième atteindraient 1 000.
 */
export function moneyShort(v: number): string {
  if (v >= 999_950_000) return `${nf1.format(Math.round(v / 1e8) / 10)}${NBSP}G$`;
  if (v >= 1e6) return `${nf1.format(Math.round(v / 1e5) / 10)}${NBSP}M$`;
  return `${nf0.format(Math.round(v))}${NBSP}$`;
}
