import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEvaluationLayers,
  colorClasses,
  removeEvaluationLayers,
  setColorBy,
  setDraft,
  setSector,
  setSelectedUnit,
  type EvaluationMap,
} from "../src/client/territoire/modules/evaluation/layers";
import type { UnitColumns } from "../src/lib/evaluation/data";

/** Carte factice : sources et couches en mémoire, filtres et peintures enregistrés. */
function fakeMap() {
  const sources = new Map<string, { data: unknown; setData(d: unknown): void }>();
  const layers: { id: string; spec: Record<string, unknown> }[] = [];
  const filters = new Map<string, unknown>();
  const paints = new Map<string, unknown>();
  const map = {
    addSource: (id: string, spec: { data: unknown }) => {
      const src = { data: spec.data, setData: (d: unknown) => void (src.data = d) };
      sources.set(id, src);
    },
    getSource: (id: string) => sources.get(id),
    removeSource: (id: string) => void sources.delete(id),
    addLayer: (spec: { id: string; filter?: unknown }) => {
      layers.push({ id: spec.id, spec });
      if (spec.filter) filters.set(spec.id, spec.filter);
    },
    getLayer: (id: string) => layers.find((l) => l.id === id),
    removeLayer: (id: string) => void layers.splice(layers.findIndex((l) => l.id === id), 1),
    setFilter: (id: string, f: unknown) => void filters.set(id, f),
    setPaintProperty: (layer: string, prop: string, value: unknown) => void paints.set(`${layer}.${prop}`, value),
  } as unknown as EvaluationMap;
  return { map, sources, layers, filters, paints };
}

const units: UnitColumns = {
  n: 3,
  mat: ["1", "2", "3"],
  x: [-72545500, -72545600, -72545700],
  y: [46345500, 46345600, 46345700],
  cubf: [1000, 5000, 1000],
  log: [1, 0, 2],
  vt: [80_000, 0, 50_000],
  vb: [200_000, 0, 100_000],
  vi: [280_000, 90_000, 150_000],
  an: [1952, 0, 2001],
  sup: [400, 300, 0],
  et: [2, 0, 1],
  zone: [0, 0, -1],
  q: [0, 0, -1],
  adr: ["a", "b", "c"],
};

test("colorClasses : 7 classes pour 6 bornes croissantes ; bornes répétées fusionnées (step strictement croissant)", () => {
  assert.equal(colorClasses([1, 2, 3, 4, 5, 6]).length, 7);
  const c = colorClasses([10, 10, 20, 20, 20, 30]);
  assert.deepEqual(
    c.map((k) => [k.from, k.to]),
    [
      [null, 10],
      [10, 20],
      [20, 30],
      [30, null],
    ],
  );
  // la couleur suit le rang de la classe dans les 7 : la plus chère reste la plus foncée
  assert.equal(c.at(-1)!.color, colorClasses([1, 2, 3, 4, 5, 6]).at(-1)!.color);
  assert.deepEqual(colorClasses([]).map((k) => [k.from, k.to]), [[null, null]]);
});

test("applyEvaluationLayers : un point par unité, id = indice, mesures connues (−1 sinon) ; retrait complet", () => {
  const { map, sources, layers } = fakeMap();
  applyEvaluationLayers(map, units);
  const fc = sources.get("ev-units")!.data as { features: { id: number; properties: Record<string, number> }[] };
  assert.equal(fc.features.length, 3);
  assert.deepEqual(
    fc.features.map((f) => f.id),
    [0, 1, 2],
  );
  assert.deepEqual(fc.features[0].properties, { m2: 200, total: 280_000, annee: 1952 });
  assert.deepEqual(fc.features[1].properties, { m2: -1, total: 90_000, annee: -1 });
  assert.ok(layers.some((l) => l.id === "ev-units"));
  setSector(map, [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ]);
  setDraft(map, [
    [0, 0],
    [1, 0],
  ]);
  assert.ok(layers.some((l) => l.id.startsWith("ev-draft")));
  setDraft(map, []);
  assert.ok(!layers.some((l) => l.id.startsWith("ev-draft")), "brouillon vide : aucune couche");
  removeEvaluationLayers(map);
  assert.equal(layers.length, 0);
  assert.equal(sources.size, 0);
});

test("setColorBy : couleur par classe sur la mesure, gris pour une mesure inconnue ; setSelectedUnit filtre par id", () => {
  const { map, paints, filters } = fakeMap();
  applyEvaluationLayers(map, units);
  setColorBy(map, "annee", [1950, 1960, 1970, 1980, 1990, 2000]);
  const color = JSON.stringify(paints.get("ev-units.circle-color"));
  assert.match(color, /"annee"/);
  assert.match(color, /#a3adba/);
  assert.match(color, /2000/);
  setSelectedUnit(map, 2);
  assert.deepEqual(filters.get("ev-sel"), ["==", ["id"], 2]);
  setSelectedUnit(map, null);
  assert.deepEqual(filters.get("ev-sel"), ["==", ["id"], -1]);
});
