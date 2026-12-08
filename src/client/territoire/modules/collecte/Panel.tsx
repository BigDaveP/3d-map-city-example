"use client";
/**
 * Panneau de la Collecte (spec 5.4, 5.8) :
 *  - opérations : l'état des tournées en une ligne ; la neige de la nuit qui ralentit la collecte
 *    jusqu'à 11 h, avec le lien vers le Déneigement ; les bacs oubliés signalés, en une section repliée
 *    (dépliée par le focus de l'alerte du jour ou un clic sur un bac de la carte), chacun avec
 *    « Planifier un retour » ; hors des heures de collecte (avant le départ ou
 *    toutes les tournées rentrées), « Revoir la tournée », bien visible, qui lance la relecture d'une
 *    tournée (celle d'aujourd'hui, ou de la semaine précédente avant 7 h) avec son fantôme ;
 *  - « Aujourd'hui » : chaque tournée du jour, par matière, avec son avancement, sa fin prévue et son
 *    écart au plan ; une rangée choisie ouvre la fiche et amène la caméra sur le camion ;
 *  - « Tournée » : la tournée sélectionnée, la semaine dont le parcours est tracé et sa légende, le choix
 *    du fantôme et « Rejouer la tournée » ; pendant une relecture, ses commandes (`ReplaySection`) ;
 *  - « Optimiser » : l'optimiseur (heuristique, Web Worker) et la comparaison réel / planifié / optimisé ;
 *  - pied, compact pour laisser « Aujourd'hui » visible : légende des rues (ou de la carte des lenteurs,
 *    qui la remplace quand elle est allumée) et des camions, la bascule de la carte des lenteurs, et une
 *    ligne : mention de simulation et attribution courte (la complète est dans l'attribution de la carte
 *    et la page « À propos »).
 */
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useStore } from "zustand";
import { forgottenLabel, gapLabel, snowSlowed } from "@/lib/collecte/alerts";
import { COSTS, type Stream } from "@/lib/collecte/costs";
import { snowSlowZones } from "@/lib/collecte/resume";
import { COLLECTE_SHORT_ATTRIBUTION } from "@/lib/territoire/about";
import { collecteStatus, ENV_REALITY, envHref, hourLabel } from "@/lib/territoire/home";
import { act } from "../../store";
import { EnvPanel } from "../../shell/EnvPanel";
import { useResume, useTerritoire } from "../../useTerritoire";
import type { SceneCtx } from "../types";
import { toRun, toTruck } from "./camera";
import { beginReplay, ReplaySection, ReplayStart, useReplay } from "./Ghost";
import { SLOW_STEPS } from "./layers";
import { binPoint, endLabel, weekRun, weeksOf, type CollecteModel } from "./live";
import { OptimizeSection } from "./Optimize";
import { optStore, useOptimizer } from "./useOptimizer";
import { collecteStore, openBins, reportedBins, selectTour, setSlow, useCollecteSel, useTrucks, type ReportedBin, type TruckView } from "./state";

const STREAMS: { id: Stream; label: string }[] = [
  { id: "ordures", label: "Ordures" },
  { id: "recyclage", label: "Recyclage" },
];

const pct = (x: number) => `${Math.round(x * 100)} %`;

