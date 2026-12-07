/** Résumé de la semaine en cours par tournée (simulation), lu par les alertes et l'accueil : données statiques. */
import { getCollecteData } from "@/server/collecte";

export const dynamic = "force-static";

export async function GET() {
  return Response.json(getCollecteData().resume);
}
