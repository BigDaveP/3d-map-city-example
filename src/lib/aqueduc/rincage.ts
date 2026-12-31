/**
 * Rinçage unidirectionnel d'un secteur sur le vrai graphe des conduites, avec les vannes et les
 * poteaux d'incendie réels de la Ville (rincage.json) : séquence d'étapes de la source vers les
 * extrémités, puis tranches d'une journée de travail. Module pur.
 *
 * Les règles de calcul sont des valeurs de démo, « à vérifier » : vitesse cible d'environ 5 pi/s,
 * 3 volumes de conduite par étape, 60 L/s au plus par poteau, baisse de pression simulée quand le
 * débit de l'étape dépasse 2,4 m/s dans la conduite qui l'alimente (modèle simplifié).
 */
import type { Network } from "./network";
import type { RawRincage } from "./rincageData";
import type { Model } from "./sim";

export const RINCAGE = {
  /** vitesse cible dans la conduite rincée (m/s) */
  targetVelocity: 1.5,
  /** volumes de conduite évacués par étape */
  volumes: 3,
  /** débit maximal d'un poteau (L/s) */
  hydrantMaxLs: 60,
  /** préparation d'une étape, déplacement compris (min) */
  setupMin: 15,
  /** déplacement de l'équipe d'un poteau au suivant (min) */
  travelMin: 5,
  /** rinçage minimal d'une étape (min) */
  minFlushMin: 5,
  /** durée d'une tranche : une journée de travail (h) */
  trancheHours: 6,
  /** vitesse dans la conduite d'alimentation au-delà de laquelle la pression baisse (m/s) */
  feedVelocityMax: 2.4,
  /** recherche d'une vanne au-delà d'une branche sans vanne (m) */
  valveSearchM: 150,
  /** l'avis d'eau colorée court jusqu'à 2 h après la fin (h) */
  noticeAfterH: 2,
} as const;

/**
 * Conduite rincée par la séquence du secteur du scénario (Centre-ville) : la maîtresse du bris,
 * reprise par la démo du rinçage (P26).
 */
export const DEMO_FLUSH_PIPE = "13C1949";

export interface RincageIndex {
  /** vannes réelles par segment : étiquette, nœud de la conduite où elle se trouve, diamètre (mm) */
  valvesBySeg: Map<number, { label: string; node: number; diameter: number }[]>;
  /** poteaux par nœud de la conduite qui les alimente : identifiant, nœud du poteau, branchement */
  hydrantByMain: Map<number, { id: string; node: number; lead: number }[]>;
  /** adresses rattachées à chaque segment */
  adr: Int32Array;
}

/** Indexe les vannes et poteaux réels sur le réseau ; écarte ce qui n'y est pas. */
export function indexRincage(n: Network, raw: RawRincage): RincageIndex {
  const nodeOf = new Map(n.nodes.map((id, i) => [id, i]));
  const valvesBySeg: RincageIndex["valvesBySeg"] = new Map();
  for (const [label, pipe, node, diameter] of raw.valves) {
    const si = n.byId.get(pipe);
    const ni = nodeOf.get(node);
    if (si === undefined || ni === undefined) continue;
    const list = valvesBySeg.get(si) ?? [];
    list.push({ label, node: ni, diameter });
    valvesBySeg.set(si, list);
  }
  const hydrantByMain: RincageIndex["hydrantByMain"] = new Map();
  for (const id of raw.hydrants) {
    const node = nodeOf.get(id);
    if (node === undefined || n.adj[node].length !== 1) continue;
    const lead = n.adj[node][0];
    const s = n.segments[lead];
    const main = s.a === node ? s.b : s.a;
    const list = hydrantByMain.get(main) ?? [];
    list.push({ id, node, lead });
    hydrantByMain.set(main, list);
  }
  return { valvesBySeg, hydrantByMain, adr: Int32Array.from(raw.adr) };
}

export interface FlushStep {
  /** poteau d'incendie à ouvrir */
  hydrant: string;
  /** position du poteau [lng, lat] */
  at: [number, number];
  /** conduites rincées, de l'amont vers le poteau, puis le branchement du poteau */
  segs: number[];
  /** vannes réelles à fermer */
  valves: string[];
  /** branches sans vanne trouvée à moins de `valveSearchM` */
  unvalved: number;
  /** volume des conduites rincées (m³) */
  volumeM3: number;
  /** débit au poteau (L/s) */
  flowLs: number;
  /** vitesse dans la plus grosse conduite rincée (m/s) */
  velocity: number;
  /** durée du rinçage, hors préparation (min) */
  flushMin: number;
  /** baisse de pression simulée : débit trop fort pour la conduite d'alimentation */
  drop: boolean;
  /** adresses rattachées aux conduites rincées */
  addresses: number;
}

/** Section (m²) d'une conduite de diamètre `d` mm. */
const area = (d: number) => Math.PI * (d / 2000) ** 2;

const isMain = (n: Network, si: number) => n.segments[si].cls === "distribution" || n.segments[si].cls === "maitresse";
const otherEnd = (n: Network, si: number, node: number) => (n.segments[si].a === node ? n.segments[si].b : n.segments[si].a);

