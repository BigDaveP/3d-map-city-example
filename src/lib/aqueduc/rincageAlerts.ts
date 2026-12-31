/**
 * Alertes du rinçage planifié (Simulation), déduites de l'heure et des actions : avis d'eau colorée,
 * rinçage en cours, baisse de pression simulée, chevauchement du bris du scénario. Aucune après
 * l'annulation. Module pur.
 */
import type { Alert } from "../territoire/alerts";
import { dayStartOf, hourLabel, type EnvAction } from "../territoire/day";
import type { EnvFocus } from "../territoire/envs";
import { RINCAGE } from "./rincage";
import { activeFlush, flushAt } from "./rincagePlan";
import { breakAt, scenarioSteps } from "./scenario";

/** « 2,4 m/s » : la vitesse de la règle de baisse de pression, à la française. */
const FEED_MAX = `${RINCAGE.feedVelocityMax.toLocaleString("fr-CA")} m/s`;

const focusOn = (step: number): EnvFocus => ({ env: "aqueduc", kind: "flush", id: String(step) });

export function rincageAlerts(t: number, actions: readonly EnvAction[]): Alert[] {
  const f = activeFlush(t, actions);
  if (!f || f.cancelledAt !== null) return [];
  const p = f.plan;
  const state = flushAt(f, t);
  // l'étape en cours, sinon la première du plan (P24)
  const current = focusOn(state.step ?? 0);
  const out: Alert[] = [];
  if (t < p.noticeEnd)
    out.push({
      id: "rincage-avis",
      env: "aqueduc",
      severity: "info",
      title: `Avis d'eau colorée : ${p.addresses} ${p.addresses > 1 ? "adresses" : "adresse"}`,
      detail: `Eau colorée possible de ${hourLabel(p.start)} à ${hourLabel(p.noticeEnd)} (simulé). Aucun avis n'est envoyé (démo).`,
      at: f.plannedAt,
      focus: current,
    });
  if (state.step === null) return out;
  const k = state.step;
  const s = p.steps[k];
  out.push({
    id: "rincage-cours",
    env: "aqueduc",
    severity: "info",
    title: `Rinçage en cours dans le secteur ${p.sectorName}`,
    detail: `Étape ${k + 1} sur ${p.steps.length} · poteau ${s.hydrant} ouvert (simulé)`,
    at: p.start,
    focus: current,
  });
  if (s.drop)
    out.push({
      id: "rincage-pression",
      env: "aqueduc",
      severity: "attention",
      title: `Baisse de pression simulée · étape ${k + 1}`,
      detail: `${Math.round(s.flowLs)} L/s au poteau ${s.hydrant} : la conduite qui l'alimente dépasse ${FEED_MAX} (modèle simplifié).`,
      at: s.t0,
      focus: current,
    });
  if (s.conflict) {
    const day = dayStartOf(p.start);
    const from = Math.max(s.t0, breakAt(day));
    const to = Math.min(s.t1, scenarioSteps(day).find((x) => x.id === "retablissement")!.at);
    if (t >= from && t < to)
      out.push({
        id: "rincage-conflit",
        env: "aqueduc",
        severity: "attention",
        title: "Rinçage et bris de conduite sur les mêmes conduites",
        detail: `Étape ${k + 1} : des conduites rincées sont isolées par le bris (simulé). Reporter le rinçage après la remise en eau.`,
        at: from,
        focus: current,
      });
  }
  return out;
}
