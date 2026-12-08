"use client";
/**
 * Fiche d'une tournée, à la sélection (spec 5.4) : équipe et matière, état du camion, fin prévue et
 * écart au plan ; la durée de cette semaine contre les 8 semaines précédentes (recyclage : 4 passages),
 * en un petit graphique à barres sobre (une seule barre à l'accent, celle de la semaine choisie, et le
 * plan nominal en tirets, pause prévue comprise) ; les totaux de la semaine choisie. Chaque barre est un bouton : choisir une
 * semaine trace son parcours sur la carte. Échap ou « × » referme la fiche.
 */
import { useEffect, useState, type ReactNode } from "react";
import { gapLabel } from "@/lib/collecte/alerts";
import { COSTS } from "@/lib/collecte/costs";
import type { RunTotals, WeekTotals } from "@/lib/collecte/run";
import { actionsUpTo, dayStartOf } from "@/lib/territoire/day";
import { hourLabel } from "@/lib/territoire/home";
import { UiIcon } from "../../shell/EnvIcon";
import { useTerritoire } from "../../useTerritoire";
import { endLabel, planRun, weeksOf, type CollecteModel, type WeekRef } from "./live";
import { breakdownMinutes, progressLine, selectTour, setWeek, STATE_LABEL, useCollecteSel, useTrucks, type TruckView } from "./state";

const nf1 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });
const dateFmt = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", timeZone: "America/Toronto" });

