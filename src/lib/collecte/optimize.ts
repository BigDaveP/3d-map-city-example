/**
 * Optimiseur de parcours de collecte : routage sur arcs avec arcs obligatoires (les côtés de rue qui
 * ont des bacs), capacité et pénalités de virage, variante du postier chinois / CARP. C'est une
 * heuristique honnête, sans promesse d'optimum :
 * - construction gloutonne (path-scanning) : du point courant, l'arc non servi le plus proche en temps,
 *   à égalité celui qui coûte le moins de virages à gauche ; l'ordre de la Ville (`cityRoute`), roulé
 *   au plus court en temps, est l'autre candidat de départ, et le meilleur des deux est le premier
 *   partiel : sans « éviter les virages à gauche », l'optimiseur n'est donc jamais plus long que la
 *   Ville, par construction ;
 * - amélioration locale bornée dans le temps sur l'ordre des arcs (2-opt avec inversion des sens
 *   libres, déplacement de chaînes de 1 à 3 arcs), relancée par des perturbations tant qu'il reste du
 *   temps ;
 * - un vidage au site de dépôt quand le camion est plein, et un dernier en fin de tournée : l'aller et
 *   le retour se roulent par le réseau (km à vide), plus 12 min sur place (décision C3) ;
 * - un demi-tour n'est permis qu'au bout d'un cul-de-sac, c.-à-d. quand aucune autre sortie n'existe.
 * Temps : roulage à vide par classe de rue, passages qui servent à 15 km/h plus les arrêts par bac,
 * virages (`costs.ts`).
 * `cityRoute` simule le parcours planifié de la Ville : l'arc le plus proche en distance, sans autre
 * règle de virage que l'interdiction des demi-tours, sans amélioration.
 * Module pur, sans DOM ni API propre à Node, utilisable dans un Web Worker.
 */
import { collectDriveSeconds, COSTS, driveSeconds, serviceSeconds, type TruckType } from "./costs";
import { headOf, Heap, turnKind, type DirEdge, type Graph, type NodeRef } from "./graph";

export type Side = "L" | "R" | "LR";

/** Arc obligatoire : un côté de rue (L, R) ou les deux en un passage (LR). */
export interface Arc {
  e: number;
  side: Side;
}

export interface RouteStep {
  de: DirEdge;
  /** côté servi pendant ce passage ; null : roulage à vide */
  serve: Side | null;
}

export interface Route {
  steps: RouteStep[];
  /** vidages : avant steps[i] (i = steps.length possible) ; le dernier est celui de fin de tournée */
  dumpAt: number[];
  km: number;
  /** km à vide : roulage sans collecte, allers-retours au site de dépôt compris */
  deadKm: number;
  seconds: number;
  dumps: number;
  leftTurns: number;
  uTurns: number;
}

export interface OptimizeOpts {
  truck: TruckType;
  avoidLeft: boolean;
  /** capacité en bacs */
  capacity: number;
  depot: NodeRef;
  dump: NodeRef;
}

/**
 * Poids d'un virage à gauche dans l'objectif quand on demande de les éviter (s), en plus des 20 s de
 * temps réel : un réglage de l'heuristique, pas une constante de coût.
 */
const AVOID_LEFT_WEIGHT_S = 60;
// Garantie empirique, pas prouvée : avec avoidLeft, les virages à gauche baissent nettement (−28 % sur
// 120 grilles au hasard) et ne dépassent jamais ceux de la recherche sans avoidLeft sur les graines
// fixes des tests ; sur ces 120 grilles, 3 cas en ont fait un de plus (heuristique).

