/**
 * Rapport d'une direction (spec 5.3 à 5.6) : chiffres clés, décisions du jour, alertes ouvertes,
 * figure (étiquettes comprises), tableaux, sources et limites, calculés à `t0` avec les actions du
 * jour par les fonctions existantes ; aucun nouveau calcul métier. Le serveur le rend sans action
 * (`mode` null) ; le client le refait avec les décisions du visiteur. Le rapport s'affiche toujours :
 * une donnée absente (résumé de la collecte, aqueduc, graine) est dite, jamais une case vide. Module pur.
 */
import { CITY, SIM_CREDIT } from "../aqueduc/city";
import { activeFlush, planSummary } from "../aqueduc/rincagePlan";
import { forgottenOpen, lateAt, lateMinutes, toursOn } from "../collecte/alerts";
import { pastWeeks, snowSlowZones, type ResumeData } from "../collecte/resume";
import { applyRates, isDemoRates, moneyShort, type TaxRates } from "../evaluation/aggregate";
import {
  ATTRIBUTIONS,
  BASEMAP_ATTRIBUTION,
  COLLECTE_ATTRIBUTIONS,
  COLLECTE_SIM_CREDIT,
  NON_OFFICIAL,
  QUARTIERS_ATTRIBUTION,
  RINCAGE_CREDIT,
  ROLE_ATTRIBUTION,
  SNOW_SIM_CREDIT,
  ZONAGE_ATTRIBUTION,
  ZONES_ATTRIBUTION,
} from "../territoire/about";
import { allAlerts, summarize, type Alert } from "../territoire/alerts";
import { atHour, dayStartOf, DAY_TIMES, hourLabel, type EnvAction, type ZoneId } from "../territoire/day";
import { ENV_IDS, type EnvId } from "../territoire/envs";
import { homeEnvs, severityCount } from "../territoire/home";
import { METEO_ATTRIBUTION, type Forecast } from "../territoire/meteo";
import { snowPlan, snowSource, type SnowSource, type ZonePlan } from "../territoire/neige";
import { INDEX_NOTE, RULES_NOTE } from "../zonage/fiche";
import { INDICE_MIN_UNITES } from "../zonage/usage";
import { sectorStatus } from "../../client/aqueduc/format";
import type { AqueducReportData } from "./aqueduc";
import type { CsvTable } from "./csv";
import { DIRECTIONS, directionOfEnv, type DirectionId, type RatesNature } from "./directions";
import { dec1, int, pct1, periodOf, plural, reportTitle, type Nature } from "./format";
import { BY_DIRECTION, BY_VISITOR, journal, laterDecisions, type JournalEntry } from "./journal";
import { alertLegend, alertPlaces, quartierLabels, type FigureLabel } from "./labels";
import type { AmenagementSeed, EvaluationSeed } from "./quartiers";

/** Données statiques du rapport, préparées par le serveur (`reportSeed`) ; règle des 5 unités déjà appliquée. */
export interface ReportSeed {
  /** point d'étiquette de chaque zone de stationnement de nuit */
  zonePoints: Record<ZoneId, [number, number]>;
  amenagement: AmenagementSeed | null;
  evaluation: EvaluationSeed | null;
}

export interface ReportInput {
  direction: DirectionId;
  t0: number;
  actions: readonly EnvAction[];
  /** null : neige simulée */
  forecast: Forecast | null;
  /** null : résumé de la collecte indisponible */
  resume: ResumeData | null;
  aqueduc: AqueducReportData | null | "chargement" | "erreur";
  seed: ReportSeed;
  rates: TaxRates;
  /** secteur dessiné dans l'Évaluation : unités, valeur ($), revenu estimé ($), part de la ville (0..1) */
  sector: { units: number; value: number; revenue: number; share: number } | null;
  /** null : rendu serveur, scène non chargée */
  mode: "classic" | "hic" | null;
}

