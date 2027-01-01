import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { DATA_BUDGETS_GZIP } from "../src/lib/territoire/budgets";
import { GET as getRincageRoute } from "../src/app/api/aqueduc/rincage/route";
import { CITY } from "../src/lib/aqueduc/city";
import { distancesFrom } from "../src/lib/aqueduc/graph";
import { decodeNetwork, type Network, type PipeClass, type RawNetwork } from "../src/lib/aqueduc/network";
import { DEMO_FLUSH_PIPE, flushCampaign, flushSequence, indexRincage, RINCAGE, tranches, type FlushCampaign, type FlushStep } from "../src/lib/aqueduc/rincage";
import type { RawRincage } from "../src/lib/aqueduc/rincageData";
import { planNotes, schedule } from "../src/lib/aqueduc/rincagePlan";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { atHour } from "../src/lib/territoire/day";
import { getModel, getRincage } from "../src/server/aqueduc";

// --- réseaux synthétiques ---

type SegDef = [id: string, a: number, b: number, diameter: number, cls: PipeClass, length: number];

/** Réseau brut : nœuds posés en ligne (la géométrie ne sert qu'à la position des poteaux). */
function rawNetwork(nodes: string[], segs: SegDef[]): RawNetwork {
  const at = (i: number) => [-72.5 + i * 0.001, 46.3 + (i % 3) * 0.001];
  return {
    v: 1,
    source: "test",
    license: "CC-BY 4.0",
    extractedAt: "2026-12-31",
    nodes,
    segs: segs.map(([id, a, b, d, cls, len]) => [id, a, b, d, "fonte-ductile", 1980, cls, len, [...at(a), ...at(b)]]),
  };
}

/**
 * Réseau 1 : une source, une amenée, une maîtresse de 200 mm en 4 tronçons, deux branches de 150 mm,
 * 4 poteaux (dont deux au même nœud), 5 vannes.
 *
 *   RSV-1 ─A0─ N1 ─M1─ N2 ─M2─ N3 ─M3─ N4 ─M4─ N5 ─(P-D)
 *                      │ (P-A)  │
 *                      B1 300 m B2 40 m ─ N9 ─B2b─ N13      (V-3 sur B2b en N9)
 *                      │
 *                      N6 (P-B, P-C) ─B1b 100 m─ N7 ─B1c 100 m─ N14   (V-4 sur B1c en N14 : à 200 m)
 */
const NODES_1 = ["RSV-1", "N1", "N2", "N3", "N4", "N5", "N6", "N7", "P-B", "N9", "P-C", "P-D", "P-A", "N13", "N14"];
const SEGS_1: SegDef[] = [
  ["A0", 0, 1, 300, "amenee", 50],
  ["M1", 1, 2, 200, "maitresse", 150],
  ["M2", 2, 3, 200, "maitresse", 150],
  ["M3", 3, 4, 200, "maitresse", 150],
  ["M4", 4, 5, 200, "maitresse", 150],
  ["B1", 2, 6, 150, "distribution", 300],
  ["B1b", 6, 7, 150, "distribution", 100],
  ["B1c", 7, 14, 150, "distribution", 100],
  ["B2", 3, 9, 150, "distribution", 40],
  ["B2b", 9, 13, 150, "distribution", 60],
  ["L-A", 2, 12, 150, "branchement", 5],
  ["L-B", 6, 8, 150, "branchement", 5],
  ["L-C", 6, 10, 150, "branchement", 5],
  ["L-D", 5, 11, 150, "branchement", 5],
];
const RINCAGE_1: RawRincage = {
  v: 1,
  extractedAt: "2026-12-31",
  valves: [
    ["V-1", "M2", "N2", 200],
    ["V-2", "B1", "N2", 150],
    ["V-3", "B2b", "N9", 150],
    ["V-4", "B1c", "N14", 150],
    ["V-5", "M2", "N3", 200],
  ],
  hydrants: ["P-A", "P-B", "P-C", "P-D"],
  adr: SEGS_1.map(([id]) => ({ M1: 4, M2: 3, M3: 2, M4: 1, B1: 10 })[id] ?? 0),
};