/**
 * Arcs obligatoires de `edges` pour un type de camion.
 * - Bras automatisé : un arc par côté qui a des bacs, parcouru le côté à droite (R : de a vers b ;
 *   L : de b vers a).
 * - Chargement arrière : sur une rue locale, un arc LR dans un sens ou l'autre ; sur une collectrice ou
 *   une artère, un arc par côté, comme le bras.
 * - Sens unique avec des bacs des deux côtés : un seul arc LR, servi dans le sens permis (deux arcs
 *   L et R y tomberaient sur la même arête orientée). Aucune rue des données n'est dans ce cas
 *   aujourd'hui ; la garde évite qu'un des deux côtés devienne inaccessible.
 */
export function requiredArcs(g: Graph, edges: number[], truck: TruckType): Arc[] {
  const out: Arc[] = [];
  for (const e of edges) {
    const { bins, cls } = g.edges[e];
    if ((truck === "arriere" && cls === "local") || (g.edges[e].oneway !== 0 && bins[0] > 0 && bins[1] > 0)) {
      if (bins[0] + bins[1] > 0) out.push({ e, side: "LR" });
      continue;
    }
    if (bins[0] > 0) out.push({ e, side: "L" });
    if (bins[1] > 0) out.push({ e, side: "R" });
  }
  return out;
}

const arcBins = (g: Graph, a: Arc) => (a.side === "L" ? g.edges[a.e].bins[0] : a.side === "R" ? g.edges[a.e].bins[1] : g.edges[a.e].bins[0] + g.edges[a.e].bins[1]);

/** Réseau préparé : transitions entre arêtes orientées, avec leur type de virage. */
interface Net {
  g: Graph;
  /** transitions de l'état c (arête orientée c parcourue) : tTo[off[c] .. off[c + 1]) */
  off: Int32Array;
  tTo: Int32Array;
  /** 1 virage à gauche, 2 demi-tour, 3 demi-tour interdit (une autre sortie existe), 0 sinon */
  tKind: Uint8Array;
}

function prepare(g: Graph): Net {
  const S = g.edges.length * 2;
  const off = new Int32Array(S + 1);
  const to: number[] = [];
  const kind: number[] = [];
  for (let c = 0; c < S; c++) {
    off[c] = to.length;
    const e = g.edges[c >> 1];
    const head = c & 1 ? e.a : e.b;
    const inDe: DirEdge = { e: c >> 1, dir: c & 1 ? -1 : 1 };
    const start = to.length;
    let other = false;
    for (const n of g.out[head]) {
      const k = turnKind(g, inDe, { e: n >> 1, dir: n & 1 ? -1 : 1 });
      to.push(n);
      kind.push(k === "left" ? 1 : k === "uturn" ? 2 : 0);
      if (k !== "uturn") other = true;
    }
    // demi-tour seulement au bout d'un cul-de-sac (aucune autre sortie)
    if (other) for (let k = start; k < to.length; k++) if (kind[k] === 2) kind[k] = 3;
  }
  off[S] = to.length;
  return { g, off, tTo: Int32Array.from(to), tKind: Uint8Array.from(kind) };
}

/** Coûts de recherche : par arête parcourue à vide et par type de virage (Infinity : interdit). */
interface Weights {
  edge: Float64Array;
  turn: [number, number, number, number];
}

/** Options de service : chaque arc a un ou deux sens possibles (états). */
interface Options {
  arcs: Arc[];
  code: Int32Array;
  arc: Int32Array;
  /** l'autre sens du même arc LR, ou soi-même */
  partner: Int32Array;
  /** état → option, ou -1 */
  ofCode: Int32Array;
}

