/**
 * Graphe des rues de la collecte (data/collecte/rues.json) : décodage, adjacence orientée, plus court
 * chemin avec pénalités de virage (Dijkstra sur les arêtes orientées), cap et type de virage.
 * Module pur, utilisable dans un Web Worker.
 */

import type { ZoneId } from "../territoire/day";

export type StreetClass = "local" | "collectrice" | "artere";

export interface RawEdge {
  /** IdRte du segment AQréseau */
  id: string;
  a: number;
  b: number;
  name: string;
  cls: StreetClass;
  /** 0 : double sens ; 1 : seulement de a vers b ; -1 : seulement de b vers a */
  oneway: 0 | 1 | -1;
  lenM: number;
  /** [lng, lat] de a vers b */
  geom: [number, number][];
  /** bacs estimés (simulation) à gauche et à droite, dans le sens a → b */
  bins: [left: number, right: number];
  /** numéros civiques distincts (RQA) à gauche et à droite, d'où viennent les bacs */
  civ: [left: number, right: number];
  /** zone de stationnement de nuit (A, B, C) qui contient le milieu de l'arête, ou null (étape « zones ») */
  zone?: ZoneId | null;
}

export interface RawRues {
  nodes: [number, number][];
  edges: RawEdge[];
  extractedAt: string;
}

/** Indice d'un nœud. */
export type NodeRef = number;
/** Arête parcourue : dir 1 de a vers b, -1 de b vers a. */
export interface DirEdge {
  e: number;
  dir: 1 | -1;
}

export interface Graph {
  nodes: [number, number][];
  edges: RawEdge[];
  /** par nœud : les départs permis, codés 2·e (a → b) ou 2·e + 1 (b → a) */
  out: Int32Array[];
  /** caps précalculés : [2·code] au départ, [2·code + 1] à l'arrivée de l'arête orientée `code` */
  headings: Float64Array;
}

export type TurnKind = "straight" | "left" | "right" | "uturn";

export interface PathOpts {
  /** secondes ajoutées en passant de prev à next (Infinity interdit le virage) */
  turnPenalty: (prevEdge: DirEdge, nextEdge: DirEdge) => number;
  /**
   * Secondes pour parcourir une arête. Par défaut, 10 m par seconde (36 km/h), valeur neutre :
   * les appelants passent les vitesses par classe de `costs.ts`.
   */
  edgeSeconds?: (e: number) => number;
}

export interface Path {
  edges: DirEdge[];
  seconds: number;
  meters: number;
}

export const codeOf = (de: DirEdge) => de.e * 2 + (de.dir === 1 ? 0 : 1);
export const dirEdgeOf = (code: number): DirEdge => ({ e: code >> 1, dir: code & 1 ? -1 : 1 });
/** Nœud d'arrivée d'une arête orientée. */
export const headOf = (g: Graph, de: DirEdge): NodeRef => (de.dir === 1 ? g.edges[de.e].b : g.edges[de.e].a);
/** Nœud de départ d'une arête orientée. */
export const tailOf = (g: Graph, de: DirEdge): NodeRef => (de.dir === 1 ? g.edges[de.e].a : g.edges[de.e].b);

export function decodeGraph(json: RawRues): Graph {
  const lists: number[][] = json.nodes.map(() => []);
  json.edges.forEach((e, i) => {
    if (e.oneway !== -1) lists[e.a].push(i * 2);
    if (e.oneway !== 1) lists[e.b].push(i * 2 + 1);
  });
  const headings = new Float64Array(json.edges.length * 4);
  json.edges.forEach((e, i) => {
    for (const dir of [1, -1] as const) {
      const c = i * 2 + (dir === 1 ? 0 : 1);
      headings[2 * c] = computeHeading(e.geom, dir, false);
      headings[2 * c + 1] = computeHeading(e.geom, dir, true);
    }
  });
  return { nodes: json.nodes, edges: json.edges, out: lists.map((l) => Int32Array.from(l)), headings };
}

/** Tas binaire minimal de paires (clé, valeur entière). Lire `top` avant `pop`. */
export class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  /** clé du sommet */
  get top() {
    return this.k[0];
  }
  clear() {
    this.k.length = 0;
    this.v.length = 0;
  }
  push(key: number, val: number) {
    const { k, v } = this;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  /** retire le sommet et rend sa valeur */
  pop(): number {
    const { k, v } = this;
    const top = v[0];
    const key = k.pop()!;
    const val = v.pop()!;
    const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = key;
      v[i] = val;
    }
    return top;
  }
}

