/**
 * Résultat de l'optimiseur, hors React (lu par la carte, le fantôme et la relecture ; testé sous Node) :
 * état de la recherche, tournée et réglage de la demande, meilleur parcours reçu. `useOptimizer` l'écrit.
 */
import { createStore } from "zustand/vanilla";
import type { Route } from "@/lib/collecte/optimize";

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

export const IDLE: OptStore = { state: "idle", tourId: null, avoidLeft: false, best: null, partials: 0, elapsedMs: 0, error: null };
export const optStore = createStore<OptStore>()(() => IDLE);

/**
 * Parcours optimisé terminé pour la tournée `id`, ou null (recherche en cours, autre tournée) : le seul
 * sélecteur que lisent la carte, le fantôme et la relecture. Le tableau de la section « Optimiser »
 * montre aussi les résultats partiels, pendant la recherche.
 */
export const optimisedRoute = (s: OptStore, id: string | null): Route | null => (id !== null && s.state === "done" && s.tourId === id ? s.best : null);

