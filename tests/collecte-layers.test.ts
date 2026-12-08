import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import type { RawRues } from "../src/lib/collecte/graph";
import { passLeg, type Leg, type Run, type TourneesData } from "../src/lib/collecte/run";
import { atHour, type EnvAction } from "../src/lib/territoire/day";
import { applyCollecteLayers, COLLECTE_LAYERS, COLLECTE_SOURCES, removeCollecteLayers, routeFeatures, setRoute, setStreets, setStreetStates, setTrucks, type CollecteMap } from "../src/client/territoire/modules/collecte/layers";
import { buildModel, liveRun, pickCards, streetStates, streetTimes, todayIds, weekRun, weeksOf, type Rect } from "../src/client/territoire/modules/collecte/live";

const at = (h: string) => atHour(SCENARIO_DAY, h);

/** Carte factice : sources (avec setData), couches et images en mémoire, états enregistrés. */
function fakeMap() {
  const sources = new Map<string, { spec: Record<string, unknown>; data: unknown }>();
  const layers: { id: string; before?: string; spec: Record<string, unknown> }[] = [];
  const images = new Set<string>();
  const paints: { layer: string; prop: string; value: unknown }[] = [];
  const states: { target: { source: string; id: string | number }; state: Record<string, unknown> }[] = [];
  const map = {
    addSource: (id: string, spec: Record<string, unknown>) => void sources.set(id, { spec, data: spec.data }),
    getSource: (id: string) => {
      const s = sources.get(id);
      return s && { setData: (d: unknown) => void (s.data = d) };
    },
    removeSource: (id: string) => void sources.delete(id),
    addLayer: (spec: { id: string }, before?: string) => void layers.push({ id: spec.id, before, spec }),
    getLayer: (id: string) => layers.find((l) => l.id === id),
    removeLayer: (id: string) => void layers.splice(layers.findIndex((l) => l.id === id), 1),
    setPaintProperty: (layer: string, prop: string, value: unknown) => void paints.push({ layer, prop, value }),
    setFeatureState: (target: { source: string; id: string | number }, state: Record<string, unknown>) => void states.push({ target, state }),
    removeFeatureState: () => {},
    addImage: (id: string) => void images.add(id),
    hasImage: (id: string) => images.has(id),
    removeImage: (id: string) => void images.delete(id),
  } as unknown as CollecteMap;
  const features = (id: string) => (sources.get(id)?.data as { features: { id?: number; properties: Record<string, unknown> }[] }).features;
  return { map, sources, layers, images, states, paints, features };
}

/** Tronçon de parcours factice : arête e, de t0 à t1 (min après 7 h), service ou non. */
const leg = (e: number, m0: number, m1: number, serving: boolean, halt?: "vidage" | "pause"): Leg => ({ t0: at("07:00") + m0 * 60_000, t1: at("07:00") + m1 * 60_000, de: { e, dir: 1 }, serving, side: serving ? "LR" : undefined, fill0: 0, fill1: 0, halt, work: (m1 - m0) * 60 });
const fakeRun = (legs: Leg[]): Run => ({ tourId: "t", start: legs[0].t0, end: legs[legs.length - 1].t1, legs, forgotten: [], blocked: [], closure: null, breakdown: null, totals: { km: 0, deadKm: 0, seconds: 0, dumps: 0, bins: 0, litres: 0, co2: 0 } });

test("streetStates : faite après son dernier passage de service, en cours dès le premier, à faire avant ; rues roulées à vide ignorées", () => {
  // arête 1 servie de 7 h 10 à 7 h 12 ; arête 2 : un côté à 7 h 20, l'autre (autre tournée) à 8 h 00 ; arête 3 à vide
  const a = fakeRun([leg(3, 0, 10, false), leg(1, 10, 12, true), leg(2, 20, 21, true, undefined)]);
  const b = fakeRun([leg(2, 60, 62, true)]);
  const times = streetTimes([a, b]);
  assert.deepEqual([...times.keys()].sort(), [1, 2], "seules les rues servies ont un état");
  assert.deepEqual(Object.fromEntries(streetStates(times, at("07:05"))), { 1: "todo", 2: "todo" });
  assert.deepEqual(Object.fromEntries(streetStates(times, at("07:11"))), { 1: "current", 2: "todo" });
  assert.deepEqual(Object.fromEntries(streetStates(times, at("07:30"))), { 1: "done", 2: "current" });
  assert.deepEqual(Object.fromEntries(streetStates(times, at("08:02"))), { 1: "done", 2: "done" });
});

