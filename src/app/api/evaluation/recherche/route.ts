/** Index de la recherche : codes de zone, rues, matricules et adresses du rôle : données statiques. */
import { getEvaluationData } from "@/server/evaluation";

export const dynamic = "force-static";

export async function GET() {
  // données statiques : en cache un jour ; l'adresse change avec elles (refDataUrl)
  return Response.json(getEvaluationData().recherche, { headers: { "cache-control": "public, max-age=86400" } });
}
