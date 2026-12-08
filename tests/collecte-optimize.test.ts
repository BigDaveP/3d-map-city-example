import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COSTS, co2Kg, collectDriveSeconds, driveSeconds, fuelLitres, serviceSeconds, type TruckType } from "../src/lib/collecte/costs";
import { decodeGraph, headOf, tailOf, turnKind, type Graph, type RawEdge, type RawRues, type StreetClass } from "../src/lib/collecte/graph";
import { cityRoute, optimize, requiredArcs, type Arc, type Route } from "../src/lib/collecte/optimize";
import { daySets, nearestNode, SITES } from "../src/lib/collecte/sectors";

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PAS = 100 / 111_320;
/**
 * Budget des grilles : large, pour que la recherche s'arrête d'elle-même (patience épuisée) et que le
 * résultat ne dépende pas de la vitesse de la machine.
 */
const BUDGET = 1000;

/**
 * Grille n×n de rues locales de 100 m, bacs aléatoires par côté (0 à 6, un côté sur quatre vide),
 * plus un cul-de-sac de 100 m au sud du nœud (1, 0) quand `spur` est vrai. Nœud (i, j) : est i, nord j.
 * `oneway` : indice d'une arête mise à sens unique (de a vers b), avec 3 et 4 bacs de ses deux côtés.
 */
function grille(n: number, seed: number, opts: { spur?: boolean; cls?: StreetClass; oneway?: number } = {}) {
  const r = rng(seed);
  const at = (i: number, j: number) => j * n + i;
  const nodes: [number, number][] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) nodes.push([-72.5 + i * PAS * 1.445, 46.3 + j * PAS]);
  const edges: RawEdge[] = [];
  const cote = () => (r() < 0.25 ? 0 : 1 + Math.floor(r() * 6));
  const arete = (a: number, b: number) => {
    const bins: [number, number] = [cote(), cote()];
    const one = edges.length === opts.oneway;
    edges.push({ id: `${a}-${b}`, a, b, name: `${a}-${b}`, cls: opts.cls ?? "local", oneway: one ? 1 : 0, lenM: 100, geom: [nodes[a], nodes[b]], bins: one ? [3, 4] : bins, civ: one ? [3, 4] : bins });
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (i + 1 < n) arete(at(i, j), at(i + 1, j));
      if (j + 1 < n) arete(at(i, j), at(i, j + 1));
    }
  let spurEnd = -1;
  if (opts.spur) {
    spurEnd = nodes.length;
    nodes.push([nodes[at(1, 0)][0], 46.3 - PAS]);
    edges.push({ id: "spur", a: at(1, 0), b: spurEnd, name: "spur", cls: "local", oneway: 0, lenM: 100, geom: [nodes[at(1, 0)], nodes[spurEnd]], bins: [3, 4], civ: [3, 4] });
  }
  const g = decodeGraph({ nodes, edges, extractedAt: "2026-12-07" });
  return { g, at, spurEnd, edgeIds: edges.map((_, i) => i) };
}

/** Rue droite de 4 tronçons de 100 m vers l'est, 5 bacs de chaque côté. */
function rue(cls: StreetClass): Graph {
  const nodes: [number, number][] = [0, 1, 2, 3, 4].map((i) => [-72.5 + i * PAS * 1.445, 46.3]);
  const edges: RawEdge[] = [0, 1, 2, 3].map((i) => ({
    id: `r${i}`, a: i, b: i + 1, name: "rue", cls, oneway: 0, lenM: 100, geom: [nodes[i], nodes[i + 1]], bins: [5, 5], civ: [5, 5],
  }));
  return decodeGraph({ nodes, edges, extractedAt: "2026-12-07" });
}

const degre = (g: Graph) => {
  const d = new Int32Array(g.nodes.length);
  for (const e of g.edges) d[e.a]++, d[e.b]++;
  return d;
};

/** Vérifie la continuité du parcours, du dépôt au dépôt. */
function continu(g: Graph, r: Route, depot: number) {
  let at = depot;
  for (const s of r.steps) {
    assert.equal(tailOf(g, s.de), at, "parcours discontinu");
    at = headOf(g, s.de);
  }
  assert.equal(at, depot, "retour au dépôt");
}

/** Côté servi → sens exigé (le côté à droite du camion) ; LR : l'un ou l'autre. */
const sensOk = (side: Arc["side"], dir: 1 | -1) => side === "LR" || (side === "R" ? dir === 1 : dir === -1);

const opts = (g: Graph, truck: TruckType, extra: Partial<Parameters<typeof optimize>[2]> = {}) => ({
  truck,
  avoidLeft: false,
  capacity: 10_000,
  depot: 0,
  dump: g.nodes.length - 1,
  ...extra,
});