/** Réseau 2 : une conduite de 300 mm alimentée par une de 150 mm. */
const NODES_2 = ["RSV-2", "X1", "P-E", "X3", "X4", "P-F"];
const SEGS_2: SegDef[] = [
  ["F", 0, 1, 150, "distribution", 100],
  ["L-E", 1, 2, 150, "branchement", 5],
  ["G1", 1, 3, 300, "maitresse", 100],
  ["G2", 3, 4, 300, "maitresse", 100],
  ["L-F", 4, 5, 150, "branchement", 5],
];
const RINCAGE_2: RawRincage = { v: 1, extractedAt: "2026-12-31", valves: [], hydrants: ["P-E", "P-F"], adr: SEGS_2.map(() => 0) };

interface Case {
  n: Network;
  dist: Float64Array;
  seq: ReturnType<typeof flushSequence>;
  seg: (id: string) => number;
  node: (id: string) => number;
}

function run(nodes: string[], segs: SegDef[], rr: RawRincage): Case {
  const n = decodeNetwork(rawNetwork(nodes, segs));
  const dist = distancesFrom(n, n.sources);
  const ri = indexRincage(n, rr);
  const seq = flushSequence(n, dist, n.segments.map((s) => s.idx), ri);
  return { n, dist, seq, seg: (id) => n.byId.get(id)!, node: (id) => n.nodes.indexOf(id) };
}

const c1 = run(NODES_1, SEGS_1, RINCAGE_1);
const c2 = run(NODES_2, SEGS_2, RINCAGE_2);
const isMain = (n: Network, si: number) => n.segments[si].cls === "distribution" || n.segments[si].cls === "maitresse";
const ids = (c: Case, segs: number[]) => segs.map((si) => c.n.segments[si].id);
const other = (n: Network, si: number, node: number) => (n.segments[si].a === node ? n.segments[si].b : n.segments[si].a);

/** Parcours d'une étape : tronçons rincés (sans le branchement), nœud de départ et nœuds traversés. */
function walk(c: Case, step: FlushStep, known: Set<number>, entry: number): { run: number[]; start: number; nodes: number[] } {
  const run = step.segs.slice(0, -1);
  const lead = step.segs[step.segs.length - 1];
  assert.equal(c.n.segments[lead].cls, "branchement", `${step.hydrant} : le dernier tronçon est le branchement`);
  const hydrant = c.node(step.hydrant);
  const main = other(c.n, lead, hydrant);
  // le départ est l'extrémité du premier tronçon qui n'est pas partagée avec le suivant
  const first = c.n.segments[run[0]];
  let start: number;
  if (run.length > 1) {
    const next = c.n.segments[run[1]];
    start = first.a === next.a || first.a === next.b ? first.b : first.a;
  } else start = first.a === main ? first.b : first.a;
  const nodes = [start];
  for (const si of run) {
    const u = nodes[nodes.length - 1];
    assert.ok(c.n.segments[si].a === u || c.n.segments[si].b === u, `${step.hydrant} : ${c.n.segments[si].id} prolonge le parcours`);
    nodes.push(other(c.n, si, u));
  }
  assert.equal(nodes[nodes.length - 1], main, `${step.hydrant} : le parcours finit au nœud du poteau`);
  assert.ok(start === entry || known.has(start), `${step.hydrant} : départ à l'entrée ou sur une étape précédente`);
  return { run, start, nodes };
}

