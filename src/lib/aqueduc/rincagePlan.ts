/**
 * Plan d'une tranche de rinçage sur l'horloge commune : horaire des étapes, notes (minuit, saison,
 * bris du scénario), plan actif d'après les actions du visiteur, et état de l'équipe, des vannes et du
 * poteau à l'heure t. Module pur : le plan est porté par l'action « rincage », sans requête.
 */
import { actionsUpTo, atHour, dayEndOf, dayStartOf, hourLabel, localMonth, type EnvAction } from "../territoire/day";
import { CITY } from "./city";
import { RINCAGE, type FlushCampaign } from "./rincage";
import { breakAt, scenarioSteps } from "./scenario";

const MIN = 60_000;
const HOUR = 3_600_000;

export interface FlushPlanStep {
  /** début (arrivée de l'équipe en route) et fin de l'étape, ms */
  t0: number;
  t1: number;
  hydrant: string;
  /** position du poteau */
  at: [number, number];
  /** d'où vient l'équipe : le poteau précédent, ou la graine du secteur au départ */
  prev: [number, number];
  valves: string[];
  segs: number[];
  drop: boolean;
  /** l'étape rince des conduites du bris pendant la panne (14 h à la remise en eau) */
  conflict: boolean;
  velocity: number;
  /** débit au poteau (L/s) et volume rincé (m³) */
  flowLs: number;
  volumeM3: number;
  /** branches sans vanne à moins de 150 m : l'étape rince sans isolation complète */
  unvalved: number;
}

export interface FlushPlan {
  sectorId: string;
  sectorName: string;
  /** rang de la tranche, et nombre de tranches de la campagne */
  tranche: number;
  tranches: number;
  start: number;
  end: number;
  /** adresses touchées par la tranche */
  addresses: number;
  /** fin de l'avis d'eau colorée : 2 h après la fin */
  noticeEnd: number;
  steps: FlushPlanStep[];
}

/** t arrondi à la minute supérieure. */
const ceilMinute = (t: number) => Math.ceil(t / MIN) * MIN;

/**
 * Heure de départ proposée : la prochaine heure pleine strictement après t, au moins 8 h, au plus
 * 23 h ; après 23 h, t arrondi à la minute (planifier reste possible, le plan préviendra).
 */
export function defaultStart(t: number): number {
  const day = dayStartOf(t);
  const last = atHour(day, "23:00");
  if (t > last) return ceilMinute(t);
  let next = last;
  for (let h = 0; h < 23; h++) {
    const at = atHour(day, `${String(h).padStart(2, "0")}:00`);
    if (at > t) {
      next = at;
      break;
    }
  }
  return Math.min(Math.max(next, atHour(day, "08:00")), last);
}

/** Heures de départ permises : de maintenant (à la minute) à 23 h, ou maintenant si 23 h est passé. */
export function startBounds(t: number): { min: number; max: number } {
  const min = ceilMinute(t);
  return { min, max: Math.max(atHour(dayStartOf(t), "23:00"), min) };
}

/** Fenêtre du bris du scénario dans la journée de `t` : de 14 h à la remise en eau. */
function breakWindow(t: number): [number, number] {
  const day = dayStartOf(t);
  return [breakAt(day), scenarioSteps(day).find((s) => s.id === "retablissement")!.at];
}

/**
 * Horaire de la tranche `tranche` à partir de `start` : étapes bout à bout, chacune de 15 min de
 * préparation (déplacement compris) plus son rinçage. `breakSegs` : tronçons du bris du scénario.
 * Une campagne sans étape (ou une tranche hors de la campagne) donne un plan vide, qui finit au départ.
 */
export function schedule(c: FlushCampaign, tranche: number, start: number, breakSegs: ReadonlySet<number>): FlushPlan {
  const [from, to] = c.tranches[tranche] ?? [0, 0];
  const [b0, b1] = breakWindow(start);
  const seed = CITY.sectorSeeds.find((s) => s.id === c.sectorId)?.at;
  const steps: FlushPlanStep[] = [];
  let t = start;
  let addresses = 0;
  for (let i = from; i < to; i++) {
    const s = c.steps[i];
    const t0 = t;
    const t1 = t0 + (RINCAGE.setupMin + s.flushMin) * MIN;
    const prev = i > 0 ? c.steps[i - 1].at : (seed ?? s.at);
    const conflict = s.segs.some((si) => breakSegs.has(si)) && t0 < b1 && t1 > b0;
    steps.push({ t0, t1, hydrant: s.hydrant, at: s.at, prev, valves: s.valves, segs: s.segs, drop: s.drop, conflict, velocity: s.velocity, flowLs: s.flowLs, volumeM3: s.volumeM3, unvalved: s.unvalved });
    addresses += s.addresses;
    t = t1;
  }
  return { sectorId: c.sectorId, sectorName: c.sectorName, tranche, tranches: c.tranches.length, start, end: t, addresses, noticeEnd: t + RINCAGE.noticeAfterH * HOUR, steps };
}

export interface PlanNotes {
  afterMidnight: string | null;
  season: string | null;
  conflict: { text: string; proposeAt: number } | null;
}

