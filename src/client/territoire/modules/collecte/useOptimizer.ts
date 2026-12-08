"use client";
/**
 * Optimiseur de parcours côté interface : un Web Worker (`optimize.worker.ts`), créé à la première
 * tournée sélectionnée (`warm` : il lit et décode les rues tout de suite, hors du fil principal, pour
 * qu'un premier résultat arrive vite) ou à la première demande, et gardé pour les suivantes (il ne lit
 * les rues qu'une fois) ; terminé à « Annuler » (un autre est aussitôt préparé) et au démontage du
 * panneau de la Collecte (changement d'environnement). Une réponse n'est appliquée que si elle répond à
 * la dernière demande d'un worker vivant : après un changement d'environnement, aucun résultat
 * (« done ») n'arrive plus.
 *
 * Le résultat est rangé dans `optStore` (hors React), lu par la carte (tracé du parcours optimisé) et
 * par la relecture (fantôme « optimisé »). `window.__collecteOpt` (vérifications de bout en bout) compte
 * les workers créés et terminés et note chaque message reçu, même ignoré.
 */
import { useCallback, useEffect, useRef } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { Route } from "@/lib/collecte/optimize";
import type { OptimizeRequest, WorkerOut } from "./optimize.worker";

export type OptState = "idle" | "running" | "done" | "error";

/** Budget de la recherche (ms) : 5 s au plus. */
export const OPT_BUDGET_MS = 5000;

export interface OptStore {
  state: OptState;
  /** tournée et réglage de la demande */
  tourId: string | null;
  avoidLeft: boolean;
  /** meilleur parcours reçu (partiel pendant la recherche) */
  best: Route | null;
  /** résultats partiels reçus */
  partials: number;
  /** durée de la recherche (ms, horloge murale), une fois terminée */
  elapsedMs: number;
  error: string | null;
}

const IDLE: OptStore = { state: "idle", tourId: null, avoidLeft: false, best: null, partials: 0, elapsedMs: 0, error: null };
export const optStore = createStore<OptStore>()(() => IDLE);

/** Paramètres d'une demande (sans l'identifiant ni le budget, ajoutés ici). */
export type OptParams = Omit<OptimizeRequest, "type" | "id" | "budgetMs">;

interface OptLog {
  created: number;
  terminated: number;
  /** instants (horloge murale) des terminaisons */
  terminatedAt: number[];
  messages: { type: WorkerOut["type"]; id: number; at: number }[];
}
const log: OptLog = { created: 0, terminated: 0, terminatedAt: [], messages: [] };
if (typeof window !== "undefined") (window as unknown as { __collecteOpt?: OptLog }).__collecteOpt = log;

export interface Optimizer {
  state: OptState;
  best: Route | null;
  run(params: OptParams): void;
  cancel(): void;
  /** crée le worker s'il n'existe pas (il charge les rues aussitôt) */
  warm(): void;
}

export function useOptimizer(): Optimizer {
  const { state, best } = useStore(optStore);
  const worker = useRef<Worker | null>(null);
  // dernière demande : une réponse d'une demande plus ancienne est ignorée
  const seq = useRef(0);
  const t0 = useRef(0);

  const kill = useCallback(() => {
    const w = worker.current;
    if (!w) return;
    w.onmessage = null;
    w.onerror = null;
    w.terminate();
    worker.current = null;
    log.terminated++;
    log.terminatedAt.push(Date.now());
  }, []);

  // démontage : worker terminé, résultat effacé (la carte retire le tracé)
  useEffect(
    () => () => {
      seq.current++;
      kill();
      optStore.setState(IDLE);
    },
    [kill],
  );

  const spawn = useCallback((): Worker => {
    const w = new Worker(new URL("./optimize.worker.ts", import.meta.url), { type: "module" });
    log.created++;
    w.addEventListener("message", (e: MessageEvent<WorkerOut>) => log.messages.push({ type: e.data.type, id: e.data.id, at: Date.now() }));
    w.onmessage = (e: MessageEvent<WorkerOut>) => {
      const msg = e.data;
      if (worker.current !== w || msg.id !== seq.current) return;
      if (msg.type === "error") return optStore.setState({ state: "error", error: msg.message, elapsedMs: performance.now() - t0.current });
      const s = optStore.getState();
      if (msg.type === "partial") optStore.setState({ best: msg.route, partials: s.partials + 1 });
      else optStore.setState({ state: "done", best: msg.route, elapsedMs: performance.now() - t0.current });
    };
    w.onerror = (e) => {
      if (worker.current !== w) return;
      e.preventDefault();
      optStore.setState({ state: "error", error: e.message || "le worker n'a pas démarré", elapsedMs: performance.now() - t0.current });
      kill();
    };
    worker.current = w;
    return w;
  }, [kill]);

  const run = useCallback(
    (params: OptParams) => {
      const id = ++seq.current;
      const w = worker.current ?? spawn();
      t0.current = performance.now();
      optStore.setState({ ...IDLE, state: "running", tourId: params.tourId, avoidLeft: params.avoidLeft });
      const req: OptimizeRequest = { type: "run", id, budgetMs: OPT_BUDGET_MS, ...params };
      w.postMessage(req);
    },
    [spawn],
  );

  const warm = useCallback(() => {
    if (!worker.current) spawn().postMessage({ type: "warm" });
  }, [spawn]);

  // la recherche ne s'interrompt pas : on termine le worker et on en prépare un autre pour la suite
  const cancel = useCallback(() => {
    seq.current++;
    worker.current?.postMessage({ type: "cancel" });
    kill();
    optStore.setState(IDLE);
    spawn().postMessage({ type: "warm" });
  }, [kill, spawn]);

  return { state, best, run, cancel, warm };
}