test("setStreetStates : un setFeatureState { state } par rue faite, en cours et à faire ; seulement les changements", () => {
  const f = fakeMap();
  const states = new Map([
    [10, "done"],
    [11, "current"],
    [12, "todo"],
  ] as const);
  const applied = setStreetStates(f.map, states);
  assert.deepEqual(f.states, [
    { target: { source: "cl-streets", id: 10 }, state: { state: "done" } },
    { target: { source: "cl-streets", id: 11 }, state: { state: "current" } },
    { target: { source: "cl-streets", id: 12 }, state: { state: "todo" } },
  ]);
  // une seconde plus tard : seule la rue 12 change
  f.states.length = 0;
  setStreetStates(f.map, new Map([[10, "done"], [11, "current"], [12, "current"]] as const), applied);
  assert.deepEqual(f.states, [{ target: { source: "cl-streets", id: 12 }, state: { state: "current" } }]);
});

test("couches cl-* : sources, couches et image des flèches posées, puis tout retiré", () => {
  const f = fakeMap();
  applyCollecteLayers(f.map);
  assert.deepEqual([...f.sources.keys()].sort(), [...COLLECTE_SOURCES].sort());
  assert.deepEqual(f.layers.map((l) => l.id).sort(), [...COLLECTE_LAYERS].sort());
  assert.ok(f.layers.every((l) => l.id.startsWith("cl-")));
  assert.equal((f.sources.get("cl-streets")!.spec as { promoteId?: string }).promoteId, "id");
  assert.equal(f.images.size, 1);
  setStreets(f.map, [{ e: 4, geom: [[0, 0], [1, 1]] }]);
  assert.equal(f.features("cl-streets").length, 1);
  assert.equal(f.features("cl-streets")[0].properties.id, 4);
  setTrucks(f.map, [{ id: "mar-ord-1", at: [-72.6, 46.3], late: true, selected: false }]);
  assert.equal(f.features("cl-trucks").length, 1);
  assert.equal(f.features("cl-trucks")[0].properties.late, true);
  removeCollecteLayers(f.map);
  assert.equal(f.sources.size, 0);
  assert.equal(f.layers.length, 0);
  assert.equal(f.images.size, 0);
});

/** Zone libre de la carte (px du canvas) : à droite du panneau, à gauche de la fiche, au-dessus de la frise. */
const FREE_AREA: Rect = [340, 50, 1080, 680];
const MID = [(FREE_AREA[0] + FREE_AREA[2]) / 2, (FREE_AREA[1] + FREE_AREA[3]) / 2];
/** Candidat : camion projeté en (x, y), fiche de 168 × 66 px posée 12 px au-dessus. */
const cand = (id: string, x: number, y: number) => ({ id, d: Math.hypot(x - MID[0], y - MID[1]), rect: [x - 84, y - 78, x + 84, y - 12] as Rect });

test("pickCards : seulement les fiches entières dans la zone libre (pas sous la frise, le panneau, la fiche ni hors champ), 8 au plus, les plus proches du centre de la zone d'abord", () => {
  const inside = Array.from({ length: 10 }, (_, i) => cand(`in${i}`, 440 + (i % 4) * 180, 200 + Math.floor(i / 4) * 120));
  const hidden = [cand("frise", 650, 848), cand("frise2", 1055, 760), cand("panneau", 200, 400), cand("fiche", 1200, 300), cand("hors-champ", 700, -40), cand("bord", 1050, 400)];
  const out = pickCards([...hidden, ...inside], { selected: null, free: FREE_AREA });
  assert.equal(out.length, 8);
  assert.ok(out.every((id) => id.startsWith("in")), out.join(","));
  // les deux plus loin du centre de la zone sont écartées
  const far = [...inside].sort((x, y) => y.d - x.d).slice(0, 2).map((c) => c.id);
  assert.ok(far.every((id) => !out.includes(id)), `${far} ∉ ${out}`);
  assert.deepEqual(pickCards(inside.slice(0, 3), { selected: null, free: FREE_AREA, max: 8 }).sort(), ["in0", "in1", "in2"]);
});

test("pickCards : une fiche qui en recouvrirait une déjà retenue est écartée ; la sélectionnée passe d'abord, mais pas hors de la zone libre", () => {
  const a = cand("a", 700, 360);
  const b = cand("b", 760, 370); // recouvre a, un peu plus loin du centre
  const c = cand("c", 500, 200);
  assert.deepEqual(pickCards([a, b, c], { selected: null, free: FREE_AREA }), ["a", "c"]);
  assert.deepEqual(pickCards([a, b, c], { selected: "b", free: FREE_AREA }), ["b", "c"]);
  // camion sélectionné sous la frise : sa fiche ne serait pas vue, elle n'est pas montée
  assert.deepEqual(pickCards([a, c, cand("s", 700, 850)], { selected: "s", free: FREE_AREA }), ["a", "c"]);
});

