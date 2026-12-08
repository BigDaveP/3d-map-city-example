"use client";
/**
 * Panneau de la Collecte (spec 5.4, 5.8) :
 *  - opérations : l'état des tournées en une ligne ; hors des heures de collecte (avant le départ ou
 *    toutes les tournées rentrées), « Revoir la tournée », bien visible, qui lance la relecture d'une
 *    tournée (celle d'aujourd'hui, ou de la semaine précédente avant 7 h) avec son fantôme ;
 *  - « Aujourd'hui » : chaque tournée du jour, par matière, avec son avancement, sa fin prévue et son
 *    écart au plan ; une rangée choisie ouvre la fiche et amène la caméra sur le camion ;
 *  - « Tournée » : la tournée sélectionnée, la semaine dont le parcours est tracé et sa légende, le choix
 *    du fantôme et « Rejouer la tournée » ; pendant une relecture, ses commandes (`ReplaySection`) ;
 *  - « Optimiser » : l'optimiseur (heuristique, Web Worker) et la comparaison réel / planifié / optimisé ;
 *  - pied : légende des rues et des camions, mention de simulation et attributions.
 */
import { useEffect } from "react";
import { useStore } from "zustand";
import { gapLabel } from "@/lib/collecte/alerts";
import type { Stream } from "@/lib/collecte/costs";
import { ADDRESSES_ATTRIBUTION, ROADS_ATTRIBUTION } from "@/lib/territoire/about";
import { collecteStatus, ENV_REALITY } from "@/lib/territoire/home";
import { EnvPanel } from "../../shell/EnvPanel";
import { useResume, useTerritoire } from "../../useTerritoire";
import type { SceneCtx } from "../types";
import { toRun, toTruck } from "./camera";
import { beginReplay, ReplaySection, ReplayStart, useReplay } from "./Ghost";
import { endLabel, weekRun, weeksOf, type CollecteModel } from "./live";
import { OptimizeSection } from "./Optimize";
import { optStore, useOptimizer } from "./useOptimizer";
import { collecteStore, selectTour, useCollecteSel, useTrucks, type TruckView } from "./state";

const STREAMS: { id: Stream; label: string }[] = [
  { id: "ordures", label: "Ordures" },
  { id: "recyclage", label: "Recyclage" },
];

const pct = (x: number) => `${Math.round(x * 100)} %`;

function progressCell(v: TruckView): string {
  if (v.pos.state === "avant") return "à venir";
  if (v.pos.state === "fini") return "terminée";
  return pct(v.pos.progress);
}

