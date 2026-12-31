/**
 * Accueil de l'outil de territoire : état de la ville à l'heure t (alertes, prochains événements, une
 * ligne d'état par environnement), avec ses textes déjà mis en forme. Module pur, sans React ni
 * navigateur : la page serveur le calcule à `Date.now()` sans action du visiteur, puis l'îlot client
 * le recalcule avec l'horloge et les actions du visiteur. Les textes ne dépendent que de chiffres
 * (pas des noms de jours ou de mois d'Intl), donc serveur et navigateur écrivent la même chose.
 */
import { dayIncident } from "../aqueduc/scenario";
import { moneyShort } from "../evaluation/aggregate";
import { lateAt, toursOn } from "../collecte/alerts";
import { snowSlowZones, type ResumeData } from "../collecte/resume";
import { allAlerts, deneigementAlerts, summarize, type Alert, type Severity } from "./alerts";
import { actionsUpTo, atHour, dayEndOf, dayStartOf, DAY_TIMES, hourLabel, nextEvents, TZ, type DayEvent, type EnvAction } from "./day";
import { ENV_IDS, ENVS, type EnvFocus, type EnvId } from "./envs";
import type { Forecast } from "./meteo";
import { banDecision, operationDayOf, snowPlan, snowSource, type SnowSource } from "./neige";
import { REF_TOTALS } from "./refTotals";

export type Mode = "classic" | "hic";
/** Ton d'une ligne d'état : les trois gravités, plus « normal » et « inactif » (données en chargement ou indisponibles). */
export type Tone = Severity | "ok" | "off";
export interface EnvStatus {
  tone: Tone;
  text: string;
}

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

function local(t: number) {
  const o: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const p of parts.formatToParts(t)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { y: o.year!, mo: o.month!, d: o.day!, h: o.hour!, mi: o.minute! };
}

// l'heure locale vit dans day.ts (sans dépendance vers l'accueil) ; réexportée pour ses utilisateurs
export { hourLabel };