test("pickCards : hystérésis, une fiche déjà montée reste tant qu'elle est dans la zone libre et ne recouvre pas la sélectionnée", () => {
  const a = cand("a", 700, 360);
  const b = cand("b", 760, 370);
  // b était montée, a vient d'arriver plus près du centre : b reste, a (qui la recouvrirait) attend
  assert.deepEqual(pickCards([a, b], { selected: null, free: FREE_AREA, prev: ["b"] }), ["b"]);
  // a sélectionnée : b, qui la recouvre, cède sa place
  assert.deepEqual(pickCards([a, b], { selected: "a", free: FREE_AREA, prev: ["b"] }), ["a"]);
  // b sortie de la zone libre (sous la frise) : retirée
  assert.deepEqual(pickCards([a, cand("b", 760, 860)], { selected: null, free: FREE_AREA, prev: ["b"] }), ["a"]);
  // le budget de 8 tient même avec l'hystérésis
  const many = Array.from({ length: 10 }, (_, i) => cand(`m${i}`, 440 + (i % 4) * 180, 200 + Math.floor(i / 4) * 120));
  assert.equal(pickCards(many, { selected: null, free: FREE_AREA, prev: many.map((m) => m.id) }).length, 8);
});

// --- données réelles : rejouer une semaine depuis tournees.json
const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
const tournees = JSON.parse(readFileSync(new URL("../data/collecte/tournees.json", import.meta.url), "utf8")) as TourneesData;
const model = buildModel(raw, tournees);

test("todayIds : les tournées du jour (mardi de référence, semaine impaire) : 10 d'ordures et 5 de recyclage", () => {
  const ids = todayIds(model, at("10:00"));
  assert.equal(ids.length, 15);
  assert.equal(ids.filter((id) => id.startsWith("mar-ord-")).length, 10);
  assert.equal(ids.filter((id) => id.startsWith("mar-rec-i-")).length, 5);
});

test("liveRun : départ à 7 h, les retours du visiteur posés avant t comptent, ceux d'après non", () => {
  const id = "mar-ord-7";
  const run = liveRun(model, id, at("10:00"), []);
  assert.equal(run.start, at("07:00"));
  assert.equal(liveRun(model, id, at("11:00"), []), run, "même jour, mêmes conditions : même exécution (mémorisée)");
  const bin = run.forgotten[0];
  assert.ok(bin, "mar-ord-7 a un bac oublié cette semaine");
  // décidé 10 min après le passage du camion sur le bac (garde des retours de `simulateRun`)
  const pass = passLeg(run, bin)!.t1;
  const acts: EnvAction[] = [{ at: pass + 10 * 60_000, kind: "retour", tour: id, bin }];
  assert.equal(liveRun(model, id, pass + 5 * 60_000, acts).end, run.end, "retour pas encore décidé");
  assert.ok(liveRun(model, id, pass + 20 * 60_000, acts).end > run.end, "retour décidé : la tournée s'allonge");
  // décidé avant le passage : ignoré
  const early: EnvAction[] = [{ at: pass - 30 * 60_000, kind: "retour", tour: id, bin }];
  assert.equal(liveRun(model, id, pass + 20 * 60_000, early).end, run.end, "retour décidé avant le passage : ignoré");
});

test("weekRun et weeksOf : 8 semaines passées et cette semaine (ordures), totaux de l'historique rejoués", () => {
  const id = "mar-ord-3";
  const weeks = weeksOf(model, id, at("10:00"));
  assert.deepEqual(weeks.map((w) => w.weeksAgo), [8, 7, 6, 5, 4, 3, 2, 1, 0]);
  assert.equal(weeksOf(model, "mar-rec-p-1", at("10:00")).length, 5);
  const tour = tournees.daySets.flatMap((s) => s.tours).find((x) => x.id === id)!;
  const last = weeks.find((w) => w.weeksAgo === 1)!;
  const run = weekRun(model, id, at("10:00"), [], 1)!;
  // le parcours de la semaine dernière rejoué donne les totaux enregistrés de sa case
  assert.equal(Math.round(run.totals.seconds), tour.slots[last.slot]!.totals.seconds);
  assert.equal(weekRun(model, id, at("10:00"), [], 0), liveRun(model, id, at("10:00"), []));
  // deux semaines différentes : des parcours exécutés différents (contournements, retours)
  const counts = weeks.map((w) => routeFeatures(model.g, weekRun(model, id, at("10:00"), [], w.weeksAgo)!).length);
  assert.ok(new Set(counts).size > 1, counts.join(","));
});