test("coûts : vitesses, arrêts, carburant et CO₂ des constantes épinglées", () => {
  const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-9, msg ?? `${a} ≠ ${b}`);
  near(driveSeconds("local", 25_000), 3600);
  near(driveSeconds("collectrice", 35_000), 3600);
  near(driveSeconds("artere", 45_000), 3600);
  near(driveSeconds("local", 25_000, COSTS.snow.driveSlow), 4500, "neige : vitesse × 0,8");
  near(collectDriveSeconds(15_000), 3600, "service : 15 km/h");
  near(serviceSeconds(10, "bras"), 90);
  near(serviceSeconds(10, "arriere"), 140);
  near(serviceSeconds(100, "arriere", COSTS.snow.stopFactor), 1610);
  near(fuelLitres(10, 2), 11.5);
  near(co2Kg(10), 26.8);
  assert.deepEqual(COSTS.capacity, { ordures: 750, recyclage: 1100 });
  assert.deepEqual(COSTS.fleet, { ordures: 10, recyclage: 5 });
  assert.equal(COSTS.unloadOnSiteSeconds, 720);
});

test("arcs obligatoires : rue locale à deux côtés, 2 arcs par tronçon au bras, 1 en chargement arrière", () => {
  const g = rue("local");
  const bras = requiredArcs(g, [0, 1, 2, 3], "bras");
  assert.equal(bras.length, 8);
  assert.deepEqual(bras.filter((a) => a.e === 0).map((a) => a.side).sort(), ["L", "R"]);
  const arriere = requiredArcs(g, [0, 1, 2, 3], "arriere");
  assert.equal(arriere.length, 4);
  assert.ok(arriere.every((a) => a.side === "LR"));
  // sur une artère, le chargement arrière fait aussi un passage par côté
  assert.equal(requiredArcs(rue("artere"), [0, 1, 2, 3], "arriere").length, 8);
  // un côté sans bacs n'est pas obligatoire
  const { g: gr } = grille(3, 1);
  for (const a of requiredArcs(gr, gr.edges.map((_, i) => i), "bras")) {
    assert.ok(gr.edges[a.e].bins[a.side === "L" ? 0 : 1] > 0);
  }
});

test("couverture : chaque arc obligatoire est servi exactement une fois, dans le bon sens", () => {
  for (const truck of ["bras", "arriere"] as const) {
    const { g, edgeIds } = grille(5, 7);
    const arcs = requiredArcs(g, edgeIds, truck);
    for (const r of [optimize(g, arcs, opts(g, truck), BUDGET), cityRoute(g, arcs, opts(g, truck))]) {
      continu(g, r, 0);
      const servis = new Map<string, number>();
      for (const s of r.steps) {
        if (!s.serve) continue;
        assert.ok(sensOk(s.serve, s.de.dir), `${truck} : côté ${s.serve} servi dans le mauvais sens`);
        const k = `${s.de.e}:${s.serve}`;
        servis.set(k, (servis.get(k) ?? 0) + 1);
      }
      assert.equal(servis.size, arcs.length, truck);
      for (const a of arcs) assert.equal(servis.get(`${a.e}:${a.side}`), 1, `${truck} : arc ${a.e}:${a.side}`);
    }
  }
});

test("sens unique avec des bacs des deux côtés : un seul passage, dans le sens permis, qui sert les deux côtés", () => {
  for (const cls of ["local", "artere"] as const) {
    const { g, edgeIds } = grille(4, 3, { oneway: 5, cls });
    assert.equal(g.edges[5].oneway, 1);
    for (const truck of ["bras", "arriere"] as const) {
      const arcs = requiredArcs(g, edgeIds, truck);
      assert.deepEqual(arcs.filter((a) => a.e === 5), [{ e: 5, side: "LR" }], `${cls}, ${truck}`);
      const total = arcs.reduce((s, a) => s + (a.side === "L" ? g.edges[a.e].bins[0] : a.side === "R" ? g.edges[a.e].bins[1] : g.edges[a.e].bins[0] + g.edges[a.e].bins[1]), 0);
      assert.equal(total, g.edges.reduce((s, e) => s + e.bins[0] + e.bins[1], 0), "tous les bacs sont obligatoires");
      for (const r of [optimize(g, arcs, opts(g, truck), 0), cityRoute(g, arcs, opts(g, truck))]) {
        continu(g, r, 0);
        const passes = r.steps.filter((s) => s.serve && s.de.e === 5);
        assert.deepEqual(passes.map((s) => [s.de.dir, s.serve]), [[1, "LR"]], `${cls}, ${truck}`);
        assert.ok(r.steps.every((s) => s.de.e !== 5 || s.de.dir === 1), "jamais à contresens");
      }
    }
  }
});

