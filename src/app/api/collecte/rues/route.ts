/** Réseau routier réel (AQréseau) et bacs estimés par côté de rue (RQA, simulation) : données statiques. */
import { getCollecteData } from "@/server/collecte";

export const dynamic = "force-static";

export async function GET() {
  return Response.json(getCollecteData().rues);
}