test("setRoute : un tracé par pas roulé (service ou à vide), aucun pour un arrêt ; null efface", () => {
  const f = fakeMap();
  applyCollecteLayers(f.map);
  const run = liveRun(model, "mar-ord-3", at("10:00"), []);
  setRoute(f.map, model.g, run);
  const feats = f.features("cl-route");
  assert.equal(feats.length, run.legs.filter((l) => !l.halt).length);
  assert.ok(feats.some((x) => x.properties.serving === true) && feats.some((x) => x.properties.serving === false));
  // rues du jour atténuées pendant le tracé, rendues ensuite
  assert.deepEqual(f.paints.at(-1), { layer: "cl-streets", prop: "line-opacity", value: 0.3 });
  setRoute(f.map, model.g, null);
  assert.equal(f.features("cl-route").length, 0);
  assert.notEqual(f.paints.at(-1)!.value, 0.3);
});

test("endLabel : la fin affichée moins le plan affiché donne l'écart affiché (minute supérieure)", async () => {
  const { endLabel } = await import("../src/client/territoire/modules/collecte/live");
  const { gapLabel } = await import("../src/lib/collecte/alerts");
  const x = { planEnd: at("14:16") + 30_000, lateMin: 12.9, end: at("14:16") + 30_000 + 12.9 * 60_000 } as Parameters<typeof endLabel>[0];
  assert.equal(gapLabel(x.lateMin), "+13 min");
  assert.equal(endLabel(x), "14 h 29");
  assert.equal(endLabel({ ...x, lateMin: 0, end: at("14:16") + 30_000 }), "14 h 16");
});

test("pickCards : un camion en retard passe juste après la sélectionnée, avant l'hystérésis et la distance (C14)", () => {
  const a = cand("a", 700, 360);
  const b = { ...cand("b", 760, 370), late: true }; // recouvre a, plus loin du centre, en retard
  const c = cand("c", 500, 200);
  assert.deepEqual(pickCards([a, b, c], { selected: null, free: FREE_AREA }), ["b", "c"]);
  assert.deepEqual(pickCards([a, b, c], { selected: null, free: FREE_AREA, prev: ["a"] }), ["b", "c"]);
  // la sélectionnée reste première
  assert.deepEqual(pickCards([a, b, c], { selected: "a", free: FREE_AREA }), ["a", "c"]);
  // en retard mais hors de la zone libre : pas montée
  assert.deepEqual(pickCards([a, { ...cand("b", 760, 860), late: true }], { selected: null, free: FREE_AREA }), ["a"]);
});

test("caméra sur un camion : une seule animation en attente, annulée au démontage ou sur une carte retirée (N5)", async () => {
  const { cancelToTruck, toTruck } = await import("../src/client/territoire/modules/collecte/camera");
  const g = globalThis as unknown as Record<string, unknown>;
  const saved = { raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame, doc: g.document };
  let next = 1;
  const queue = new Map<number, () => void>();
  g.requestAnimationFrame = (cb: () => void) => (queue.set(next, cb), next++);
  g.cancelAnimationFrame = (id: number) => void queue.delete(id);
  g.document = { querySelector: () => null };
  const frame = () => {
    const due = [...queue.entries()];
    queue.clear();
    for (const [, cb] of due) cb();
  };
  try {
    const eases: unknown[] = [];
    const fake = () => {
      const c = { clientWidth: 1440, clientHeight: 860, getBoundingClientRect: () => ({ left: 0, top: 0, right: 1440, bottom: 860, width: 1440, height: 860 }) };
      return { _removed: false, getContainer: () => c, getZoom: () => 12, easeTo: (o: { center: unknown }) => void eases.push(o.center) };
    };
    type M = Parameters<typeof toTruck>[0];
    // deux images plus tard, une animation
    const map = fake();
    toTruck(map as unknown as M, [1, 1]);
    frame();
    frame();
    assert.deepEqual(eases, [[1, 1]]);
    // resélection rapide : seule la dernière part, même entre la première et la seconde image
    eases.length = 0;
    toTruck(map as unknown as M, [2, 2]);
    toTruck(map as unknown as M, [3, 3]);
    frame();
    toTruck(map as unknown as M, [4, 4]);
    frame();
    frame();
    assert.deepEqual(eases, [[4, 4]]);
    // démontage du module : l'animation en attente est annulée
    eases.length = 0;
    toTruck(map as unknown as M, [5, 5]);
    frame();
    cancelToTruck(map as unknown as M);
    frame();
    assert.deepEqual(eases, []);
    assert.equal(queue.size, 0);
    // carte retirée entre-temps : rien
    toTruck(map as unknown as M, [6, 6]);
    map._removed = true;
    frame();
    frame();
    assert.deepEqual(eases, []);
  } finally {
    g.requestAnimationFrame = saved.raf;
    g.cancelAnimationFrame = saved.caf;
    g.document = saved.doc;
  }
});
