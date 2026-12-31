/** Unités du rôle d'évaluation foncière 2026 (caviardé, sans propriétaire), en colonnes : données statiques. */
import { getEvaluationData } from "@/server/evaluation";

export const dynamic = "force-static";

export async function GET() {
  // données statiques : en cache un jour ; l'adresse change avec elles (refDataUrl)
  return Response.json(getEvaluationData().unites, { headers: { "cache-control": "public, max-age=86400" } });
}