/** « mardi 24 nov., 14 h 05 », date et heure locales. */
export function overviewStamp(t: number): string {
  const { y, mo, d } = local(t);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[mo - 1]}, ${hourLabel(t)}`;
}

/** Lien vers la vue 3D d'un environnement ; `?mode` de l'accueil est transmis à la carte. */
export function envHref(env: EnvId, mode: Mode | null = null): string {
  return mode ? `/carte/${env}?mode=${mode}` : `/carte/${env}`;
}

/**
 * Élément à mettre en avant en ouvrant une alerte : seulement s'il appartient à l'environnement de
 * l'alerte (sinon rien, pour ne pas laisser un focus qu'aucun module ne consommerait).
 */
export function alertFocus(a: Alert): EnvFocus | null {
  return a.focus && a.focus.env === a.env ? a.focus : null;
}

/** Une vanne témoin : `closedValves` non vide veut dire que le tronçon est isolé. */
const WITNESS_VALVE = [0];

/** État de l'aqueduc en une ligne : bris de 14 h du jour (non isolé, isolé, réparé) ou rien. */
export function aqueducStatus(t: number, actions: readonly EnvAction[]): EnvStatus {
  const isolates = actionsUpTo(actions, t).filter((a) => a.kind === "isolate");
  const inc = dayIncident(t, isolates.length > 0 ? isolates[isolates.length - 1].at : null, WITNESS_VALVE);
  if (!inc) return { tone: "ok", text: "Aucun bris en cours (capteurs simulés)" };
  if (inc.restoredAt !== null && t >= inc.restoredAt) return { tone: "ok", text: `Bris réparé, eau rétablie à ${hourLabel(inc.restoredAt)} (simulé)` };
  if (inc.closedValves.length > 0) return { tone: "attention", text: "1 bris isolé · réparation en cours (simulé)" };
  return { tone: "critique", text: "1 bris non isolé · Centre-ville (simulé)" };
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** État du déneigement en une ligne : interdiction (à décider, décidée, en vigueur) et avancement. */
export function deneigementStatus(t: number, actions: readonly EnvAction[], source: SnowSource): EnvStatus {
  const plans = snowPlan(t, actions, source);
  const inForce = plans.filter((p) => p.ban === "en-vigueur");
  if (inForce.length > 0) {
    const progress = Math.round((inForce.reduce((s, p) => s + p.progress, 0) / inForce.length) * 100);
    return { tone: "info", text: `Interdiction en vigueur · ${plural(inForce.length, "zone", "zones")} · déneigement à ${progress} % (simulé)` };
  }
  const alert = deneigementAlerts(t, actions, source).find((a) => a.id === "neige-decision" || a.id === "neige-tardive");
  if (alert?.id === "neige-tardive") return { tone: "critique", text: "Neige prévue · interdiction toujours à décider, décision tardive (simulé)" };
  if (alert) return { tone: alert.severity, text: `Neige prévue · décision conseillée avant ${hourLabel(atHour(dayStartOf(t), DAY_TIMES.decisionDeadline))} (simulé)` };
  const scheduled = plans.filter((p) => p.ban === "programmee");
  if (scheduled.length > 0) {
    const by = scheduled[0].decidedBy === "visiteur" ? "votre décision" : "direction, simulé";
    return { tone: "info", text: `Interdiction ce soir dès 23 h · ${plural(scheduled.length, "zone", "zones")} (${by})` };
  }
  if (t < atHour(dayStartOf(t), DAY_TIMES.forecastAt)) return { tone: "ok", text: "Aucune interdiction · prévision à 7 h 30 (simulé)" };
  return { tone: "ok", text: "Aucune interdiction ce soir (simulé)" };
}

/**
 * État de la collecte en une ligne : tournées prévues (avant 7 h), camions en tournée et en retard,
 * puis tournées terminées, avec les bacs oubliés restés sans retour. `resume` « chargement » : demandé,
 * pas encore là ; null : le chargement a échoué (indisponible).
 */
export function collecteStatus(t: number, actions: readonly EnvAction[], resume: ResumeData | null | "chargement"): EnvStatus {
  if (resume === "chargement") return { tone: "off", text: "Tournées du jour en chargement (simulé)" };
  if (!resume) return { tone: "off", text: "Tournées du jour indisponibles (simulé)" };
  const tours = toursOn(t, actions, resume, snowSlowZones(t, actions));
  if (tours.length === 0) return { tone: "ok", text: "Aucune tournée aujourd'hui (simulé)" };
  const start = Math.min(...tours.map((x) => x.start));
  if (t < start) return { tone: "ok", text: `${plural(tours.length, "tournée prévue", "tournées prévues")} dès ${hourLabel(start)} (simulé)` };
  const running = tours.filter((x) => t < x.end);
  if (running.length > 0) {
    const late = running.filter((x) => lateAt(x, t)).length;
    return { tone: late > 0 ? "attention" : "ok", text: `${plural(running.length, "camion en tournée", "camions en tournée")} · ${late > 0 ? `${late} en retard` : "aucun en retard"} (simulé)` };
  }
  const left = tours.flatMap((x) => x.bins).filter((b) => b.returnAt === null && t >= b.pass).length;
  if (left > 0) return { tone: "attention", text: `Tournées terminées · ${plural(left, "bac oublié sans retour", "bacs oubliés sans retour")} (simulé)` };
  return { tone: "ok", text: "Tournées du jour terminées (simulé)" };
}

const nf = (n: number) => n.toLocaleString("fr-CA");

/** État du zonage en une ligne : zones et groupes d'usage en vigueur (`REF_TOTALS`, sans charger les zones). */
export function zonageStatus(): EnvStatus {
  return { tone: "ok", text: `${nf(REF_TOTALS.zones)} zones · ${REF_TOTALS.groups} groupes d'usage (en vigueur)` };
}

/** État de l'évaluation en une ligne : valeur foncière totale et unités du rôle 2026 (`REF_TOTALS`). */
export function evaluationStatus(): EnvStatus {
  return { tone: "ok", text: `Valeur foncière totale ${moneyShort(REF_TOTALS.valueTotal)} · ${nf(REF_TOTALS.units)} unités (rôle 2026)` };
}