export interface KeyFigure {
  label: string;
  value: string;
  nature: Nature;
  /** renvoi vers un autre rapport (Direction générale) */
  href?: string;
}

export interface ReportTable extends CsvTable {
  title: string;
  note?: string;
  /** texte à la place des rangées quand il n'y en a aucune */
  empty?: string;
}

export interface Report {
  direction: DirectionId;
  title: string;
  /** la direction destinataire */
  recipient: string;
  period: ReturnType<typeof periodOf>;
  scene: string;
  figures: KeyFigure[];
  notes: string[];
  journal: JournalEntry[];
  /** décisions du visiteur plus tard que t0 dans la journée, dans le champ du rapport, non comptées (R21) */
  laterDecisions: number;
  alertsTitle: string;
  alerts: Alert[];
  figure: {
    kind: "ville" | "aqueduc" | "zonage" | "evaluation";
    caption: string;
    labels: FigureLabel[];
    legend: string[];
    /** l'Évaluation trace le secteur dessiné */
    sector: boolean;
    /** heure du rapport, pour le fond de la figure */
    t0: number;
    /** bris en cours à t0 : le fond de l'Aqueduc marque le tronçon */
    incidentActive: boolean;
    /** données de la figure en chargement (chiffres de l'aqueduc) : la figure attend, sans prise jetée */
    waiting: boolean;
  };
  tables: ReportTable[];
  sources: string[];
  limits: string[];
  /** environnements que le rapport permet d'ouvrir */
  open: EnvId[];
}

/**
 * Ce qu'un rapport ajoute au tronc commun ; `sources` : les jeux que seul ce rapport affiche, en plus
 * de ceux de ses environnements (les quartiers de l'Aménagement et de l'Évaluation).
 */
type Part = Pick<Report, "figures" | "notes" | "tables" | "limits"> & { figure: Omit<Report["figure"], "t0" | "incidentActive" | "waiting">; sources?: readonly string[] };

const MIN = 60_000;
const SMALL = "moins de 5";

/** Données de l'aqueduc, si elles sont arrivées. */
const aqueducData = (a: ReportInput["aqueduc"]): AqueducReportData | null => (a !== null && typeof a === "object" ? a : null);

/** Bris en cours à t0 : commencé, pas encore réparé. */
function incidentActive(a: AqueducReportData | null, t0: number): boolean {
  const inc = a?.incident;
  return !!inc && (inc.restoredAt === null || t0 < inc.restoredAt);
}

/** « Données de l'aqueduc en chargement », ou « … indisponibles » (erreur, ou pas demandées). */
const aqueducMissing = (a: ReportInput["aqueduc"]) => (a === "chargement" ? "Données de l'aqueduc en chargement" : "Données de l'aqueduc indisponibles");

/** Nature d'un chiffre de la neige : réelle quand ECCC en annonce (`snowSource`), sinon simulée. */
const snowNature = (s: SnowSource): Nature => (s.kind === "eccc" ? "réel" : "simulé");

/** Nature des taux : ceux de la démo, ou ceux que le visiteur a saisis (rapport et carte de l'index). */
export const ratesNature = (r: TaxRates): RatesNature => (isDemoRates(r) ? "taux de démo" : "taux saisis");

/** Nature de la ligne d'état de chaque environnement (Direction générale, F7). */
const ENV_NATURE: Record<EnvId, Nature> = { aqueduc: "simulé", deneigement: "simulé", collecte: "simulé", zonage: "réel", evaluation: "réel" };

/** Attributions et mentions de simulation de chaque environnement (`about.ts`). */
const ENV_SOURCES: Record<EnvId, readonly string[]> = {
  aqueduc: [ATTRIBUTIONS[0], RINCAGE_CREDIT, SIM_CREDIT],
  deneigement: [ZONES_ATTRIBUTION, METEO_ATTRIBUTION, SNOW_SIM_CREDIT],
  collecte: [...COLLECTE_ATTRIBUTIONS, COLLECTE_SIM_CREDIT],
  zonage: [ZONAGE_ATTRIBUTION, ROLE_ATTRIBUTION],
  evaluation: [ROLE_ATTRIBUTION],
};

