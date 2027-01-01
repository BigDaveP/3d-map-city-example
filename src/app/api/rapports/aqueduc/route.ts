/**
 * Chiffres de l'Aqueduc du rapport des Travaux publics (Simulation) à l'heure t : incident du jour,
 * adresses touchées, secteurs et longueurs des campagnes de rinçage. Le modèle ne vit que sur le
 * serveur ; le rendu serveur du rapport appelle la même fonction (`aqueducReport`).
 * ?t=<ms sim, requis>&isolated=<ms, ou vide : tronçon isolé par le visiteur>
 */
import { aqueducReport } from "@/lib/rapports/aqueduc";
import { getCampaignLengths, getModel, numParam } from "@/server/aqueduc";

export const dynamic = "force-dynamic";

const bad = () => new Response("Paramètres invalides", { status: 400 });

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const t = numParam(q.get("t"));
  const isolated = numParam(q.get("isolated"));
  if (t === null || t === undefined || isolated === undefined) return bad();
  return Response.json(aqueducReport(getModel(), t, isolated, getCampaignLengths()), { headers: { "cache-control": "no-store" } });
}