function options(g: Graph, arcs: Arc[]): Options {
  const code: number[] = [];
  const arc: number[] = [];
  const partner: number[] = [];
  const allowed = (c: number) => {
    const o = g.edges[c >> 1].oneway;
    return o === 0 || (o === 1) === ((c & 1) === 0);
  };
  arcs.forEach((a, i) => {
    let cs = a.side === "R" ? [a.e * 2] : a.side === "L" ? [a.e * 2 + 1] : [a.e * 2, a.e * 2 + 1];
    cs = cs.filter(allowed);
    // giratoire : le côté exigé à contresens se sert dans le sens permis
    if (!cs.length) cs = [a.e * 2, a.e * 2 + 1].filter(allowed);
    const first = code.length;
    for (const c of cs) code.push(c), arc.push(i), partner.push(cs.length === 2 ? (code.length - 1 === first ? first + 1 : first) : code.length - 1);
  });
  const ofCode = new Int32Array(g.edges.length * 2).fill(-1);
  code.forEach((c, o) => (ofCode[c] = o));
  return { arcs, code: Int32Array.from(code), arc: Int32Array.from(arc), partner: Int32Array.from(partner), ofCode };
}

/** Espace de travail de Dijkstra, réutilisé (marques de génération au lieu de remises à zéro). */
class Search {
  dist: Float64Array;
  lefts: Int32Array;
  prev: Int32Array;
  stamp: Uint32Array;
  gen = 0;
  heap = new Heap();
  constructor(
    private net: Net,
    private w: Weights,
  ) {
    const S = net.g.edges.length * 2;
    this.dist = new Float64Array(S);
    this.lefts = new Int32Array(S);
    this.prev = new Int32Array(S);
    this.stamp = new Uint32Array(S);
  }

  private reset() {
    this.gen++;
    this.heap.clear();
  }

  private relax(s: number, d: number, l: number, p: number) {
    if (this.stamp[s] === this.gen && (d > this.dist[s] || (d === this.dist[s] && l >= this.lefts[s]))) return;
    this.stamp[s] = this.gen;
    this.dist[s] = d;
    this.lefts[s] = l;
    this.prev[s] = p;
    this.heap.push(d, s);
  }

  /** Départs : depuis l'état `from` (déjà parcouru), ou depuis le nœud `node` sans cap (dépôt). */
  private seed(from: number, node: NodeRef, visit: (s: number, to: number, d: number, l: number) => void) {
    const { net, w } = this;
    if (from >= 0) {
      for (let k = net.off[from]; k < net.off[from + 1]; k++) {
        const t = w.turn[net.tKind[k]];
        if (t === Infinity) continue;
        visit(-1, net.tTo[k], t, net.tKind[k] === 1 ? 1 : 0);
      }
    } else for (const n of net.g.out[node]) visit(-1, n, 0, 0);
  }

  /**
   * Plus proche option active depuis `from` / `node` : rend [option, coût, virages à gauche] et laisse
   * le chemin (états à vide) lisible par `path`. Option -1 si aucune.
   */
  nearest(from: number, node: NodeRef, opt: Options, active: Uint8Array): [number, number, number] {
    const { net, w, dist, lefts } = this;
    this.reset();
    let best = -1;
    let bestD = Infinity;
    let bestL = Infinity;
    const offer = (s: number, to: number, d: number, l: number) => {
      const o = opt.ofCode[to];
      if (o >= 0 && active[o] && (d < bestD || (d === bestD && l < bestL))) {
        best = o;
        bestD = d;
        bestL = l;
        this.via = s;
      }
      this.relax(to, d + w.edge[to >> 1], l, s);
    };
    this.seed(from, node, offer);
    while (this.heap.size) {
      const d = this.heap.top;
      const s = this.heap.pop();
      if (d > dist[s]) continue;
      if (d >= bestD) break;
      for (let k = net.off[s]; k < net.off[s + 1]; k++) {
        const t = w.turn[net.tKind[k]];
        if (t === Infinity) continue;
        offer(s, net.tTo[k], d + t, lefts[s] + (net.tKind[k] === 1 ? 1 : 0));
      }
    }
    return [best, bestD, bestL];
  }

  /** état d'où l'on entre dans l'option trouvée par `nearest` (-1 : directement depuis le départ) */
  via = -1;

  /** États parcourus à vide jusqu'à l'option trouvée par le dernier `nearest`. */
  path(): number[] {
    const out: number[] = [];
    for (let s = this.via; s >= 0; s = this.prev[s]) out.push(s);
    return out.reverse();
  }

