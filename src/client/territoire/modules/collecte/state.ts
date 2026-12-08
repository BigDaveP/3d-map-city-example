/**
 * État propre à la Collecte (hors React pour la carte, hooks pour l'interface) : tournée sélectionnée
 * (son camion a la même identité) et semaine dont le parcours est affiché ; vue de chaque camion à
 * l'heure simulée. La position vient de l'exécution du jour (`liveRun`) ; l'écart au plan, la fin
 * projetée et le retard viennent du résumé (`toursOn`), comme les alertes de la cloche.
 */
import { useMemo } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { crewOf, gapLabel, toursOn, type TourToday } from "@/lib/collecte/alerts";
import type { Stream } from "@/lib/collecte/costs";
import type { ResumeData } from "@/lib/collecte/resume";
import { positionAt, snowSlowZones, type Run, type TruckPosition } from "@/lib/collecte/run";
import type { EnvAction } from "@/lib/territoire/day";
import { useResume, useSimNow, useTerritoire } from "../../useTerritoire";
import { liveRun, todayIds, type CollecteModel } from "./live";

export interface CollecteSel {
  /** tournée sélectionnée (et son camion) ; null : aucune */
  selection: string | null;
  /** semaine dont le parcours est affiché : semaines écoulées (0 : cette semaine) */
  week: number;
  /** carte des lenteurs (8 semaines) allumée : elle remplace l'état des rues */
  slow: boolean;
  /** liste des bacs oubliés dépliée dans le panneau */
  binsOpen: boolean;
  /** bac mis en avant dans la liste (« tournée:arête:côté ») ; null : aucun */
  binFocus: string | null;
}

export const collecteStore = createStore<CollecteSel>()(() => ({ selection: null, week: 0, slow: false, binsOpen: false, binFocus: null }));

/** Sélectionne une tournée (null : aucune), sur la semaine `week` (cette semaine par défaut). */
export const selectTour = (selection: string | null, week = 0) => collecteStore.setState({ selection, week });
export const setWeek = (week: number) => collecteStore.setState({ week });
export const setSlow = (slow: boolean) => collecteStore.setState({ slow });
/** Déplie (ou replie) la liste des bacs oubliés ; `focus` : le bac à mettre en avant. */
export const openBins = (binsOpen: boolean, focus: string | null = null) => collecteStore.setState({ binsOpen, binFocus: binsOpen ? focus : null });

/** Bac oublié signalé à t (le camion est passé sur son côté), avec sa tournée. */
export interface ReportedBin {
  id: string;
  tour: string;
  crew: string;
  stream: Stream;
  street: string;
  /** passage signalé du camion (ms) */
  pass: number;
  /** décision du retour (ms) ; null : à planifier */
  returnAt: number | null;
}

/** Bacs oubliés signalés à t, du plus récent au plus ancien (ceux dont le camion n'est pas encore passé n'y sont pas). */
export function reportedBins(trucks: readonly TruckView[], t: number): ReportedBin[] {
  return trucks
    .flatMap((v) => (v.today?.bins ?? []).filter((b) => t >= b.pass).map((b) => ({ id: b.id, tour: v.id, crew: crewOf(v.id), stream: v.stream, street: b.street, pass: b.pass, returnAt: b.returnAt })))
    .sort((a, b) => b.pass - a.pass);
}

export function useCollecteSel(): CollecteSel {
  return useStore(collecteStore);
}

/** « Équipe 3 · ordures » : les équipes d'ordures et de recyclage ont les mêmes numéros. */
export const truckTitle = (id: string, stream: Stream) => `${crewOf(id)} · ${stream}`;

export interface TruckView {
  id: string;
  stream: Stream;
  title: string;
  run: Run;
  pos: TruckPosition;
  /** en service : parti et pas encore rentré */
  onDuty: boolean;
  /** roule (collecte ou trajet) : sa fiche le suit à chaque image ; à l'arrêt (pause, vidage) : fixe */
  moving: boolean;
  /** tournée du jour lue dans le résumé ; null tant qu'il n'est pas chargé */
  today: TourToday | null;
  /** « +12 min », « à l'heure », « … » sans résumé */
  gap: string;
  /** en retard (plus de 20 min sur le plan nominal, pause prévue comprise), à t */
  late: boolean;
}

/** Vue de chaque camion du jour à l'heure t. */
export function trucksAt(m: CollecteModel, t: number, actions: readonly EnvAction[], resume: ResumeData | null): TruckView[] {
  const slow = snowSlowZones(t, actions);
  const today = new Map(toursOn(t, actions, resume, slow).map((x) => [x.id, x]));
  return todayIds(m, t).map((id) => {
    const tour = m.tours.get(id)!;
    const run = liveRun(m, id, t, actions, slow);
    const pos = positionAt(m.g, run, t);
    const x = today.get(id) ?? null;
    return {
      id,
      stream: tour.stream,
      title: truckTitle(id, tour.stream),
      run,
      pos,
      onDuty: pos.state !== "avant" && pos.state !== "fini",
      moving: pos.state === "route" || pos.state === "collecte",
      today: x,
      gap: x ? gapLabel(x.lateMin) : "…",
      late: !!x && x.lateSince !== null && t >= x.lateSince && t < x.end,
    };
  });
}

/** Camions du jour, recalculés chaque seconde de l'horloge réelle (et à chaque décision). */
export function useTrucks(m: CollecteModel): { t: number; trucks: TruckView[] } {
  const t = useSimNow();
  const actions = useTerritoire((s) => s.actions);
  const resume = useResume();
  const trucks = useMemo(() => trucksAt(m, t, actions, resume), [m, t, actions, resume]);
  return { t, trucks };
}

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** Avancement et remplissage en petit : « 62 % · bac 71 % ». */
export const progressLine = (v: TruckView) => `${pct(v.pos.progress)} · bac ${pct(v.pos.fill)}`;

/** Minutes d'arrêt de la panne de l'exécution (C14), ou null sans panne. */
export const breakdownMinutes = (v: TruckView): number | null => (v.run.breakdown ? Math.round((v.run.breakdown[1] - v.run.breakdown[0]) / 60_000) : null);

/** Ligne en petit de la fiche du camion : pendant une panne, « Panne — arrêt 47 min » ; sinon l'avancement. */
export const cardLine = (v: TruckView) => (v.pos.state === "panne" ? `Panne — arrêt ${breakdownMinutes(v)} min` : progressLine(v));

/** État du camion en quelques mots. */
export const STATE_LABEL: Record<TruckPosition["state"], string> = {
  avant: "Au garage, départ à 7 h",
  route: "En route",
  collecte: "En collecte",
  vidage: "Au site de dépôt",
  pause: "À l'arrêt",
  panne: "En panne",
  fini: "Tournée terminée",
};
