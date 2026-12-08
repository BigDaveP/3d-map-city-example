/**
 * Optimiseur de parcours dans un Web Worker (spec 5.2) : le fil principal ne calcule jamais le parcours.
 * Le worker lit les rues lui-même, une fois (`/api/collecte/rues`, réseau décodé gardé), puis, pour
 * chaque demande, lance l'heuristique (`optimize`) dans le budget donné : un résultat partiel dès la
 * construction gloutonne, d'autres à mesure que la recherche locale s'améliore, puis le résultat final.
 *
 * Messages reçus : `{ type: "run", id, tourId, truck, avoidLeft, budgetMs, edges, capacity, depot, dump }`,
 * `{ type: "cancel" }` et `{ type: "warm" }` (charger les rues sans attendre une demande). Envoyés :
 * `{ type: "partial" | "done", id, route }` et `{ type: "error", id, message }`. `id` rattache une
 * réponse à sa demande. La recherche elle-même ne s'interrompt pas : pour l'arrêter net (« Annuler »,
 * démontage), le fil principal termine le worker ; « cancel » fait seulement taire une demande qui
 * attend encore les rues.
 */
import { collecteDataUrl } from "@/lib/collecte/dataUrl";
import { decodeGraph, type Graph, type NodeRef, type RawRues } from "@/lib/collecte/graph";
import type { TruckType } from "@/lib/collecte/costs";
import { optimize, requiredArcs, type Route } from "@/lib/collecte/optimize";

export interface OptimizeRequest {
  type: "run";
  id: number;
  tourId: string;
  truck: TruckType;
  avoidLeft: boolean;
  budgetMs: number;
  /** arêtes du secteur, capacité (bacs), garage et site de dépôt */
  edges: number[];
  capacity: number;
  depot: NodeRef;
  dump: NodeRef;
}

export type WorkerIn = OptimizeRequest | { type: "cancel" } | { type: "warm" };
export type WorkerOut = { type: "partial" | "done"; id: number; route: Route } | { type: "error"; id: number; message: string };

interface WorkerScope {
  onmessage: ((e: MessageEvent<WorkerIn>) => void) | null;
  postMessage(m: WorkerOut): void;
}
const scope = self as unknown as WorkerScope;

let graph: Promise<Graph> | null = null;
/** Réseau des rues, demandé une seule fois par worker. */
function load(): Promise<Graph> {
  graph ??= fetch(collecteDataUrl("rues")).then(async (r) => {
    if (!r.ok) throw new Error(`les rues n'ont pas pu être chargées (HTTP ${r.status})`);
    return decodeGraph((await r.json()) as RawRues);
  });
  // un échec n'est pas gardé : la demande suivante réessaie
  graph.catch(() => (graph = null));
  return graph;
}

/** Demande en cours (la dernière reçue) ; 0 : aucune. */
let current = 0;

scope.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === "warm") return void load().catch(() => {});
  if (msg.type === "cancel") {
    current = 0;
    return;
  }
  const { id } = msg;
  current = id;
  try {
    const g = await load();
    if (current !== id) return;
    const arcs = requiredArcs(g, msg.edges, msg.truck);
    const best = optimize(g, arcs, { truck: msg.truck, avoidLeft: msg.avoidLeft, capacity: msg.capacity, depot: msg.depot, dump: msg.dump }, msg.budgetMs, (route) => scope.postMessage({ type: "partial", id, route }));
    scope.postMessage({ type: "done", id, route: best });
  } catch (err) {
    scope.postMessage({ type: "error", id, message: err instanceof Error ? err.message : String(err) });
  }
};