const SCENE: Record<"classic" | "hic" | "ssr", string> = {
  hic: "Scène : HTML-in-Canvas",
  classic: "Scène : classique",
  ssr: "Scène : non chargée (rendu serveur)",
};

// ---------------------------------------------------------------- Direction générale

/** Synthèse de la ville : alertes par gravité, décisions du visiteur, une ligne par environnement ; aucun tableau. */
export function directionGenerale(i: ReportInput, alerts: readonly Alert[], source: SnowSource): Part {
  const s = summarize(alerts);
  const mine = journal(i.t0, i.actions, ENV_IDS).filter((e) => e.by === BY_VISITOR).length;
  const envs = homeEnvs(i.t0, i.actions, source, i.resume).map(
    (e): KeyFigure => ({ label: e.title, value: e.status.text, nature: ENV_NATURE[e.id], href: `/carte/rapports/${directionOfEnv(e.id)}` }),
  );
  const places = alertPlaces(alerts, i.t0, i.actions, source, i.seed.zonePoints);
  // alertes placées sur la figure (une interdiction en vigueur y a une étiquette par zone)
  const placedCount = new Set(places.placed.map((l) => l.key.split(":")[0])).size;
  return {
    figures: [
      { label: "Alertes ouvertes", value: [severityCount("critique", s.critique), severityCount("attention", s.attention), severityCount("info", s.info)].join(" · "), nature: "simulé" },
      { label: "Décisions prises pendant la visite", value: int(mine), nature: "simulé" },
      ...envs,
    ],
    notes: [],
    figure: {
      kind: "ville",
      caption: `${placedCount ? plural(placedCount, "alerte ouverte située", "alertes ouvertes situées") : "Aucune alerte ouverte située"} sur le territoire, à ${hourLabel(i.t0)}`,
      labels: places.placed,
      legend: alertLegend(places.unplaced, places.overflow),
      sector: false,
    },
    tables: [],
    limits: [
      "Aqueduc, Déneigement et Collecte sont simulés ; le Zonage et le rôle d'évaluation sont réels.",
      "Seules les alertes qui ont un lieu connu sont placées sur la figure ; les autres sont dites dans sa légende.",
    ],
  };
}

// ---------------------------------------------------------------- Travaux publics

const BAN_LABEL: Record<ZonePlan["ban"], string> = { aucune: "aucune", programmee: "programmée ce soir", "en-vigueur": "en vigueur" };
const DECIDED_BY: Record<"visiteur" | "direction", string> = { visiteur: BY_VISITOR, direction: BY_DIRECTION };

/**
 * Fin prévue moyenne d'une tournée les semaines passées (spec 5.6) : 7 h + la moyenne des durées
 * prévues (`plannedEndMin − plannedStartMin`) de ses créneaux `pastWeeks`, créneaux vides sautés ;
 * null sans créneau.
 */
function pastPlannedEnd(resume: ResumeData, tourId: string, t0: number): number | null {
  for (const ds of resume.daySets) {
    const tour = ds.tours.find((x) => x.id === tourId);
    if (!tour) continue;
    const mins = pastWeeks(t0, ds.parity)
      .map((w) => tour.slots[w.slot])
      .filter((s) => s !== null && s !== undefined)
      .map((s) => s.plannedEndMin - s.plannedStartMin);
    if (!mins.length) return null;
    return atHour(dayStartOf(t0), DAY_TIMES.collecteStart) + Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) * MIN;
  }
  return null;
}