/** Plus courte distance (m) d'un nœud de `from` au nœud `to`, par les conduites G hors `blocked`. */
function reach(c: Case, from: number[], to: number, blocked: Set<number>): number {
  const d = new Map<number, number>(from.map((u) => [u, 0]));
  const queue = [...from];
  while (queue.length) {
    queue.sort((x, y) => d.get(x)! - d.get(y)!);
    const u = queue.shift()!;
    for (const si of c.n.adj[u]) {
      if (!isMain(c.n, si) || blocked.has(si)) continue;
      const v = other(c.n, si, u);
      const nd = d.get(u)! + c.n.segments[si].length;
      if (nd < (d.get(v) ?? Infinity)) {
        d.set(v, nd);
        queue.push(v);
      }
    }
  }
  return d.get(to) ?? Infinity;
}

// --- séquence ---

test("séquence : P-A, P-B puis P-D ; P-C, au chemin déjà propre, ne fait pas d'étape", () => {
  assert.deepEqual(
    c1.seq.steps.map((s) => s.hydrant),
    ["P-A", "P-B", "P-D"],
  );
  assert.deepEqual(ids(c1, c1.seq.steps[0].segs), ["M1", "L-A"]);
  assert.deepEqual(ids(c1, c1.seq.steps[1].segs), ["B1", "L-B"]);
  assert.deepEqual(ids(c1, c1.seq.steps[2].segs), ["M2", "M3", "M4", "L-D"]);
});

test("séquence : unidirectionnelle, depuis l'entrée ou un nœud déjà rincé, jusqu'au poteau", () => {
  for (const c of [c1, c2]) {
    const entry = c.node(c === c1 ? "N1" : "RSV-2");
    const known = new Set<number>();
    for (const step of c.seq.steps) {
      const { nodes } = walk(c, step, known, entry);
      for (const u of nodes) known.add(u);
    }
  }
});

test("séquence : profondeur du poteau non décroissante dans une composante", () => {
  const depth = distancesFrom(c1.n, [c1.node("N1")]);
  const d = c1.seq.steps.map((s) => depth[other(c1.n, s.segs[s.segs.length - 1], c1.node(s.hydrant))]);
  for (let i = 1; i < d.length; i++) assert.ok(d[i] >= d[i - 1], `${d}`);
});

test("séquence : composantes dans l'ordre de la distance de leur entrée", () => {
  // les deux réseaux réunis : l'entrée du réseau 2 est la source (0 m), celle du réseau 1 est à 50 m
  const k = NODES_2.length;
  const nodes = [...NODES_2, ...NODES_1];
  const segs: SegDef[] = [...SEGS_2, ...SEGS_1.map(([id, a, b, d, cls, len]): SegDef => [id, a + k, b + k, d, cls, len])];
  const rr: RawRincage = { ...RINCAGE_1, hydrants: [...RINCAGE_2.hydrants, ...RINCAGE_1.hydrants], adr: [...RINCAGE_2.adr, ...RINCAGE_1.adr] };
  const c = run(nodes, segs, rr);
  assert.deepEqual(
    c.seq.steps.map((s) => s.hydrant),
    ["P-E", "P-F", "P-A", "P-B", "P-D"],
  );
});

test("séquence : aucune conduite de distribution ou maîtresse dans deux étapes", () => {
  for (const c of [c1, c2]) {
    const seen = new Set<number>();
    for (const s of c.seq.steps)
      for (const si of s.segs) {
        if (!isMain(c.n, si)) continue;
        assert.ok(!seen.has(si), `${c.n.segments[si].id} rincée deux fois`);
        seen.add(si);
      }
  }
});

