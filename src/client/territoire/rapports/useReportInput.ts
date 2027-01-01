"use client";
/**
 * Entrée du rapport vivant (`buildReport`) : l'heure figée du rapport, les décisions du visiteur, la
 * prévision et le résumé de la collecte du store commun (la scène les charge pour toute la page), les
 * taux et le secteur tracé de l'Évaluation, le mode de la scène ; pour les Travaux publics, les
 * chiffres de l'aqueduc de la route `/api/rapports/aqueduc`, demandés une fois par (t0, isolation).
 */
import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { cityShare, estimateRevenue, type TaxRates } from "@/lib/evaluation/aggregate";
import type { ReportInput } from "@/lib/rapports/model";
import { isolatedAt } from "../../aqueduc/store";
import type { EvaluationView } from "../modules/evaluation";
import { sectorResult, useEvaluation, type Sector } from "../modules/evaluation/state";
import { useForecast, useResume, useTerritoire } from "../useTerritoire";
import { aqueducKey, loadReportAqueduc, reportStore } from "./reportStore";

/**
 * Bilan du secteur tracé dans l'Évaluation (unités, valeur, revenu aux taux du panneau, part de la
 * ville) : null sans secteur, ou si les unités du rôle ne se chargent pas ; « chargement » le temps de
 * les lire (déjà chargées quand un secteur existe : il n'a pu être tracé que dans l'Évaluation).
 */
function useSectorFigures(sector: Sector | null, rates: TaxRates): ReportInput["sector"] | "chargement" {
  const [view, setView] = useState<EvaluationView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!sector || view) return;
    let live = true;
    import("../modules/evaluation")
      .then((m) => m.loadEvaluationView())
      .then(
        (v) => live && setView(v),
        () => live && setFailed(true),
      );
    return () => {
      live = false;
    };
  }, [sector, view]);
  return useMemo(() => {
    if (!sector) return null;
    if (!view) return failed ? null : "chargement";
    const { units, agg } = sectorResult(view.d, sector);
    return { units: agg.units, value: agg.totalValue, revenue: estimateRevenue(view.d, units, rates).total, share: cityShare(agg, view.cityTotal) };
  }, [sector, view, failed, rates]);
}

/**
 * Entrée du rapport de la direction ouverte, ou null : hors d'un rapport de direction (index, aucune
 * page), avant que le pont n'ait posé la page, ou le temps de lire le bilan du secteur tracé.
 */
export function useReportInput(): ReportInput | null {
  const route = useStore(reportStore, (s) => s.route);
  const t0 = useStore(reportStore, (s) => s.t0);
  const aqueduc = useStore(reportStore, (s) => s.aqueduc);
  const aqueducFor = useStore(reportStore, (s) => s.aqueducFor);
  const actions = useTerritoire((s) => s.actions);
  const forecast = useForecast();
  const resume = useResume();
  const mode = useTerritoire((s) => s.mode);
  const fallback = useTerritoire((s) => s.fallback);
  const rates = useEvaluation((s) => s.rates);
  const drawn = useEvaluation((s) => s.sector);

  const direction = route && route.direction !== "index" ? route.direction : null;
  // seul le rapport des Travaux publics demande l'aqueduc, à t0 et avec l'isolation du visiteur
  const tp = direction === "travaux-publics";
  const iso = tp && t0 !== null ? isolatedAt(actions, t0) : null;
  useEffect(() => {
    if (tp && t0 !== null) loadReportAqueduc(t0, iso);
  }, [tp, t0, iso]);
  const sector = useSectorFigures(direction === "evaluation-finances" ? drawn : null, rates);

  return useMemo((): ReportInput | null => {
    if (!direction || t0 === null || !route?.seed || sector === "chargement") return null;
    return {
      direction,
      t0,
      actions,
      forecast,
      resume,
      // une réponse pour une autre heure (avant que l'effet ne redemande) ne vaut pas pour celle-ci
      aqueduc: tp ? (aqueducFor === aqueducKey(t0, iso) ? aqueduc : "chargement") : null,
      seed: route.seed,
      rates,
      sector,
      mode: fallback ? "classic" : mode,
    };
  }, [direction, t0, route, sector, tp, iso, aqueducFor, aqueduc, actions, forecast, resume, rates, fallback, mode]);
}