/** Position [lng, lat] d'un nœud : l'extrémité d'un de ses segments. */
export function nodeAt(n: Network, node: number): [number, number] {
  const s = n.segments[n.adj[node][0]];
  const k = s.a === node ? 0 : s.coords.length - 2;
  return [s.coords[k], s.coords[k + 1]];
}

/**
 * Plus courts chemins (longueur) depuis `from`, à `d0` m, par les segments que `allow` accepte, jusqu'à
 * `limit` m, sans repartir des nœuds de `stop` : distance et segment parent de chaque nœud atteint, et
 * nœuds dans l'ordre de leur distance.
 */
function shortestPaths(n: Network, from: number, d0: number, allow: (si: number) => boolean, limit = Infinity, stop?: ReadonlySet<number>) {
  const dist = new Map<number, number>([[from, d0]]);
  const parent = new Map<number, number>([[from, -1]]);
  const heap: [number, number][] = [[d0, from]];
  const push = (item: [number, number]) => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (heap[p][0] < heap[i][0] || (heap[p][0] === heap[i][0] && heap[p][1] <= heap[i][1])) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        const less = (a: number, b: number) => heap[a][0] < heap[b][0] || (heap[a][0] === heap[b][0] && heap[a][1] < heap[b][1]);
        if (l < heap.length && less(l, m)) m = l;
        if (r < heap.length && less(r, m)) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const order: number[] = [];
  while (heap.length > 0) {
    const [d, u] = pop();
    if (d > dist.get(u)!) continue;
    order.push(u);
    if (stop?.has(u)) continue;
    for (const si of n.adj[u]) {
      if (!allow(si)) continue;
      const v = otherEnd(n, si, u);
      const nd = d + n.segments[si].length;
      if (nd > limit || nd >= (dist.get(v) ?? Infinity)) continue;
      dist.set(v, nd);
      parent.set(v, si);
      push([nd, v]);
    }
  }
  return { dist, parent, order };
}

/**
 * Séquence de rinçage unidirectionnel des conduites de distribution et maîtresses de `segs` :
 * - chaque composante connexe, dans l'ordre de la distance à la source de son entrée (son nœud le plus
 *   proche de la source), est parcourue en arbre de plus courts chemins depuis l'entrée ;
 * - ses poteaux, par profondeur (m depuis l'entrée) puis identifiant, rincent chacun le chemin de
 *   l'entrée à leur conduite, moins ce qui est déjà propre ; un poteau au chemin propre est sauté ;
 * - à chaque nœud du parcours, chaque autre conduite qui n'est ni propre ni l'alimentation est fermée :
 *   vanne de cette conduite à ce nœud, sinon à son autre bout, sinon la plus proche au-delà à moins de
 *   `valveSearchM` (sans repasser par le parcours ni le propre) ; à défaut, `unvalved` ;
 * - débit : 1,5 m/s dans la plus grosse conduite, au plus 60 L/s ; durée : 3 volumes, au moins 5 min.
 * `unflushed` : conduites de distribution et maîtresses qu'aucun poteau ne rince.
 */
