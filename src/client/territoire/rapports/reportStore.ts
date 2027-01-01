/**
 * État du rapport ouvert (Zustand, sans React), lu par la scène persistante : quelle page de rapport
 * est affichée (une direction ou l'index) et sa graine rendue par le serveur, l'heure du rapport et
 * les chiffres de l'aqueduc demandés pour elle. Le pont (`ReportBridge`) le pose à l'ouverture de la
 * page et l'efface en la quittant.
 *
 * L'heure du rapport (`t0`, spec 5.2) est l'heure simulée à l'ouverture, puis figée : l'horloge
 * continue, le rapport ne bouge pas tant que le visiteur ne demande pas « Mettre à jour ».
 */
import { createStore } from "zustand/vanilla";
import type { AqueducReportData } from "@/lib/rapports/aqueduc";
import type { DirectionId } from "@/lib/rapports/directions";
import type { ReportSeed } from "@/lib/rapports/model";
import { simNow } from "../store";

export interface ReportRoute {
  direction: DirectionId | "index";
  /** données statiques du rapport (serveur) ; null pour l'index */
  seed: ReportSeed | null;
}

export interface ReportState {
  /** page de rapport affichée ; null hors des rapports */
  route: ReportRoute | null;
  /** heure simulée du rapport, figée à l'ouverture ; null hors des rapports */
  t0: number | null;
  /**
   * Chiffres de l'aqueduc du rapport des Travaux publics (`/api/rapports/aqueduc`) pour `aqueducFor` ;
   * null : pas demandés
   */
  aqueduc: AqueducReportData | null | "chargement" | "erreur";
  /** demande à laquelle répond `aqueduc` : « <t0>|<isolatedAt ou vide> » ; null sans demande */
  aqueducFor: string | null;
}

export const reportStore = createStore<ReportState>()(() => ({ route: null, t0: null, aqueduc: null, aqueducFor: null }));

/**
 * Pilotage (vérification de la limite d'erreur du rapport) : tant que `on`, le calcul du rapport lève
 * une erreur au rendu, comme un `buildReport` en échec (`__territoire.reportFault(on)`).
 */
export const reportFault = createStore<{ on: boolean }>()(() => ({ on: false }));

let aqueducAbort: AbortController | null = null;

/** Oublie les chiffres de l'aqueduc et annule leur requête en cours. */
function dropAqueduc() {
  aqueducAbort?.abort();
  aqueducAbort = null;
  reportStore.setState({ aqueduc: null, aqueducFor: null });
}

/**
 * Une page de rapport s'ouvre (ou l'index) : l'heure du rapport est prise à l'horloge simulée quand
 * la direction change ou qu'il n'y en avait pas ; sinon elle reste.
 */
export function openReport(direction: ReportRoute["direction"], seed: ReportSeed | null, now = Date.now()) {
  const { route, t0 } = reportStore.getState();
  const fresh = t0 === null || route?.direction !== direction;
  reportStore.setState({ route: { direction, seed }, ...(fresh ? { t0: simNow(now) } : {}) });
}

/** « Mettre à jour » : le rapport est refait à l'heure simulée courante. */
export function refreshReport(now = Date.now()) {
  reportStore.setState({ t0: simNow(now) });
}

/** On quitte la page de rapport. */
export function closeReport() {
  dropAqueduc();
  reportStore.setState({ route: null, t0: null });
}

/** Clé d'une demande des chiffres de l'aqueduc. */
export const aqueducKey = (t0: number, isolatedAt: number | null) => `${t0}|${isolatedAt ?? ""}`;

/**
 * Chiffres de l'aqueduc à `t0`, tronçon isolé par le visiteur à `isolatedAt` : demandés une fois par
 * couple (`t0`, `isolatedAt`). Une réponse en échec donne « erreur » (le rapport dit « Données de
 * l'aqueduc indisponibles » et le reste s'affiche) ; elle n'est redemandée qu'à une autre heure.
 */
export function loadReportAqueduc(t0: number, isolatedAt: number | null) {
  const key = aqueducKey(t0, isolatedAt);
  if (reportStore.getState().aqueducFor === key) return;
  aqueducAbort?.abort();
  const ctl = (aqueducAbort = new AbortController());
  reportStore.setState({ aqueduc: "chargement", aqueducFor: key });
  fetch(`/api/rapports/aqueduc?t=${t0}&isolated=${isolatedAt ?? ""}`, { cache: "no-store", signal: ctl.signal })
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<AqueducReportData>;
    })
    .then(
      (aqueduc) => ctl === aqueducAbort && reportStore.setState({ aqueduc }),
      () => ctl === aqueducAbort && !ctl.signal.aborted && reportStore.setState({ aqueduc: "erreur" }),
    );
}