/** Notes du plan, jamais bloquantes : fin après minuit, hors saison, chevauchement du bris. */
export function planNotes(p: FlushPlan): PlanNotes {
  const afterMidnight = p.end > dayEndOf(p.start) ? `Se termine à ${hourLabel(p.end)} : la journée simulée s'arrête à minuit` : null;
  const month = localMonth(p.start);
  const season =
    month < 5 || month > 10 ? "Hors de la saison habituelle (mai à octobre) : risque de gel des poteaux d'incendie ; à éviter un soir d'opération de déneigement" : null;
  const k = p.steps.filter((s) => s.conflict).length;
  let conflict: PlanNotes["conflict"] = null;
  if (k > 0) {
    // départ proposé : le quart d'heure qui suit la remise en eau
    const proposeAt = Math.ceil(breakWindow(p.start)[1] / (15 * MIN)) * 15 * MIN;
    const text = `Chevauche le bris de conduite ${CITY.breakSegment} (14 h à 18 h 43) sur ${k} ${k > 1 ? "étapes" : "étape"} : départ proposé à ${hourLabel(proposeAt)}, après la remise en eau`;
    conflict = { text, proposeAt };
  }
  return { afterMidnight, season, conflict };
}

export interface ActiveFlush {
  plan: FlushPlan;
  plannedAt: number;
  cancelledAt: number | null;
}

/** Rinçage du jour à l'heure t : le dernier plan posé, et la première annulation qui le suit. */
export function activeFlush(t: number, actions: readonly EnvAction[]): ActiveFlush | null {
  const done = actionsUpTo(actions, t);
  const k = done.findLastIndex((a) => a.kind === "rincage");
  if (k < 0) return null;
  const a = done[k] as Extract<EnvAction, { kind: "rincage" }>;
  const cancel = done.slice(k + 1).find((x) => x.kind === "rincage-annule");
  return { plan: a.plan, plannedAt: a.at, cancelledAt: cancel?.at ?? null };
}

export type FlushPhase = "planifie" | "deplacement" | "manoeuvre" | "rincage" | "fini" | "annule";

export interface FlushState {
  phase: FlushPhase;
  /** rang de l'étape en cours dans le plan */
  step: number | null;
  /** position de l'équipe */
  crew: [number, number] | null;
  /** vannes fermées */
  closed: string[];
  /** poteau ouvert */
  open: string | null;
}

const idle = (phase: FlushPhase): FlushState => ({ phase, step: null, crew: null, closed: [], open: null });

/**
 * État du rinçage à l'heure t. Dans une étape : déplacement (5 min, l'équipe va du poteau précédent au
 * poteau), manœuvre des vannes jusqu'à 15 min (vannes fermées), puis rinçage (poteau ouvert).
 */
export function flushAt(f: ActiveFlush, t: number): FlushState {
  if (f.cancelledAt !== null && t >= f.cancelledAt) return idle("annule");
  const { plan } = f;
  if (t < plan.start) return idle("planifie");
  const k = plan.steps.findIndex((s) => t >= s.t0 && t < s.t1);
  if (k < 0) return idle("fini");
  const s = plan.steps[k];
  const dt = t - s.t0;
  if (dt < RINCAGE.travelMin * MIN) {
    const u = dt / (RINCAGE.travelMin * MIN);
    const crew: [number, number] = [s.prev[0] + (s.at[0] - s.prev[0]) * u, s.prev[1] + (s.at[1] - s.prev[1]) * u];
    return { phase: "deplacement", step: k, crew, closed: [], open: null };
  }
  if (dt < RINCAGE.setupMin * MIN) return { phase: "manoeuvre", step: k, crew: s.at, closed: s.valves, open: null };
  return { phase: "rincage", step: k, crew: s.at, closed: s.valves, open: s.hydrant };
}

/**
 * État du rinçage planifié, en une ligne : partagée par le panneau du plan et l'alerte « rinçage en
 * cours » (Task 8) ; "" après la fin ou l'annulation.
 */
export function flushStateLabel(f: ActiveFlush, t: number): string {
  const s = flushAt(f, t);
  if (s.phase === "planifie") return `Départ à ${hourLabel(f.plan.start)}`;
  if (s.step === null) return "";
  const st = f.plan.steps[s.step];
  const k = `Étape ${s.step + 1} sur ${f.plan.steps.length}`;
  if (s.phase === "deplacement") return `${k} · équipe en route vers le poteau ${st.hydrant} (simulé)`;
  if (s.phase === "manoeuvre") return `${k} · fermeture des vannes (simulé)`;
  return `${k} · poteau ${st.hydrant} ouvert (simulé)`;
}

export interface PlanSummary {
  steps: number;
  /** durée totale (ms) */
  durationMs: number;
  /** eau évacuée par les poteaux : débit × durée de rinçage de chaque étape (m³) */
  waterM3: number;
  addresses: number;
  /** étapes dont l'isolation manque une vanne à moins de 150 m */
  unvalvedSteps: number;
  /** conduites de distribution et maîtresses du secteur rincées par la campagne, et leur total (m) */
  flushedM: number;
  lengthM: number;
}

/** Résumé d'une tranche planifiée (`p`) dans sa campagne (`c`, pour la couverture du secteur). */
export function planSummary(p: FlushPlan, c: Pick<FlushCampaign, "lengthM" | "unflushedM">): PlanSummary {
  let waterM3 = 0;
  for (const s of p.steps) waterM3 += (s.flowLs * Math.max(0, s.t1 - s.t0 - RINCAGE.setupMin * 60_000)) / 1e6;
  return {
    steps: p.steps.length,
    durationMs: p.end - p.start,
    waterM3,
    addresses: p.addresses,
    unvalvedSteps: p.steps.filter((s) => s.unvalved > 0).length,
    flushedM: c.lengthM - c.unflushedM,
    lengthM: c.lengthM,
  };
}
