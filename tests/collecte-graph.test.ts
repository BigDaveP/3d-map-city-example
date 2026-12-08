import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  decodeGraph,
  heading,
  shortestPath,
  turnKind,
  type DirEdge,
  type Graph,
  type RawEdge,
  type RawRues,
} from "../src/lib/collecte/graph";
import { lngLatToMtq, mtqToLngLat } from "../src/lib/collecte/mtq";

const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
const g = decodeGraph(raw);
const sansTournant = { turnPenalty: () => 0 };

/** Grille synthétique n×n, pas de 100 m ; le nœud (i, j) est à l'est i, au nord j. */
function grille(n: number, oneway: Record<string, 1 | -1> = {}): { g: Graph; at: (i: number, j: number) => number } {
  const at = (i: number, j: number) => j * n + i;
  const pas = 100 / 111_320; // ~100 m en latitude ; l'écart en longitude ne change pas l'ordre des coûts
  const nodes: [number, number][] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) nodes.push([-72.5 + i * pas, 46.3 + j * pas]);
  const edges: RawEdge[] = [];
  const arete = (a: number, b: number) => {
    const id = `${a}-${b}`;
    edges.push({ id, a, b, name: id, cls: "local", oneway: oneway[id] ?? 0, lenM: 100, geom: [nodes[a], nodes[b]], bins: [0, 0], civ: [0, 0] });
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (i + 1 < n) arete(at(i, j), at(i + 1, j));
    if (j + 1 < n) arete(at(i, j), at(i, j + 1));
  }
  return { g: decodeGraph({ nodes, edges, extractedAt: "2026-12-07" }), at };
}

const noeudsDe = (gr: Graph, path: DirEdge[], from: number) => {
  const out = [from];
  for (const de of path) {
    const e = gr.edges[de.e];
    assert.equal(de.dir === 1 ? e.a : e.b, out[out.length - 1], "parcours discontinu");
    out.push(de.dir === 1 ? e.b : e.a);
  }
  return out;
};

test("projection MTQ Lambert : origine, aller-retour et échelle 1 sur le parallèle 46°", () => {
  const [x0, y0] = lngLatToMtq(-70, 44);
  assert.ok(Math.abs(x0 - 800_000) < 1e-6 && Math.abs(y0) < 1e-6, `${x0}, ${y0}`);
  for (const p of [[-72.5436, 46.3446], [-79.5, 45.1], [-61.8, 50.2]] as [number, number][]) {
    const [lng, lat] = mtqToLngLat(...lngLatToMtq(...p));
    assert.ok(Math.abs(lng - p[0]) < 1e-9 && Math.abs(lat - p[1]) < 1e-9, `${p} → ${lng}, ${lat}`);
  }
  // facteur d'échelle 1 sur un parallèle standard : 0,01° de longitude à 46° = N·cos(φ)·Δλ (GRS80)
  const a = 6378137;
  const e2 = 0.00669438002290;
  const phi = (46 * Math.PI) / 180;
  const attendu = ((a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2)) * Math.cos(phi) * 0.01 * Math.PI) / 180;
  const [xa, ya] = lngLatToMtq(-72.55, 46);
  const [xb, yb] = lngLatToMtq(-72.54, 46);
  assert.ok(Math.abs(Math.hypot(xb - xa, yb - ya) - attendu) < 0.01, `${Math.hypot(xb - xa, yb - ya)} vs ${attendu}`);
});