/** Aqueduc (incident, rinçage), Déneigement (interdiction, neige) et Collecte (tournées, bacs). */
export function travauxPublics(i: ReportInput, _alerts: readonly Alert[], source: SnowSource): Part {
  const { t0, actions } = i;
  const aq = aqueducData(i.aqueduc);
  const missing = aqueducMissing(i.aqueduc);
  const active = incidentActive(aq, t0);

  // Aqueduc : bris du jour
  const brk = "Adresses touchées par le bris";
  const aqueducFigure: KeyFigure = !aq
    ? { label: brk, value: missing, nature: "simulé" }
    : active
      ? { label: brk, value: `${plural(aq.impact.lowPressureAddresses, "adresse", "adresses")} en basse pression, ${int(aq.impact.withoutWaterAddresses)} sans eau`, nature: "simulé" }
      : aq.incident?.restoredAt // un bris qui n'est plus en cours est réparé
        ? { label: brk, value: `Bris réparé, eau rétablie à ${hourLabel(aq.incident.restoredAt)}`, nature: "simulé" }
        : { label: brk, value: "Aucun bris en cours", nature: "simulé" };

  // Aqueduc : rinçage du jour (le dernier planifié, et son annulation)
  const flush = activeFlush(t0, actions);
  const planned = flush && flush.cancelledAt === null ? flush : null;
  let flushFigure: KeyFigure;
  if (!flush) flushFigure = { label: "Rinçage", value: "Aucun rinçage planifié aujourd'hui", nature: "simulé" };
  else if (!planned) flushFigure = { label: "Rinçage", value: `Aucun rinçage planifié (celui de ${flush.plan.sectorName} a été annulé à ${hourLabel(flush.cancelledAt!)})`, nature: "simulé" };
  else {
    const len = aq?.lengths?.[planned.plan.sectorId] ?? null;
    const sum = planSummary(planned.plan, len ?? { lengthM: 0, unflushedM: 0 });
    const steps = plural(sum.steps, "étape", "étapes");
    const value = len
      ? `${steps}, ${dec1(sum.flushedM / 1000)} km rincés sur ${dec1(sum.lengthM / 1000)} km du secteur, ${int(sum.waterM3)} m³`
      : `${steps}, ${int(sum.waterM3)} m³ (longueurs du secteur indisponibles)`;
    flushFigure = { label: `Rinçage planifié · ${planned.plan.sectorName}`, value, nature: "estimé" };
  }

  // Déneigement : interdiction de stationner la nuit, et neige attendue
  const plans = snowPlan(t0, actions, source);
  const inForce = plans.filter((p) => p.ban === "en-vigueur");
  const scheduled = plans.filter((p) => p.ban === "programmee");
  const banValue = inForce.length
    ? `Interdiction en vigueur dans ${plural(inForce.length, "zone", "zones")} ; avancement moyen ${int((inForce.reduce((a, p) => a + p.progress, 0) / inForce.length) * 100)} %`
    : scheduled.length
      ? `Interdiction ce soir dès 23 h dans ${plural(scheduled.length, "zone", "zones")}`
      : "Aucune interdiction en vigueur ni programmée";

  // Collecte : tournées du jour, d'après le résumé statique
  const tours = i.resume ? toursOn(t0, actions, i.resume, snowSlowZones(t0, actions)) : [];
  let collecteValue: string;
  if (!i.resume) collecteValue = "Tournées du jour indisponibles";
  else if (!tours.length) collecteValue = "Aucune tournée aujourd'hui";
  else {
    const late = tours.filter((x) => lateAt(x, t0)).length;
    const open = forgottenOpen(t0, tours).bins;
    const returns = tours.flatMap((x) => x.bins).filter((b) => b.returnAt !== null).length;
    collecteValue = `${late ? plural(late, "tournée en retard", "tournées en retard") : "aucune tournée en retard"} ; ${plural(open, "bac oublié ouvert", "bacs oubliés ouverts")}, ${plural(returns, "retour planifié", "retours planifiés")}`;
  }

  // figure : un secteur chacun (nom, état, adresses touchées, rinçage) ; sans données, les noms seuls
  const touched = aq ? aq.impact.lowPressureAddresses + aq.impact.withoutWaterAddresses : 0;
  const labels: FigureLabel[] = CITY.sectorSeeds.map((seed, rank) => {
    const s = aq?.sectors.find((x) => x.id === seed.id);
    if (!aq || !s) return { key: `secteur:${seed.id}`, at: seed.at, lines: [seed.name], rank };
    const extra = [
      ...(active && aq.incident?.sectorId === seed.id ? [`${plural(touched, "adresse touchée", "adresses touchées")} (simulé)`] : []),
      ...(planned?.plan.sectorId === seed.id ? ["rinçage planifié"] : []),
    ];
    // une ligne chacune (R24) : 2 à 4 lignes, aucune ne réunit les deux
    const lines = [s.name, sectorStatus(s, s.sensorAlerts).label, ...extra];
    return { key: `secteur:${seed.id}`, at: seed.at, lines, rank };
  });

  const pastEnd = (id: string) => (i.resume ? pastPlannedEnd(i.resume, id, t0) : null);
  return {
    figures: [
      aqueducFigure,
      flushFigure,
      { label: "Stationnement de nuit", value: banValue, nature: "simulé" },
      { label: "Précipitations", value: `Neige attendue d'ici la nuit : ${source.cm.toLocaleString("fr-CA")} cm`, nature: snowNature(source) },
      { label: "Collecte", value: collecteValue, nature: "simulé" },
    ],
    notes: [],
    figure: { kind: "aqueduc", caption: `Réseau d'aqueduc et ses 10 secteurs (état simulé), à ${hourLabel(t0)}`, labels, legend: [], sector: false },
    tables: [
      {
        slug: "secteurs-aqueduc",
        title: "Secteurs de l'aqueduc",
        columns: [
          { label: "Secteur", kind: "text" },
          { label: "Adresses desservies (simulé)", kind: "int" },
          { label: "Débit (simulé, L/s)", kind: "dec1" },
          { label: "Débit de nuit / attendu (simulé)", kind: "dec2" },
        ],
        rows: aq ? aq.sectors.map((s) => [s.name, s.served, s.flowLs, s.nightRatio]) : [],
        ...(aq ? {} : { empty: missing }),
      },
      {
        slug: "zones-stationnement",
        title: "Zones de stationnement de nuit",
        columns: [
          { label: "Zone", kind: "text" },
          { label: "Interdiction (simulé)", kind: "text" },
          { label: "Décidée par", kind: "text" },
          { label: "Avancement (simulé, %)", kind: "int" },
        ],
        rows: plans.map((p) => [`Zone ${p.zone}`, BAN_LABEL[p.ban], p.decidedBy ? DECIDED_BY[p.decidedBy] : null, p.ban === "aucune" ? null : Math.round(p.progress * 100)]),
      },
      {
        slug: "tournees-collecte",
        title: "Tournées de collecte du jour",
        note: "Heures de fin seulement : ni distance ni CO₂ du jour.",
        columns: [
          { label: "Tournée", kind: "text" },
          { label: "Équipe", kind: "text" },
          { label: "Fin prévue (simulé)", kind: "hour" },
          { label: "Fin projetée (simulé)", kind: "hour" },
          { label: "Retard (simulé, min)", kind: "int" },
          { label: "Bacs oubliés (simulé)", kind: "int" },
          { label: "Fin prévue moyenne, semaines passées (simulé)", kind: "hour" },
        ],
        rows: tours.map((x) => [x.id, x.crew, x.planEnd, x.end, Math.max(0, lateMinutes(x.lateMin)), x.bins.filter((b) => t0 >= b.pass).length, pastEnd(x.id)]),
        ...(tours.length ? {} : { empty: i.resume ? "Aucune tournée aujourd'hui (simulé)." : "Tournées du jour indisponibles (simulé)" }),
      },
    ],
    limits: [
      "Capteurs, débits, bris et rinçage sont simulés ; le tracé des conduites, les vannes et les poteaux d'incendie sont réels.",
      "Les tournées viennent du résumé statique de la Collecte : heures de fin seulement, ni kilomètres ni CO₂ du jour.",
      "La neige est celle de la prévision d'Environnement Canada quand elle en annonce assez, sinon 12 cm simulés.",
    ],
  };
}

