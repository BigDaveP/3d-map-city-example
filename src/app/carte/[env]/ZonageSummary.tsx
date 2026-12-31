import { getZonageData } from "@/server/zonage";
import { ZonageSummaryView } from "./ZonageSummaryView";

/**
 * Résumé du zonage rendu par le serveur, lisible sans JavaScript : zones et groupes d'usage, lus dans
 * data/zonage/zones.json. La scène 3D le recouvre une fois montée.
 */
export function ZonageSummary() {
  return <ZonageSummaryView data={getZonageData()} />;
}
