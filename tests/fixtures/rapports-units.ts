/**
 * Petit rôle d'évaluation pour les rapports (F6 : un `EvaluationData`, ce que lit `evaluationSeed`) :
 * le quartier « Grand » compte 6 unités, le quartier « Petit » 3 (sous la règle des 5 unités), et une
 * unité n'est dans aucun quartier. Les valeurs du petit quartier sont reconnaissables, pour vérifier
 * qu'elles ne sortent pas du serveur.
 */
import type { EvaluationData } from "../../src/lib/evaluation/data";

interface Unit {
  q: number;
  lng: number;
  lat: number;
  cubf: number;
  log: number;
  vi: number;
}

const UNITS: Unit[] = [
  // Grand (q 0) : 4 résidentielles, 2 commerciales
  { q: 0, lng: -72.55, lat: 46.34, cubf: 1000, log: 1, vi: 200_000 },
  { q: 0, lng: -72.54, lat: 46.35, cubf: 1000, log: 2, vi: 300_000 },
  { q: 0, lng: -72.53, lat: 46.36, cubf: 1100, log: 4, vi: 500_000 },
  { q: 0, lng: -72.52, lat: 46.37, cubf: 1000, log: 1, vi: 250_000 },
  { q: 0, lng: -72.51, lat: 46.38, cubf: 5000, log: 0, vi: 1_000_000 },
  { q: 0, lng: -72.5, lat: 46.39, cubf: 0, log: 0, vi: 750_000 },
  // Petit (q 1) : 3 unités, valeur totale 666 670 $
  { q: 1, lng: -72.6, lat: 46.3, cubf: 1000, log: 7, vi: 111_113 },
  { q: 1, lng: -72.61, lat: 46.31, cubf: 1000, log: 7, vi: 222_223 },
  { q: 1, lng: -72.62, lat: 46.32, cubf: 5000, log: 0, vi: 333_334 },
  // hors quartier
  { q: -1, lng: -72.7, lat: 46.29, cubf: 1000, log: 1, vi: 90_000 },
];

/** Valeur totale du petit quartier, qui ne doit pas paraître dans la graine. */
export const SMALL_VALUE = 111_113 + 222_223 + 333_334;

export const FIXTURE_UNITS: EvaluationData = {
  v: 1,
  extractedAt: "2026-11-01",
  source: "fixture",
  cubfLabels: {},
  zones: ["Z-1"],
  quartiers: ["Grand", "Petit"],
  n: UNITS.length,
  mat: UNITS.map((_, i) => `60307700000000${String(i).padStart(4, "0")}`),
  x: UNITS.map((u) => Math.round(u.lng * 1e6)),
  y: UNITS.map((u) => Math.round(u.lat * 1e6)),
  cubf: UNITS.map((u) => u.cubf),
  log: UNITS.map((u) => u.log),
  vt: UNITS.map((u) => Math.round(u.vi / 3)),
  vb: UNITS.map((u) => u.vi - Math.round(u.vi / 3)),
  vi: UNITS.map((u) => u.vi),
  an: UNITS.map(() => 1980),
  sup: UNITS.map(() => 500),
  et: UNITS.map(() => 1),
  zone: UNITS.map(() => 0),
  q: UNITS.map((u) => u.q),
  adr: UNITS.map(() => ""),
};