// ---------------------------------------------------------------- Aménagement et urbanisme

/** Zonage par quartier et par groupe d'usage, avec ce qui est construit au rôle ; aucune opération. */
export function amenagement(i: ReportInput): Part {
  const s = i.seed.amenagement;
  const none = "Données du zonage indisponibles";
  const t = s?.totals;
  return {
    figures: [
      { label: "Zones en vigueur", value: t ? `${plural(t.zones, "zone", "zones")} · ${plural(t.groups, "groupe d'usage", "groupes d'usage")}` : none, nature: "réel" },
      { label: "Construit au rôle", value: t ? `${plural(t.units, "unité", "unités")} · ${plural(t.dwellings, "logement", "logements")}` : none, nature: "réel" },
      { label: "Zones dont l'indice d'usage est calculable", value: t ? `${int(t.indexable)} sur ${int(t.zones)}, à vérifier` : none, nature: "indice" },
    ],
    notes: ["Le Zonage se consulte ; aucune opération."],
    sources: [QUARTIERS_ATTRIBUTION],
    figure: {
      kind: "zonage",
      caption: "Zones par groupe d'usage ; les 12 quartiers qui comptent le plus de zones",
      labels: s ? quartierLabels(s.quartiers, "zones") : [],
      legend: [],
      sector: false,
    },
    tables: [
      {
        slug: "quartiers",
        title: "Quartiers",
        note: "Chaque zone compte dans le quartier de son point d'étiquette.",
        columns: [
          { label: "Quartier", kind: "text" },
          { label: "Zones (réel)", kind: "int" },
          { label: "Superficie (réel, ha)", kind: "dec1" },
          { label: "Unités (réel)", kind: "int" },
          { label: "Logements (réel)", kind: "int" },
          { label: "Valeur (réel, $)", kind: "int" },
        ],
        rows: (s?.quartiers ?? []).map((r) => [r.name, r.zones, r.areaHa, r.small ? SMALL : r.units, r.dwellings, r.value]),
        ...(s ? {} : { empty: none }),
      },
      {
        slug: "groupes-usage",
        title: "Groupes d'usage",
        columns: [
          { label: "Groupe", kind: "text" },
          { label: "Zones (réel)", kind: "int" },
          { label: "Superficie (réel, ha)", kind: "dec1" },
        ],
        rows: (s?.groups ?? []).map((g) => [`${g.label} (${g.code})`, g.zones, g.areaHa]),
        ...(s ? {} : { empty: none }),
      },
    ],
    limits: [
      `${INDEX_NOTE}.`,
      "Les quartiers regroupent les zones par leur point d'étiquette : leurs totaux diffèrent un peu de ceux de l'Évaluation.",
      `${RULES_NOTE}.`,
    ],
  };
}

