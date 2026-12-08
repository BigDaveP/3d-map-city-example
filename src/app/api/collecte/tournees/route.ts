/** Jeux de jours, tournées, parcours planifiés et historique des exécutions (simulation) : données statiques. */
import { getCollecteData } from "@/server/collecte";

export const dynamic = "force-static";

export async function GET() {
  // données statiques : en cache un jour, comme /api/aqueduc/network
  return Response.json(getCollecteData().tournees, { headers: { "cache-control": "public, max-age=86400" } });
}
