import assert from "node:assert/strict";
import { test } from "node:test";
import type { RincageData } from "../src/client/aqueduc/rincage/data";
import { FLUSH_LAYERS, removeFlushLayers, setFlushPreview, setFlushStates, type FlushMap } from "../src/client/aqueduc/rincage/layers";
import { loadRincage } from "../src/client/aqueduc/rincage/data";
import { cancelFlush, draftPlan, effectiveStart, framer, pickKey, planFlush, planSummary, previewKey, rincageStore, shownPlan, type RincageState } from "../src/client/aqueduc/rincage/state";
import { territoireStore } from "../src/client/territoire/store";
import { indexNetwork } from "../src/client/aqueduc/net";
import type { NetworkData } from "../src/client/aqueduc/pipes";
import type { FlushCampaign } from "../src/lib/aqueduc/rincage";
import type { FlushPlan, FlushPlanStep } from "../src/lib/aqueduc/rincagePlan";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { atHour, type EnvAction } from "../src/lib/territoire/day";

/** Carte factice : sources, couches et feature-states en mémoire. */
function fakeMap() {
  const sources = new Map<string, { data: unknown; setData(d: unknown): void }>();
  const layers: { id: string; spec: Record<string, unknown> }[] = [];
  const states = new Map<string, Record<string, unknown>>();
  const map = {
    addSource: (id: string, spec: { data: unknown }) => {
      const src = { data: spec.data, setData: (d: unknown) => void (src.data = d) };
      sources.set(id, src);
    },
    getSource: (id: string) => sources.get(id),
    removeSource: (id: string) => void sources.delete(id),
    addLayer: (spec: { id: string }) => void layers.push({ id: spec.id, spec }),
    getLayer: (id: string) => layers.find((l) => l.id === id),
    removeLayer: (id: string) => void layers.splice(layers.findIndex((l) => l.id === id), 1),
    setFeatureState: (f: { source: string; id: string | number }, st: Record<string, unknown>) => {
      const k = `${f.source}/${f.id}`;
      states.set(k, { ...states.get(k), ...st });
    },
    removeFeatureState: (f: { source: string; id?: string | number }) => {
      for (const k of [...states.keys()]) if (f.id === undefined ? k.startsWith(`${f.source}/`) : k === `${f.source}/${f.id}`) states.delete(k);
    },
  } as unknown as FlushMap;
  return { map, sources, layers, states };
}

/** Réseau de 6 tronçons en ligne : la géométrie de chacun est [i, i+1]. */
const net = indexNetwork({
  segments: {
    type: "FeatureCollection",
    features: Array.from({ length: 6 }, (_, i) => ({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [-72.54 + i * 0.001, 46.34],
          [-72.54 + (i + 1) * 0.001, 46.34],
        ],
      },
      properties: { i, id: `S${i}`, d: 150, m: "fonte-ductile", y: 1980, c: "distribution", s: "centre-ville", l: 80, b: 0 },
    })),
  },
  sensors: [],
  sectors: [],
  valves: [],
  demoSegments: [],
  extraTags: [],
} as unknown as NetworkData);

const step = (k: number, segs: number[], valves: string[]): FlushPlanStep => ({
  t0: k * 1_800_000,
  t1: (k + 1) * 1_800_000,
  hydrant: `P-${k}`,
  at: [-72.53 + k * 0.001, 46.341],
  prev: [-72.53, 46.341],
  valves,
  segs,
  drop: false,
  conflict: false,
  velocity: 1.5,
  flowLs: 26.5,
  volumeM3: 3,
  unvalved: 0,
});

const PLAN: FlushPlan = {
  sectorId: "centre-ville",
  sectorName: "Centre-ville",
  tranche: 0,
  tranches: 1,
  start: 0,
  end: 5_400_000,
  addresses: 12,
  noticeEnd: 12_600_000,
  steps: [step(0, [0, 1], ["V-1", "V-2"]), step(1, [2, 3], ["V-2"]), step(2, [4, 5], [])],
};
const VALVES: Record<string, [number, number]> = { "V-1": [-72.535, 46.339], "V-2": [-72.534, 46.339] };

