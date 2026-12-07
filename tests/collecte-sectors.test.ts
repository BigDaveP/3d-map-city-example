import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COSTS } from "../src/lib/collecte/costs";
import { decodeGraph, type RawRues } from "../src/lib/collecte/graph";
import { daySets, nearestNode, partition, residentialEdges, SITES } from "../src/lib/collecte/sectors";

const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
const g = decodeGraph(raw);
const bacs = (edges: number[]) => edges.reduce((s, e) => s + g.edges[e].bins[0] + g.edges[e].bins[1], 0);
const residentielles = g.edges.map((_, i) => i).filter((i) => g.edges[i].bins[0] + g.edges[i].bins[1] > 0);

/** Chaque arête résidentielle exactement une fois, et rien d'autre. */
function couvre(parts: number[][], attendu: number[]) {
  const vu = new Map<number, number>();
  for (const p of parts) for (const e of p) vu.set(e, (vu.get(e) ?? 0) + 1);
  assert.equal(vu.size, attendu.length);
  for (const e of attendu) assert.equal(vu.get(e), 1, `arête ${e}`);
}

function equilibre(parts: number[][], tol = 0.15) {
  const b = parts.map(bacs);
  const moyenne = b.reduce((s, v) => s + v, 0) / b.length;
  for (const v of b) assert.ok(Math.abs(v - moyenne) <= tol * moyenne, `${v} bacs contre une moyenne de ${moyenne.toFixed(0)} (${b.join(", ")})`);
}

test("arêtes résidentielles : celles qui ont des bacs", () => {
  assert.deepEqual(residentialEdges(g), residentielles);
});

for (const k of [5, 8, 40]) {
  test(`partition en ${k} secteurs : chaque rue résidentielle une fois, bacs à ±15 % de la moyenne`, () => {
    const parts = partition(g, k, 1);
    assert.equal(parts.length, k);
    couvre(parts, residentielles);
    equilibre(parts);
  });
}

test("partition : déterministe pour une graine, différente pour une autre", () => {
  assert.deepEqual(partition(g, 8, 3), partition(g, 8, 3));
  assert.notDeepEqual(partition(g, 8, 3), partition(g, 8, 4));
});

test("partition d'un sous-ensemble : ne sort pas du sous-ensemble", () => {
  const sous = partition(g, 5, 1)[2];
  const parts = partition(g, 4, 1, sous);
  couvre(parts, [...sous].sort((a, b) => a - b));
  equilibre(parts);
});

test("jeux de jours : 5 jours × (8 ordures + 4 recyclage), identifiants, couverture par matière", () => {
  const sets = daySets(g);
  assert.equal(sets.length, 10);
  const jours = ["lun", "mar", "mer", "jeu", "ven"];
  for (const stream of ["ordures", "recyclage"] as const) {
    const parJour = sets.filter((s) => s.stream === stream);
    assert.deepEqual(parJour.map((s) => s.day), [0, 1, 2, 3, 4]);
    for (const s of parJour) {
      assert.equal(s.tours.length, COSTS.fleet[stream]);
      const abr = stream === "ordures" ? "ord" : "rec";
      assert.deepEqual(s.tours.map((t) => t.id), s.tours.map((_, i) => `${jours[s.day]}-${abr}-${i + 1}`));
      equilibre(s.tours.map((t) => t.edges));
    }
    // chaque matière passe une fois par semaine (ou par quinzaine) dans chaque rue
    couvre(parJour.flatMap((s) => s.tours.map((t) => t.edges)), residentielles);
  }
  // le même jour, ordures et recyclage couvrent les mêmes rues
  for (let d = 0; d < 5; d++) {
    const rues = (stream: string) => sets.find((s) => s.day === d && s.stream === stream)!.tours.flatMap((t) => t.edges).sort((a, b) => a - b);
    assert.deepEqual(rues("ordures"), rues("recyclage"));
  }
});

test("sites simulés : dépôt et site de vidage rattachés à des nœuds du réseau, libellés « simulé »", () => {
  for (const site of [SITES.depot, SITES.dump]) {
    assert.match(site.name, /\(simulé\)$/);
    const n = nearestNode(g, site.lngLat);
    const [lng, lat] = g.nodes[n];
    const d = Math.hypot((lng - site.lngLat[0]) * 111_320 * Math.cos((lat * Math.PI) / 180), (lat - site.lngLat[1]) * 111_320);
    assert.ok(d < 300, `${site.name} à ${d.toFixed(0)} m du réseau`);
  }
  assert.notEqual(nearestNode(g, SITES.depot.lngLat), nearestNode(g, SITES.dump.lngLat));
});