  /** Coût depuis `from` / `node` vers chaque option (row[o]), recherche complète. */
  row(from: number, node: NodeRef, opt: Options, row: Float64Array) {
    const { net, w, dist } = this;
    this.reset();
    row.fill(Infinity);
    let found = 0;
    let worst = 0;
    const offer = (s: number, to: number, d: number, l: number) => {
      const o = opt.ofCode[to];
      if (o >= 0 && d < row[o]) {
        if (row[o] === Infinity) found++;
        row[o] = d;
        if (d > worst) worst = d;
      }
      this.relax(to, d + w.edge[to >> 1], l, s);
    };
    this.seed(from, node, offer);
    while (this.heap.size) {
      const d = this.heap.top;
      const s = this.heap.pop();
      if (d > dist[s]) continue;
      if (found === row.length && d >= worst) break;
      for (let k = net.off[s]; k < net.off[s + 1]; k++) {
        const t = w.turn[net.tKind[k]];
        if (t === Infinity) continue;
        offer(s, net.tTo[k], d + t, 0);
      }
    }
  }

  /** Coût depuis chaque état jusqu'au nœud `node` (recherche à rebours) : out[état]. */
  toNode(node: NodeRef, out: Float64Array) {
    const { net, w } = this;
    const S = out.length;
    // transitions inverses
    const roff = new Int32Array(S + 1);
    for (let k = 0; k < net.tTo.length; k++) roff[net.tTo[k] + 1]++;
    for (let s = 0; s < S; s++) roff[s + 1] += roff[s];
    const rFrom = new Int32Array(net.tTo.length);
    const rKind = new Uint8Array(net.tTo.length);
    const fill = roff.slice(0, S);
    for (let s = 0; s < S; s++)
      for (let k = net.off[s]; k < net.off[s + 1]; k++) {
        const to = net.tTo[k];
        rFrom[fill[to]] = s;
        rKind[fill[to]++] = net.tKind[k];
      }
    out.fill(Infinity);
    const heap = new Heap();
    for (let s = 0; s < S; s++) {
      const e = net.g.edges[s >> 1];
      if ((s & 1 ? e.a : e.b) === node) (out[s] = 0), heap.push(0, s);
    }
    // out[s] = min sur s → n de virage(s, n) + arête(n) + out[n]
    while (heap.size) {
      const d = heap.top;
      const n = heap.pop();
      if (d > out[n]) continue;
      const dn = d + w.edge[n >> 1];
      for (let k = roff[n]; k < roff[n + 1]; k++) {
        const t = w.turn[rKind[k]];
        if (t === Infinity) continue;
        const s = rFrom[k];
        if (dn + t < out[s]) (out[s] = dn + t), heap.push(dn + t, s);
      }
    }
  }
}

/** Contexte d'une optimisation : réseau, options, poids de recherche et de temps réel. */
interface Ctx {
  net: Net;
  opt: Options;
  opts: OptimizeOpts;
  search: Search;
  /** secondes de service de chaque option (roulage entre les arrêts et arrêts) */
  serve: Float64Array;
  bins: Int32Array;
}

/** Secondes de service d'un arc : roulage d'un arrêt à l'autre à la vitesse de service, et arrêts. */
const arcServeSeconds = (g: Graph, a: Arc, truck: TruckType) => collectDriveSeconds(g.edges[a.e].lenM) + serviceSeconds(arcBins(g, a), truck);

/**
 * Temps de service estimé (s) d'une arête pour un type de camion : ses arcs obligatoires, roulés à la
 * vitesse de service, et leurs arrêts. C'est le poids qu'équilibrent les secteurs.
 */
export function serviceEstimate(g: Graph, e: number, truck: TruckType): number {
  return requiredArcs(g, [e], truck).reduce((s, a) => s + arcServeSeconds(g, a, truck), 0);
}