/** Ce qui est réel et ce qui est simulé, en une ligne, pour la carte de l'accueil. */
export const ENV_REALITY: Record<EnvId, string> = {
  aqueduc: "Conduites réelles · capteurs et bris simulés",
  deneigement: "Zones réelles · feux, ressources et neige simulés",
  collecte: "Rues et adresses réelles · camions, tournées et bacs simulés",
  zonage: "Zonage réel de la Ville",
  evaluation: "Rôle d'évaluation 2026 réel, caviardé",
};

export interface HomeEnv {
  id: EnvId;
  title: string;
  blurb: string;
  reality: string;
  /** vue 3D de l'environnement, `?mode` de l'accueil transmis */
  href: string;
  status: EnvStatus;
}

/**
 * Les cinq environnements, dans l'ordre de `ENVS`, chacun avec son lien et son état.
 * `resume` : résumé de la collecte, « chargement » tant qu'il est attendu, null si son chargement a échoué.
 */
export function homeEnvs(t: number, actions: readonly EnvAction[], source: SnowSource, resume: ResumeData | null | "chargement", mode: Mode | null = null): HomeEnv[] {
  return ENV_IDS.map((id) => {
    const e = ENVS[id];
    const status: EnvStatus =
      id === "aqueduc" ? aqueducStatus(t, actions)
      : id === "deneigement" ? deneigementStatus(t, actions, source)
      : id === "collecte" ? collecteStatus(t, actions, resume)
      : id === "zonage" ? zonageStatus()
      : evaluationStatus();
    return { id, title: e.title, blurb: e.blurb, reality: ENV_REALITY[id], href: envHref(id, mode), status };
  });
}

export interface HomeAlert extends Alert {
  /** heure de l'alerte, « 14 h 01 » */
  time: string;
  href: string;
}

export interface HomeSnapshot {
  t: number;
  /** « mardi 24 nov., 14 h 05 » */
  stamp: string;
  alerts: HomeAlert[];
  summary: Record<Severity, number>;
  next: { at: number; time: string; label: string; env: EnvId; tomorrow: boolean }[];
  envs: HomeEnv[];
  snow: SnowSource;
}

/** Libellé d'un événement sans l'heure entre parenthèses (affichée à part). */
const bare = (label: string) => label.replace(/\s*\([^)]*\)$/, "");

/**
 * Événements à montrer dans « À venir » à l'heure t : tous, sauf « Heure conseillée pour décider
 * l'interdiction » quand une décision est déjà en vigueur pour ce soir.
 */
export function upcomingFilter(t: number, actions: readonly EnvAction[]): (e: DayEvent) => boolean {
  const op = operationDayOf(t);
  const decided = banDecision(t, actions) !== null;
  return (e) => !(e.id === "decisionDeadline" && decided && operationDayOf(e.at) === op);
}

/**
 * État de l'accueil à l'heure t : alertes triées (gravité, puis la plus récente), résumé par gravité,
 * trois prochains événements, une ligne par environnement. `forecast` null : neige simulée ; `resume`
 * null : résumé de la collecte indisponible (aucune alerte de la collecte, état « indisponibles »).
 */
export function homeSnapshot(t: number, actions: readonly EnvAction[], forecast: Forecast | null, resume: ResumeData | null, mode: Mode | null = null): HomeSnapshot {
  const snow = snowSource(forecast);
  const alerts = allAlerts(t, actions, snow, resume);
  const tomorrow = dayEndOf(t);
  return {
    t,
    stamp: overviewStamp(t),
    alerts: alerts.map((a) => ({ ...a, time: hourLabel(a.at), href: envHref(a.env, mode) })),
    summary: summarize(alerts),
    next: nextEvents(t, 3, upcomingFilter(t, actions)).map((e) => ({ at: e.at, env: e.env, time: hourLabel(e.at), label: bare(e.label), tomorrow: e.at >= tomorrow })),
    envs: homeEnvs(t, actions, snow, resume, mode),
    snow,
  };
}

/** « 1 critique », « 2 à surveiller », « 1 info ». */
export function severityCount(s: Severity, n: number): string {
  if (s === "attention") return `${n} à surveiller`;
  if (s === "critique") return `${n} ${n > 1 ? "critiques" : "critique"}`;
  return `${n} info`;
}
