import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COSTS, type TruckType } from "../src/lib/collecte/costs";
import { decodeGraph, type RawRues } from "../src/lib/collecte/graph";
import { serviceEstimate } from "../src/lib/collecte/optimize";
import { daySets, nearestNode, partition, residentialEdges, SITES } from "../src/lib/collecte/sectors";

const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
const g = decodeGraph(raw);
/** Temps de service estimé (s) d'un secteur pour un type de camion. */
const service = (edges: number[], truck: TruckType) => edges.reduce((s, e) => s + serviceEstimate(g, e, truck), 0);
const residentielles = g.edges.map((_, i) => i).filter((i) => g.edges[i].bins[0] + g.edges[i].bins[1] > 0);

/** Chaque arête résidentielle exactement une fois, et rien d'autre. */
function couvre(parts: number[][], attendu: number[]) {
  const vu = new Map<number, number>();
  for (const p of parts) for (const e of p) vu.set(e, (vu.get(e) ?? 0) + 1);
  assert.equal(vu.size, attendu.length);
  for (const e of attendu) assert.equal(vu.get(e), 1, `arête ${e}`);
}

function equilibre(parts: number[][], truck: TruckType, tol = 0.15) {
  const b = parts.map((p) => service(p, truck));
  const moyenne = b.reduce((s, v) => s + v, 0) / b.length;
  for (const v of b) assert.ok(Math.abs(v - moyenne) <= tol * moyenne, `${v.toFixed(0)} s contre une moyenne de ${moyenne.toFixed(0)} s`);
}

test("arêtes résidentielles : celles qui ont des bacs", () => {
  assert.deepEqual(residentialEdges(g), residentielles);
});

test("temps de service estimé : arrêts et passages qui servent, selon le camion", () => {
  const e = residentielles.find((i) => g.edges[i].cls === "local" && g.edges[i].bins[0] > 0 && g.edges[i].bins[1] > 0)!;
  const { lenM, bins } = g.edges[e];
  const rouler = lenM / (15 / 3.6);
  assert.ok(Math.abs(serviceEstimate(g, e, "arriere") - (rouler + (bins[0] + bins[1]) * 14)) < 1e-6, "un passage, deux côtés");
  assert.ok(Math.abs(serviceEstimate(g, e, "bras") - (2 * rouler + (bins[0] + bins[1]) * 9)) < 1e-6, "un passage par côté");
});

for (const [k, truck] of [[5, "arriere"], [8, "bras"], [40, "arriere"]] as const) {
  test(`partition en ${k} secteurs (${truck}) : chaque rue résidentielle une fois, temps de service à ±15 % de la moyenne`, () => {
    const parts = partition(g, k, 1, truck);
    assert.equal(parts.length, k);
    couvre(parts, residentielles);
    equilibre(parts, truck);
  });
}

test("partition : déterministe pour une graine", () => {
  assert.deepEqual(partition(g, 8, 3), partition(g, 8, 3));
});

test("partition d'un sous-ensemble : ne sort pas du sous-ensemble", () => {
  const sous = partition(g, 5, 1)[2];
  const parts = partition(g, 4, 1, "bras", sous);
  couvre(parts, [...sous].sort((a, b) => a - b));
  equilibre(parts, "bras");
});

test("jeux de jours : ordures 5 jours × 10 tournées, recyclage 5 jours × 2 semaines × 5 tournées", () => {
  const sets = daySets(g);
  const jours = ["lun", "mar", "mer", "jeu", "ven"];
  const ordures = sets.filter((s) => s.stream === "ordures");
  const recyclage = sets.filter((s) => s.stream === "recyclage");
  assert.deepEqual(ordures.map((s) => [s.day, s.parity]), [0, 1, 2, 3, 4].map((d) => [d, null]));
  assert.deepEqual(recyclage.map((s) => [s.day, s.parity]), [0, 1, 2, 3, 4].flatMap((d) => [[d, 0], [d, 1]]));
  for (const s of sets) {
    const truck = COSTS.truck[s.stream];
    assert.equal(s.tours.length, COSTS.fleet[s.stream]);
    const pre = s.stream === "ordures" ? `${jours[s.day]}-ord-` : `${jours[s.day]}-rec-${s.parity ? "i" : "p"}-`;
    assert.deepEqual(s.tours.map((t) => t.id), s.tours.map((_, i) => `${pre}${i + 1}`));
    equilibre(s.tours.map((t) => t.edges), truck);
  }
  // chaque matière passe une fois par cycle dans chaque rue : chaque semaine (ordures), une semaine
  // sur deux (recyclage)
  couvre(ordures.flatMap((s) => s.tours.map((t) => t.edges)), residentielles);
  couvre(recyclage.flatMap((s) => s.tours.map((t) => t.edges)), residentielles);
  // le même jour, le recyclage des deux semaines couvre les rues des ordures
  const tri = (l: number[]) => [...l].sort((a, b) => a - b);
  for (let d = 0; d < 5; d++) {
    const rues = (stream: string) => tri(sets.filter((s) => s.day === d && s.stream === stream).flatMap((s) => s.tours.flatMap((t) => t.edges)));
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
