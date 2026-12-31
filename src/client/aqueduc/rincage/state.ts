/**
 * État de « Planifier un rinçage » (Zustand, sans React pour la carte ; hook pour le panneau) : section
 * ouverte, secteur, tranche (journée de la campagne) et heure de départ choisie (null : l'heure
 * proposée, `defaultStart`, qui suit l'horloge). `step` : étape mise en avant (alerte, liste).
 *
 * Le plan en préparation (`draftPlan`) et le plan planifié (`plannedFlush`) se déduisent de cet état,
 * de l'heure simulée et des actions du visiteur : rien d'autre n'est gardé.
 */
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { RINCAGE, type FlushCampaign } from "@/lib/aqueduc/rincage";
import { activeFlush, defaultStart, schedule, startBounds, type ActiveFlush, type FlushPlan } from "@/lib/aqueduc/rincagePlan";
import type { EnvAction } from "@/lib/territoire/day";
import type { RincageData } from "./data";

export interface RincageState {
  open: boolean;
  sectorId: string;
  tranche: number;
  /** heure de départ choisie ; null : `defaultStart(maintenant)` */
  start: number | null;
  /** étape mise en avant (rang dans le plan) ; null : aucune */
  step: number | null;
}

const initial = (): RincageState => ({ open: false, sectorId: "centre-ville", tranche: 0, start: null, step: null });

export const rincageStore = createStore<RincageState>()(initial);

export function useRincage<T>(sel: (s: RincageState) => T): T {
  return useStore(rincageStore, sel);
}

/** Change de secteur : première journée de sa campagne, départ proposé. */
export const pickSector = (sectorId: string) => rincageStore.setState({ sectorId, tranche: 0, start: null, step: null });
export const pickTranche = (tranche: number) => rincageStore.setState({ tranche, step: null });
export const pickStart = (start: number | null) => rincageStore.setState({ start });

/** Heure de départ retenue à l'heure t : le choix du visiteur (ou la proposition), dans les bornes permises. */
export function effectiveStart(s: Pick<RincageState, "start">, t: number): number {
  const { min, max } = startBounds(t);
  return Math.min(Math.max(s.start ?? defaultStart(t), min), max);
}

/** Plan en préparation à l'heure t : la tranche choisie, à l'heure de départ retenue ; null sans données. */
export function draftPlan(d: RincageData | null, s: RincageState, t: number): FlushPlan | null {
  const c = d?.campaigns.find((x) => x.sectorId === s.sectorId);
  if (!c || c.steps.length === 0) return null;
  return schedule(c, Math.min(s.tranche, c.tranches.length - 1), effectiveStart(s, t), d!.breakSegs);
}

/** Rinçage planifié, ni annulé ni terminé, à l'heure t : la section montre le plan et « Annuler le rinçage ». */
export function plannedFlush(t: number, actions: readonly EnvAction[]): ActiveFlush | null {
  const f = activeFlush(t, actions);
  return f && f.cancelledAt === null && t < f.plan.end ? f : null;
}

/**
 * Plan montré sur la carte à l'heure t : le plan planifié ; sinon, section ouverte, le plan en
 * préparation ; sinon le dernier rinçage terminé tant que court son avis d'eau colorée. `f` : le
 * rinçage planifié dont la carte suit l'état (null pour un aperçu).
 */
export function shownPlan(d: RincageData | null, s: RincageState, t: number, actions: readonly EnvAction[]): { plan: FlushPlan; f: ActiveFlush | null } | null {
  const planned = plannedFlush(t, actions);
  if (planned) return { plan: planned.plan, f: planned };
  if (s.open) {
    const plan = draftPlan(d, s, t);
    return plan ? { plan, f: null } : null;
  }
  const f = activeFlush(t, actions);
  return f && f.cancelledAt === null && t < f.plan.noticeEnd ? { plan: f.plan, f } : null;
}

export interface PlanSummary {
  steps: number;
  /** durée totale (ms) */
  durationMs: number;
  /** eau évacuée par les poteaux : débit × durée de rinçage de chaque étape (m³) */
  waterM3: number;
  addresses: number;
  /** étapes dont l'isolation manque une vanne à moins de 150 m */
  unvalvedSteps: number;
  /** conduites de distribution et maîtresses du secteur rincées par la campagne, et leur total (m) */
  flushedM: number;
  lengthM: number;
}

/** Résumé d'une tranche planifiée (`p`) dans sa campagne (`c`, pour la couverture du secteur). */
export function planSummary(p: FlushPlan, c: Pick<FlushCampaign, "lengthM" | "unflushedM">): PlanSummary {
  let waterM3 = 0;
  for (const s of p.steps) waterM3 += (s.flowLs * Math.max(0, s.t1 - s.t0 - RINCAGE.setupMin * 60_000)) / 1e6;
  return {
    steps: p.steps.length,
    durationMs: p.end - p.start,
    waterM3,
    addresses: p.addresses,
    unvalvedSteps: p.steps.filter((s) => s.unvalved > 0).length,
    flushedM: c.lengthM - c.unflushedM,
    lengthM: c.lengthM,
  };
}
