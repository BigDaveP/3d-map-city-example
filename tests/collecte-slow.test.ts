import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { decodeGraph, type RawRues } from "../src/lib/collecte/graph";
import { simulateRun, slownessByEdge, unpackSteps, type Run, type TourneesData, type TourRoute } from "../src/lib/collecte/run";
import { atHour } from "../src/lib/territoire/day";
import { binPoint, buildModel, slownessToday, todayIds } from "../src/client/territoire/modules/collecte/live";
import { distanceM } from "../src/lib/territoire/geo";
import { applyCollecteLayers, setSlowness, slowClass, SLOW_STEPS, type CollecteMap } from "../src/client/territoire/modules/collecte/layers";

const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
const tournees = JSON.parse(readFileSync(new URL("../data/collecte/tournees.json", import.meta.url), "utf8")) as TourneesData;
const g = decodeGraph(raw);
const model = buildModel(raw, tournees);
const seven = atHour(SCENARIO_DAY, "07:00");

const set = tournees.daySets.find((s) => s.tours.some((t) => t.id === "lun-ord-1"))!;
const tour = set.tours.find((t) => t.id === "lun-ord-1")!;
const ROUTE: TourRoute = { tourId: tour.id, stream: set.stream, steps: unpackSteps(tour.route.steps), dumpAt: tour.route.dumpAt };
/** Parcours nominal, sans aléa : la même exécution chaque semaine. */
const nominal = simulateRun(g, ROUTE, seven, 0, { slowZones: null, returns: [], hazards: false });

/** L'exécution avec chaque passage sur l'arête `e` allongé d'un facteur `f` (les pas suivants décalés d'autant). */
function stretch(run: Run, e: number, f: number): Run {
  let shift = 0;
  const legs = run.legs.map((l) => {
    const d = l.t1 - l.t0;
    const nd = l.de.e === e && !l.halt ? d * f : d;
    const out = { ...l, t0: l.t0 + shift, t1: l.t0 + shift + nd };
    shift += nd - d;
    return out;
  });
  return { ...run, legs, end: run.end + shift };
}

const servedEdges = [...new Set(nominal.legs.filter((l) => l.serving).map((l) => l.de.e))];
const SLOW = servedEdges[10];
const PLAIN = servedEdges[20];

test("slownessByEdge : une rue ralentie 4 semaines sur 8 a du temps perdu ; une rue intacte, 0", () => {
  const runs = Array.from({ length: 8 }, (_, w) => (w % 2 ? stretch(nominal, SLOW, 1.1) : nominal));
  const lost = slownessByEdge(g, runs);
  const passes = nominal.legs.filter((l) => l.de.e === SLOW && !l.halt);
  const expected = 4 * passes.reduce((v, l) => v + (l.t1 - l.t0) * 0.1, 0) / 1000;
  assert.ok((lost.get(SLOW) ?? 0) > 0, "rue ralentie : du temps perdu");
  assert.ok(Math.abs(lost.get(SLOW)! - expected) < 1e-6, `${lost.get(SLOW)} ≈ ${expected} s sur 8 semaines`);
  assert.equal(lost.get(PLAIN), 0, "rue intacte : 0");
  // toutes les rues roulées ont une valeur, jamais négative
  for (const l of nominal.legs) if (!l.halt) assert.ok(lost.has(l.de.e));
  for (const v of lost.values()) assert.ok(v >= 0);
});

test("slownessByEdge : un bac de moins (oublié) ou un vidage ne passent pas pour une lenteur", () => {
  // une semaine où le passage sur PLAIN ramasse un bac de moins : plus court, mais pas une lenteur des autres semaines
  const fewer: Run = {
    ...nominal,
    legs: nominal.legs.map((l) => (l.de.e === PLAIN && l.serving ? { ...l, t1: l.t1 - 14_000, fill1: l.fill1 - 1 / 750 } : l)),
  };
  const lost = slownessByEdge(g, [nominal, nominal, fewer, nominal]);
  assert.equal(lost.get(PLAIN), 0);
  // un arrêt (vidage, pause) n'est pas un passage
  const dump = nominal.legs.find((l) => l.halt === "vidage")!;
  const longer: Run = { ...nominal, legs: nominal.legs.map((l) => (l === dump ? { ...l, t1: l.t1 + 600_000 } : l)) };
  assert.equal(slownessByEdge(g, [nominal, longer]).get(dump.de.e), 0);
});

test("slownessByEdge : sur l'historique simulé, les ralentissements tirés par semaine donnent des rues lentes", () => {
  const runs = Array.from({ length: 8 }, (_, k) => simulateRun(g, ROUTE, seven, 1000 + k, { slowZones: null, returns: [] }));
  const lost = slownessByEdge(g, runs);
  const slow = [...lost.values()].filter((v) => v > 0);
  assert.ok(slow.length >= 3, `${slow.length} rues lentes`);
  assert.ok(slow.length < lost.size / 2, "la plupart des rues ne perdent rien");
});