function context(g: Graph, arcs: Arc[], opts: OptimizeOpts, w: Weights, net = prepare(g)): Ctx {
  const opt = options(g, arcs);
  const serve = new Float64Array(opt.code.length);
  const bins = new Int32Array(opt.code.length);
  opt.arc.forEach((i, o) => {
    bins[o] = arcBins(g, arcs[i]);
    serve[o] = arcServeSeconds(g, arcs[i], opts.truck);
  });
  return { net, opt, opts, search: new Search(net, w), serve, bins };
}

/** Poids en temps réel (s) : roulage par classe, virage à gauche, demi-tour au bout d'un cul-de-sac. */
const timeWeights = (g: Graph, extraLeft = 0): Weights => ({
  edge: Float64Array.from(g.edges, (e) => driveSeconds(e.cls, e.lenM)),
  turn: [0, COSTS.leftTurnSeconds + extraLeft, COSTS.uTurnSeconds, Infinity],
});

/**
 * Construit le parcours d'un ordre d'options : chemins à vide, service, vidages et retour au dépôt.
 * Plein (l'arc suivant ne tient plus), le camion roule au site de dépôt par le réseau, y vide, puis
 * repart vers l'arc suivant ; en fin de tournée, il vide encore puis rentre au dépôt.
 */
function realize(c: Ctx, order: number[]): Route {
  const { net, opt, opts, search } = c;
  const g = net.g;
  const steps: RouteStep[] = [];
  const dumpAt: number[] = [];
  let load = 0;
  // position : l'état parcouru (from), ou un nœud sans cap (au dépôt, au site de dépôt)
  let from = -1;
  let node = opts.depot;
  const push = (s: number, serve: Side | null) => steps.push({ de: { e: s >> 1, dir: s & 1 ? -1 : 1 }, serve });
  const goTo = (target: NodeRef) => {
    for (const s of pathToNode(c, from, node, target)) push(s, null);
    from = -1;
    node = target;
  };
  const unload = () => {
    goTo(opts.dump);
    dumpAt.push(steps.length);
    load = 0;
  };
  const only = new Uint8Array(opt.code.length);
  for (const o of order) {
    if (load > 0 && load + c.bins[o] > opts.capacity) unload();
    only[o] = 1;
    search.nearest(from, node, opt, only);
    only[o] = 0;
    for (const s of search.path()) push(s, null);
    push(opt.code[o], opt.arcs[opt.arc[o]].side);
    load += c.bins[o];
    from = opt.code[o];
  }
  if (load > 0) unload();
  goTo(opts.depot);
  return measure(c, steps, dumpAt);
}

/** Chemin (états) de la position (`from`, ou le nœud `node` sans cap) au nœud `target`, au plus court. */
function pathToNode(c: Ctx, from: number, node: NodeRef, target: NodeRef): number[] {
  const g = c.net.g;
  if ((from >= 0 ? headOf(g, { e: from >> 1, dir: from & 1 ? -1 : 1 }) : node) === target) return [];
  // une option fictive : toute arête orientée qui arrive à `target`
  const S = g.edges.length * 2;
  const ofCode = new Int32Array(S).fill(-1);
  const codes: number[] = [];
  for (let s = 0; s < S; s++) {
    const e = g.edges[s >> 1];
    if ((s & 1 ? e.a : e.b) === target) (ofCode[s] = codes.length), codes.push(s);
  }
  const fake: Options = { arcs: [], code: Int32Array.from(codes), arc: new Int32Array(codes.length), partner: new Int32Array(codes.length), ofCode };
  const [o] = c.search.nearest(from, node, fake, new Uint8Array(codes.length).fill(1));
  return [...c.search.path(), codes[o]];
}