export function flushSequence(n: Network, dist: Float64Array, segs: readonly number[], ri: RincageIndex): { steps: FlushStep[]; unflushed: number } {
  const inG = new Uint8Array(n.segments.length);
  for (const si of segs) if (isMain(n, si)) inG[si] = 1;
  const clean = new Uint8Array(n.segments.length);

  // composantes connexes de G et leur entrée
  const comp = new Int32Array(n.nodes.length).fill(-1);
  const comps: { entry: number; nodes: number[] }[] = [];
  for (const s0 of segs) {
    if (!inG[s0] || comp[n.segments[s0].a] >= 0) continue;
    const k = comps.length;
    const nodes = [n.segments[s0].a];
    comp[nodes[0]] = k;
    for (let head = 0; head < nodes.length; head++) {
      for (const si of n.adj[nodes[head]]) {
        if (!inG[si]) continue;
        const v = otherEnd(n, si, nodes[head]);
        if (comp[v] < 0) {
          comp[v] = k;
          nodes.push(v);
        }
      }
    }
    let entry = nodes[0];
    for (const u of nodes) if (dist[u] < dist[entry] || (dist[u] === dist[entry] && u < entry)) entry = u;
    comps.push({ entry, nodes });
  }
  comps.sort((a, b) => dist[a.entry] - dist[b.entry] || a.entry - b.entry);

  const steps: FlushStep[] = [];
  for (const { entry, nodes } of comps) {
    const tree = shortestPaths(n, entry, 0, (si) => inG[si] === 1);
    const hydrants = nodes
      .flatMap((main) => (ri.hydrantByMain.get(main) ?? []).map((h) => ({ ...h, main, depth: tree.dist.get(main)! })))
      .sort((a, b) => a.depth - b.depth || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    for (const h of hydrants) {
      // chemin de l'arbre, de l'entrée au poteau : nœuds et segments, de l'amont vers l'aval
      const pathSegs: number[] = [];
      const pathNodes = [h.main];
      for (let u = h.main; tree.parent.get(u)! >= 0; ) {
        const si = tree.parent.get(u)!;
        pathSegs.unshift(si);
        u = otherEnd(n, si, u);
        pathNodes.unshift(u);
      }
      // le propre est l'union de chemins depuis l'entrée : il couvre un début du chemin
      let k = 0;
      while (k < pathSegs.length && clean[pathSegs[k]]) k++;
      const run = pathSegs.slice(k);
      if (run.length === 0) continue;
      const runNodes = pathNodes.slice(k);
      const inRun = new Set(run);
      const isRunNode = new Set(runNodes);
      const feed = tree.parent.get(runNodes[0])!;

      const valves: string[] = [];
      let unvalved = 0;
      for (const u of runNodes) {
        for (const b of n.adj[u]) {
          if (!inG[b] || inRun.has(b) || clean[b] || b === feed) continue;
          const onB = ri.valvesBySeg.get(b) ?? [];
          const label = (onB.find((v) => v.node === u) ?? onB[0])?.label ?? valveBeyond(n, ri, b, u, (si) => inG[si] === 1 && si !== b && !inRun.has(si) && !clean[si], isRunNode);
          if (label === null) unvalved++;
          else if (!valves.includes(label)) valves.push(label);
        }
      }

      let maxD = 0;
      let volumeM3 = 0;
      let addresses = 0;
      for (const si of run) {
        const s = n.segments[si];
        maxD = Math.max(maxD, s.diameter);
        volumeM3 += area(s.diameter) * s.length;
        addresses += ri.adr[si] ?? 0;
      }
      const A = area(maxD);
      const flowLs = Math.min(RINCAGE.targetVelocity * A * 1000, RINCAGE.hydrantMaxLs);
      const velocity = flowLs / 1000 / A;
      const flushMin = Math.max(RINCAGE.minFlushMin, (RINCAGE.volumes * volumeM3 * 1000) / flowLs / 60);
      // alimentation : la conduite en amont du parcours ; à l'entrée, la première conduite du parcours
      const feedSeg = n.segments[feed >= 0 ? feed : run[0]];
      const drop = flowLs / 1000 / area(feedSeg.diameter) > RINCAGE.feedVelocityMax;

      steps.push({ hydrant: h.id, at: nodeAt(n, h.node), segs: [...run, h.lead], valves, unvalved, volumeM3, flowLs, velocity, flushMin, drop, addresses });
      for (const si of run) clean[si] = 1;
    }
  }
  let unflushed = 0;
  for (const si of segs) if (inG[si] && !clean[si]) unflushed++;
  return { steps, unflushed };
}

/**
 * Vanne la plus proche au-delà de la branche `b` (du nœud `u`), à moins de `valveSearchM` de `u` par
 * les segments que `allow` accepte, sans traverser un nœud du parcours ; null si aucune.
 */
function valveBeyond(n: Network, ri: RincageIndex, b: number, u: number, allow: (si: number) => boolean, isRunNode: ReadonlySet<number>): string | null {
  const limit = RINCAGE.valveSearchM;
  const v0 = otherEnd(n, b, u);
  const len0 = n.segments[b].length;
  if (len0 > limit) return null;
  const { dist, order } = shortestPaths(n, v0, len0, allow, limit, isRunNode);
  let best: { d: number; label: string } | null = null;
  for (const x of order) {
    if (isRunNode.has(x)) continue;
    const dx = dist.get(x)!;
    for (const si of n.adj[x]) {
      if (!allow(si)) continue;
      for (const v of ri.valvesBySeg.get(si) ?? []) {
        const d = v.node === x ? dx : dx + n.segments[si].length;
        if (d <= limit && (!best || d < best.d || (d === best.d && v.label < best.label))) best = { d, label: v.label };
      }
    }
  }
  return best?.label ?? null;
}

/**
 * Tranches d'une journée de travail : étapes consécutives tant que préparation + rinçage tiennent en
 * `hours` heures ; une étape plus longue fait une tranche à elle seule. `[from, to)`.
 */
export function tranches(steps: readonly FlushStep[], hours: number = RINCAGE.trancheHours): [number, number][] {
  const max = hours * 60;
  const out: [number, number][] = [];
  let from = 0;
  let total = 0;
  steps.forEach((s, i) => {
    const min = RINCAGE.setupMin + s.flushMin;
    if (i > from && total + min > max) {
      out.push([from, i]);
      from = i;
      total = 0;
    }
    total += min;
  });
  if (steps.length > from) out.push([from, steps.length]);
  return out;
}

export interface FlushCampaign {
  sectorId: string;
  sectorName: string;
  steps: FlushStep[];
  tranches: [number, number][];
  unflushed: number;
}

/** Campagne de rinçage d'un secteur simulé : sa séquence et ses tranches. */
export function flushCampaign(m: Model, ri: RincageIndex, sectorId: string): FlushCampaign {
  const sector = m.sectors.find((s) => s.id === sectorId);
  if (!sector) throw new Error(`Secteur inconnu : ${sectorId}`);
  const { steps, unflushed } = flushSequence(m.network, m.dist, sector.segments, ri);
  return { sectorId, sectorName: sector.name, steps, tranches: tranches(steps), unflushed };
}
