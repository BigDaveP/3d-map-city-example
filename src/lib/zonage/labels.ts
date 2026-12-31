/**
 * Choix des codes de zone qui portent une inscription HTML : les plus proches du centre de l'écran,
 * avec hystérésis (une étiquette déjà affichée compte à `bonus` × sa distance), pour que l'ensemble ne
 * clignote pas quand la caméra bouge un peu. Module pur.
 */

/** Codes retenus, au plus `max`, par distance pondérée croissante puis par code. */
export function pickLabels(cands: readonly { code: string; dist: number }[], shown: readonly string[], max = 12, bonus = 0.8): string[] {
  const vus = new Set(shown);
  return cands
    .map((c) => ({ code: c.code, score: c.dist * (vus.has(c.code) ? bonus : 1) }))
    .sort((a, b) => a.score - b.score || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .slice(0, max)
    .map((c) => c.code);
}