/**
 * Plus court chemin en temps de `from` à `to`. Les états sont les arêtes orientées, ce qui permet de
 * pénaliser chaque virage. Les sens uniques sont respectés. Sans chemin : seconds = Infinity.
 */
export function shortestPath(g: Graph, from: NodeRef, to: NodeRef, opts: PathOpts): Path {
  if (from === to) return { edges: [], seconds: 0, meters: 0 };
  const edgeSeconds = opts.edgeSeconds ?? ((e: number) => g.edges[e].lenM / 10);
  const states = g.edges.length * 2;
  const dist = new Float64Array(states).fill(Infinity);
  const prev = new Int32Array(states).fill(-1);
  const heap = new Heap();
  for (const c of g.out[from]) {
    const d = edgeSeconds(c >> 1);
    if (d < dist[c]) {
      dist[c] = d;
      heap.push(d, c);
    }
  }
  let best = -1;
  while (heap.size) {
    const d = heap.top;
    const c = heap.pop();
    if (d > dist[c]) continue;
    const de = dirEdgeOf(c);
    const at = headOf(g, de);
    if (at === to) {
      best = c;
      break;
    }
    for (const n of g.out[at]) {
      const nd = d + opts.turnPenalty(de, dirEdgeOf(n)) + edgeSeconds(n >> 1);
      if (nd < dist[n]) {
        dist[n] = nd;
        prev[n] = c;
        heap.push(nd, n);
      }
    }
  }
  if (best < 0) return { edges: [], seconds: Infinity, meters: 0 };
  const edges: DirEdge[] = [];
  let meters = 0;
  for (let c = best; c >= 0; c = prev[c]) {
    edges.push(dirEdgeOf(c));
    meters += g.edges[c >> 1].lenM;
  }
  edges.reverse();
  return { edges, seconds: dist[best], meters };
}

const K = 111_320;
/** Cap (degrés, 0 = nord, sens horaire) de p vers q, en plan local. */
function bearing(p: [number, number], q: [number, number]): number {
  const dx = (q[0] - p[0]) * Math.cos((((p[1] + q[1]) / 2) * Math.PI) / 180);
  const dy = q[1] - p[1];
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

/** Distance du regard pour le cap : on ignore les petits crochets de la géométrie à l'intersection. */
const LOOK_M = 15;

/** Cap au départ ou à l'arrivée d'une géométrie parcourue dans le sens `dir`, sur 15 m. */
function computeHeading(geom: [number, number][], dir: 1 | -1, atEnd: boolean): number {
  const pts = dir === 1 ? geom : [...geom].reverse();
  // départ : du premier point vers l'avant ; arrivée : d'un point en amont vers le dernier
  const seq = atEnd ? [...pts].reverse() : pts;
  const o = seq[0];
  let q = seq[1];
  for (let i = 1; i < seq.length; i++) {
    q = seq[i];
    const dx = (q[0] - o[0]) * K * Math.cos((o[1] * Math.PI) / 180);
    const dy = (q[1] - o[1]) * K;
    if (Math.hypot(dx, dy) >= LOOK_M) break;
  }
  return atEnd ? bearing(q, o) : bearing(o, q);
}

/**
 * Cap d'une arête orientée, au départ (atEnd = false) ou à l'arrivée (atEnd = true), mesuré sur les
 * 15 premiers ou derniers mètres (précalculé par `decodeGraph`).
 */
export function heading(g: Graph, de: DirEdge, atEnd: boolean): number {
  return g.headings[2 * codeOf(de) + (atEnd ? 1 : 0)];
}

/**
 * Type de virage de inDe vers outDe. Conduite à droite : un virage à gauche coupe la circulation.
 * Demi-tour : la même arête en sens inverse, ou un écart de cap de plus de 165°. Tout droit : moins
 * de 30°.
 */
export function turnKind(g: Graph, inDe: DirEdge, outDe: DirEdge): TurnKind {
  if (inDe.e === outDe.e && inDe.dir !== outDe.dir) return "uturn";
  let delta = heading(g, outDe, false) - heading(g, inDe, true);
  delta = ((delta + 540) % 360) - 180;
  if (Math.abs(delta) > 165) return "uturn";
  if (Math.abs(delta) < 30) return "straight";
  return delta > 0 ? "right" : "left";
}
