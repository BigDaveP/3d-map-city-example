/**
 * Décisions du jour (spec 5.3), dans les mots du métier : les actions du visiteur de minuit à t0, plus
 * la décision automatique de la direction (interdiction de 10:00) quand elle a eu lieu dans la période.
 * Module pur, sans React ni navigateur.
 */
import { CITY } from "../aqueduc/city";
import type { FlushPlan } from "../aqueduc/rincagePlan";
import { actionsUpTo, dayEndOf, dayStartOf, hourLabel, type EnvAction, type ZoneId } from "../territoire/day";
import type { EnvId } from "../territoire/envs";
import { banDecisions, ZONES } from "../territoire/neige";

export interface JournalEntry {
  at: number;
  /** « 14 h 05 » */
  hour: string;
  operation: string;
  object: string;
  by: typeof BY_VISITOR | typeof BY_DIRECTION;
  env: EnvId;
  /** rinçage planifié puis annulé : barré */
  struck: boolean;
}

/** Qui a décidé : le visiteur, ou la direction (interdiction automatique de 10:00). Seules copies des deux textes. */
export const BY_VISITOR = "vous, pendant la visite" as const;
export const BY_DIRECTION = "direction (simulé)" as const;

/** « zone A », « zones A et B », « zones A, B et C » (dans l'ordre des zones). */
function zonesLabel(zones: readonly ZoneId[]): string {
  const z = ZONES.filter((x) => zones.includes(x));
  if (z.length === 1) return `zone ${z[0]}`;
  return `zones ${z.slice(0, -1).join(", ")} et ${z.at(-1)}`;
}

/**
 * Interdiction décidée : les zones visées ; sans zone (toutes les cases décochées), « aucune
 * interdiction » pour les trois zones, jamais une case vide (F2).
 */
function banText(zones: readonly ZoneId[]): { operation: string; object: string } {
  const some = ZONES.some((z) => zones.includes(z));
  return some
    ? { operation: "Interdiction de stationner la nuit décrétée", object: zonesLabel(zones) }
    : { operation: "Aucune interdiction de stationner cette nuit", object: zonesLabel(ZONES) };
}

const flushObject = (p: FlushPlan) => `${p.sectorName}, journée ${p.tranche + 1} sur ${p.tranches}, de ${hourLabel(p.start)} à ${hourLabel(p.end)}`;

/**
 * Journal des décisions de la journée de t0, de minuit à t0, pour les environnements `scope`, dans
 * l'ordre du temps.
 * - Chaque action du visiteur de la période donne une entrée, interdictions comprises : une
 *   interdiction prise entre 00:00 et 06:00 (opération de la veille) reste au journal (F1).
 * - `banDecisions` n'apporte que la décision par défaut de la direction, si elle tombe dans la période.
 * - « Annuler le rinçage » barre le dernier rinçage planifié encore actif ; une annulation sans
 *   rinçage à annuler n'a rien changé et n'est pas reprise.
 */
export function journal(t0: number, actions: readonly EnvAction[], scope: readonly EnvId[]): JournalEntry[] {
  const start = dayStartOf(t0);
  const out: JournalEntry[] = [];
  const entry = (at: number, env: EnvId, operation: string, object: string, by: JournalEntry["by"] = BY_VISITOR): JournalEntry => {
    const e: JournalEntry = { at, hour: hourLabel(at), operation, object, by, env, struck: false };
    out.push(e);
    return e;
  };

  for (const d of banDecisions(t0, actions)) {
    if (d.by === "direction" && d.at >= start && d.at <= t0) {
      const { operation, object } = banText(d.zones);
      entry(d.at, "deneigement", operation, object, BY_DIRECTION);
    }
  }

  // rinçage planifié en attente d'une éventuelle annulation
  let pending: { e: JournalEntry; plan: FlushPlan } | null = null;
  for (const a of [...actionsUpTo(actions, t0)].sort((x, y) => x.at - y.at)) {
    switch (a.kind) {
      case "ban": {
        const { operation, object } = banText(a.zones);
        entry(a.at, "deneigement", operation, object);
        break;
      }
      case "assign":
        if (a.zone) entry(a.at, "deneigement", "Ressource affectée", `${a.resource} → zone ${a.zone}`);
        else entry(a.at, "deneigement", "Ressource retirée de sa zone", a.resource);
        break;
      case "isolate":
        entry(a.at, "aqueduc", "Tronçon isolé (vannes fermées)", `conduite ${CITY.breakSegment}`);
        break;
      case "retour":
        entry(a.at, "collecte", "Retour planifié", `bac oublié, tournée ${a.tour}`);
        break;
      case "rincage":
        pending = { e: entry(a.at, "aqueduc", "Rinçage planifié", flushObject(a.plan)), plan: a.plan };
        break;
      case "rincage-annule":
        if (pending) {
          pending.e.struck = true;
          entry(a.at, "aqueduc", "Rinçage annulé", pending.plan.sectorName);
          pending = null;
        }
        break;
      default:
        // un nouveau genre d'action doit avoir sa ligne au journal : TypeScript refuse l'oubli
        a satisfies never;
    }
  }

  // tri stable : à la même heure, la direction avant le visiteur
  return out.filter((e) => scope.includes(e.env)).sort((a, b) => a.at - b.at);
}

/**
 * Décisions du visiteur prises plus tard que t0 dans la même journée simulée, dans le champ `scope`
 * (R21) : un scénario guidé joué en avance sur l'horloge, qui la rend à l'heure quittée. Le journal
 * à t0 ne les compte pas ; elles y entreraient en avançant l'heure. Comptées comme le journal de la
 * fin de la journée les écrirait : une annulation sans rinçage à annuler n'en est pas une, la
 * décision par défaut de la direction non plus, ni une action d'un autre jour.
 */
export function laterDecisions(t0: number, actions: readonly EnvAction[], scope: readonly EnvId[]): number {
  return journal(dayEndOf(t0) - 1, actions, scope).filter((e) => e.by === BY_VISITOR && e.at > t0).length;
}

/**
 * Phrase des décisions plus tard dans la journée (R21), au rapport vivant ; null quand il n'y en a
 * aucune. Un conseil, jamais un blocage.
 */
export function laterDecisionsNote(n: number, t0: number): string | null {
  if (n <= 0) return null;
  const what = n > 1 ? `${n} décisions prises plus tard dans la journée simulée ne sont pas comptées` : "1 décision prise plus tard dans la journée simulée n'est pas comptée";
  return `${what} à ${hourLabel(t0)} : avancez l'heure dans la frise puis « Mettre à jour ».`;
}
