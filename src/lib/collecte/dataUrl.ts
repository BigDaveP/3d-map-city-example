/**
 * Adresse des données statiques de la collecte (`/api/collecte/{rues,tournees,resume}`), marquée de
 * leur version : les réponses sont gardées un jour en cache (`max-age=86400`), et des données
 * régénérées doivent être relues tout de suite, toutes ensemble (des tournées et un résumé de deux
 * générations différentes ne s'accordent pas). La version, une empreinte des trois fichiers, est posée
 * au build par next.config.ts (`COLLECTE_DATA_VERSION`) ; la route l'ignore.
 */
export type CollecteFile = "rues" | "tournees" | "resume";

export function collecteDataUrl(f: CollecteFile, version = process.env.COLLECTE_DATA_VERSION): string {
  return `/api/collecte/${f}${version ? `?v=${version}` : ""}`;
}
