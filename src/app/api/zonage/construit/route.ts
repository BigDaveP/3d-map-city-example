/** Ce qui est construit dans chaque zone (agrégats du rôle 2026 et indice d'usage) : données statiques. */
import { getZonageBuilt } from "@/server/zonage";

export const dynamic = "force-static";

export async function GET() {
  // données statiques : en cache un jour ; l'adresse change avec elles (refDataUrl)
  return Response.json(getZonageBuilt(), { headers: { "cache-control": "public, max-age=86400" } });
}
