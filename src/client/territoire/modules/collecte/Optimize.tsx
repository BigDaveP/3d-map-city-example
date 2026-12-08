"use client";
/**
 * Section « Optimiser » du panneau (spec 5.2, 5.4) pour la tournée sélectionnée : un seul réglage
 * (éviter les virages à gauche ; le camion, sa capacité et la règle des demi-tours sont ceux de la
 * tournée), le bouton, l'avancement dans une région annoncée, puis la comparaison réel / planifié /
 * optimisé. L'optimiseur est une heuristique qui tourne dans un Web Worker (`useOptimizer`) : un
 * résultat partiel s'affiche dès qu'il existe, la carte trace le parcours final. Pendant une relecture,
 * les commandes de recherche sont retirées (une recherche en cours est annulée au lancement). Les
 * valeurs sont des simulations ; on montre des écarts, pas une note.
 */
import { useMemo, useState } from "react";
import { COSTS } from "@/lib/collecte/costs";
import { duration } from "./Inspector";
import { comparison, optimisedRun, planRun, type CollecteModel, type CompareKey, type CompareRow } from "./live";
import type { TruckView } from "./state";
import { OPT_BUDGET_MS, type Optimizer } from "./useOptimizer";

const nf1 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });

const TRUCK_LABEL = { arriere: "chargement arrière", bras: "bras automatisé" } as const;

const ROWS: Record<CompareKey, { label: string; value(x: number): string; diff(x: number): string }> = {
  km: { label: "Distance", value: (x) => `${nf1.format(x)} km`, diff: (x) => `${nf1.format(Math.abs(x))} km` },
  deadKm: { label: "Dont à vide", value: (x) => `${nf1.format(x)} km`, diff: (x) => `${nf1.format(Math.abs(x))} km` },
  seconds: { label: "Durée", value: (x) => duration(x), diff: (x) => `${nf0.format(Math.abs(Math.round(x / 60)))} min` },
  dumps: { label: "Vidages", value: (x) => nf0.format(x), diff: (x) => nf0.format(Math.abs(x)) },
  leftTurns: { label: "Virages à gauche", value: (x) => nf0.format(x), diff: (x) => nf0.format(Math.abs(x)) },
  litres: { label: "Carburant (estimation)", value: (x) => `${nf0.format(x)} L`, diff: (x) => `${nf0.format(Math.abs(x))} L` },
  co2: { label: "CO₂ (estimation)", value: (x) => `${nf0.format(x)} kg`, diff: (x) => `${nf0.format(Math.abs(x))} kg` },
};

/** Écart affiché : « −1,8 km », « +2 », « = » (nul à l'arrondi près). */
function diffText(r: CompareRow): string {
  if (r.diff === null) return "";
  const f = ROWS[r.key];
  const shown = f.diff(r.diff);
  if (/^0([,.]0)?( |$)/.test(shown)) return "=";
  return `${r.diff < 0 ? "−" : "+"}${shown}`;
}