// ---------------------------------------------------------------- Évaluation et finances

/** Valeur foncière par quartier et revenu estimé aux taux du panneau ; le secteur dessiné, s'il y en a un. */
export function evaluationFinances(i: ReportInput): Part {
  const s = i.seed.evaluation;
  const none = "Données du rôle indisponibles";
  const nature = ratesNature(i.rates);
  const figures: KeyFigure[] = [
    { label: "Valeur foncière totale", value: s ? moneyShort(s.cityTotal) : none, nature: "réel" },
    { label: "Unités d'évaluation", value: s ? `${plural(s.units, "unité", "unités")} · ${plural(s.dwellings, "logement", "logements")}` : none, nature: "réel" },
    { label: "Revenu foncier estimé", value: s ? `${moneyShort(applyRates(s.bases, i.rates).total)} par an` : none, nature },
  ];
  if (i.sector) {
    const x = i.sector;
    // un secteur de moins de 5 unités désignerait presque des immeubles précis : non détaillé
    const value = x.units < INDICE_MIN_UNITES ? `${SMALL} unités : non détaillé` : `${moneyShort(x.value)} (réel), revenu ${moneyShort(x.revenue)} (${nature}), ${pct1(x.share)} de la ville (réel)`;
    figures.push({ label: "Secteur tracé", value, nature });
  }
  const total = s?.cityTotal ?? 0;
  return {
    figures,
    notes: [],
    sources: [QUARTIERS_ATTRIBUTION],
    figure: {
      kind: "evaluation",
      caption: `Unités d'évaluation par valeur totale ; les 12 quartiers les plus valorisés${i.sector ? ", secteur tracé" : ""}`,
      labels: s ? quartierLabels(s.quartiers, "value", total) : [],
      legend: [],
      sector: i.sector !== null,
    },
    tables: [
      {
        slug: "quartiers",
        title: "Quartiers",
        note: "Un quartier de moins de 5 unités n'est pas détaillé.",
        columns: [
          { label: "Quartier", kind: "text" },
          { label: "Unités (réel)", kind: "int" },
          { label: "Logements (réel)", kind: "int" },
          { label: "Valeur totale (réel, $)", kind: "int" },
          { label: "Part de la ville (réel, %)", kind: "dec1" },
          { label: `Revenu estimé (${nature}, $)`, kind: "int" },
        ],
        rows: (s?.quartiers ?? []).map((r) =>
          r.small || r.value === null || r.bases === null
            ? [r.name, SMALL, null, null, null, null]
            : [r.name, r.units, r.dwellings, r.value, total > 0 ? (r.value / total) * 100 : null, applyRates(r.bases, i.rates).total],
        ),
        ...(s ? {} : { empty: none }),
      },
    ],
    limits: [
      `Le revenu est estimé aux ${nature}, sans catégories ni exemptions.`,
      "Aucune unité n'est listée ; un quartier de moins de 5 unités n'est pas détaillé.",
      "Chaque unité compte dans le quartier de son point ; une unité hors de tout quartier compte dans « Hors quartier ».",
    ],
  };
}

