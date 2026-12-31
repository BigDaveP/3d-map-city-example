/**
 * État propre à l'Évaluation (hors React pour la carte, hooks pour l'interface) : unité sélectionnée
 * et sa place parmi les unités au même point, mesure de coloration, dessin en cours, secteur (polygone
 * dessiné ou cercle au clavier) et taux de taxe. Sélectionner une unité écrit le lieu commun
 * (`place`, spec 5.4), gardé d'un environnement à l'autre ; la laisser l'efface.
 */
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { aggregate, DEMO_RATES, estimateRevenue, unitsAtPoint, unitsInCircle, unitsInPolygon, type Aggregate, type ColorBy, type TaxRates } from "@/lib/evaluation/aggregate";
import { formatMatricule, unitAt, type EvaluationData } from "@/lib/evaluation/data";
import { labelPoint, type Polygon } from "@/lib/territoire/geo";
import { setPlace } from "../../store";
import { circlePolygon } from "./layers";

/**
 * Cadrage de l'environnement : la ville entière (zoom de la ville, spec 5.2 : on y distingue un
 * quartier cher d'un quartier modeste), vue de haut. L'emprise des unités (−72,774 à −72,423 ;
 * 46,278 à 46,465, Pointe-du-Lac comprise) tient dans la zone libre d'un écran de 1440 × 860 : à
 * droite du panneau (352 px), entre la barre et la frise ; le centre est décalé vers l'ouest et le
 * sud d'autant, et le zoom laisse 6 % de marge.
 */
export const EVALUATION_CAMERA = { center: [-72.6786, 46.3519] as [number, number], zoom: 10.6, pitch: 0, bearing: 0 };

/** Cercle au clavier : rayon par défaut, bornes et pas (m). */
export const CIRCLE = { radiusM: 500, min: 100, max: 3000, step: 100 } as const;

export type Sector = { kind: "polygon"; poly: Polygon } | { kind: "cercle"; center: [number, number]; radiusM: number };

export interface EvaluationState {
  /** indice de l'unité affichée par la fiche */
  selection: number | null;
  /** rang de l'unité affichée parmi les unités au même point (copropriétés) */
  stackPos: number;
  colorBy: ColorBy;
  /** dessin d'un secteur en cours */
  drawing: boolean;
  sector: Sector | null;
  rates: TaxRates;
}

const initial = (): EvaluationState => ({ selection: null, stackPos: 0, colorBy: "m2", drawing: false, sector: null, rates: DEMO_RATES });

export const evaluationStore = createStore<EvaluationState>()(initial);

export function useEvaluation<T>(sel: (s: EvaluationState) => T): T {
  return useStore(evaluationStore, sel);
}

/** Remet l'état à zéro (démontage) ; la coloration et les taux choisis restent pour la page. */
export function resetEvaluation() {
  const { colorBy, rates } = evaluationStore.getState();
  evaluationStore.setState({ ...initial(), colorBy, rates });
}

let stackCache: { d: EvaluationData; i: number; stack: number[] } | null = null;
/** Unités au même point que l'unité i (dans l'ordre des matricules), gardées pour la dernière demandée. */
export function stackOf(d: EvaluationData, i: number): number[] {
  if (stackCache?.d !== d || !stackCache.stack.includes(i)) stackCache = { d, i, stack: unitsAtPoint(d, i) };
  return stackCache.stack;
}

/** Indice de l'unité de matricule `mat` (les unités sont triées par matricule), ou −1. */
export function unitIndex(d: EvaluationData, mat: string): number {
  let lo = 0;
  let hi = d.n - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (d.mat[m] === mat) return m;
    if (d.mat[m] < mat) lo = m + 1;
    else hi = m - 1;
  }
  return -1;
}

/**
 * Sélectionne l'unité i (null : aucune) et écrit le lieu commun : son matricule, sa zone, son point
 * et `label`, l'adresse choisie dans la recherche (P37), sinon sa première adresse au rôle.
 */
export function selectUnit(d: EvaluationData, i: number | null, label?: string) {
  if (i === null) {
    evaluationStore.setState({ selection: null, stackPos: 0 });
    return setPlace(null);
  }
  evaluationStore.setState({ selection: i, stackPos: stackOf(d, i).indexOf(i) });
  setPlace({ mat: d.mat[i], zone: d.zones[d.zone[i]] ?? null, at: unitAt(d, i), label: label || d.adr[i] || formatMatricule(d.mat[i]) });
}

/** Unité précédente (−1) ou suivante (+1) au même point, en boucle. */
export function stepStack(d: EvaluationData, delta: -1 | 1) {
  const i = evaluationStore.getState().selection;
  if (i === null) return;
  const stack = stackOf(d, i);
  selectUnit(d, stack[(stack.indexOf(i) + delta + stack.length) % stack.length]);
}

/** « Dessiner un secteur » : un seul secteur à la fois, le précédent s'efface. */
export const startDrawing = () => evaluationStore.setState({ drawing: true, sector: null });
export const stopDrawing = () => evaluationStore.setState({ drawing: false });
export const setSectorValue = (sector: Sector | null) => evaluationStore.setState({ sector, drawing: false });

/** Numéro de chaque secteur, dans l'ordre de création (version de sa surface dans la scène). */
const serials = new WeakMap<Sector, number>();
let serial = 0;
export const sectorVersion = (s: Sector) => serials.get(s) ?? (serials.set(s, ++serial), serial);

/** Contour affiché du secteur. */
export const sectorPolygon = (s: Sector): Polygon => (s.kind === "polygon" ? s.poly : circlePolygon(s.center, s.radiusM));

/** Point où poser le bilan du secteur : point d'étiquette du polygone, ou centre du cercle. */
const anchors = new WeakMap<Sector, [number, number]>();
export function sectorAnchor(s: Sector): [number, number] {
  let a = anchors.get(s);
  if (!a) anchors.set(s, (a = s.kind === "polygon" ? labelPoint(s.poly) : s.center));
  return a;
}

export interface SectorResult {
  units: number[];
  agg: Aggregate;
}

const results = new WeakMap<Sector, SectorResult>();
/** Unités du secteur et leur agrégat (calculés une fois par secteur). */
export function sectorResult(d: EvaluationData, s: Sector): SectorResult {
  let r = results.get(s);
  if (!r) {
    const units = s.kind === "polygon" ? unitsInPolygon(d, s.poly) : unitsInCircle(d, s.center, s.radiusM);
    results.set(s, (r = { units, agg: aggregate(d, units) }));
  }
  return r;
}

/** Recettes estimées du secteur aux taux donnés. */
export const sectorRevenue = (d: EvaluationData, s: Sector, rates: TaxRates) => estimateRevenue(d, sectorResult(d, s).units, rates);

/** Les taux sont-ils les taux de démo ? */
export const isDemoRates = (r: TaxRates) => r.residuel === DEMO_RATES.residuel && r.nonResidentiel === DEMO_RATES.nonResidentiel;
