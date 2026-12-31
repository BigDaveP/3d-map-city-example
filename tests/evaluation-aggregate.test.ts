import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aggregate,
  cityShare,
  DEMO_RATES,
  estimateRevenue,
  FAMILY_LABEL,
  familyOf,
  medianAge,
  moneyShort,
  quantileBreaks,
  unitMetric,
  unitsAtPoint,
  unitsInCircle,
  unitsInPolygon,
} from "../src/lib/evaluation/aggregate";
import type { UnitColumns } from "../src/lib/evaluation/data";

interface Row {
  lng?: number;
  lat?: number;
  cubf?: number;
  log?: number;
  vt?: number;
  vb?: number;
  vi?: number;
  an?: number;
  sup?: number;
  et?: number;
  zone?: number;
}

/** Colonnes d'unités à partir de lignes ; matricules croissants, dans l'ordre donné. */
function columns(rows: Row[]): UnitColumns {
  const c: UnitColumns = { n: rows.length, mat: [], x: [], y: [], cubf: [], log: [], vt: [], vb: [], vi: [], an: [], sup: [], et: [], zone: [], q: [], adr: [] };
  rows.forEach((r, i) => {
    c.mat.push(`6030770000${String(i).padStart(8, "0")}`);
    c.x.push(Math.round((r.lng ?? -72.55) * 1e6));
    c.y.push(Math.round((r.lat ?? 46.35) * 1e6));
    c.cubf.push(r.cubf ?? 0);
    c.log.push(r.log ?? 0);
    c.vt.push(r.vt ?? 0);
    c.vb.push(r.vb ?? 0);
    c.vi.push(r.vi ?? 0);
    c.an.push(r.an ?? 0);
    c.sup.push(r.sup ?? 0);
    c.et.push(r.et ?? 0);
    c.zone.push(r.zone ?? 0);
    c.q.push(0);
    c.adr.push("");
  });
  return c;
}

// six unités : trois résidentielles, une commerciale, un terrain vacant, une sans CUBF
const SIX = columns([
  { cubf: 1000, log: 1, vi: 100, an: 1990, vt: 50_000, sup: 500 },
  { cubf: 1211, log: 2, vi: 300, an: 0, vt: 40_000, sup: 0 },
  { cubf: 5010, log: 0, vi: 200, an: 2010, vt: 0, sup: 800 },
  { cubf: 9100, log: 0, vi: 0, an: 0 },
  { cubf: 1000, log: 3, vi: 400, an: 1970 },
  { cubf: 0, log: 0, vi: 500, an: 1980 },
]);
const ALL = [0, 1, 2, 3, 4, 5];

test("familyOf : premier chiffre du CUBF, null quand il est inconnu", () => {
  assert.equal(familyOf(1000), 1);
  assert.equal(familyOf(5010), 5);
  assert.equal(familyOf(9220), 9);
  assert.equal(familyOf(0), null);
  assert.equal(FAMILY_LABEL[1], "Résidentiel");
  assert.equal(FAMILY_LABEL[2], FAMILY_LABEL[3]);
});

test("aggregate : comptes, logements, valeur, familles par nombre d'unités", () => {
  const a = aggregate(SIX, ALL);
  assert.equal(a.units, 6);
  assert.equal(a.dwellings, 6);
  assert.equal(a.totalValue, 1500);
  assert.deepEqual(a.byFamily, [
    { family: 1, units: 3, value: 800 },
    { family: 5, units: 1, value: 200 },
    { family: 9, units: 1, value: 0 },
  ]);
  assert.equal(a.unknownUse, 1);
});

test("aggregate : médianes sans les valeurs inconnues (Review Focus 1)", () => {
  assert.equal(aggregate(SIX, [0, 1, 2]).medianValue, 200); // médiane de [100, 300, 200]
  assert.equal(aggregate(SIX, ALL).medianValue, 300); // la valeur 0 de l'unité 3 est sautée
  assert.equal(aggregate(SIX, [0, 1]).medianYear, 1990); // l'unité 1 a an = 0 : sautée
  assert.equal(aggregate(SIX, ALL).medianYear, 1985); // nombre pair : moyenne des deux du milieu
  assert.equal(aggregate(SIX, [3]).medianValue, null);
  assert.equal(aggregate(SIX, [3]).medianYear, null);
});

test("aggregate : aucune unité, des zéros et des médianes nulles", () => {
  assert.deepEqual(aggregate(SIX, []), { units: 0, dwellings: 0, totalValue: 0, medianValue: null, medianYear: null, byFamily: [], unknownUse: 0 });
});

test("medianAge et cityShare", () => {
  const a = aggregate(SIX, ALL);
  assert.equal(medianAge(a), 2026 - 1985);
  assert.equal(medianAge(a, 2030), 45);
  assert.equal(medianAge(aggregate(SIX, [])), null);
  assert.equal(cityShare(a, 6000), 0.25);
  assert.equal(cityShare(a, 0), 0);
});