test("rues.json : arêtes valides, extrémités sur leurs nœuds, coordonnées à 5 décimales", () => {
  assert.match(raw.extractedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(raw.edges.length > 3000, `${raw.edges.length} arêtes`);
  const n = raw.nodes.length;
  const ids = new Set<string>();
  for (const e of raw.edges) {
    ids.add(e.id);
    assert.ok(Number.isInteger(e.a) && e.a >= 0 && e.a < n && Number.isInteger(e.b) && e.b >= 0 && e.b < n, e.id);
    assert.ok(["local", "collectrice", "artere"].includes(e.cls), e.cls);
    assert.ok([0, 1, -1].includes(e.oneway));
    assert.ok(e.lenM > 0, e.id);
    assert.ok(e.geom.length >= 2, e.id);
    assert.deepEqual(e.geom[0], raw.nodes[e.a], `${e.id} : début`);
    assert.deepEqual(e.geom[e.geom.length - 1], raw.nodes[e.b], `${e.id} : fin`);
  }
  assert.equal(ids.size, raw.edges.length, "identifiants uniques");
  for (const [x, y] of raw.nodes) assert.ok(x === +x.toFixed(5) && y === +y.toFixed(5), `${x}, ${y}`);
});

test("rues.json : une seule composante, chaque nœud atteignable dans les deux sens", () => {
  // out[u] liste les codes 2·e (a→b) et 2·e+1 (b→a) permis au départ de u
  const vers = (code: number) => {
    const e = g.edges[code >> 1];
    return code & 1 ? e.a : e.b;
  };
  const inverse: number[][] = g.nodes.map(() => []);
  g.out.forEach((codes, u) => codes.forEach((c) => inverse[vers(c)].push(u)));
  const parcours = (voisins: (u: number) => Iterable<number>) => {
    const vu = new Uint8Array(g.nodes.length);
    const pile = [0];
    vu[0] = 1;
    while (pile.length) for (const v of voisins(pile.pop()!)) if (!vu[v]) (vu[v] = 1), pile.push(v);
    return vu;
  };
  const avant = parcours((u) => [...g.out[u]].map(vers));
  const arriere = parcours((u) => inverse[u]);
  for (let i = 0; i < g.nodes.length; i++) assert.ok(avant[i] && arriere[i], `nœud ${i} isolé`);
});

test("rues.json : Σ bacs entre 25 000 et 80 000, et chaque côté suit la règle adresses ÷ 1,6", () => {
  let total = 0;
  for (const e of raw.edges) {
    for (const s of [0, 1] as const) {
      assert.equal(e.bins[s], Math.round(e.civ[s] / 1.6), `${e.id} côté ${s}`);
      total += e.bins[s];
    }
  }
  assert.ok(total >= 25_000 && total <= 80_000, `${total} bacs`);
});

test("rues.json : le lien du RQA ne fait pas baisser les bacs par rapport au seul rattachement à 40 m", () => {
  // 37 738 bacs avec le rattachement au segment le plus proche seulement (décision C1) ; le lien du
  // RQA (décision C2) garde aussi les adresses en retrait de la rue
  const total = raw.edges.reduce((v, e) => v + e.bins[0] + e.bins[1], 0);
  assert.ok(total >= 37_738, `${total} bacs`);
});

test("rues.json : aucune artère n'a de bacs sans adresses", () => {
  const arteres = raw.edges.filter((e) => e.cls === "artere");
  assert.ok(arteres.length > 0);
  for (const e of arteres) for (const s of [0, 1] as const) if (e.civ[s] === 0) assert.equal(e.bins[s], 0, e.id);
  assert.ok(arteres.some((e) => e.bins[0] === 0 && e.bins[1] === 0), "des artères sans bacs");
});

test("rues.json : seuls les carrefours giratoires sont à sens unique, et ils tournent dans le sens antihoraire", () => {
  const sensUnique = raw.edges.filter((e) => e.oneway !== 0);
  assert.ok(sensUnique.length >= 10, `${sensUnique.length} arêtes à sens unique`);
  // regroupe les arêtes à sens unique qui se touchent : un anneau par giratoire
  const parent = new Map<number, number>();
  const racine = (n: number): number => (parent.get(n) ?? n) === n ? n : racine(parent.get(n)!);
  for (const e of sensUnique) parent.set(racine(e.a), racine(e.b));
  const anneaux = new Map<number, typeof sensUnique>();
  for (const e of sensUnique) anneaux.set(racine(e.a), [...(anneaux.get(racine(e.a)) ?? []), e]);
  for (const arcs of anneaux.values()) {
    const pts = arcs.flatMap((e) => e.geom);
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const kx = Math.cos((cy * Math.PI) / 180);
    for (const e of arcs) {
      const sens = e.oneway === 1 ? e.geom : [...e.geom].reverse();
      // aire signée du parcours vu du centre : positive = antihoraire
      let aire = 0;
      for (let i = 1; i < sens.length; i++) {
        const [x0, y0] = [(sens[i - 1][0] - cx) * kx, sens[i - 1][1] - cy];
        const [x1, y1] = [(sens[i][0] - cx) * kx, sens[i][1] - cy];
        aire += x0 * y1 - x1 * y0;
      }
      assert.ok(aire > 0, `${e.id} tourne dans le sens horaire`);
    }
  }
});

test("décodage : out ne liste que les sens permis", () => {
  const { g: gr, at } = grille(2, { [`${0}-${1}`]: 1 });
  const e01 = gr.edges.findIndex((e) => e.id === "0-1");
  const sorties = (n: number) => [...gr.out[n]];
  assert.ok(sorties(at(0, 0)).includes(e01 * 2));
  assert.ok(!sorties(at(1, 0)).includes(e01 * 2 + 1));
});

test("cap et type de virage : nord puis est = droite ; est puis nord = gauche ; retour = demi-tour", () => {
  const { g: gr, at } = grille(2);
  const e = (a: number, b: number) => gr.edges.findIndex((x) => x.id === `${a}-${b}`);
  const nord: DirEdge = { e: e(at(0, 0), at(0, 1)), dir: 1 };
  const est: DirEdge = { e: e(at(0, 0), at(1, 0)), dir: 1 };
  const estEnHaut: DirEdge = { e: e(at(0, 1), at(1, 1)), dir: 1 };
  const nordADroite: DirEdge = { e: e(at(1, 0), at(1, 1)), dir: 1 };
  assert.ok(Math.abs(heading(gr, nord, true)) < 1 || Math.abs(heading(gr, nord, true) - 360) < 1);
  assert.ok(Math.abs(heading(gr, est, false) - 90) < 1);
  assert.equal(turnKind(gr, nord, estEnHaut), "right");
  assert.equal(turnKind(gr, est, nordADroite), "left");
  assert.equal(turnKind(gr, est, { e: est.e, dir: -1 }), "uturn");
  const { g: g3, at: at3 } = grille(3);
  const e3 = (a: number, b: number) => g3.edges.findIndex((x) => x.id === `${a}-${b}`);
  assert.equal(turnKind(g3, { e: e3(at3(0, 0), at3(1, 0)), dir: 1 }, { e: e3(at3(1, 0), at3(2, 0)), dir: 1 }), "straight");
});

test("plus court chemin : grille 3×3, évite le virage à gauche qui coûte 20 s", () => {
  const { g: gr, at } = grille(3);
  const gauche20 = { turnPenalty: (p: DirEdge, n: DirEdge) => (turnKind(gr, p, n) === "left" ? 20 : 0) };
  const r = shortestPath(gr, at(0, 0), at(1, 1), gauche20);
  assert.deepEqual(noeudsDe(gr, r.edges, at(0, 0)), [at(0, 0), at(0, 1), at(1, 1)], "nord puis à droite");
  assert.equal(r.meters, 200);
  for (let i = 1; i < r.edges.length; i++) assert.notEqual(turnKind(gr, r.edges[i - 1], r.edges[i]), "left");
  // et l'inverse : si c'est la droite qui coûte, il passe par l'est puis tourne à gauche
  const droite20 = { turnPenalty: (p: DirEdge, n: DirEdge) => (turnKind(gr, p, n) === "right" ? 20 : 0) };
  const r2 = shortestPath(gr, at(0, 0), at(1, 1), droite20);
  assert.deepEqual(noeudsDe(gr, r2.edges, at(0, 0)), [at(0, 0), at(1, 0), at(1, 1)]);
  // le temps compte les tronçons et les pénalités
  const sans = shortestPath(gr, at(0, 0), at(1, 1), sansTournant);
  assert.equal(r.seconds, sans.seconds);
  const force = shortestPath(gr, at(0, 0), at(1, 1), { turnPenalty: () => 7 });
  assert.equal(force.seconds, sans.seconds + 7);
});

test("plus court chemin : un sens unique n'est jamais pris à contresens", () => {
  // 0-1 est à sens unique de 0 vers 1 ; aller de 1 à 0 oblige le détour par le haut
  const { g: gr, at } = grille(3, { "0-1": 1 });
  const r = shortestPath(gr, at(1, 0), at(0, 0), sansTournant);
  const e01 = gr.edges.findIndex((e) => e.id === "0-1");
  assert.ok(!r.edges.some((de) => de.e === e01 && de.dir === -1));
  assert.equal(r.meters, 300);
  // dans le bon sens, il le prend
  const r2 = shortestPath(gr, at(0, 0), at(1, 0), sansTournant);
  assert.deepEqual(r2.edges, [{ e: e01, dir: 1 }]);
});

test("plus court chemin sur le vrai réseau : respecte les giratoires, parcours continu", () => {
  const i = g.edges.findIndex((e) => e.oneway !== 0);
  const e = g.edges[i];
  // traverser l'arête à contresens : de son extrémité permise vers son origine
  const [from, to] = e.oneway === 1 ? [e.b, e.a] : [e.a, e.b];
  const r = shortestPath(g, from, to, sansTournant);
  assert.ok(r.edges.length > 1, "un détour autour du giratoire");
  noeudsDe(g, r.edges, from);
  for (const de of r.edges) {
    const o = g.edges[de.e].oneway;
    assert.ok(o === 0 || o === de.dir, `${g.edges[de.e].id} à contresens`);
  }
  assert.ok(Number.isFinite(r.seconds) && r.meters > 0);
});

test("plus court chemin : de soi à soi, vide", () => {
  const { g: gr, at } = grille(2);
  assert.deepEqual(shortestPath(gr, at(0, 0), at(0, 0), sansTournant), { edges: [], seconds: 0, meters: 0 });
});