/**
 * Mesures d'un parcours en temps réel : km, km à vide (tout passage qui ne sert pas, trajets au site
 * de dépôt compris), secondes, virages, vidages. Un vidage compte son temps sur place ; on ne compte
 * pas de virage au site de dépôt (le camion y manœuvre).
 */
function measure(c: Ctx, steps: RouteStep[], dumpAt: number[]): Route {
  const { net, opt } = c;
  const g = net.g;
  let meters = 0;
  let deadM = 0;
  let seconds = dumpAt.length * COSTS.unloadOnSiteSeconds;
  let leftTurns = 0;
  let uTurns = 0;
  const atDump = new Set(dumpAt);
  steps.forEach((s, i) => {
    const e = g.edges[s.de.e];
    meters += e.lenM;
    if (s.serve) seconds += c.serve[opt.ofCode[s.de.e * 2 + (s.de.dir === 1 ? 0 : 1)]];
    else (seconds += driveSeconds(e.cls, e.lenM)), (deadM += e.lenM);
    if (i > 0 && !atDump.has(i)) {
      const k = turnKind(g, steps[i - 1].de, s.de);
      if (k === "left") (leftTurns++, (seconds += COSTS.leftTurnSeconds));
      if (k === "uturn") (uTurns++, (seconds += COSTS.uTurnSeconds));
    }
  });
  return { steps, dumpAt, km: meters / 1000, deadKm: deadM / 1000, seconds, dumps: dumpAt.length, leftTurns, uTurns };
}

/** Score comparé entre solutions : le temps réel, plus le poids des virages à gauche si on les évite. */
const score = (r: Route, avoidLeft: boolean) => r.seconds + (avoidLeft ? AVOID_LEFT_WEIGHT_S * r.leftTurns : 0);

/**
 * Path-scanning : de proche en proche, l'option active la plus proche selon les poids de la recherche.
 * Quand elle ne tient plus dans le camion, il va vider et l'on cherche de nouveau depuis le site de
 * dépôt.
 */
function scan(c: Ctx): number[] {
  const { opt, opts, search } = c;
  const active = new Uint8Array(opt.code.length).fill(1);
  const order: number[] = [];
  let from = -1;
  let node = opts.depot;
  let load = 0;
  for (let left = opt.arcs.length; left > 0; left--) {
    let [o] = search.nearest(from, node, opt, active);
    if (o >= 0 && load > 0 && load + c.bins[o] > opts.capacity) {
      [from, node, load] = [-1, opts.dump, 0];
      [o] = search.nearest(from, node, opt, active);
    }
    if (o < 0) throw new Error("Arc obligatoire inaccessible");
    order.push(o);
    active[o] = active[opt.partner[o]] = 0;
    from = opt.code[o];
    load += c.bins[o];
  }
  return order;
}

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

/** Matrice des coûts de recherche entre options, du dépôt et vers le dépôt. */
interface Costs {
  n: number;
  m: Float64Array;
  fromDepot: Float64Array;
  toDepot: Float64Array;
}

/** Coût de recherche de l'ordre (sans le service ni les vidages, constants à l'ordre près). */
function orderCost(k: Costs, ord: number[]): number {
  if (!ord.length) return 0;
  let v = k.fromDepot[ord[0]] + k.toDepot[ord[ord.length - 1]];
  for (let i = 1; i < ord.length; i++) v += k.m[ord[i - 1] * k.n + ord[i]];
  return v;
}

/**
 * Recherche locale sur l'ordre, jusqu'à l'optimum local ou l'échéance :
 * - 2-opt : on renverse ord[i..j] ; chaque arc LR du segment change de sens, les autres gardent le leur ;
 * - or-opt : une chaîne de 1 à 3 arcs va ailleurs dans l'ordre.
 */
