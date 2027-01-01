"use client";
/**
 * Limite d'erreur du rapport vivant (`catchError` de Next 16, plutôt qu'une classe à la main : elle
 * laisse passer les erreurs du routeur et s'efface à la navigation vers une autre page). Un morceau du
 * rapport qui ne se charge pas (réseau coupé, nouveau déploiement) ou un modèle qui lève une erreur ne
 * remplacent plus toute la scène par la page d'erreur : la carte, la barre, la frise et les décisions
 * du visiteur (gardées dans le store) restent, et le rapport dit « Rapport indisponible », avec
 * « Recharger le rapport », qui le refait sans recharger la page (`onRetry` redemande le morceau).
 * La cause va à la console.
 */
import { catchError, type ErrorInfo } from "next/error";
import { useEffect } from "react";

/** Titre de la vue de repli. */
export const REPORT_UNAVAILABLE = "Rapport indisponible";

function ReportUnavailable({ onRetry }: { onRetry: () => void }, { error, reset }: ErrorInfo) {
  useEffect(() => console.error("Rapport : le rapport vivant n'a pas pu s'afficher", error), [error]);
  return (
    <section className="rp-screen" aria-label="Rapport">
      <article className="rp-report rp-unavailable" role="alert">
        <h1>{REPORT_UNAVAILABLE}</h1>
        <p>
          Le rapport n&apos;a pas pu s&apos;afficher. Vos décisions restent gardées dans cet onglet : « Recharger le rapport » le refait sans
          recharger la page.
        </p>
        <button
          type="button"
          className="aq-btn aq-pri"
          onClick={() => {
            onRetry();
            reset();
          }}
        >
          Recharger le rapport
        </button>
      </article>
    </section>
  );
}

export const ReportBoundary = catchError(ReportUnavailable);