test("vannes : jamais sur le parcours ni sur une conduite propre ; au nœud du parcours ou à moins de 150 m au-delà (P9)", () => {
  const valveSeg = new Map(RINCAGE_1.valves.map(([label, pipe, node]) => [label, { seg: c1.seg(pipe), node: c1.node(node) }]));
  const clean = new Set<number>();
  const known = new Set<number>();
  for (const step of c1.seq.steps) {
    const { run, nodes } = walk(c1, step, known, c1.node("N1"));
    const blocked = new Set([...run, ...clean]);
    for (const label of step.valves) {
      const v = valveSeg.get(label)!;
      assert.ok(!blocked.has(v.seg), `${step.hydrant} : ${label} sur le parcours ou une conduite propre`);
      const d = reach(c1, nodes, v.node, blocked);
      assert.ok(d <= RINCAGE.valveSearchM, `${step.hydrant} : ${label} à ${d} m du parcours`);
    }
    for (const si of run) clean.add(si);
    for (const u of nodes) known.add(u);
  }
  assert.deepEqual(
    c1.seq.steps.map((s) => s.valves),
    [["V-1", "V-2"], ["V-1"], ["V-3"]],
  );
});

test("vannes : une branche sans vanne à moins de 150 m compte dans unvalved", () => {
  assert.deepEqual(
    c1.seq.steps.map((s) => s.unvalved),
    [0, 1, 0],
  );
});

test("non rincé : le cul-de-sac après le dernier poteau et la branche sans poteau", () => {
  assert.equal(c1.seq.unflushed, 4); // B1b, B1c, B2, B2b
  const flushed = new Set(c1.seq.steps.flatMap((s) => s.segs));
  for (const id of ["B1b", "B1c", "B2", "B2b"]) assert.ok(!flushed.has(c1.seg(id)), id);
  assert.equal(c2.seq.unflushed, 0);
});

test("hydraulique : 150 mm, durée = 3 volumes au débit de 1,5 m/s", () => {
  const s = c1.seq.steps[1]; // B1, 150 mm, 300 m
  const A = Math.PI * (150 / 2000) ** 2;
  const Q = 1.5 * A * 1000;
  const V = A * 300;
  assert.ok(Math.abs(s.flowLs - Q) < 1e-9);
  assert.ok(Math.abs(s.velocity - 1.5) < 1e-9);
  assert.ok(Math.abs(s.volumeM3 - V) < 1e-9);
  assert.ok(Math.abs(s.flushMin - (3 * V * 1000) / Q / 60) < 1e-9);
  assert.ok(s.flushMin > RINCAGE.minFlushMin);
  assert.equal(s.addresses, 10);
  assert.equal(s.drop, false);
  // une étape courte dure au moins 5 min
  assert.equal(c1.seq.steps[0].flushMin, RINCAGE.minFlushMin);
});

test("hydraulique : 300 mm plafonné à 60 L/s, alimentée par 150 mm → baisse de pression", () => {
  const [first, big] = c2.seq.steps;
  assert.deepEqual(ids(c2, big.segs), ["G1", "G2", "L-F"]);
  assert.equal(big.flowLs, RINCAGE.hydrantMaxLs);
  assert.ok(big.velocity < RINCAGE.targetVelocity);
  assert.equal(big.drop, true);
  assert.equal(first.drop, false);
  assert.ok(Math.abs(first.velocity - 1.5) < 1e-9);
});

test("poteau : position du nœud du poteau", () => {
  const s = c1.seq.steps[0];
  const lead = c1.n.segments[c1.seg("L-A")];
  assert.deepEqual(s.at, [lead.coords[2], lead.coords[3]]);
});

// --- P32 : isolation et alimentation au bord du secteur ---

test("isolation : une conduite d'un secteur voisin au nœud du parcours est fermée aussi (P32 a)", () => {
  // B2 et B2b n'appartiennent pas au secteur : B2 touche N3, nœud du parcours de P-D
  const segs = c1.n.segments.map((s) => s.idx).filter((si) => !["B2", "B2b"].includes(c1.n.segments[si].id));
  const seq = flushSequence(c1.n, c1.dist, segs, indexRincage(c1.n, RINCAGE_1));
  assert.deepEqual(
    seq.steps.map((s) => s.hydrant),
    ["P-A", "P-B", "P-D"],
  );
  assert.deepEqual(seq.steps[2].valves, ["V-3"]);
  assert.equal(seq.steps[2].unvalved, 0);
});

