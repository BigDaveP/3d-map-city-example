/** Résumé de la semaine en cours par tournée (simulation), lu par les alertes et l'accueil : données statiques. */
import { getCollecteData } from "@/server/collecte";

export const dynamic = "force-static";

export async function GET() {
  // données statiques : en cache un jour, comme /api/aqueduc/network
  return Response.json(getCollecteData().resume, { headers: { "cache-control": "public, max-age=86400" } });
}