test("slownessToday : toutes les tournées du jour, 8 semaines d'historique, calculé une fois par jour (mémorisé)", () => {
  const t = atHour(SCENARIO_DAY, "10:30");
  const a = slownessToday(model, t);
  assert.equal(slownessToday(model, atHour(SCENARIO_DAY, "15:00")), a, "même jour : même résultat, sans recalcul");
  assert.ok(a.size > 100);
  const served = new Set(todayIds(model, t).flatMap((id) => model.tours.get(id)!.edges));
  const positive = [...a].filter(([, v]) => v > 0);
  assert.ok(positive.length > 20, `${positive.length} rues lentes`);
  assert.ok(positive.some(([e]) => served.has(e)));
  // un autre jour : autre jeu de secteurs, autre résultat
  assert.notEqual(slownessToday(model, t + 24 * 3_600_000), a);
});

test("carte des lenteurs : classes de la rampe et couche qui remplace l'état des rues", () => {
  assert.equal(slowClass(0), 0);
  assert.ok(SLOW_STEPS.length === 3);
  assert.equal(slowClass(SLOW_STEPS[0] - 0.1), 0);
  assert.equal(slowClass(SLOW_STEPS[0]), 1);
  assert.equal(slowClass(SLOW_STEPS[2] + 100), 3);
  const sources = new Map<string, { data: unknown }>();
  const layers: { id: string; spec: Record<string, unknown> }[] = [];
  const layout: { layer: string; prop: string; value: unknown }[] = [];
  const map = {
    addSource: (id: string, spec: { data: unknown }) => void sources.set(id, { data: spec.data }),
    getSource: (id: string) => {
      const s = sources.get(id);
      return s && { setData: (d: unknown) => void (s.data = d) };
    },
    addLayer: (spec: { id: string }) => void layers.push({ id: spec.id, spec }),
    getLayer: (id: string) => layers.find((l) => l.id === id),
    setLayoutProperty: (l: string, prop: string, value: unknown) => void layout.push({ layer: l, prop, value }),
    setPaintProperty: () => {},
    addImage: () => {},
    hasImage: () => false,
  } as unknown as CollecteMap;
  applyCollecteLayers(map);
  const ramp = layers.find((l) => l.id === "cl-slow")!;
  assert.ok(ramp, "couche cl-slow");
  assert.equal((ramp.spec.layout as Record<string, unknown>).visibility, "none", "éteinte au départ");
  setSlowness(map, g, new Map([[SLOW, 120], [PLAIN, 0]]));
  const fc = sources.get("cl-slow")!.data as { features: { properties: { cls: number; e: number } }[] };
  assert.deepEqual(fc.features.map((f) => [f.properties.e, f.properties.cls]), [[SLOW, slowClass(120)], [PLAIN, 0]], "chaque rue roulée, par classe (0 : rien de perdu)");
  assert.ok(slowClass(120) > 0);
  // allumée : l'état des rues est caché ; éteinte : il revient
  assert.deepEqual(layout.slice(-2), [
    { layer: "cl-slow", prop: "visibility", value: "visible" },
    { layer: "cl-streets", prop: "visibility", value: "none" },
  ]);
  setSlowness(map, g, null);
  assert.deepEqual(layout.slice(-2), [
    { layer: "cl-slow", prop: "visibility", value: "none" },
    { layer: "cl-streets", prop: "visibility", value: "visible" },
  ]);
});

test("binPoint : le bac au milieu de sa rue, à 6 m de son côté (L et R de part et d'autre)", () => {
  const e = SLOW;
  const geom = g.edges[e].geom;
  const l = binPoint(g, `lun-ord-1:${e}:L`);
  const r = binPoint(g, `lun-ord-1:${e}:R`);
  const mid: [number, number] = [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2];
  assert.ok(Math.abs(distanceM(l, r) - 12) < 0.5, `${distanceM(l, r)} m entre les deux côtés`);
  // le milieu des deux points est sur la géométrie de la rue (à moins d'un mètre d'un de ses segments)
  const k = geom.slice(1).findIndex((q, i) => distanceM(geom[i], mid) + distanceM(mid, q) - distanceM(geom[i], q) < 0.5);
  assert.ok(k >= 0, "milieu des deux côtés sur la rue");
  // R à droite du sens de la géométrie (produit vectoriel négatif sur le segment du milieu), L à gauche
  const [a, b] = [geom[k], geom[k + 1]];
  const cross = (p: [number, number]) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  assert.ok(cross(r) < 0 && cross(l) > 0, "R à droite, L à gauche");
});