test("demi-tours : jamais hors d'un cul-de-sac, et comptés", () => {
  for (const seed of [3, 11, 19]) {
    const { g, edgeIds, spurEnd } = grille(5, seed, { spur: true });
    const deg = degre(g);
    for (const truck of ["bras", "arriere"] as const) {
      const r = optimize(g, requiredArcs(g, edgeIds, truck), opts(g, truck), BUDGET);
      let n = 0;
      for (let i = 1; i < r.steps.length; i++) {
        // au site de dépôt, le camion manœuvre : pas de virage compté
        if (r.dumpAt.includes(i) || turnKind(g, r.steps[i - 1].de, r.steps[i].de) !== "uturn") continue;
        n++;
        assert.equal(deg[headOf(g, r.steps[i - 1].de)], 1, `${truck}, graine ${seed} : demi-tour hors d'un cul-de-sac`);
      }
      assert.equal(r.uTurns, n);
      // au bras, les deux côtés du cul-de-sac obligent à y faire demi-tour
      if (truck === "bras") assert.ok(r.steps.some((s, i) => i > 0 && headOf(g, r.steps[i - 1].de) === spurEnd && s.de.e === r.steps[i - 1].de.e));
    }
  }
});

test("éviter les virages à gauche : jamais plus de virages à gauche qu'en les permettant, et bien moins en tout", () => {
  let sans = 0;
  let avec = 0;
  for (let seed = 100; seed < 110; seed++) {
    const { g, edgeIds } = grille(5, seed);
    for (const truck of ["bras", "arriere"] as const) {
      const arcs = requiredArcs(g, edgeIds, truck);
      const a = optimize(g, arcs, opts(g, truck, { avoidLeft: false }), BUDGET).leftTurns;
      const b = optimize(g, arcs, opts(g, truck, { avoidLeft: true }), BUDGET).leftTurns;
      assert.ok(b <= a, `${truck}, graine ${seed} : ${b} > ${a}`);
      sans += a;
      avec += b;
    }
  }
  assert.ok(avec <= 0.8 * sans, `${avec} virages à gauche contre ${sans}`);
});

test("optimiseur contre parcours de la Ville : jamais plus long en temps, dès le premier partiel (budget 0), sur 10 graines", () => {
  for (let seed = 100; seed < 110; seed++) {
    const { g, edgeIds } = grille(5, seed, { spur: seed % 2 === 0 });
    for (const truck of ["bras", "arriere"] as const) {
      const arcs = requiredArcs(g, edgeIds, truck);
      const o = opts(g, truck, { capacity: 120 });
      const ville = cityRoute(g, arcs, o);
      // l'ordre de la Ville, roulé au plus court en temps, est un candidat de départ : par construction,
      // sans dépendre de l'horloge
      const partiels: Route[] = [];
      const premier = optimize(g, arcs, o, 0, (r) => partiels.push(r));
      assert.equal(partiels.length, 1);
      assert.ok(premier.seconds <= ville.seconds, `${truck}, graine ${seed}, budget 0 : ${premier.seconds.toFixed(0)} s > ${ville.seconds.toFixed(0)} s`);
      const opt = optimize(g, arcs, o, BUDGET);
      assert.ok(opt.seconds <= ville.seconds, `${truck}, graine ${seed} : ${opt.seconds.toFixed(0)} s > ${ville.seconds.toFixed(0)} s`);
    }
  }
});

test("capacité : un camion plein va vider au site de dépôt par le réseau ; temps et km comptés", () => {
  const { g, edgeIds } = grille(5, 42);
  const dump = g.nodes.length - 1;
  const arcs = requiredArcs(g, edgeIds, "arriere");
  const total = arcs.reduce((s, a) => s + g.edges[a.e].bins[0] + g.edges[a.e].bins[1], 0);
  const grand = optimize(g, arcs, opts(g, "arriere", { capacity: total }), BUDGET);
  assert.equal(grand.dumps, 1, "un seul vidage, en fin de tournée");
  const petit = optimize(g, arcs, opts(g, "arriere", { capacity: Math.ceil(total / 3) }), BUDGET);
  assert.ok(petit.dumps >= 3, `${petit.dumps} vidages`);
  assert.equal(petit.dumpAt.length, petit.dumps);
  // chaque vidage se fait au site de dépôt : on y arrive, on en repart
  for (const i of petit.dumpAt) {
    assert.equal(headOf(g, petit.steps[i - 1].de), dump);
    if (i < petit.steps.length) assert.equal(tailOf(g, petit.steps[i].de), dump);
  }
  // la charge entre deux vidages ne dépasse jamais la capacité
  let charge = 0;
  let k = 0;
  petit.steps.forEach((s, i) => {
    while (k < petit.dumpAt.length && petit.dumpAt[k] === i) (charge = 0), k++;
    if (s.serve) charge += g.edges[s.de.e].bins[0] + g.edges[s.de.e].bins[1];
    assert.ok(charge <= Math.ceil(total / 3), `charge ${charge}`);
  });
  // le temps compte le trajet et 12 min sur place ; les km à vide, le trajet
  assert.ok(petit.seconds - grand.seconds > (petit.dumps - grand.dumps) * COSTS.unloadOnSiteSeconds);
  assert.ok(petit.deadKm > grand.deadKm, "les trajets au site de dépôt sont des km à vide");
  const vide = petit.steps.filter((s) => !s.serve).reduce((v, s) => v + g.edges[s.de.e].lenM, 0) / 1000;
  assert.ok(Math.abs(petit.deadKm - vide) < 1e-9, "km à vide = passages qui ne servent pas");
  assert.ok(Math.abs(petit.km - petit.steps.reduce((v, s) => v + g.edges[s.de.e].lenM, 0) / 1000) < 1e-9);
});

