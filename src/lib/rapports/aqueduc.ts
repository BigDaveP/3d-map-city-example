/**
 * Chiffres de l'Aqueduc pour le rapport des Travaux publics (Simulation) : incident du jour, adresses
 * touchées, état de chaque secteur et longueurs des campagnes de rinçage. Le modèle ne vit que sur le
 * serveur : la route `/api/rapports/aqueduc` et le rendu serveur appellent cette même fonction pure.
 */
import { CITY } from "../aqueduc/city";
import { isolate } from "../aqueduc/graph";
import { dayIncident } from "../aqueduc/scenario";
import { incidentImpact, readingsAt, sectorStats, type Model } from "../aqueduc/sim";

export interface AqueducReportData {
  t: number;
  /** bris du jour ; null avant 14 h */
  incident: { startedAt: number; restoredAt: number | null; closed: boolean; sectorId: string } | null;
  impact: { lowPressureAddresses: number; withoutWaterAddresses: number };
  /** les 10 secteurs, dans l'ordre de `CITY.sectorSeeds` */
  sectors: { id: string; name: string; served: number; flowLs: number; nightRatio: number; sensorAlerts: number }[];
  /** longueurs des campagnes de rinçage par secteur (m) ; null : non demandées */
  lengths: Record<string, { lengthM: number; unflushedM: number }> | null;
}

/**
 * État de l'aqueduc à l'heure t, l'incident construit comme le résumé serveur de l'Aqueduc
 * (`AqueducSummary`) : vannes fermées dès `isolatedAt` (le visiteur) ou à l'intervention.
 */
export function aqueducReport(m: Model, t: number, isolatedAt: number | null, lengths: AqueducReportData["lengths"]): AqueducReportData {
  const seg = m.network.byId.get(CITY.breakSegment)!;
  const day = dayIncident(t, isolatedAt, isolate(m.network, seg, m.valves).valves);
  const inc = day ? { segment: seg, ...day } : null;
  const readings = readingsAt(m, t, inc);
  const alerts = new Map<string, number>();
  m.sensors.forEach((s, i) => readings[i].status === "alerte" && alerts.set(s.sector, (alerts.get(s.sector) ?? 0) + 1));
  const stats = new Map(sectorStats(m, t, inc).map((s) => [s.id, s]));
  const sectors = CITY.sectorSeeds.map(({ id }) => {
    const sec = m.sectors.find((s) => s.id === id)!;
    const s = stats.get(id)!;
    return { id, name: sec.name, served: s.served, flowLs: s.flowLs, nightRatio: s.nightRatio, sensorAlerts: alerts.get(id) ?? 0 };
  });
  return {
    t,
    incident: day && { startedAt: day.startedAt, restoredAt: day.restoredAt, closed: day.closedValves.length > 0, sectorId: m.sectors[m.sectorOf[seg]].id },
    impact: incidentImpact(m, t, inc),
    sectors,
    lengths,
  };
}