function localSearch(k: Costs, partner: Int32Array, ord: number[], deadline: number): void {
  const { n, m, fromDepot, toDepot } = k;
  // coût de a vers b ; -1 : le dépôt
  const c = (a: number, b: number) => (a < 0 ? (b < 0 ? 0 : fromDepot[b]) : b < 0 ? toDepot[a] : m[a * n + b]);
  const L = ord.length;
  const fwd = new Float64Array(L);
  let improved = true;
  while (improved) {
    improved = false;
    if (performance.now() > deadline) return;
    // 2-opt avec changement de sens des arcs LR
    for (let i = 0; i < L; i++) {
      fwd[i] = 0;
      for (let t = i + 1; t < L; t++) fwd[t] = fwd[t - 1] + m[ord[t - 1] * n + ord[t]];
      const before = i > 0 ? ord[i - 1] : -1;
      let rev = 0;
      for (let j = i; j < L; j++) {
        if (j > i) rev += m[partner[ord[j]] * n + partner[ord[j - 1]]];
        const after = j + 1 < L ? ord[j + 1] : -1;
        const old = c(before, ord[i]) + fwd[j] + c(ord[j], after);
        const neu = c(before, partner[ord[j]]) + rev + c(partner[ord[i]], after);
        if (neu < old - 1e-6) {
          const seg = ord.slice(i, j + 1).reverse().map((o) => partner[o]);
          ord.splice(i, seg.length, ...seg);
          improved = true;
          break;
        }
      }
      if ((i & 15) === 0 && performance.now() > deadline) return;
    }
    // or-opt : déplacer ord[i..i+len-1] entre ord[p] et ord[p+1]
    for (let len = 1; len <= 3; len++)
      for (let i = 0; i + len <= L; i++) {
        const a = i > 0 ? ord[i - 1] : -1;
        const s0 = ord[i];
        const s1 = ord[i + len - 1];
        const b = i + len < L ? ord[i + len] : -1;
        const gain = c(a, s0) + c(s1, b) - c(a, b);
        if (gain <= 1e-6) continue;
        let bestP = -2;
        let bestD = -1e-6;
        for (let p = -1; p < L; p++) {
          if (p >= i - 1 && p < i + len) continue;
          const x = p >= 0 ? ord[p] : -1;
          const y = p + 1 < L ? ord[p + 1] : -1;
          const d = c(x, s0) + c(s1, y) - c(x, y) - gain;
          if (d < bestD) (bestD = d), (bestP = p);
        }
        if (bestP > -2) {
          const seg = ord.splice(i, len);
          const at = bestP < i ? bestP + 1 : bestP + 1 - len;
          ord.splice(at, 0, ...seg);
          improved = true;
        }
        if ((i & 31) === 0 && performance.now() > deadline) return;
      }
  }
}

/** Poids de la Ville : la distance seule, sans pénalité de virage (demi-tours hors cul-de-sac interdits). */
const meterWeights = (g: Graph): Weights => ({ edge: Float64Array.from(g.edges, (e) => e.lenM), turn: [0, 0, 0, Infinity] });

/**
 * Optimise une tournée dans le temps donné (ms). Deux candidats de départ : la construction gloutonne
 * en temps, et l'ordre des arcs de la Ville (`cityRoute`) roulé au plus court en temps réel ; ce
 * dernier prend, entre deux arcs, un chemin jamais plus long en temps que celui de la Ville, avec les
 * mêmes vidages : il n'est jamais plus long qu'elle. Le meilleur des deux est le premier résultat
 * partiel (`onPartial`), puis l'amélioration locale continue tant qu'il reste du temps. Rend le
 * meilleur parcours trouvé, au score (le temps, plus le poids des virages à gauche s'il faut les
 * éviter : seulement alors le résultat peut prendre plus de temps que la Ville, pour moins de virages).
 */
