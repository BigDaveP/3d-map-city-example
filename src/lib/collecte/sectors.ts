/**
 * Secteurs de collecte : partition des rues résidentielles en secteurs équilibrés en temps de service
 * estimé (croissance de régions équilibrée depuis des germes éloignés), jeux de jours (lundi à
 * vendredi × ordures, et × semaines paires et impaires pour le recyclage) et sites simulés (garage et
 * site de dépôt). Module pur.
 */
import { COSTS, type Stream, type TruckType } from "./costs";
import { Heap, type Graph, type NodeRef } from "./graph";
import { serviceEstimate } from "./optimize";

/** Sites de la démo : emplacements simulés, plausibles (zone industrielle), jamais officiels. */
export const SITES = {
  depot: { name: "Garage municipal (simulé)", lngLat: [-72.5854, 46.3342] as [number, number] },
  dump: { name: "Site de dépôt (simulé)", lngLat: [-72.6252, 46.3499] as [number, number] },
} as const;

const DAY_ABBR = ["lun", "mar", "mer", "jeu", "ven"] as const;
/**
 * Écart à la cible de chaque coupe (part de la cible) : visé, sans quoi d'autres paires de germes sont
 * essayées ; et toléré, au-delà duquel on coupe une impasse en deux pour l'équilibre.
 */
const CUT_TOLERANCE = 0.02;
const CUT_LIMIT = 0.05;
const SEED_ATTEMPTS = 12;
/** Pénalité (m) d'une arête que l'on n'atteint qu'en passant par les rues d'un autre secteur. */
const UNREACHABLE_M = 1e6;