test("résultat partiel : onPartial est appelé avant le résultat final (budget 200 ms)", () => {
  const { g, edgeIds } = grille(5, 9);
  const partiels: Route[] = [];
  const r = optimize(g, requiredArcs(g, edgeIds, "bras"), opts(g, "bras"), 200, (p) => partiels.push(p));
  assert.ok(partiels.length >= 1);
  assert.ok(partiels.every((p) => p.seconds >= r.seconds), "le résultat final n'est jamais pire qu'un partiel");
});

/** Réseau réel, sites simulés et jeux de jours, calculés une fois pour les tests qui suivent. */
const reel = (() => {
  let v: { g: Graph; depot: number; dump: number; sets: ReturnType<typeof daySets> } | null = null;
  return () => {
    if (!v) {
      const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
      const g = decodeGraph(raw);
      v = { g, depot: nearestNode(g, SITES.depot.lngLat), dump: nearestNode(g, SITES.dump.lngLat), sets: daySets(g) };
    }
    return v;
  };
})();

test("vrai secteur : la plus grosse tournée, optimisée 2 s, pas plus longue que la Ville et continue", () => {
  const { g, depot, dump, sets } = reel();
  // la plus grosse tournée de recyclage (bras : un arc par côté)
  const tour = sets.filter((s) => s.stream === "recyclage").flatMap((s) => s.tours).sort((a, b) => b.edges.length - a.edges.length)[0];
  const arcs = requiredArcs(g, tour.edges, "bras");
  const o = { truck: "bras" as const, avoidLeft: false, capacity: COSTS.capacity.recyclage, depot, dump };
  const r = optimize(g, arcs, o, 2000);
  const ville = cityRoute(g, arcs, o);
  assert.ok(r.seconds <= ville.seconds, `${r.seconds} > ${ville.seconds}`);
  continu(g, r, depot);
});

test("vraies tournées : le premier partiel (budget 0) n'est jamais plus long que la Ville, sur les 100 tournées", () => {
  const { g, depot, dump, sets } = reel();
  let n = 0;
  for (const s of sets)
    for (const t of s.tours) {
      const truck = COSTS.truck[s.stream];
      const o = { truck, avoidLeft: false, capacity: COSTS.capacity[s.stream], depot, dump };
      const arcs = requiredArcs(g, t.edges, truck);
      const premier = optimize(g, arcs, o, 0);
      const ville = cityRoute(g, arcs, o);
      assert.ok(premier.seconds <= ville.seconds, `${t.id} : ${((premier.seconds - ville.seconds) / 60).toFixed(1)} min de plus que la Ville`);
      n++;
    }
  assert.equal(n, 100);
});

test("journée de travail : chaque parcours planifié réel dure 4 à 9 h (ordures) ou 3 à 9 h (recyclage), vidages compris", () => {
  const { g, depot, dump, sets } = reel();
  const bornes = { ordures: [4, 9], recyclage: [3, 9] } as const;
  let n = 0;
  for (const s of sets)
    for (const t of s.tours) {
      const truck = COSTS.truck[s.stream];
      const r = cityRoute(g, requiredArcs(g, t.edges, truck), { truck, avoidLeft: false, capacity: COSTS.capacity[s.stream], depot, dump });
      const h = r.seconds / 3600;
      assert.ok(h >= bornes[s.stream][0] && h <= bornes[s.stream][1], `${t.id} : ${h.toFixed(2)} h`);
      assert.ok(r.dumps >= 1);
      n++;
    }
  assert.equal(n, COSTS.daySets * (COSTS.fleet.ordures + COSTS.recyclageParities * COSTS.fleet.recyclage));
});
