import { getEvaluationData } from "@/server/evaluation";
import { EvaluationSummaryView } from "./EvaluationSummaryView";

/**
 * Résumé de l'évaluation foncière rendu par le serveur, lisible sans JavaScript : valeur totale, unités
 * et répartition par utilisation, lues dans data/evaluation/unites.json. La scène 3D le recouvre une
 * fois montée.
 */
export function EvaluationSummary() {
  return <EvaluationSummaryView data={getEvaluationData().unites} />;
}
