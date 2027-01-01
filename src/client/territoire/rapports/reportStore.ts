/**
 * État du rapport ouvert (Zustand, sans React), lu par la scène persistante : quelle page de rapport
 * est affichée (une direction ou l'index) et sa graine rendue par le serveur. Le pont (`ReportBridge`)
 * le pose à l'ouverture de la page et l'efface en la quittant.
 */
import { createStore } from "zustand/vanilla";
import type { DirectionId } from "@/lib/rapports/directions";
import type { ReportSeed } from "@/lib/rapports/model";

export interface ReportRoute {
  direction: DirectionId | "index";
  /** données statiques du rapport (serveur) ; null pour l'index */
  seed: ReportSeed | null;
}

export interface ReportState {
  /** page de rapport affichée ; null hors des rapports */
  route: ReportRoute | null;
}

export const reportStore = createStore<ReportState>()(() => ({ route: null }));

/** Une page de rapport s'ouvre (ou l'index). */
export function openReport(direction: ReportRoute["direction"], seed: ReportSeed | null) {
  reportStore.setState({ route: { direction, seed } });
}

/** On quitte la page de rapport. */
export function closeReport() {
  reportStore.setState({ route: null });
}