test("alimentation : à l'entrée d'une composante, la conduite qui la relie à la source (P32 b)", () => {
  // F (150 mm) est d'un secteur voisin : la composante G1-G2 (300 mm) entre en X1, alimentée par F
  const segs = c2.n.segments.map((s) => s.idx).filter((si) => !["F", "L-E"].includes(c2.n.segments[si].id));
  const seq = flushSequence(c2.n, c2.dist, segs, indexRincage(c2.n, RINCAGE_2));
  assert.equal(seq.steps.length, 1);
  assert.equal(seq.steps[0].flowLs, RINCAGE.hydrantMaxLs);
  assert.equal(seq.steps[0].drop, true, "60 L/s dans F (150 mm) dépasse 2,4 m/s");
  // l'alimentation n'est jamais fermée : F n'a pas de vanne, et ne compte pas comme branche sans vanne
  assert.deepEqual(seq.steps[0].valves, []);
  assert.equal(seq.steps[0].unvalved, 0);
});

test("vannes : une corde aux deux bouts sur le parcours ne compte qu'une fois", () => {
  const segs: SegDef[] = [...SEGS_2, ["C", 1, 3, 150, "distribution", 150]];
  const c = run(NODES_2, segs, { ...RINCAGE_2, adr: segs.map(() => 0) });
  assert.deepEqual(ids(c, c.seq.steps[1].segs), ["G1", "G2", "L-F"]);
  assert.equal(c.seq.steps[1].unvalved, 1);
});

test("campagne : longueur des conduites du secteur et longueur non rincée", () => {
  // réseau 1 : 4 × 150 + 300 + 100 + 100 + 40 + 60 m ; B1b, B1c, B2, B2b non rincées
  assert.equal(c1.seq.lengthM, 1200);
  assert.equal(c1.seq.unflushedM, 300);
  assert.equal(c2.seq.unflushedM, 0);
});

// --- tranches ---

function checkTranches(steps: FlushStep[], tr: [number, number][]) {
  assert.ok(tr.length > 0);
  assert.equal(tr[0][0], 0);
  assert.equal(tr[tr.length - 1][1], steps.length);
  for (let i = 0; i < tr.length; i++) {
    const [from, to] = tr[i];
    assert.ok(to > from, "tranche non vide");
    if (i > 0) assert.equal(from, tr[i - 1][1], "tranches contiguës");
    const min = steps.slice(from, to).reduce((a, s) => a + RINCAGE.setupMin + s.flushMin, 0);
    assert.ok(to - from === 1 || min <= RINCAGE.trancheHours * 60, `tranche ${i} : ${min} min`);
  }
}

test("tranches : couvrent les étapes dans l'ordre, sans chevauchement, ≤ 6 h sauf une étape seule", () => {
  const mk = (flushMin: number) => ({ ...c1.seq.steps[0], flushMin });
  const steps = [mk(100), mk(200), mk(400), mk(5), mk(5)];
  const tr = tranches(steps);
  checkTranches(steps, tr);
  assert.deepEqual(tr, [
    [0, 2],
    [2, 3],
    [3, 5],
  ]);
  assert.deepEqual(tranches(steps, 1), [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 5],
  ]);
});

// --- données réelles ---

const m = getModel();
const ri = getRincage();
const rawRincage = JSON.parse(readFileSync("data/aqueduc/rincage.json", "utf8")) as RawRincage;
const centre: FlushCampaign = flushCampaign(m, ri, "centre-ville");

