"use client";
/**
 * Rapport vivant, par-dessus la scène persistante (spec 5.1 à 5.3) : le même rapport que le rendu
 * serveur (`ReportView`), refait à l'heure figée du rapport avec les décisions du visiteur, plus ce
 * qui demande JavaScript : la barre d'actions (« Imprimer / PDF », jamais désactivé ; « Mettre à
 * jour » quand l'horloge s'écarte de 15 min ; « Ouvrir … » chaque environnement couvert), un bouton
 * CSV par tableau et l'emplacement de la figure. Sur `/carte/rapports`, l'index des quatre rapports.
 *
 * La figure se prend dans la carte (`figure.ts`) : demandée dès que le rapport s'affiche, elle attend
 * la carte prête (`ctx`) ou son échec connu (`mapError`), et ses données (chiffres de l'aqueduc),
 * sous le délai de 10 s. Attendre le chargement
 * de la carte, à l'arrivée directe, n'est pas un échec. L'emplacement de la figure reçoit l'attente,
 * l'image ou « Figure indisponible : <raison> » ; la légende dit comment les inscriptions y sont
 * arrivées. En HTML-in-Canvas, les inscriptions en cours de capture sont rendues ici (`FigureLabels`).
 *
 * Le rendu peut échouer (morceau du rapport non chargé, calcul en erreur) : la scène l'entoure d'une
 * limite d'erreur (`ReportBoundary`) qui garde la carte et les décisions.
 *
 * Pilotage : `window.__rapports = { state(), figure(), setTimeoutMs(ms), hold(on) }` : direction
 * ouverte (ou « index »), heure et titre du rapport ; état de la figure, avec la taille de l'image
 * affichée et le nombre de prises commencées depuis le chargement de la page ; délai des figures suivantes (vérification du délai dépassé) ; prises retenues à l'étape
 * 6, tout posé (vérifications de l'attente et de l'abandon).
 */
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { csvHead, csvName, csvText } from "@/lib/rapports/csv";
import { reportTitle, updateOffer } from "@/lib/rapports/format";
import { buildReport, ratesNature, type Report, type ReportTable } from "@/lib/rapports/model";
import { FIGURE_BASEMAP_CREDIT } from "@/lib/territoire/about";
import { ENVS } from "@/lib/territoire/envs";
import { download } from "../../aqueduc/video";
import { useEvaluation } from "../modules/evaluation/state";
import type { SceneCtx } from "../modules/types";
import { urlMode, type Mode } from "../store";
import { useSimNow, useTerritoire } from "../useTerritoire";
import { abortFigure, figureCaptures, figureKey, figureStore, holdFigure, requestFigure, setFigureTimeoutMs, type FigureState } from "./figure";
import { FigureLabels } from "./FigureLabels";
import { ReportIndexView } from "./ReportIndexView";
import { refreshReport, reportFault, reportStore } from "./reportStore";
import { ReportView } from "./ReportView";
import { useReportInput } from "./useReportInput";
import "./rapports.css";

/** Pilotage (`reportFault`) : un calcul du rapport qui lève une erreur, comme `buildReport` en échec. */
function faultyReport(): never {
  throw new Error("calcul du rapport en échec (pilotage des vérifications)");
}

/** Attente de la figure ; l'emplacement `.rp-figure-slot` de `ReportView` la reçoit. */
const FIGURE_PENDING = "Figure en préparation…";
const PREPARING: FigureState = { status: "preparing" };