test("setFlushPreview : une ligne par conduite de chaque étape, avec son rang ; poteaux numérotés et vannes", () => {
  const { map, sources, layers } = fakeMap();
  setFlushPreview(map, net, PLAN, VALVES);
  const pipes = sources.get("aq-flush-pipes")!.data as { features: { id: number; properties: { step: number }; geometry: { coordinates: number[][] } }[] };
  assert.deepEqual(
    pipes.features.map((f) => [f.id, f.properties.step]),
    [
      [0, 0],
      [1, 0],
      [2, 1],
      [3, 1],
      [4, 2],
      [5, 2],
    ],
  );
  assert.deepEqual(pipes.features[2].geometry.coordinates, net.data.segments.features[2].geometry.coordinates);
  const points = sources.get("aq-flush-points")!.data as { features: { properties: { id: string; kind: string; step: number; n: string } }[] };
  assert.deepEqual(
    points.features.map((f) => f.properties),
    [
      { id: "v:V-1", kind: "vanne", step: 0, n: "" },
      { id: "v:V-2", kind: "vanne", step: 0, n: "" },
      { id: "h:P-0", kind: "poteau", step: 0, n: "1" },
      { id: "h:P-1", kind: "poteau", step: 1, n: "2" },
      { id: "h:P-2", kind: "poteau", step: 2, n: "3" },
    ],
  );
  assert.ok(layers.every((l) => l.id.startsWith("aq-flush-")));
  assert.deepEqual(layers.map((l) => l.id).sort(), [...FLUSH_LAYERS].sort());

  // un autre plan remplace les données, sans doubler les couches
  setFlushPreview(map, net, { ...PLAN, steps: PLAN.steps.slice(0, 1) }, VALVES);
  assert.equal((sources.get("aq-flush-pipes")!.data as { features: unknown[] }).features.length, 2);
  assert.equal(layers.length, FLUSH_LAYERS.length);
  // null : plus rien
  setFlushPreview(map, net, null, VALVES);
  assert.equal(layers.length, 0);
  assert.equal(sources.size, 0);
});

test("setFlushStates : étape en cours mise en évidence, étapes finies atténuées, vannes fermées et poteau ouvert", () => {
  const { map, states } = fakeMap();
  setFlushPreview(map, net, PLAN, VALVES);
  setFlushStates(map, { phase: "rincage", step: 1, crew: PLAN.steps[1].at, closed: ["V-2"], open: "P-1" });
  const st = (src: string, id: string | number) => states.get(`aq-flush-${src}/${id}`) ?? {};
  assert.deepEqual([st("pipes", 0), st("pipes", 1)].map((s) => [!!s.fait, !!s.cur]), [
    [true, false],
    [true, false],
  ]);
  assert.deepEqual([st("pipes", 2), st("pipes", 3)].map((s) => [!!s.fait, !!s.cur]), [
    [false, true],
    [false, true],
  ]);
  assert.deepEqual([st("pipes", 4), st("pipes", 5)].map((s) => [!!s.fait, !!s.cur]), [
    [false, false],
    [false, false],
  ]);
  assert.equal(st("points", "v:V-2").fermee, true);
  assert.ok(!st("points", "v:V-1").fermee);
  assert.equal(st("points", "h:P-1").ouvert, true);

  // fini : tout est atténué, rien d'ouvert ni de fermé
  setFlushStates(map, { phase: "fini", step: null, crew: null, closed: [], open: null });
  assert.ok([0, 1, 2, 3, 4, 5].every((i) => st("pipes", i).fait === true && !st("pipes", i).cur));
  assert.ok(!st("points", "v:V-2").fermee && !st("points", "h:P-1").ouvert);

  // annulé ou aucun état : retour à l'aperçu
  setFlushStates(map, null);
  assert.ok([0, 1, 2, 3, 4, 5].every((i) => !st("pipes", i).fait && !st("pipes", i).cur));
});

test("removeFlushLayers : aucune couche ni source aq-flush-* ne reste ; sans effet sur une carte vide", () => {
  const { map, sources, layers } = fakeMap();
  removeFlushLayers(map);
  setFlushPreview(map, net, PLAN, VALVES);
  removeFlushLayers(map);
  assert.equal(layers.filter((l) => l.id.startsWith("aq-flush-")).length, 0);
  assert.equal([...sources.keys()].filter((k) => k.startsWith("aq-flush-")).length, 0);
  // un état après le retrait ne casse rien
  setFlushStates(map, { phase: "rincage", step: 0, crew: null, closed: ["V-1"], open: "P-0" });
});