function CompareTable({ rows, projected }: { rows: CompareRow[]; projected: boolean }) {
  return (
    <table className="cl-cmp" data-testid="opt-compare">
      <caption className="cl-sr">Comparaison des parcours de la tournée (simulation) : réel de cette semaine, planifié, optimisé par l&apos;heuristique ; écart de l&apos;optimisé au planifié</caption>
      <thead>
        <tr>
          <td />
          <th scope="col">Réel{projected ? "*" : ""}</th>
          <th scope="col">Planifié</th>
          <th scope="col">Optimisé</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const d = diffText(r);
          return (
            <tr key={r.key} data-key={r.key}>
              <th scope="row">{ROWS[r.key].label}</th>
              <td className="aq-num">{ROWS[r.key].value(r.real)}</td>
              <td className="aq-num">{ROWS[r.key].value(r.plan)}</td>
              <td className="aq-num cl-cmp-opt">
                {r.opt === null ? "…" : ROWS[r.key].value(r.opt)}
                {d && (
                  <span className="cl-cmp-d" data-sign={d === "=" ? "0" : r.diff! < 0 ? "-" : "+"} aria-label={d === "=" ? "même valeur que le planifié" : `${d} par rapport au planifié`}>
                    {d}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * `opt` : l'optimiseur du panneau (`useOptimizer`, un worker pour tout le module) ; seul un résultat de
 * cette tournée s'affiche.
 */
export function OptimizeSection({ m, v, t, opt: optimizer, forTour, replaying }: { m: CollecteModel; v: TruckView; t: number; opt: Optimizer; forTour: string | null; replaying: boolean }) {
  const tour = m.tours.get(v.id)!;
  const mine = forTour === v.id;
  const state = mine ? optimizer.state : "idle";
  const best = mine ? optimizer.best : null;
  const { run, cancel } = optimizer;
  const [avoidLeft, setAvoidLeft] = useState(false);
  const running = state === "running";
  const go = () => run({ tourId: v.id, truck: tour.truck, avoidLeft, edges: tour.edges, capacity: tour.capacity, depot: m.sites.depot, dump: m.sites.dump });

  // colonnes simulées de façon comparable : planifié et optimisé sans aléa, réel de cette semaine
  const plan = planRun(m, v.id, t);
  const opt = best ? optimisedRun(m, v.id, best, t) : null;
  const rows = useMemo(() => (opt ? comparison(m.g, v.run, plan, opt) : null), [m, v.run, plan, opt]);
  const projected = t < v.run.end;

  let status: string;
  if (state === "running") status = best ? "Recherche en cours : un premier parcours est trouvé, l'heuristique l'améliore…" : "Recherche en cours…";
  else if (state === "done") status = `Terminé : meilleur parcours de l'heuristique en ${OPT_BUDGET_MS / 1000} s au plus, sans garantie d'optimum.`;
  else if (state === "error") status = "L'optimiseur n'a pas pu calculer de parcours. Réessayez.";
  else status = "";

  return (
    <section className="cl-opt" aria-labelledby="cl-opt-h" data-testid="optimizer">
      <h3 id="cl-opt-h" className="cl-h">
        Optimiser le parcours
      </h3>
      <p className="cl-hint">
        Heuristique, {OPT_BUDGET_MS / 1000} s au plus · {TRUCK_LABEL[tour.truck]}, {nf0.format(tour.capacity)} bacs · demi-tour seulement en cul-de-sac
      </p>
      {replaying ? (
        <p className="cl-hint" data-testid="opt-paused">
          Pendant la relecture, la recherche est en pause : revenez au direct pour relancer l&apos;optimiseur.
        </p>
      ) : (
        <div className="cl-opt-row">
          <label className="cl-check">
            <input type="checkbox" checked={avoidLeft} disabled={running} onChange={(e) => setAvoidLeft(e.target.checked)} />
            Éviter les virages à gauche
          </label>
          {running ? (
            <button type="button" className="aq-btn" onClick={cancel}>
              Annuler
            </button>
          ) : (
            <button type="button" className="aq-btn aq-pri" onClick={go}>
              {best ? "Relancer" : "Optimiser"}
            </button>
          )}
        </div>
      )}
      <p className="cl-opt-status" role="status" aria-live="polite" data-testid="opt-status" data-state={state} data-partial={best ? "" : undefined}>
        {status}
      </p>
      {rows && (
        <>
          <CompareTable rows={rows} projected={projected} />
          <ul className="cl-route-legend" aria-label="Légende des parcours">
            <li>
              <span className="cl-sw-line" aria-hidden="true" /> Réel
            </li>
            <li>
              <span className="cl-sw-line" data-opt="" aria-hidden="true" /> Optimisé (heuristique)
            </li>
          </ul>
          <p className="cl-hint">
            Simulation. Réel : cette semaine, avec ses aléas{projected ? " (*prévision, tournée en cours)" : ""}. Planifié et optimisé : roulés sans aléa ni neige, pause prévue de 15 min comprise ; l&apos;écart est celui de
            l&apos;optimisé au planifié. Carburant et CO₂ estimés : {String(COSTS.fuel.litresPerKm).replace(".", ",")} L/km et {String(COSTS.fuel.litresPerHour.toFixed(1)).replace(".", ",")} L/h en collecte ou à l&apos;arrêt ; {String(COSTS.co2KgPerLitre).replace(".", ",")} kg de CO₂ par litre (voir « À propos »).
          </p>
        </>
      )}
    </section>
  );
}
