import { getCollecteData } from "@/server/collecte";
import { CollecteSummaryView } from "./CollecteSummaryView";

/**
 * Résumé de la collecte rendu par le serveur, lisible sans JavaScript : tournées du jour à l'heure
 * actuelle, lues dans le résumé statique (data/collecte/resume.json). La scène 3D le recouvre une fois montée.
 */
export function CollecteSummary() {
  return <CollecteSummaryView t={Date.now()} resume={getCollecteData().resume} />;
}
