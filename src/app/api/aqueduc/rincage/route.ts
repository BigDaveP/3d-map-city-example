/**
 * Campagnes de rinçage unidirectionnel des 10 secteurs simulés (dans l'ordre de CITY), calculées sur
 * le vrai réseau avec les vannes et poteaux réels de la Ville ; position des vannes utilisées ;
 * tronçons du bris du scénario (le tronçon et sa zone isolée), pour signaler un chevauchement.
 * Données statiques : le client planifie et exécute sans autre requête.
 */
import { CITY } from "@/lib/aqueduc/city";
import { isolate } from "@/lib/aqueduc/graph";
import { flushCampaign, nodeAt, type FlushCampaign } from "@/lib/aqueduc/rincage";
import { getModel, getRincage } from "@/server/aqueduc";

export const dynamic = "force-static";

export async function GET() {
  const m = getModel();
  const n = m.network;
  const ri = getRincage();
  const campaigns: FlushCampaign[] = CITY.sectorSeeds.map((s) => flushCampaign(m, ri, s.id));
  // position des vannes utilisées : leur nœud
  const nodeOf = new Map<string, number>();
  for (const list of ri.valvesBySeg.values()) for (const v of list) nodeOf.set(v.label, v.node);
  const valves: Record<string, [number, number]> = {};
  for (const label of [...new Set(campaigns.flatMap((c) => c.steps.flatMap((s) => s.valves)))].sort()) valves[label] = nodeAt(n, nodeOf.get(label)!);
  const brk = n.byId.get(CITY.breakSegment)!;
  const breakSegs = [...new Set([brk, ...isolate(n, brk, m.valves).isolated])].sort((a, b) => a - b);
  // données statiques : en cache un jour ; l'adresse change avec elles (refDataUrl)
  return Response.json({ campaigns, valves, breakSegs }, { headers: { "cache-control": "public, max-age=86400" } });
}
