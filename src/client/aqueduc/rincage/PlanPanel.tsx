"use client";
/**
 * « Planifier un rinçage » (spec 5.3), sous les couches du panneau de l'aqueduc : secteur (avec sa
 * période de la campagne 2026), journée de la campagne, heure de départ dans la journée simulée ;
 * résumé (étapes, durée, eau, adresses touchées, avis d'eau colorée, couverture réelle du secteur) ;
 * notes (minuit, saison, bris du scénario) qui préviennent et proposent sans jamais empêcher de
 * planifier. Une fois planifié : le plan, son état à l'heure de l'horloge et « Annuler le rinçage »,
 * qui pose une annulation sans retirer le plan des actions.
 */
import { useEffect, useId, useRef, useState } from "react";
import { RINCAGE, type FlushCampaign } from "@/lib/aqueduc/rincage";
import { activeFlush, flushAt, planNotes, startBounds, type ActiveFlush, type FlushPlan } from "@/lib/aqueduc/rincagePlan";
import { FLUSHING_2026 } from "@/lib/aqueduc/sim";
import { RINCAGE_CREDIT } from "@/lib/territoire/about";
import { atHour, dayStartOf, hourLabel, TZ } from "@/lib/territoire/day";
import { useSimNow, useTerritoire } from "../../territoire/useTerritoire";
import { num } from "../format";
import { loadRincage, rincageData, type RincageData } from "./data";
import { cancelFlush, draftPlan, effectiveStart, pickSector, pickStart, pickTranche, planFlush, planSummary, plannedFlush, rincageStore, useRincage } from "./state";

const PERIOD = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "long", timeZone: "UTC" });
const HHMM = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** « 14:00 », valeur d'un champ `type="time"`. */
const hhmm = (t: number) => HHMM.format(t);
/** « 5 h 52 » (durée). */
function duration(ms: number): string {
  const m = Math.round(ms / 60_000);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}
/** Kilomètres : une décimale sous 10 km, entiers au-delà. */
const km = (m: number) => num(m / 1000, m < 10_000 ? 1 : 0);
const plural = (n: number, one: string, many: string) => `${num(n)} ${n > 1 ? many : one}`;

/** Période de la campagne 2026 du secteur : « 25 mai au 7 juin ». */
function period(sectorId: string): string {
  const f = FLUSHING_2026.find((x) => x.sectorId === sectorId);
  return f ? `${PERIOD.format(new Date(f.start))} au ${PERIOD.format(new Date(f.end))}` : "";
}

/** État du rinçage planifié, en une ligne. */
function stateLabel(f: ActiveFlush, t: number): string {
  const s = flushAt(f, t);
  const n = f.plan.steps.length;
  if (s.phase === "planifie") return `Départ à ${hourLabel(f.plan.start)}`;
  if (s.step === null) return "";
  const st = f.plan.steps[s.step];
  const k = `Étape ${s.step + 1} sur ${n}`;
  if (s.phase === "deplacement") return `${k} · équipe en route vers le poteau ${st.hydrant} (simulé)`;
  if (s.phase === "manoeuvre") return `${k} · fermeture des vannes (simulé)`;
  return `${k} · poteau ${st.hydrant} ouvert (simulé)`;
}

