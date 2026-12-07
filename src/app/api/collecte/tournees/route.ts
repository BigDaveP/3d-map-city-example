/** Jeux de jours, tournées, parcours planifiés et historique des exécutions (simulation) : données statiques. */
import { getCollecteData } from "@/server/collecte";

export const dynamic = "force-static";

export async function GET() {
  return Response.json(getCollecteData().tournees);
}