// --- état de la section : départ retenu, plan montré, résumé ---

const at = (hhmm: string) => atHour(SCENARIO_DAY, hhmm);
const CAMPAIGN: FlushCampaign = {
  sectorId: "centre-ville",
  sectorName: "Centre-ville",
  steps: [0, 1, 2].map((k) => ({ hydrant: `P-${k}`, at: [-72.53, 46.34], segs: [k], valves: [], unvalved: k === 1 ? 1 : 0, volumeM3: 1, flowLs: 20, velocity: 1.5, flushMin: 15, drop: false, addresses: 5 })),
  tranches: [
    [0, 2],
    [2, 3],
  ],
  unflushed: 4,
  lengthM: 2500,
  unflushedM: 900,
};
const DATA: RincageData = { campaigns: [CAMPAIGN], valves: {}, breakSegs: new Set() };
const S: RincageState = { open: true, sectorId: "centre-ville", tranche: 1, start: null, step: null };

test("effectiveStart : proposition par défaut, choix du visiteur gardé dans les bornes de la journée", () => {
  assert.equal(effectiveStart({ start: null }, at("13:20")), at("14:00"));
  assert.equal(effectiveStart({ start: at("18:45") }, at("13:20")), at("18:45"));
  // un départ passé devient maintenant (à la minute), jamais refusé
  assert.equal(effectiveStart({ start: at("10:00") }, at("13:20")), at("13:20"));
  assert.equal(effectiveStart({ start: at("23:30") }, at("13:20")), at("23:00"));
});

test("draftPlan et shownPlan : brouillon de la tranche choisie ; le plan planifié l'emporte ; annulé, plus rien", () => {
  const d = draftPlan(DATA, S, at("13:20"))!;
  assert.equal(d.tranche, 1);
  assert.equal(d.start, at("14:00"));
  assert.equal(draftPlan(null, S, at("13:20")), null);
  assert.equal(shownPlan(DATA, S, at("13:20"), [])?.f, null);
  assert.equal(shownPlan(DATA, { ...S, open: false }, at("13:20"), []), null);
  const planned: EnvAction[] = [{ at: at("13:25"), kind: "rincage", plan: draftPlan(DATA, { ...S, tranche: 0 }, at("13:25"))! }];
  const v = shownPlan(DATA, S, at("13:30"), planned)!;
  assert.equal(v.plan.tranche, 0);
  assert.ok(v.f !== null);
  // section fermée : le plan planifié reste montré ; annulé : rien, sauf le brouillon si la section est ouverte
  assert.ok(shownPlan(DATA, { ...S, open: false }, at("13:30"), planned)?.f);
  const cancelled: EnvAction[] = [...planned, { at: at("13:40"), kind: "rincage-annule" }];
  assert.equal(shownPlan(DATA, { ...S, open: false }, at("13:45"), cancelled), null);
  assert.equal(shownPlan(DATA, S, at("13:45"), cancelled)?.f, null);
});

test("planSummary : étapes, durée, eau évacuée (débit × rinçage), étapes sans vanne, couverture du secteur", () => {
  const p = draftPlan(DATA, { ...S, tranche: 0 }, at("13:20"))!;
  const sum = planSummary(p, CAMPAIGN);
  assert.equal(sum.steps, 2);
  assert.equal(sum.durationMs, 2 * 30 * 60_000);
  assert.ok(Math.abs(sum.waterM3 - 2 * ((20 * 15 * 60) / 1000)) < 1e-9);
  assert.equal(sum.addresses, 10);
  assert.equal(sum.unvalvedSteps, 1);
  assert.deepEqual([sum.flushedM, sum.lengthM], [1600, 2500]);
});

// --- corrections de la planification (P39) ---

