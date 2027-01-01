/**
 * Graine des rapports (données statiques, côté serveur) : point d'étiquette des zones de
 * stationnement de nuit, agrégats par quartier du Zonage (Aménagement) ou du rôle (Évaluation et
 * finances), règle des 5 unités déjà appliquée. Le client ne charge jamais le rôle pour un tableau.
 * Calculée une fois par direction, puis mémorisée.
 */
import "server-only";
import type { ZoneId } from "@/lib/territoire/day";
import { labelPoint } from "@/lib/territoire/geo";
import type { DirectionId } from "@/lib/rapports/directions";
import type { ReportSeed } from "@/lib/rapports/model";
import { amenagementSeed, evaluationSeed } from "@/lib/rapports/quartiers";
import { getEvaluationData } from "./evaluation";
import { getDeneigementData } from "./territoire/deneigement";
import { getZonageBuilt, getZonageData } from "./zonage";

const g = globalThis as unknown as { __reportSeeds?: Map<DirectionId, ReportSeed> };

export function reportSeed(direction: DirectionId): ReportSeed {
  const seeds = (g.__reportSeeds ??= new Map());
  let seed = seeds.get(direction);
  if (!seed) {
    const zonePoints = Object.fromEntries(getDeneigementData().zones.map((z) => [z.id, labelPoint(z.polygon)])) as Record<ZoneId, [number, number]>;
    seed = {
      zonePoints,
      amenagement: direction === "amenagement" ? amenagementSeed(getZonageData(), getZonageBuilt()) : null,
      evaluation: direction === "evaluation-finances" ? evaluationSeed(getEvaluationData().unites) : null,
    };
    seeds.set(direction, seed);
  }
  return seed;
}
