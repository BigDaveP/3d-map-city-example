/**
 * Textes de date et de période des rapports (spec 5.2) : date longue, titre, ligne de période, offre
 * de mise à jour, horodatage des fichiers, nature des chiffres. Comme l'accueil (`home.ts`), les textes
 * ne dépendent que de chiffres (pas des noms de jours ou de mois d'Intl) : serveur et navigateur
 * écrivent la même chose. Module pur, sans React ni navigateur.
 */
import { dayStartOf, hourLabel, TZ } from "../territoire/day";

/** Ligne « non officielle » des rapports : pied de page imprimé et première ligne des CSV. */
export const NON_OFFICIAL_LINE = "Démo non officielle — données ouvertes et simulations";

/** Nature d'un chiffre (spec, contraintes globales) : chaque chiffre la dit. */
export type Nature = "réel" | "estimé" | "simulé" | "taux de démo" | "taux saisis" | "indice";

/** Écart entre l'horloge et l'heure du rapport à partir duquel « Mettre à jour » est offert. */
export const UPDATE_AFTER_MS = 15 * 60_000;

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
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Champs locaux (America/Toronto) de l'instant t. */
function local(t: number) {
  const o: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const p of parts.formatToParts(t)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { y: o.year!, mo: o.month!, d: o.day!, h: o.hour!, mi: o.minute! };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** « mardi 24 novembre 2026 », date locale. */
export function dateLong(t: number): string {
  const { y, mo, d } = local(t);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[mo - 1]} ${y}`;
}

/** « 14:05 », heure locale sur deux chiffres (CSV). */
export function hhmm(t: number): string {
  const { h, mi } = local(t);
  return `${pad2(h)}:${pad2(mi)}`;
}

/** « Bilan de la journée simulée du mardi 24 novembre 2026, à 14 h 05 » */
export function reportTitle(t0: number): string {
  return `Bilan de la journée simulée du ${dateLong(t0)}, à ${hourLabel(t0)}`;
}

/** Période du rapport : de minuit local à t0 ; « Journée simulée du mardi 24 novembre 2026, de 0 h 00 à 14 h 05 ». */
export function periodOf(t0: number): { start: number; end: number; label: string } {
  const start = dayStartOf(t0);
  return { start, end: t0, label: `Journée simulée du ${dateLong(t0)}, de ${hourLabel(start)} à ${hourLabel(t0)}` };
}

/**
 * « Mettre à jour (il est maintenant 14 h 35) » quand l'horloge s'écarte d'au moins 15 min de l'heure
 * du rapport, en avant comme en arrière (retour en arrière, veille comprise) ; sinon null.
 */
export function updateOffer(t0: number, now: number): string | null {
  return Math.abs(now - t0) >= UPDATE_AFTER_MS ? `Mettre à jour (il est maintenant ${hourLabel(now)})` : null;
}

/** « 2026-11-24-1405 » : date et heure locales de t0, pour les noms de fichiers. */
export function fileStamp(t0: number): string {
  const { y, mo, d, h, mi } = local(t0);
  return `${y}-${pad2(mo)}-${pad2(d)}-${pad2(h)}${pad2(mi)}`;
}