export interface DaySet {
  day: 0 | 1 | 2 | 3 | 4;
  stream: Stream;
  /** recyclage : parité du compte continu des semaines (0 paire, 1 impaire ; C13) ; ordures : null, chaque semaine */
  parity: 0 | 1 | null;
  tours: { id: string; edges: number[] }[];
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

const binsOf = (g: Graph, e: number) => g.edges[e].bins[0] + g.edges[e].bins[1];

/** Arêtes résidentielles : celles qui ont des bacs d'un côté au moins, en ordre croissant. */
export function residentialEdges(g: Graph): number[] {
  const out: number[] = [];
  for (let i = 0; i < g.edges.length; i++) if (binsOf(g, i) > 0) out.push(i);
  return out;
}

/** Nœud du graphe le plus proche de `lngLat` (plan local). */
export function nearestNode(g: Graph, lngLat: [number, number]): NodeRef {
  const kx = Math.cos((lngLat[1] * Math.PI) / 180);
  let best = 0;
  let bd = Infinity;
  g.nodes.forEach(([lng, lat], i) => {
    const d = ((lng - lngLat[0]) * kx) ** 2 + (lat - lngLat[1]) ** 2;
    if (d < bd) (bd = d), (best = i);
  });
  return best;
}

/**
 * Distances (m) par le réseau, sans tenir compte du sens, depuis les deux extrémités d'une arête, en
 * ne passant que par les arêtes permises.
 */
function nodeDistances(g: Graph, incident: number[][], from: number, allowed: Uint8Array): Float64Array {
  const dist = new Float64Array(g.nodes.length).fill(Infinity);
  const heap = new Heap();
  const { a, b, lenM } = g.edges[from];
  dist[a] = dist[b] = lenM / 2;
  heap.push(lenM / 2, a);
  heap.push(lenM / 2, b);
  while (heap.size) {
    const d = heap.top;
    const n = heap.pop();
    if (d > dist[n]) continue;
    for (const f of incident[n]) {
      if (!allowed[f]) continue;
      const e = g.edges[f];
      const m = e.a === n ? e.b : e.a;
      const nd = d + e.lenM;
      if (nd < dist[m]) {
        dist[m] = nd;
        heap.push(nd, m);
      }
    }
  }
  return dist;
}

/**
 * Partage `edges` (par défaut, les arêtes résidentielles) en `k` secteurs équilibrés en temps de
 * service estimé pour le camion `truck` (±15 % ; `serviceEstimate` : arrêts par bac et passages qui
 * servent, à la vitesse de service), par croissance de régions équilibrée depuis des germes éloignés, appliquée récursivement :
 * 1. deux germes éloignés par le réseau (l'arête la plus loin d'une arête tirée au hasard, puis la
 *    plus loin de celle-ci) ;
 * 2. les deux régions croissent ensemble depuis leur germe, par le réseau (les rues hors de l'ensemble
 *    se traversent) ; une arête va à la région qui l'atteint la première, l'une partant avec l'avance
 *    qu'il faut pour que le temps de service se partage dans le rapport ⌊k/2⌋ : ⌈k/2⌉ ;
 * 3. chaque région est partagée de même, jusqu'à k secteurs.
 * Une région ainsi formée est d'un seul tenant par ses rues et les rues sans bacs, sauf quand
 * l'équilibre oblige à couper une impasse (voir `cutBetween`). `edges` restreint le partage à un
 * sous-ensemble (une région d'un jour). Rend les arêtes de chaque secteur en ordre croissant.
 * Déterministe pour une graine.
 */
export function partition(g: Graph, k: number, seed: number, truck: TruckType = "arriere", edges: number[] = residentialEdges(g)): number[][] {
  const weight = new Float64Array(g.edges.length);
  for (const e of edges) weight[e] = serviceEstimate(g, e, truck);
  const incident: number[][] = g.nodes.map(() => []);
  g.edges.forEach((e, i) => {
    incident[e.a].push(i);
    if (e.b !== e.a) incident[e.b].push(i);
  });
  const rand = rng(seed);
  const toEdge = (dist: Float64Array, e: number) => Math.min(dist[g.edges[e].a], dist[g.edges[e].b]) + g.edges[e].lenM / 2;
  // les régions croissent par leurs propres rues et par les rues sans bacs, jamais par celles d'à côté
  const allowed = new Uint8Array(g.edges.length);
  const open = (set: number[]) => {
    for (let i = 0; i < g.edges.length; i++) allowed[i] = binsOf(g, i) > 0 ? 0 : 1;
    for (const e of set) allowed[e] = 1;
  };
  const all = new Uint8Array(g.edges.length).fill(1);
  /** Distance (m) à chaque arête : par les rues permises, sinon par tout le réseau, loin derrière. */
  const reach = (from: number) => {
    const near = nodeDistances(g, incident, from, allowed);
    const far = nodeDistances(g, incident, from, all);
    return (e: number) => {
      const d = toEdge(near, e);
      return d < Infinity ? d : UNREACHABLE_M + toEdge(far, e);
    };
  };
  const farthest = (set: number[], from: number) => {
    const d = reach(from);
    let far = from;
    for (const e of set) if (d(e) > d(far)) far = e;
    return far;
  };
  /**
   * Coupe `set` en deux régions qui croissent depuis s1 et s2, la première jusqu'à `target` s : on
   * trie par écart d1 − d2 (la région 1 part avec l'avance voulue) et l'on coupe la liste. Tout ce qui
   * est derrière un même nœud (une impasse, un quartier à une seule entrée) a le même écart : on évite
   * de couper entre deux écarts égaux, sinon le bout serait coupé de la région 2. On ne le fait qu'en
   * dernier recours, quand l'équilibre l'exige (à écart égal, le plus proche de s1 va à la région 1).
   * Écart arrondi au centimètre contre les erreurs d'arrondi. Rend [région 1, région 2, écart à la
   * cible en secondes].
   */
  const cutBetween = (set: number[], s1: number, s2: number, target: number, exact: boolean): [number[], number[], number] => {
    const d1 = reach(s1);
    const d2 = reach(s2);
    const order = set
      .map((e) => [Math.round((d1(e) - d2(e)) * 100), d1(e), e])
      .sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
    let acc = 0;
    let cut = 1;
    let gap = Infinity;
    for (let i = 1; i < order.length; i++) {
      acc += weight[order[i - 1][2]];
      if ((exact || order[i][0] !== order[i - 1][0]) && Math.abs(acc - target) < gap) (gap = Math.abs(acc - target)), (cut = i);
    }
    return [order.slice(0, cut).map((o) => o[2]), order.slice(cut).map((o) => o[2]), gap];
  };
  const split = (set: number[], parts: number): number[][] => {
    if (parts <= 1 || set.length <= 1) return [set, ...Array.from({ length: Math.max(0, parts - 1) }, () => [])];
    open(set);
    const k1 = Math.floor(parts / 2);
    const target = (set.reduce((s, e) => s + weight[e], 0) * k1) / parts;
    // germes : la plus loin d'une arête au hasard, puis la plus loin de celle-ci ; si une impasse tombe
    // sur la coupe et déséquilibre trop, d'autres paires (une arête au hasard et la plus loin d'elle)
    const s1 = farthest(set, farthest(set, set[Math.floor(rand() * set.length)]));
    const s2 = farthest(set, s1);
    let best = cutBetween(set, s1, s2, target, false);
    for (let attempt = 0; attempt < SEED_ATTEMPTS && best[2] > CUT_TOLERANCE * target; attempt++) {
      const t1 = set[Math.floor(rand() * set.length)];
      const other = cutBetween(set, t1, farthest(set, t1), target, false);
      if (other[2] < best[2]) best = other;
    }
    if (best[2] > CUT_LIMIT * target) best = cutBetween(set, s1, s2, target, true);
    return [...split(best[0], k1), ...split(best[1], parts - k1)];
  };
  return split([...edges].sort((a, b) => a - b), k).map((p) => p.sort((a, b) => a - b));
}

/** Centre (lng, lat) moyen d'une liste d'arêtes, pour ordonner les secteurs d'ouest en est. */
function centerOf(g: Graph, edges: number[]): [number, number] {
  let x = 0;
  let y = 0;
  for (const e of edges) {
    const { a, b } = g.edges[e];
    x += g.nodes[a][0] + g.nodes[b][0];
    y += g.nodes[a][1] + g.nodes[b][1];
  }
  return [x / (2 * edges.length), y / (2 * edges.length)];
}

const byWestToEast = (g: Graph) => (p: number[], q: number[]) => centerOf(g, p)[0] - centerOf(g, q)[0];

/**
 * Jeux de jours : la ville est d'abord partagée en 5 régions (lundi à vendredi), d'ouest en est,
 * équilibrées pour les ordures. Chaque région est partagée en `COSTS.fleet.ordures` tournées d'ordures
 * (10, chargement arrière, chaque semaine) ; pour le recyclage (bras, aux deux semaines), elle est coupée en deux
 * moitiés, semaines paires et impaires du compte continu (C13), chacune partagée en `COSTS.fleet.recyclage` tournées (5).
 * Identifiants : « lun-ord-3 », « ven-rec-p-1 » (semaine paire), « ven-rec-i-1 » (impaire).
 */
export function daySets(g: Graph, seed = 1): DaySet[] {
  const regions = partition(g, COSTS.daySets, seed, COSTS.truck.ordures).sort(byWestToEast(g));
  const out: DaySet[] = [];
  regions.forEach((region, d) => {
    const tours = partition(g, COSTS.fleet.ordures, seed + 1 + d, COSTS.truck.ordures, region)
      .sort(byWestToEast(g))
      .map((edges, i) => ({ id: `${DAY_ABBR[d]}-ord-${i + 1}`, edges }));
    out.push({ day: d as DaySet["day"], stream: "ordures", parity: null, tours });
  });
  regions.forEach((region, d) => {
    const halves = partition(g, COSTS.recyclageParities, seed + 11 + d, COSTS.truck.recyclage, region).sort(byWestToEast(g));
    halves.forEach((half, parity) => {
      const tours = partition(g, COSTS.fleet.recyclage, seed + 21 + 2 * d + parity, COSTS.truck.recyclage, half)
        .sort(byWestToEast(g))
        .map((edges, i) => ({ id: `${DAY_ABBR[d]}-rec-${parity ? "i" : "p"}-${i + 1}`, edges }));
      out.push({ day: d as DaySet["day"], stream: "recyclage", parity: parity as 0 | 1, tours });
    });
  });
  return out;
}
