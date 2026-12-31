"use client";
/**
 * Fiche d'unité, à la sélection (spec 5.2) : adresse (celle choisie dans la recherche, P37),
 * matricule, utilisation, logements, valeurs, année, superficie, étages (`unitRows`, « Non inscrit au
 * rôle » pour une valeur absente). Plusieurs unités au même point (copropriétés) : « N unités à ce
 * point » et ‹ › pour passer de l'une à l'autre ; la valeur posée dans la scène suit. Aucun lien vers
 * un registre externe, jamais l'indice d'usage. Échap ferme la fiche (sauf pendant un dessin, qui prend
 * Échap pour lui).
 */
import { useEffect } from "react";
import { ROLE_ATTRIBUTION } from "@/lib/territoire/about";
import { UiIcon } from "../../shell/EnvIcon";
import { useTerritoire } from "../../useTerritoire";
import type { EvaluationView } from "./index";
import { AUCUN_BATIMENT, NON_INSCRIT, unitRows } from "./rows";
import { evaluationStore, selectUnit, stackOf, stepStack, useEvaluation } from "./state";

const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });

export function EvaluationInspector({ view }: { view: EvaluationView }) {
  const { d } = view;
  const selection = useEvaluation((s) => s.selection);
  const place = useTerritoire((s) => s.place);
  useEffect(() => {
    if (selection === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.target instanceof HTMLInputElement || evaluationStore.getState().drawing) return;
      selectUnit(d, null);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [selection, d]);
  if (selection === null) return null;
  const mat = d.mat[selection];
  const address = place?.mat === mat ? place.label : undefined;
  const rows = unitRows(d, selection, address);
  const stack = stackOf(d, selection);
  const pos = stack.indexOf(selection);
  return (
    <aside className="aq-inspector aq-panel ev-inspector" aria-label="Fiche de l'unité d'évaluation sélectionnée" data-testid="inspector">
      <button type="button" className="aq-close" aria-label="Fermer la fiche" onClick={() => selectUnit(d, null)}>
        <UiIcon name="close" />
      </button>
      <header className="aq-insp-h">
        <span className="aq-insp-id">{rows[0].value}</span>
        <span className="aq-insp-sub">Unité d&apos;évaluation · rôle 2026</span>
      </header>
      {stack.length > 1 && (
        <div className="ev-stack" role="group" aria-label="Unités au même point">
          <button type="button" className="aq-btn ev-stack-btn" aria-label="Unité précédente à ce point" onClick={() => stepStack(d, -1)}>
            ‹
          </button>
          <span className="ev-stack-t" aria-live="polite">
            <span className="aq-num">{nf0.format(stack.length)}</span> unités à ce point · <span className="aq-num">{pos + 1}</span> sur <span className="aq-num">{stack.length}</span>
          </span>
          <button type="button" className="aq-btn ev-stack-btn" aria-label="Unité suivante à ce point" onClick={() => stepStack(d, 1)}>
            ›
          </button>
        </div>
      )}
      <dl className="aq-kv">
        {rows.slice(1, 4).map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="aq-h3">Valeurs au rôle</h3>
      <dl className="aq-kv">
        {rows.slice(4, 7).map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd className={r.value === NON_INSCRIT || r.value === AUCUN_BATIMENT ? undefined : "aq-num"}>{r.value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="aq-h3">Bâtiment et terrain</h3>
      <dl className="aq-kv">
        {rows.slice(7).map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="aq-note">Rôle caviardé : aucun propriétaire n&apos;y figure, et la démo n&apos;en reconstitue aucun.</p>
      <p className="aq-note ev-credit">{ROLE_ATTRIBUTION}.</p>
    </aside>
  );
}