export function optimize(g: Graph, arcs: Arc[], opts: OptimizeOpts, budgetMs: number, onPartial?: (r: Route) => void): Route {
  const t0 = performance.now();
  const deadline = t0 + budgetMs;
  const w = timeWeights(g, opts.avoidLeft ? AVOID_LEFT_WEIGHT_S : 0);
  const c = context(g, arcs, opts, w);
  const greedy = scan(c);
  // l'ordre de la Ville : mêmes options (mêmes arcs), recherche en distance ; roulé en temps réel pur
  const city = scan(context(g, arcs, opts, meterWeights(g), c.net));
  const timed = opts.avoidLeft ? context(g, arcs, opts, timeWeights(g), c.net) : c;
  const a = realize(c, greedy);
  const b = realize(timed, city);
  const seedCity = score(b, opts.avoidLeft) <= score(a, opts.avoidLeft);
  const first = seedCity ? city : greedy;
  let best = seedCity ? b : a;
  const realizeMs = (performance.now() - t0) / 2;
  onPartial?.(best);
  // marge pour construire le parcours final avant l'échéance
  const stopAt = deadline - Math.max(5, realizeMs);
  const n = c.opt.code.length;
  if (n < 2 || performance.now() > stopAt) return best;

  // matrice des coûts entre options
  const k: Costs = { n, m: new Float64Array(n * n), fromDepot: new Float64Array(n), toDepot: new Float64Array(n) };
  const row = new Float64Array(n);
  for (let o = 0; o < n; o++) {
    c.search.row(c.opt.code[o], opts.depot, c.opt, row);
    k.m.set(row, o * n);
    if ((o & 7) === 0 && performance.now() > stopAt) return best;
  }
  c.search.row(-1, opts.depot, c.opt, k.fromDepot);
  const toDepot = new Float64Array(g.edges.length * 2);
  c.search.toNode(opts.depot, toDepot);
  c.opt.code.forEach((s, o) => (k.toDepot[o] = toDepot[s]));

  // recherche locale, puis perturbations (double pont) tant qu'il reste du temps
  const rand = rng(1);
  let cur = [...first];
  localSearch(k, c.opt.partner, cur, stopAt);
  let curCost = orderCost(k, cur);
  let lastPost = performance.now();
  const consider = (ord: number[]) => {
    const r = realize(c, ord);
    if (score(r, opts.avoidLeft) < score(best, opts.avoidLeft)) {
      best = r;
      if (performance.now() - lastPost > 250) (lastPost = performance.now()), onPartial?.(best);
    }
  };
  consider(cur);
  // on s'arrête aussi quand les perturbations n'apportent plus rien
  const patience = Math.max(200, 2 * cur.length);
  for (let idle = 0; idle < patience && performance.now() < stopAt && cur.length >= 8; idle++) {
    // double pont : A B C D → A C B D, avec 0 < p < q < r < L
    const L = cur.length;
    const p = 1 + Math.floor(rand() * (L - 3));
    const q = p + 1 + Math.floor(rand() * (L - p - 2));
    const r = q + 1 + Math.floor(rand() * (L - q - 1));
    const trial = [...cur.slice(0, p), ...cur.slice(q, r), ...cur.slice(p, q), ...cur.slice(r)];
    localSearch(k, c.opt.partner, trial, stopAt);
    const cost = orderCost(k, trial);
    // à coût égal, on se déplace aussi sur le plateau, sans remettre la patience à zéro
    if (cost <= curCost + 1e-6) {
      if (cost < curCost - 1e-6) (idle = -1), consider(trial);
      cur = trial;
      curCost = cost;
    }
  }
  return best;
}

/**
 * Parcours planifié de la Ville (simulation « réel planifié ») : de proche en proche, l'arc non servi
 * le plus proche en distance, sans pénalité de virage (seuls les demi-tours hors cul-de-sac sont
 * interdits) et sans amélioration. Mesuré avec les mêmes coûts que l'optimiseur.
 */
export function cityRoute(g: Graph, arcs: Arc[], opts: OptimizeOpts): Route {
  const c = context(g, arcs, opts, meterWeights(g));
  return realize(c, scan(c));
}
