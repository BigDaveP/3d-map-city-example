/** Zones réelles du règlement de zonage de la Ville, simplifiées : données statiques. */
import { getZonageData } from "@/server/zonage";

export const dynamic = "force-static";

export async function GET() {
  // données statiques : en cache un jour ; l'adresse change avec elles (refDataUrl)
  return Response.json(getZonageData(), { headers: { "cache-control": "public, max-age=86400" } });
}