test("framer : le choix en cours au montage n'est pas recadré (la caméra d'arrivée ou l'élément mis en avant l'emporte) ; un nouveau choix l'est une fois", () => {
  const atMount = pickKey(S);
  assert.equal(atMount, "centre-ville|1");
  const should = framer(atMount);
  assert.equal(should(atMount, true), false);
  assert.equal(should("centre-ville|0", true), true);
  assert.equal(should("centre-ville|0", true), false);
  // section fermée puis rouverte : on recadre, dès que la tranche est montrable
  assert.equal(should(pickKey({ ...S, open: false }), false), false);
  assert.equal(should("centre-ville|0", false), false);
  assert.equal(should("centre-ville|0", true), true);
});

test("previewKey : le brouillon ne change pas de clé quand le départ retenu suit l'horloge ; il change avec le départ choisi ; un plan planifié est sa propre clé", () => {
  const a = shownPlan(DATA, S, at("13:20"), [])!;
  const b = shownPlan(DATA, { ...S, start: at("10:00") }, at("13:21"), [])!;
  // le départ retenu a bougé (maintenant, à la minute) : même tranche, même aperçu
  assert.notEqual(b.plan.start, shownPlan(DATA, { ...S, start: at("10:00") }, at("13:22"), [])!.plan.start);
  assert.equal(previewKey(b, { ...S, start: at("10:00") }, true), previewKey(shownPlan(DATA, { ...S, start: at("10:00") }, at("13:22"), [])!, { ...S, start: at("10:00") }, true));
  assert.notEqual(previewKey(a, S, true), previewKey(b, { ...S, start: at("10:00") }, true));
  assert.notEqual(previewKey(a, S, true), previewKey(a, S, false));
  assert.equal(previewKey(null, S, true), null);
  const plan = draftPlan(DATA, S, at("13:20"))!;
  const f = { plan, plannedAt: at("13:20"), cancelledAt: null };
  assert.equal(previewKey({ plan, f }, S, true), plan);
});

test("planFlush et cancelFlush : posent l'action et effacent l'étape mise en avant", () => {
  const plan = draftPlan(DATA, S, at("13:20"))!;
  const clock = territoireStore.getState().clock;
  territoireStore.setState({ clock: { t0: at("13:20"), speed: 1, startedAt: Date.now() }, actions: [] });
  try {
    rincageStore.setState({ step: 3 });
    planFlush(plan);
    assert.equal(rincageStore.getState().step, null);
    assert.equal(territoireStore.getState().actions.at(-1)?.kind, "rincage");
    rincageStore.setState({ step: 1 });
    cancelFlush();
    assert.equal(rincageStore.getState().step, null);
    assert.equal(territoireStore.getState().actions.at(-1)?.kind, "rincage-annule");
  } finally {
    territoireStore.setState({ clock, actions: [] });
    rincageStore.setState({ step: null });
  }
});

test("loadRincage : un échec du réseau (hors HTTP) donne un message en français", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  try {
    await assert.rejects(loadRincage(), (e: Error) => {
      assert.doesNotMatch(e.message, /Failed to fetch/);
      assert.match(e.message, /^Les campagnes de rinçage n'ont pas pu être chargées/);
      return true;
    });
  } finally {
    globalThis.fetch = real;
  }
});

test("loadRincage : les trois échecs (réseau, HTTP, réponse illisible) annoncent le même nouvel essai dans 30 s", async () => {
  const real = globalThis.fetch;
  const realNow = Date.now;
  // chaque échec est gardé 30 s : on avance l'horloge entre deux essais
  let now = realNow() + 60_000;
  Date.now = () => now;
  const failures: Array<() => Promise<Response>> = [
    async () => {
      throw new TypeError("Failed to fetch");
    },
    async () => new Response("indisponible", { status: 503 }),
    async () => new Response("<html>", { status: 200 }),
  ];
  try {
    const messages: string[] = [];
    for (const fail of failures) {
      now += 31_000;
      globalThis.fetch = fail as typeof fetch;
      await loadRincage().catch((e: Error) => messages.push(e.message));
    }
    assert.deepEqual(messages, [
      "Les campagnes de rinçage n'ont pas pu être chargées (réseau indisponible). Nouvel essai possible dans 30 s.",
      "Les campagnes de rinçage n'ont pas pu être chargées (HTTP 503). Nouvel essai possible dans 30 s.",
      "Les campagnes de rinçage n'ont pas pu être chargées (réponse illisible). Nouvel essai possible dans 30 s.",
    ]);
  } finally {
    globalThis.fetch = real;
    Date.now = realNow;
  }
});