const PARTS: Record<DirectionId, (i: ReportInput, alerts: readonly Alert[], source: SnowSource) => Part> = {
  "direction-generale": directionGenerale,
  "travaux-publics": travauxPublics,
  amenagement,
  "evaluation-finances": evaluationFinances,
};

/** Rapport de la direction `input.direction` à `input.t0`. Fonction pure. */
export function buildReport(input: ReportInput): Report {
  const { direction, t0, actions } = input;
  const d = DIRECTIONS[direction];
  const source = snowSource(input.forecast);
  const alerts = allAlerts(t0, actions, source, input.resume).filter((a) => d.envs.includes(a.env));
  const part = PARTS[direction](input, alerts, source);
  return {
    direction,
    title: reportTitle(t0),
    recipient: d.title,
    period: periodOf(t0),
    scene: SCENE[input.mode ?? "ssr"],
    figures: part.figures,
    notes: part.notes,
    journal: journal(t0, actions, d.envs),
    laterDecisions: laterDecisions(t0, actions, d.envs),
    alertsTitle: `Alertes ouvertes à ${hourLabel(t0)}`,
    alerts,
    figure: { ...part.figure, t0, incidentActive: incidentActive(aqueducData(input.aqueduc), t0), waiting: input.aqueduc === "chargement" },
    tables: part.tables,
    sources: [NON_OFFICIAL, ...new Set([...d.envs.flatMap((e) => ENV_SOURCES[e]), ...(part.sources ?? [])]), BASEMAP_ATTRIBUTION],
    limits: part.limits,
    open: [...d.envs],
  };
}