function Today({ ctx, m, trucks }: { ctx: SceneCtx; m: CollecteModel; trucks: readonly TruckView[] }) {
  const { selection } = useCollecteSel();
  const open = (v: TruckView) => {
    selectTour(v.id);
    if (v.onDuty) toTruck(ctx.map, v.pos.at);
  };
  return (
    <section className="cl-today" aria-labelledby="cl-today-h">
      <h3 id="cl-today-h" className="cl-h">
        Aujourd&apos;hui
      </h3>
      <table className="cl-table">
        <caption className="cl-sr">Tournées du jour : avancement, fin prévue et écart au plan (simulés)</caption>
        <thead>
          <tr>
            <th scope="col">Équipe</th>
            <th scope="col" className="aq-r">
              Avancement
            </th>
            <th scope="col" className="aq-r">
              Fin prévue
            </th>
            <th scope="col" className="aq-r">
              Écart
            </th>
          </tr>
        </thead>
        {STREAMS.map((s) => {
          const rows = trucks.filter((v) => v.stream === s.id);
          if (!rows.length) return null;
          return (
            <tbody key={s.id}>
              <tr className="cl-group">
                <th scope="colgroup" colSpan={4}>
                  {s.label} <span className="aq-num">{rows.length}</span>
                </th>
              </tr>
              {rows.map((v) => (
                <tr key={v.id} data-selected={v.id === selection || undefined} data-late={v.late || undefined}>
                  <th scope="row">
                    <button type="button" className="cl-row-btn" aria-pressed={v.id === selection} aria-label={`${v.title} : ouvrir la fiche de la tournée ${v.id}`} onClick={() => open(v)}>
                      {v.title.split(" · ")[0]}
                    </button>
                  </th>
                  <td className="aq-num">{progressCell(v)}</td>
                  <td className="aq-num">{v.today ? endLabel(v.today) : "…"}</td>
                  <td className="aq-num cl-gap">{v.today ? gapLabel(v.today.lateMin) : "…"}</td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </section>
  );
}

function Tour({ ctx, m, t, trucks }: { ctx: SceneCtx; m: CollecteModel; t: number; trucks: readonly TruckView[] }) {
  const { selection, week } = useCollecteSel();
  const actions = useTerritoire((s) => s.actions);
  const v = trucks.find((x) => x.id === selection);
  if (!v) return null;
  const label = weeksOf(m, v.id, t).find((w) => w.weeksAgo === week)?.label ?? "cette semaine";
  const frame = () => {
    const run = weekRun(m, v.id, t, actions, week);
    if (run) toRun(ctx.map, m.g, run);
  };
  return (
    <section className="cl-tour" aria-labelledby="cl-tour-h">
      <h3 id="cl-tour-h" className="cl-h">
        Tournée · {v.title}
      </h3>
      <p className="cl-tour-week">
        Parcours tracé : <b>{label}</b>
        {week === 0 && t < v.run.end ? " (prévision)" : ""}
      </p>
      <ul className="cl-route-legend" aria-label="Légende du parcours">
        <li>
          <span className="cl-sw-line" aria-hidden="true" /> En collecte
        </li>
        <li>
          <span className="cl-sw-line" data-dead="" aria-hidden="true" /> À vide
        </li>
        <li>
          <span className="cl-sw-arrow" aria-hidden="true" /> Sens
        </li>
      </ul>
      <button type="button" className="aq-btn" onClick={frame}>
        Cadrer le parcours
      </button>
      <p className="cl-hint">Choisissez une autre semaine dans la fiche, ou rejouez la tournée contre un fantôme.</p>
      <ReplayStart map={ctx.map} m={m} id={v.id} week={week} t={t} />
    </section>
  );
}

function Legend() {
  return (
    <section className="cl-legend" aria-labelledby="cl-legend-h">
      <h3 id="cl-legend-h" className="cl-sr">
        Légende
      </h3>
      <ul className="cl-legend-row" aria-label="Rues du jour">
        <li>
          <span className="cl-sw" data-state="todo" aria-hidden="true" /> À faire
        </li>
        <li>
          <span className="cl-sw" data-state="current" aria-hidden="true" /> En cours
        </li>
        <li>
          <span className="cl-sw" data-state="done" aria-hidden="true" /> Faite
        </li>
      </ul>
      <ul className="cl-legend-row" aria-label="Camions">
        <li>
          <span className="cl-dot" aria-hidden="true" /> Camion
        </li>
        <li>
          <span className="cl-dot" data-late="" aria-hidden="true" /> En retard
        </li>
      </ul>
      <p className="cl-sim-note">Simulation : camions, tournées, aléas et bacs par côté de rue</p>
      <p className="cl-credit">{ROADS_ATTRIBUTION}</p>
      <p className="cl-credit">{ADDRESSES_ATTRIBUTION}</p>
    </section>
  );
}

export function CollectePanel({ ctx, m }: { ctx: SceneCtx; m: CollecteModel }) {
  const { t, trucks } = useTrucks(m);
  const actions = useTerritoire((s) => s.actions);
  const resume = useResume();
  const status = collecteStatus(t, actions, resume);
  // hors des heures de collecte : aucun camion en service (avant 7 h, ou toutes les tournées rentrées)
  const before = trucks.length > 0 && trucks.every((v) => v.pos.state === "avant");
  const after = trucks.length > 0 && trucks.every((v) => v.pos.state === "fini");
  const reviewTour = () => {
    // la tournée sélectionnée, sinon celle qui a fini le plus tard
    const cur = collecteStore.getState().selection;
    const id = trucks.some((v) => v.id === cur) ? cur! : [...trucks].sort((a, b) => b.run.end - a.run.end)[0].id;
    // avant 7 h : le dernier passage (semaine précédente, ou deux semaines plus tôt pour le recyclage)
    const week = before ? (weeksOf(m, id, t).at(-2)?.weeksAgo ?? 1) : 0;
    beginReplay(ctx.map, m, id, week, actions);
  };
  const replay = useReplay();
  const { selection } = useCollecteSel();
  const sel = trucks.find((x) => x.id === selection);
  // un worker pour tout le module : chargé à la première tournée choisie, terminé au démontage ; une
  // recherche en cours s'arrête quand on choisit une autre tournée
  const opt = useOptimizer();
  const forTour = useStore(optStore, (s) => s.tourId);
  const { warm, cancel } = opt;
  useEffect(() => {
    if (!selection) return;
    warm();
    const o = optStore.getState();
    if (o.state === "running" && o.tourId !== selection) cancel();
  }, [selection, warm, cancel]);
  // une relecture commence : la recherche en cours s'arrête (ses commandes sont retirées)
  useEffect(() => {
    if (replay.active && optStore.getState().state === "running") cancel();
  }, [replay.active, cancel]);
  return (
    <EnvPanel
      env="collecte"
      className="cl-panel"
      subtitle={ENV_REALITY.collecte}
      operations={
        <>
          <p className="cl-status" data-tone={status.tone}>
            <span className="cl-dot-s" aria-hidden="true" />
            {status.text}
          </p>
          {(before || after) && !replay.active && (
            <div className="cl-review">
              <p className="cl-review-t">{before ? "Les camions partent à 7 h. Rejouez la tournée de la semaine précédente contre un fantôme." : "Toutes les tournées sont rentrées. Rejouez la tournée d'aujourd'hui contre un fantôme."}</p>
              <button type="button" className="aq-btn aq-pri" onClick={reviewTour}>
                Revoir la tournée
              </button>
            </div>
          )}
        </>
      }
      footer={<Legend />}
    >
      {replay.active ? <ReplaySection m={m} /> : <Tour ctx={ctx} m={m} t={t} trucks={trucks} />}
      {sel && <OptimizeSection key={sel.id} m={m} v={sel} t={t} opt={opt} forTour={forTour} replaying={replay.active} />}
      <Today ctx={ctx} m={m} trucks={trucks} />
    </EnvPanel>
  );
}
