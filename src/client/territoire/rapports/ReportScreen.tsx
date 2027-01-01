"use client";
/**
 * Rapport vivant, par-dessus la scène persistante (spec 5.1 à 5.3) : le même rapport que le rendu
 * serveur (`ReportView`), refait à l'heure figée du rapport avec les décisions du visiteur, plus ce
 * qui demande JavaScript : la barre d'actions (« Imprimer / PDF », jamais désactivé ; « Mettre à
 * jour » quand l'horloge s'écarte de 15 min ; « Ouvrir … » chaque environnement couvert), un bouton
 * CSV par tableau et l'emplacement de la figure. Sur `/carte/rapports`, l'index des quatre rapports.
 *
 * La figure se prend dans la carte : elle n'est demandée qu'une fois la carte prête (`ctx`) ou son
 * échec connu (`mapError`). Attendre le chargement de la carte, à l'arrivée directe, n'est pas un échec.
 *
 * Pilotage : `window.__rapports = { state() }` : direction ouverte (ou « index »), heure et titre du
 * rapport.
 */
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { csvHead, csvName, csvText } from "@/lib/rapports/csv";
import { reportTitle, updateOffer } from "@/lib/rapports/format";
import { buildReport, type Report, type ReportTable } from "@/lib/rapports/model";
import { ENVS } from "@/lib/territoire/envs";
import { download } from "../../aqueduc/video";
import type { SceneCtx } from "../modules/types";
import { urlMode } from "../store";
import { useSimNow } from "../useTerritoire";
import { ReportIndexView } from "./ReportIndexView";
import { refreshReport, reportStore } from "./reportStore";
import { ReportView } from "./ReportView";
import { useReportInput } from "./useReportInput";
import "./rapports.css";

/** Attente de la figure ; l'emplacement `.rp-figure-slot` de `ReportView` la reçoit. */
const FIGURE_PENDING = "Figure en préparation…";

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

/** Emplacement de la figure : l'attente, tant que la capture n'est pas branchée. */
function FigureSlot(_: { ctx: SceneCtx | null; mapError: string | null; spec: Report["figure"] }) {
  return (
    <p className="rp-note" role="status">
      {FIGURE_PENDING}
    </p>
  );
}

export default function ReportScreen({ ctx, mapError }: { ctx: SceneCtx | null; mapError: string | null }) {
  const route = useStore(reportStore, (s) => s.route);
  const input = useReportInput();
  const report = useMemo(() => input && buildReport(input), [input]);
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
    };
    w.__rapports = api;
    return () => {
      if (w.__rapports === api) delete w.__rapports;
    };
  }, []);

  if (route?.direction === "index")
    return (
      <section className="rp-screen" aria-label="Rapports">
        <ReportIndexView mode={mode} />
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
          figure: <FigureSlot ctx={ctx} mapError={mapError} spec={report.figure} />,
          csv: (t) => (
            <button type="button" className="aq-btn rp-csv" aria-label={`Télécharger « ${t.title} » en CSV`} onClick={() => downloadCsv(report, t)}>
              CSV
            </button>
          ),
        }}
      />
    </section>
  );
}