function progressCell(v: TruckView): string {
  if (v.pos.state === "avant") return "à venir";
  if (v.pos.state === "fini") return "terminée";
  if (v.pos.state === "panne") return "panne";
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

/** « 30 s », « 1 min 30 », « 4 min » : seuils de la carte des lenteurs. */
const secondsLabel = (s: number) => (s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60}` : `${s / 60} min`);

function Legend() {
  const { slow } = useCollecteSel();
  return (
    <section className="cl-legend" aria-labelledby="cl-legend-h">
      <h3 id="cl-legend-h" className="cl-sr">
        Légende
      </h3>
      {slow ? (
        <ul className="cl-legend-row" aria-label="Carte des lenteurs : temps perdu par rue sur 8 semaines, par rapport à son passage le plus rapide (simulé)">
          <li>
            <span className="cl-sw" data-slow={0} aria-hidden="true" /> &lt; {secondsLabel(SLOW_STEPS[0])}
          </li>
          {SLOW_STEPS.map((x, i) => (
            <li key={x}>
              <span className="cl-sw" data-slow={i + 1} aria-hidden="true" /> ≥ {secondsLabel(x)}
            </li>
          ))}
        </ul>
      ) : (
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
      )}
      <ul className="cl-legend-row" aria-label="Camions">
        <li>
          <span className="cl-dot" aria-hidden="true" /> Camion
        </li>
        <li>
          <span className="cl-dot" data-late="" aria-hidden="true" /> En retard
        </li>
        <li>
          <span className="cl-bin-dot" aria-hidden="true" /> Bac oublié
        </li>
      </ul>
      <label className="cl-check cl-slow-toggle">
        <input type="checkbox" checked={slow} onChange={(e) => setSlow(e.target.checked)} data-testid="slow-toggle" />
        <span>
          Carte des lenteurs (8 semaines) · <span className="cl-sim">simulé</span>
        </span>
      </label>
      <p className="cl-credit">
        <span className="cl-sim-note">Simulation</span> · {COLLECTE_SHORT_ATTRIBUTION}
      </p>
    </section>
  );
}

/**
 * Neige de la nuit (spec 5.6, point 5 ; 5.8) : si l'interdiction de la veille était en vigueur, la
 * collecte du matin est ralentie dans ces zones jusqu'à 11 h ; lien vers le Déneigement. Montrée comme
 * l'alerte (`snowSlowed`) : de 7 h à 11 h, et seulement si une tournée du jour roule dans une zone
 * ralentie. Deux lignes au plus.
 */
function SnowNote({ t }: { t: number }) {
  const actions = useTerritoire((s) => s.actions);
  const mode = useTerritoire((s) => s.mode);
  const resume = useResume();
  const s = snowSlowed(t, actions, resume, snowSlowZones(t, actions));
  if (!s) return null;
  return (
    <p className="cl-snow" data-testid="snow-note">
      <b className="cl-snow-t">
        Neige de la nuit : collecte ralentie ({s.zones.length > 1 ? "zones" : "zone"} {s.zones.join(", ")})
      </b>{" "}
      jusqu&apos;à {COSTS.snow.untilHour} h, plans ajustés (simulé) ·{" "}
      <Link href={envHref("deneigement", mode)} scroll={false}>
        Voir le Déneigement
      </Link>
    </p>
  );
}

/**
 * Bacs oubliés signalés (spec 5.6, point 2 ; C8), en une section repliée : un compte en résumé, puis
 * chaque bac du plus récent au plus ancien, avec « Planifier un retour » (seulement pour un bac déjà
 * signalé, donc passé par le camion). Le retour allonge l'exécution du camion, sa fiche et les alertes.
 */
function BinsSection({ ctx, m, t, trucks }: { ctx: SceneCtx; m: CollecteModel; t: number; trucks: readonly TruckView[] }) {
  const { binsOpen, binFocus } = useCollecteSel();
  const ref = useRef<HTMLDetailsElement>(null);
  const bins = reportedBins(trucks, t);
  const open = bins.filter((b) => b.returnAt === null);
  const tours = new Set(open.map((b) => b.tour)).size;
  // dépliée par le focus (alerte du jour, bac de la carte) : la section et le bac en vue
  useEffect(() => {
    if (!binsOpen || !ref.current) return;
    const row = binFocus ? ref.current.querySelector<HTMLElement>(`[data-bin="${CSS.escape(binFocus)}"]`) : null;
    (row ?? ref.current).scrollIntoView({ block: "nearest" });
  }, [binsOpen, binFocus]);
  // après « Planifier un retour », le focus clavier passe au bouton du bac suivant à planifier (ou du
  // précédent), sinon à la rangée elle-même : il ne retombe jamais sur la page
  const next = useRef<{ to: string | null; row: string } | null>(null);
  useEffect(() => {
    const n = next.current;
    if (!n || !ref.current) return;
    next.current = null;
    const q = (id: string, sel: string) => ref.current!.querySelector<HTMLElement>(`[data-bin="${CSS.escape(id)}"]${sel}`);
    (q(n.to ?? n.row, n.to ? " .cl-bin-btn" : "") ?? q(n.row, ""))?.focus();
  });
  if (!bins.length) return null;
  const plan = (b: ReportedBin) => {
    const i = open.indexOf(b);
    next.current = { to: (open[i + 1] ?? open[i - 1])?.id ?? null, row: b.id };
    act({ kind: "retour", tour: b.tour, bin: b.id });
  };
  const show = (b: ReportedBin) => {
    openBins(true, b.id);
    toTruck(ctx.map, binPoint(m.g, b.id));
  };
  return (
    <details ref={ref} className="cl-bins" open={binsOpen} onToggle={(e) => e.currentTarget.open !== binsOpen && openBins(e.currentTarget.open)} data-testid="bins">
      <summary className="cl-bins-s" aria-label={open.length ? `${forgottenLabel(open.length, tours)} (simulé)` : "Bacs oubliés signalés : tous les retours sont planifiés (simulé)"}>
        <span className="cl-bins-t">Bacs oubliés signalés (simulé)</span>
        <span className="cl-bins-n" data-zero={open.length === 0 || undefined}>
          {open.length ? open.length : "retours planifiés"}
        </span>
      </summary>
      <ul className="cl-bins-list" aria-label={`Bacs oubliés signalés (simulé), du plus récent au plus ancien${open.length ? ` : ${forgottenLabel(open.length, tours)}` : ""}`}>
        {bins.map((b) => (
          <li key={b.id} className="cl-bin" tabIndex={-1} data-bin={b.id} data-focus={b.id === binFocus || undefined} data-done={b.returnAt !== null || undefined}>
            <span className="cl-bin-where">
              <button type="button" className="cl-row-btn cl-bin-street" aria-label={`${b.street} : voir le bac sur la carte`} onClick={() => show(b)}>
                {b.street}
              </button>
              <span className="cl-bin-m">
                {b.crew} · {b.stream} · signalé {hourLabel(b.pass)}
              </span>
            </span>
            {b.returnAt === null ? (
              <button type="button" className="aq-btn cl-bin-btn" aria-label={`Planifier un retour : ${b.street}, ${b.crew}`} onClick={() => plan(b)}>
                Planifier un retour
              </button>
            ) : (
              <span className="cl-bin-done">
                Retour planifié {hourLabel(b.returnAt)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function CollectePanel({ ctx, m }: { ctx: SceneCtx; m: CollecteModel }) {
  const { t, trucks } = useTrucks(m);
  const actions = useTerritoire((s) => s.actions);
  // brut : « chargement » tant qu'il est attendu, null s'il est indisponible
  const resume = useTerritoire((s) => s.resume);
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
          <SnowNote t={t} />
          <BinsSection ctx={ctx} m={m} t={t} trucks={trucks} />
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
