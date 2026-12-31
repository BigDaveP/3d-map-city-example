/**
 * Index de recherche des données de référence (codes de zone, adresses du rôle, matricules :
 * /api/evaluation/recherche, statique et versionné), chargé à la demande par la barre d'application :
 * à la première frappe dans la recherche, pas avant (il pèse plus que tout le reste de la barre).
 * Une requête à la fois ; un échec laisse null et un nouvel essai n'a lieu qu'après
 * `FORECAST_RETRY_MS`, comme le résumé de la collecte ; une fois obtenu, il est gardé pour la page.
 */
import type { SearchIndex } from "@/lib/evaluation/data";
import { refDataUrl } from "@/lib/territoire/refDataUrl";
import { FORECAST_RETRY_MS } from "./store";

let index: SearchIndex | null = null;
let pending: Promise<SearchIndex | null> | null = null;
let triedAt = -Infinity;

/** Index déjà chargé, ou null (pas encore demandé, en chargement, ou indisponible). */
export const refIndexNow = (): SearchIndex | null => index;

/** Charge l'index (une fois par page) ; renvoie l'index, ou null si la requête échoue ou attend son nouvel essai. */
export function loadRefIndex(now = Date.now()): Promise<SearchIndex | null> {
  if (index) return Promise.resolve(index);
  if (pending) return pending;
  if (now - triedAt < FORECAST_RETRY_MS) return Promise.resolve(null);
  triedAt = now;
  pending = fetch(refDataUrl("evaluation/recherche"))
    .then((r) => (r.ok ? (r.json() as Promise<SearchIndex>) : null))
    .then(
      (idx) => (idx && Array.isArray(idx.mat) && Array.isArray(idx.addr) ? idx : null),
      () => null,
    )
    .then((idx) => (index = idx))
    .finally(() => {
      pending = null;
    });
  return pending;
}
