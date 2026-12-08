/** Réseau routier réel (AQréseau) et bacs estimés par côté de rue (RQA, simulation) : données statiques. */
import { getCollecteData } from "@/server/collecte";

export const dynamic = "force-static";

export async function GET() {
  // données statiques : en cache un jour, comme /api/aqueduc/network
  return Response.json(getCollecteData().rues, { headers: { "cache-control": "public, max-age=86400" } });
}
