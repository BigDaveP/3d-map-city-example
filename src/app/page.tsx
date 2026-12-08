import type { Metadata, Viewport } from "next";
import { Home } from "@/client/territoire/home/Home";
import { WeatherSummary } from "@/client/territoire/home/Weather";
import "@/client/territoire/home/home.css";
import { homeSnapshot, type Mode } from "@/lib/territoire/home";
import { getCollecteData } from "@/server/collecte";
import { getForecast } from "@/server/territoire/meteo";

export const metadata: Metadata = {
  title: "Vue d'ensemble · Territoire · Trois-Rivières (démo non officielle)",
  description:
    "Démo non officielle de gestion du territoire : alertes de la ville, environnements Aqueduc, Déneigement et Collecte en 3D, météo d'Environnement Canada, données ouvertes et simulation.",
};

/** Barre claire du navigateur, comme celle de l'accueil. */
export const viewport: Viewport = { themeColor: "#ffffff" };

/**
 * Accueil : l'état de la ville à l'heure actuelle, sans action de visiteur (ce que voit quelqu'un
 * qui arrive), rendu par le serveur et lisible sans JavaScript ; l'îlot client le recalcule ensuite
 * avec l'horloge et les décisions du visiteur. `?mode=classic|hic` n'a pas d'effet ici (pas de
 * carte) : il est transmis aux liens vers les vues 3D.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { mode } = await searchParams;
  const m: Mode | null = mode === "classic" || mode === "hic" ? mode : null;
  // délai de 5 s au plus, cache de 30 min, échec gardé 90 s (pas d'attente à chaque requête) ;
  // dernière prévision reçue si ECCC ne répond plus, sinon null (neige simulée)
  const forecast = await getForecast();
  // alertes : allAlerts(maintenant, aucune action, snowSource(prévision), résumé de la collecte), avec
  // l'état de chaque environnement ; le résumé (data/collecte/resume.json) est lu une fois, puis gardé
  const snapshot = homeSnapshot(Date.now(), [], forecast, getCollecteData().resume, m);
  return <Home snapshot={snapshot} forecast={forecast} mode={m} weather={<WeatherSummary forecast={forecast} />} />;
}