/** Télécharge un tableau du rapport en CSV (`<a download>`, comme la vidéo du scénario). */
function downloadCsv(r: Report, t: ReportTable) {
  const blob = new Blob([csvText(csvHead(r.recipient, r.period.label), t)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  download(url, csvName(r.direction, r.period.end, t.slug));
  // le téléchargement a lu le fichier ; l'adresse n'est plus utile
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** « Mettre à jour (il est maintenant 14 h 35) », seulement quand l'horloge s'écarte de 15 min de t0. */
function UpdateButton({ t0 }: { t0: number }) {
  const now = useSimNow();
  const offer = updateOffer(t0, now);
  if (!offer) return null;
  return (
    <button type="button" className="aq-btn" onClick={() => refreshReport()}>
      {offer}
    </button>
  );
}

/**
 * Figure du rapport `r` : demandée à l'affichage, puis à chaque changement de sa clé (heure, mode,
 * étiquettes, secteur) ou de la carte ; tant que la carte démarre (F11), ou que les données de la
 * figure arrivent (chiffres de l'aqueduc, m8), la demande attend sous le délai, sans prise.
 */
function useFigure(r: Report, ctx: SceneCtx | null, mapError: string | null): FigureState {
  const mode: Mode = useTerritoire((s) => (s.fallback ? "classic" : s.mode));
  const key = figureKey(r.direction, r.figure, mode);
  const starting = (!ctx && !mapError) || r.figure.waiting;
  // la spécification suit la clé : la lire au moment de la demande suffit
  const spec = r.figure;
  useEffect(() => requestFigure(ctx, spec, mode, key, starting), [ctx, starting, key]);
  // le rapport s'en va (index, autre direction) ou sa clé change : sa figure en cours s'arrête et
  // rend la carte (au changement de clé, React joue ce retrait avant la nouvelle demande)
  useEffect(() => () => abortFigure(key), [key]);
  return useStore(figureStore, (s) => (s.key === key ? s.state : PREPARING));
}

/** Emplacement de la figure : l'attente, l'image ou l'échec, rien d'autre (F17). */
function FigureSlot({ state }: { state: FigureState }) {
  if (state.status === "ready") return <img src={state.url} alt={state.caption} width={1600} height={900} />;
  return (
    <p className="rp-note" role="status">
      {state.status === "failed" ? `Figure indisponible : ${state.reason}` : FIGURE_PENDING}
    </p>
  );
}

/** Inscriptions HTML-in-Canvas de la figure en cours de capture (aucune hors de la capture). */
function FigureHic() {
  const hic = useStore(figureStore, (s) => s.hic);
  // une instance par prise : ni ancres ni comptes de captures d'une prise précédente
  return hic ? <FigureLabels key={hic.run} ctx={hic.ctx} keys={hic.keys} boxes={hic.boxes} lines={hic.lines} /> : null;
}

/** Le rapport d'une direction, avec ce qui demande JavaScript (barre d'actions, figure, CSV). */
function LiveReport({ report, mode, ctx, mapError }: { report: Report; mode: Mode | null; ctx: SceneCtx | null; mapError: string | null }) {
  const figure = useFigure(report, ctx, mapError);
  return (
    <>
      <ReportView
        report={report}
        mode={mode}
        slots={{
          actions: (
            <>
              <button type="button" className="aq-btn aq-pri" onClick={() => window.print()}>
                Imprimer / PDF
              </button>
              <UpdateButton t0={report.period.end} />
              {report.open.map((env) => (
                <Link key={env} className="aq-btn" href={`/carte/${env}${location.search}`}>
                  Ouvrir {ENVS[env].title}
                </Link>
              ))}
            </>
          ),
          figure: <FigureSlot state={figure} />,
          figureCaption: figure.status === "ready" ? figure.caption : undefined,
          figureCredit: figure.status === "ready" ? FIGURE_BASEMAP_CREDIT : undefined,
          csv: (t) => (
            <button type="button" className="aq-btn rp-csv" aria-label={`Télécharger « ${t.title} » en CSV`} onClick={() => downloadCsv(report, t)}>
              CSV
            </button>
          ),
        }}
      />
      <FigureHic />
    </>
  );
}

export default function ReportScreen({ ctx, mapError }: { ctx: SceneCtx | null; mapError: string | null }) {
  const route = useStore(reportStore, (s) => s.route);
  const input = useReportInput();
  // taux du panneau de l'Évaluation : la carte de l'index les suit, comme le rapport
  const rates = ratesNature(useEvaluation((s) => s.rates));
  // pilotage : un calcul du rapport en échec, pour la limite d'erreur de la scène (`ReportBoundary`)
  const fault = useStore(reportFault, (s) => s.on);
  const report = useMemo(() => input && (fault ? faultyReport() : buildReport(input)), [input, fault]);
  // ?mode de l'URL, gardé dans les liens vers les autres rapports et les vues 3D
  const mode = urlMode(location.search);

  useEffect(() => {
    const w = window as unknown as { __rapports?: unknown };
    const api = {
      state() {
        const { route, t0 } = reportStore.getState();
        const direction = route?.direction ?? null;
        return { direction, t0, title: direction && direction !== "index" && t0 !== null ? reportTitle(t0) : null };
      },
      figure() {
        const img = document.querySelector<HTMLImageElement>(".rp-screen .rp-figure-slot img");
        return { ...figureStore.getState().state, width: img?.naturalWidth || undefined, height: img?.naturalHeight || undefined, captures: figureCaptures() };
      },
      setTimeoutMs: setFigureTimeoutMs,
      hold: holdFigure,
    };
    w.__rapports = api;
    return () => {
      if (w.__rapports === api) delete w.__rapports;
      // le rapport quitte la scène : la figure en cours s'arrête et rend la carte
      abortFigure();
    };
  }, []);

  if (route?.direction === "index")
    return (
      <section className="rp-screen" aria-label="Rapports">
        <ReportIndexView mode={mode} rates={rates} />
      </section>
    );
  if (!report)
    return (
      <section className="rp-screen" aria-label="Rapport">
        <p className="rp-wait" role="status">
          Préparation du rapport…
        </p>
      </section>
    );
  return (
    <section className="rp-screen" aria-label="Rapport">
      <LiveReport report={report} mode={mode} ctx={ctx} mapError={mapError} />
    </section>
  );
}