test("unitMetric : valeur du terrain au m², totale, année ; null si un terme est inconnu", () => {
  assert.equal(unitMetric(SIX, 0, "m2"), 100);
  assert.equal(unitMetric(SIX, 1, "m2"), null); // sup = 0
  assert.equal(unitMetric(SIX, 2, "m2"), null); // vt = 0
  assert.equal(unitMetric(SIX, 3, "m2"), null);
  assert.equal(unitMetric(SIX, 4, "total"), 400);
  assert.equal(unitMetric(SIX, 3, "total"), null);
  assert.equal(unitMetric(SIX, 0, "annee"), 1990);
  assert.equal(unitMetric(SIX, 1, "annee"), null);
});

test("quantileBreaks : k − 1 bornes, valeurs nulles ignorées, arrondies selon la mesure", () => {
  const cent = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.deepEqual(quantileBreaks(cent, 4), [26, 51, 76]);
  assert.deepEqual(quantileBreaks([null, ...cent, null], 4), [26, 51, 76]);
  assert.deepEqual(quantileBreaks([12.4, 37.6, 80.2, 3.1], 2, "m2"), [38]);
  assert.deepEqual(quantileBreaks([1234, 5678, 9499, 15_500], 2, "total"), [9000]);
  assert.deepEqual(quantileBreaks([1950, 1960, 1971, 1999], 2, "annee"), [1971]);
  assert.equal(quantileBreaks(cent, 7).length, 6);
  assert.deepEqual(quantileBreaks([null, null], 7), []);
});

test("estimateRevenue : taux de démo, résiduel pour la famille 1, non résidentiel sinon", () => {
  const c = columns([
    { cubf: 1000, vi: 200_000 },
    { cubf: 5010, vi: 1_000_000 },
  ]);
  assert.deepEqual(DEMO_RATES, { residuel: 0.75, nonResidentiel: 2.6 });
  assert.deepEqual(estimateRevenue(c, [0, 1], DEMO_RATES), { residuel: 1500, nonResidentiel: 26_000, total: 27_500 });
  assert.deepEqual(estimateRevenue(c, [], DEMO_RATES), { residuel: 0, nonResidentiel: 0, total: 0 });
});

const GRID = columns([
  { lng: -72.55, lat: 46.35 },
  { lng: -72.54, lat: 46.35 },
  { lng: -72.55, lat: 46.36 },
  { lng: -72.5, lat: 46.3 },
]);

test("unitsInPolygon : unités dont le point est dans le polygone (trous compris)", () => {
  const carre: [number, number][] = [
    [-72.555, 46.345],
    [-72.535, 46.345],
    [-72.535, 46.365],
    [-72.555, 46.365],
    [-72.555, 46.345],
  ];
  assert.deepEqual(unitsInPolygon(GRID, [carre]), [0, 1, 2]);
  const trou: [number, number][] = [
    [-72.545, 46.355],
    [-72.53, 46.355],
    [-72.53, 46.34],
    [-72.545, 46.34],
    [-72.545, 46.355],
  ];
  assert.deepEqual(unitsInPolygon(GRID, [carre, trou]), [0, 2]);
});

test("unitsInCircle : unités à moins du rayon (m) du centre", () => {
  // 0,01° de longitude ≈ 768 m à cette latitude ; 0,01° de latitude ≈ 1 113 m
  assert.deepEqual(unitsInCircle(GRID, [-72.55, 46.35], 500), [0]);
  assert.deepEqual(unitsInCircle(GRID, [-72.55, 46.35], 1000), [0, 1]);
  assert.deepEqual(unitsInCircle(GRID, [-72.55, 46.35], 1200), [0, 1, 2]);
});

test("unitsAtPoint : unités au même point, dans l'ordre des matricules ; une unité seule rend [i] (P14)", () => {
  const c = columns([{ lng: -72.5, lat: 46.3 }, { lng: -72.55, lat: 46.35 }, { lng: -72.5, lat: 46.3 }, { lng: -72.5, lat: 46.3 }]);
  assert.deepEqual(unitsAtPoint(c, 2), [0, 2, 3]);
  assert.deepEqual(unitsAtPoint(c, 0), [0, 2, 3]);
  assert.deepEqual(unitsAtPoint(c, 1), [1]);
});

test("moneyShort : G$, M$ et dollars, à la française", () => {
  assert.equal(moneyShort(14_200_000_000), "14,2\u00a0G$");
  assert.equal(moneyShort(23_577_706_129), "23,6\u00a0G$");
  assert.equal(moneyShort(3_400_000), "3,4\u00a0M$");
  assert.equal(moneyShort(312_400), "312\u00a0400\u00a0$");
  assert.equal(moneyShort(0), "0\u00a0$");
  assert.equal(moneyShort(999_960_000), "1\u00a0G$"); // pas « 1 000 M$ »
});