/** « 6 h 42 » d'une durée en secondes. */
export function duration(seconds: number): string {
  const m = Math.round(seconds / 60);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

interface WeekBar {
  week: WeekRef;
  /** jour de collecte de cette semaine-là (même jour de la semaine qu'aujourd'hui) */
  date: number;
  totals: RunTotals | WeekTotals;
  returns: number;
  /** cette semaine, tournée pas encore rentrée : durée projetée */
  projected: boolean;
}

function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="aq-kv cl-kv">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className="aq-num">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Durées par semaine : barres-boutons, plan nominal en tirets, la semaine choisie à l'accent. */
function WeekChart({ bars, plan, week, title }: { bars: WeekBar[]; plan: number; week: number; title: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(plan, ...bars.map((b) => b.totals.seconds)) * 1.08;
  const shown = bars.find((b) => b.week.weeksAgo === (hover ?? week)) ?? bars[bars.length - 1];
  const describe = (b: WeekBar) => `${b.week.label}${b.week.weeksAgo ? `, ${dateFmt.format(b.date)}` : ""}`;
  return (
    <figure className="cl-chart">
      <figcaption className="cl-chart-h">
        <span className="cl-chart-k">{describe(shown)}</span>
        <span className="cl-chart-v aq-num">
          {duration(shown.totals.seconds)}
          {shown.projected ? " (prévision)" : ""}
        </span>
      </figcaption>
      <div className="cl-bars" role="group" aria-label={`${title} : durée de la tournée par semaine (simulé). Choisir une semaine trace son parcours.`} onMouseLeave={() => setHover(null)}>
        <span className="cl-plan" style={{ bottom: `${(plan / max) * 100}%` }} aria-hidden="true" />
        {bars.map((b) => (
          <button
            key={b.week.weeksAgo}
            type="button"
            className="cl-bar"
            aria-pressed={b.week.weeksAgo === week}
            data-projected={b.projected || undefined}
            aria-label={`${describe(b)} : ${duration(b.totals.seconds)}${b.projected ? " (prévision)" : ""}`}
            onMouseEnter={() => setHover(b.week.weeksAgo)}
            onFocus={() => setHover(b.week.weeksAgo)}
            onBlur={() => setHover(null)}
            onClick={() => setWeek(b.week.weeksAgo)}
          >
            <span style={{ height: `${(b.totals.seconds / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="cl-axis" aria-hidden="true">
        <span>{dateFmt.format(bars[0].date)}</span>
        <span className="cl-axis-plan">plan sans aléa {duration(plan)}</span>
        <span>cette semaine</span>
      </div>
    </figure>
  );
}

/** Heure à la minute la plus proche (comme l'alerte de la cloche) : la panne du résumé est au dixième de minute. */
const minuteLabel = (t: number) => hourLabel(Math.round(t / 60_000) * 60_000);

function TourCard({ m, v, t }: { m: CollecteModel; v: TruckView; t: number }) {
  const { week } = useCollecteSel();
  const actions = useTerritoire((s) => s.actions);
  const tour = m.tours.get(v.id)!;
  const weeks = weeksOf(m, v.id, t);
  // jour de la semaine de la collecte (0 lundi) : les semaines passées sont datées du même jour
  const wd = Math.round((dayStartOf(t) - weeks[weeks.length - 1].weekStart) / 86_400_000);
  const returnsNow = actionsUpTo(actions, t).filter((a) => a.kind === "retour" && a.bin.startsWith(`${v.id}:`)).length;
  const bars: WeekBar[] = weeks.flatMap((w): WeekBar[] => {
    const date = w.weekStart + (wd * 24 + 12) * 3_600_000;
    if (w.weeksAgo === 0) return [{ week: w, date, totals: v.run.totals, returns: returnsNow, projected: t < v.run.end }];
    const slot = tour.slots[w.slot];
    return slot ? [{ week: w, date, totals: slot.totals, returns: slot.returns.length, projected: false }] : [];
  });
  const sel = bars.find((b) => b.week.weeksAgo === week) ?? bars[bars.length - 1];
  const x = v.today;
  let status: string;
  if (v.pos.state === "avant") status = STATE_LABEL.avant;
  else if (v.pos.state === "fini") status = `Tournée terminée à ${hourLabel(v.run.end)}`;
  else if (v.pos.state === "panne" && v.run.breakdown) status = `Panne — arrêt ${breakdownMinutes(v)} min, reprise vers ${minuteLabel(v.run.breakdown[1])} · ${progressLine(v)}`;
  else status = `${STATE_LABEL[v.pos.state]} · ${progressLine(v)}`;
  const T = sel.totals;
  // chiffres de la semaine choisie : ceux d'aujourd'hui sont une prévision tant que la tournée roule
  const kvTitle = sel.projected ? "Prévision de la journée" : sel.week.weeksAgo === 0 ? "Bilan de la journée" : `Bilan, ${sel.week.label}`;
  return (
    <>
      <header className="aq-insp-h">
        <span className="aq-insp-id">{v.title}</span>
        <span className="aq-insp-sub">
          Tournée <span className="aq-num">{v.id}</span> · <span className="aq-num">{nf0.format(tour.bins)}</span> bacs (simulé)
        </span>
      </header>
      <p className="aq-insp-status cl-insp-status" data-tone={v.late ? "warn" : undefined}>
        {status}
      </p>
      {x && (
        <p className="cl-insp-gap" data-late={v.late || undefined}>
          Fin prévue <span className="aq-num">{endLabel(x)}</span> · plan <span className="aq-num">{hourLabel(x.planEnd)}</span> ·{" "}
          <b className="aq-num">{gapLabel(x.lateMin)}</b>
          {x.breakdown && t >= x.breakdown.start && (
            <>
              {" "}
              · panne de <span className="aq-num">{Math.round(x.breakdown.minutes)}</span> min à <span className="aq-num">{minuteLabel(x.breakdown.start)}</span> (simulé)
            </>
          )}
        </p>
      )}
      <WeekChart bars={bars} plan={planRun(m, v.id, t).totals.seconds} week={sel.week.weeksAgo} title={v.title} />
      <h3 className="aq-h3 cl-kv-h" data-projected={sel.projected || undefined}>
        {kvTitle}
        {sel.projected && <span className="cl-kv-sub"> · aléas de la semaine compris, fin de tournée simulée</span>}
      </h3>
      <KV
        rows={[
          ["Distance", `${nf1.format(T.km)} km`],
          ["Dont à vide", `${nf1.format(T.deadKm)} km`],
          ["Vidages", nf0.format(T.dumps)],
          ["Bacs ramassés", nf0.format(T.bins)],
          ["Retours sur bacs oubliés", nf0.format(sel.returns)],
          ["Carburant (estimation)", `${nf0.format(T.litres)} L`],
          ["CO₂ (estimation)", `${nf0.format(T.co2)} kg`],
        ]}
      />
      <p className="aq-note">
        Simulation : tournée, aléas de la semaine et bacs estimés. Carburant : {String(COSTS.fuel.litresPerKm).replace(".", ",")} L/km et{" "}
        {String(COSTS.fuel.litresPerHour.toFixed(1)).replace(".", ",")} L/h en collecte ou à l&apos;arrêt ; CO₂ : {String(COSTS.co2KgPerLitre).replace(".", ",")} kg/L.
      </p>
    </>
  );
}

export function TourInspector({ m }: { m: CollecteModel }) {
  const { selection } = useCollecteSel();
  const { t, trucks } = useTrucks(m);
  useEffect(() => {
    if (!selection) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement)) selectTour(null);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [selection]);
  const v = trucks.find((x) => x.id === selection);
  if (!v) return null;
  return (
    <aside className="aq-inspector aq-panel cl-inspector" aria-label="Fiche de la tournée sélectionnée" data-testid="inspector">
      <button type="button" className="aq-close" aria-label="Fermer la fiche" onClick={() => selectTour(null)}>
        <UiIcon name="close" />
      </button>
      <TourCard m={m} v={v} t={t} />
    </aside>
  );
}