/** Étapes de la tranche : heure, poteau, vannes, durée, et ce qui la distingue. */
function Steps({ plan, focus }: { plan: FlushPlan; focus: number | null }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (focus === null || !ref.current) return;
    ref.current.open = true;
    ref.current.querySelector<HTMLElement>(`[data-step="${focus}"]`)?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  return (
    <details ref={ref} className="aq-flush-steps">
      <summary>Étapes ({plan.steps.length})</summary>
      <ol>
        {plan.steps.map((s, k) => (
          <li key={s.hydrant} data-step={k} data-focus={k === focus || undefined}>
            <span className="aq-num">{hourLabel(s.t0)}</span> poteau {s.hydrant} · {plural(s.valves.length, "vanne", "vannes")} · {Math.round((s.t1 - s.t0) / 60_000)} min
            {s.unvalved > 0 && <em>aucune vanne à moins de {RINCAGE.valveSearchM} m : rinçage sans isolation</em>}
            {s.drop && <em>baisse de pression simulée</em>}
            {s.conflict && <em data-tone="warn">chevauche le bris du scénario</em>}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Rinçage planifié : le plan, son état, « Annuler le rinçage ». */
function Planned({ f, t }: { f: ActiveFlush; t: number }) {
  const focus = useRincage((s) => s.step);
  const p = f.plan;
  return (
    <div className="aq-flush-body" data-testid="flush-planned">
      <p className="aq-flush-title">
        <b>Rinçage planifié</b> · {p.sectorName}, journée {p.tranche + 1} sur {p.tranches}
      </p>
      <p className="aq-flush-line">
        De {hourLabel(p.start)} à {hourLabel(p.end)} · {plural(p.steps.length, "étape", "étapes")}
      </p>
      <p className="aq-flush-line aq-flush-state" aria-live="polite">
        {stateLabel(f, t)}
      </p>
      <button type="button" className="aq-btn aq-flush-cancel" onClick={cancelFlush}>
        Annuler le rinçage
      </button>
      <Steps plan={p} focus={focus} />
      <p className="aq-flush-credit">{RINCAGE_CREDIT}</p>
    </div>
  );
}

/** Ce qui reste du dernier rinçage du jour : annulé, ou terminé (avis encore en cours). */
function lastLine(t: number, f: ActiveFlush | null): string | null {
  if (!f) return null;
  if (f.cancelledAt !== null) return `Rinçage annulé à ${hourLabel(f.cancelledAt)} : vannes rouvertes, équipe rentrée (simulé).`;
  if (t >= f.plan.end) return `Rinçage terminé à ${hourLabel(f.plan.end)}${t < f.plan.noticeEnd ? ` ; avis d'eau colorée jusqu'à ${hourLabel(f.plan.noticeEnd)}` : ""}.`;
  return null;
}

function Form({ t, c, campaigns, plan }: { t: number; c: FlushCampaign; campaigns: readonly FlushCampaign[]; plan: FlushPlan }) {
  const s = useRincage((x) => x);
  const ids = useId();
  const { min, max } = startBounds(t);
  const start = effectiveStart(s, t);
  const notes = planNotes(plan);
  const sum = planSummary(plan, c);
  const tranche = Math.min(s.tranche, c.tranches.length - 1);
  const onTime = (v: string) => {
    if (/^\d{2}:\d{2}$/.test(v)) pickStart(atHour(dayStartOf(t), v));
  };
  return (
    <div className="aq-flush-body" data-testid="flush-form">
      <label className="aq-flush-field">
        <span>Secteur</span>
        <select aria-label="Secteur" value={s.sectorId} onChange={(e) => pickSector(e.target.value)}>
          {campaigns.map((x) => (
            <option key={x.sectorId} value={x.sectorId}>
              {x.sectorName} · {period(x.sectorId)}
            </option>
          ))}
        </select>
      </label>
      <label className="aq-flush-field">
        <span>Journée</span>
        <select aria-label="Journée" value={tranche} onChange={(e) => pickTranche(Number(e.target.value))}>
          {c.tranches.map((_, k) => (
            <option key={k} value={k}>
              Journée {k + 1} sur {c.tranches.length}
            </option>
          ))}
        </select>
      </label>
      <label className="aq-flush-field">
        <span>Départ</span>
        <input type="time" aria-label="Heure de départ" step={60} min={hhmm(min)} max={hhmm(max)} value={hhmm(start)} aria-describedby={`${ids}-h`} onChange={(e) => onTime(e.target.value)} />
      </label>
      <p id={`${ids}-h`} className="aq-flush-hint">
        De {hourLabel(min)} à {hourLabel(max)}, dans la journée simulée
      </p>

      <dl className="aq-flush-sum" aria-label="Résumé de la journée de rinçage">
        <div>
          <dt>Étapes</dt>
          <dd className="aq-num">{num(sum.steps)}</dd>
        </div>
        <div>
          <dt>Durée</dt>
          <dd>
            {duration(sum.durationMs)}, de {hourLabel(plan.start)} à {hourLabel(plan.end)}
          </dd>
        </div>
        <div>
          <dt>Eau évacuée</dt>
          <dd>
            <span className="aq-num">{num(sum.waterM3)}</span> m³ (estimé)
          </dd>
        </div>
        <div>
          <dt>Adresses touchées</dt>
          <dd>
            <span className="aq-num">{num(sum.addresses)}</span> (RQA, à moins de 40 m)
          </dd>
        </div>
        <div>
          <dt>Avis d&apos;eau colorée</dt>
          <dd>
            de {hourLabel(plan.start)} à {hourLabel(plan.noticeEnd)}
          </dd>
        </div>
      </dl>
      <p className="aq-flush-cover" data-testid="flush-cover">
        {km(sum.flushedM)} km rincés sur {km(sum.lengthM)} km du secteur ; les conduites sans poteau d&apos;incendie en aval ne peuvent pas être rincées dans un seul sens
      </p>
      {sum.unvalvedSteps > 0 && (
        <p className="aq-flush-cover" data-testid="flush-unvalved">
          {plural(sum.unvalvedSteps, "étape", "étapes")} sur {num(sum.steps)} : aucune vanne à moins de {RINCAGE.valveSearchM} m : rinçage sans isolation
        </p>
      )}

      {(notes.conflict || notes.afterMidnight || notes.season) && (
        <ul className="aq-flush-notes" aria-label="Notes du plan">
          {notes.conflict && (
            <li data-kind="conflict">
              {notes.conflict.text}
              <button type="button" className="aq-btn aq-flush-propose" onClick={() => pickStart(notes.conflict!.proposeAt)}>
                Partir à {hourLabel(notes.conflict.proposeAt)}
              </button>
            </li>
          )}
          {notes.afterMidnight && <li data-kind="midnight">{notes.afterMidnight}</li>}
          {notes.season && <li data-kind="season">{notes.season}</li>}
        </ul>
      )}
      <button type="button" className="aq-btn aq-pri aq-flush-plan" onClick={() => planFlush(plan)}>
        Planifier
      </button>
      <Steps plan={plan} focus={null} />
      <p className="aq-flush-credit">{RINCAGE_CREDIT}</p>
    </div>
  );
}

/** Données du rinçage pour un composant : chargées au besoin quand `want`, avec l'erreur éventuelle. */
function useRincageData(want: boolean): { data: RincageData | null; error: string } {
  const [state, setState] = useState<{ data: RincageData | null; error: string }>(() => ({ data: rincageData(), error: "" }));
  useEffect(() => {
    if (!want || state.data) return;
    let live = true;
    loadRincage().then(
      (d) => live && setState({ data: d, error: "" }),
      (e: unknown) => live && setState({ data: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [want, state.data]);
  return state;
}

/** Section « Planifier un rinçage » du panneau de l'aqueduc. */
export function PlanPanel() {
  const s = useRincage((x) => x);
  const { open, sectorId } = s;
  const t = useSimNow();
  const actions = useTerritoire((x) => x.actions);
  const planned = plannedFlush(t, actions);
  const { data, error } = useRincageData(open || planned !== null);
  const h = useId();
  const ref = useRef<HTMLElement>(null);
  // ouverte, la section remonte en haut du panneau qui défile : le formulaire est sous les couches
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [open]);
  const c = data?.campaigns.find((x) => x.sectorId === sectorId) ?? null;
  const plan = draftPlan(data, s, t);
  const last = lastLine(t, activeFlush(t, actions));
  return (
    <section ref={ref} className="aq-flush" aria-labelledby={h} data-testid="flush">
      <h3 id={h} className="aq-h3 tr-h3">
        Rinçage de secteur
      </h3>
      {planned ? (
        <Planned f={planned} t={t} />
      ) : (
        <>
          {last && <p className="aq-flush-line">{last}</p>}
          <button type="button" className="aq-btn aq-flush-toggle" aria-expanded={open} onClick={() => rincageStore.setState({ open: !open })}>
            Planifier un rinçage
          </button>
          {!open && <p className="aq-flush-hint">Séquence unidirectionnelle sur les vraies conduites, vannes et poteaux</p>}
          {open && error && (
            <p className="aq-flush-line" role="alert">
              {error}
            </p>
          )}
          {open && !error && !data && <p className="aq-flush-line">Chargement des campagnes…</p>}
          {open && c && plan && <Form t={t} c={c} campaigns={data!.campaigns} plan={plan} />}
          {open && c && !plan && <p className="aq-flush-line">Aucune étape : ce secteur n&apos;a pas de poteau d&apos;incendie sur ses conduites.</p>}
        </>
      )}
    </section>
  );
}