test("données réelles : la campagne du Centre-ville, poteaux et vannes réels", () => {
  console.log(
    `Centre-ville : ${centre.steps.length} étapes, ${centre.tranches.length} tranches, ${centre.unflushed} conduites non rincées, ` +
      `${centre.steps.reduce((a, s) => a + s.unvalved, 0)} branches sans vanne`,
  );
  assert.ok(centre.steps.length >= 50);
  assert.equal(centre.sectorName, "Centre-ville");
  const hydrants = new Set(rawRincage.hydrants);
  const valves = new Set(rawRincage.valves.map((v) => v[0]));
  for (const s of centre.steps) {
    assert.ok(hydrants.has(s.hydrant), s.hydrant);
    for (const v of s.valves) assert.ok(valves.has(v), v);
  }
  checkTranches(centre.steps, centre.tranches);
});

test("données réelles : la séquence du secteur du scénario rince la conduite du bris (P26)", () => {
  assert.equal(DEMO_FLUSH_PIPE, CITY.breakSegment);
  const pipe = m.network.byId.get(DEMO_FLUSH_PIPE)!;
  assert.equal(m.sectors[m.sectorOf[pipe]].id, "centre-ville");
  assert.ok(centre.steps.some((s) => s.segs.includes(pipe)));
});

test("route /api/aqueduc/rincage : 10 campagnes, vannes utilisées, tronçons du bris ; ≤ 0,5 Mo gzip avec rincage.json", async () => {
  const res = await getRincageRoute();
  assert.equal(res.headers.get("cache-control"), "public, max-age=86400");
  const text = await res.text();
  const body = JSON.parse(text) as { campaigns: FlushCampaign[]; valves: Record<string, [number, number]>; breakSegs: number[] };
  assert.deepEqual(
    body.campaigns.map((c) => c.sectorId),
    CITY.sectorSeeds.map((s) => s.id),
  );
  const used = new Set(body.campaigns.flatMap((c) => c.steps.flatMap((s) => s.valves)));
  assert.deepEqual(Object.keys(body.valves).sort(), [...used].sort());
  for (const [lng, lat] of Object.values(body.valves)) assert.ok(lng < -72 && lng > -73 && lat > 46 && lat < 47);
  assert.ok(body.breakSegs.includes(m.network.byId.get(CITY.breakSegment)!));
  // la tranche qui rince la conduite du bris, planifiée à 14 h, chevauche la panne
  const centreCampaign = body.campaigns[0];
  const k = centreCampaign.steps.findIndex((s) => s.segs.includes(m.network.byId.get(DEMO_FLUSH_PIPE)!));
  const tranche = centreCampaign.tranches.findIndex(([from, to]) => k >= from && k < to);
  const notes = planNotes(schedule(centreCampaign, tranche, atHour(SCENARIO_DAY, "14:00"), new Set(body.breakSegs)));
  assert.equal(notes.conflict?.proposeAt, atHour(SCENARIO_DAY, "18:45"));
  // flottants à 3 décimales au plus ; positions à 6 (P32 d)
  const decimals = (x: number) => (Number.isInteger(x) ? 0 : String(x).split(".")[1].length);
  for (const c of body.campaigns)
    for (const s of c.steps) {
      for (const x of [s.volumeM3, s.flowLs, s.velocity, s.flushMin]) assert.ok(decimals(x) <= 3, `${s.hydrant} : ${x}`);
      for (const x of s.at) assert.ok(decimals(x) <= 6, `${s.hydrant} : ${x}`);
    }
  for (const [lng, lat] of Object.values(body.valves)) assert.ok(decimals(lng) <= 6 && decimals(lat) <= 6);
  assert.ok(body.campaigns.every((c) => Number.isInteger(c.lengthM) && Number.isInteger(c.unflushedM) && c.unflushedM < c.lengthM));
  const gz = gzipSync(text).length + gzipSync(readFileSync("data/aqueduc/rincage.json")).length;
  console.log(`rinçage : réponse ${(text.length / 1000).toFixed(0)} ko brut, ${(gzipSync(text).length / 1000).toFixed(0)} ko gzip ; avec rincage.json ${(gz / 1000).toFixed(0)} ko gzip`);
  assert.ok(gz <= DATA_BUDGETS_GZIP.rincage, `${gz} octets gzip`);
});
