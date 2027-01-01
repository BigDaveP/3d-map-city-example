/**
 * Textes de date et de période des rapports (spec 5.2) : date longue, titre, ligne de période, offre
 * de mise à jour, horodatage des fichiers, nature des chiffres, nombres à la française. Comme
 * l'accueil (`home.ts`), les dates ne dépendent que de chiffres (pas des noms de jours ou de mois
 * d'Intl), lus par `localFields` de day.ts : serveur et navigateur écrivent la même chose. Module pur,
 * sans React ni navigateur.
 */
import { dayStartOf, hourLabel, localFields, weekdayOf } from "../territoire/day";
import type { CsvTable } from "./csv";

/** Ligne « non officielle » des rapports : pied de page imprimé et première ligne des CSV. */
export const NON_OFFICIAL_LINE = "Démo non officielle — données ouvertes et simulations";

/** Nature d'un chiffre (spec, contraintes globales) : chaque chiffre la dit. */
export type Nature = "réel" | "estimé" | "simulé" | "taux de démo" | "taux saisis" | "indice";

/** Écart entre l'horloge et l'heure du rapport à partir duquel « Mettre à jour » est offert. */
export const UPDATE_AFTER_MS = 15 * 60_000;

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const pad2 = (n: number) => String(n).padStart(2, "0");

/** « mardi 24 novembre 2026 », date locale. */
export function dateLong(t: number): string {
  const { y, mo, d } = localFields(t);
  return `${weekdayOf(t)} ${d} ${MONTHS[mo - 1]} ${y}`;
}

/** « 14:05 », heure locale sur deux chiffres (CSV). */
export function hhmm(t: number): string {
  const { h, mi } = localFields(t);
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
  const { y, mo, d, h, mi } = localFields(t0);
  return `${y}-${pad2(mo)}-${pad2(d)}-${pad2(h)}${pad2(mi)}`;
}

const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("fr-CA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** « 4 512 » : entier à la française (espace des milliers). */
export const int = (n: number): string => nf0.format(Math.round(n));

/** « 3,2 » : un chiffre après la virgule. */
export const dec1 = (n: number): string => nf1.format(n);

/** « 1,08 » : deux chiffres après la virgule. */
export const dec2 = (n: number): string => nf2.format(n);

/** « 14,2 % » d'une part (0..1). */
export const pct1 = (share: number): string => `${dec1(share * 100)} %`;

/** « 1 zone », « 2 zones » (0 au singulier, comme en français). */
export const plural = (n: number, one: string, many: string): string => `${int(n)} ${n > 1 ? many : one}`;

/**
 * Case d'un tableau de rapport à l'écran, à la française (le CSV garde le point décimal) : entier,
 * un ou deux chiffres après la virgule, dollars entiers, heure « 14 h 05 » ; un texte tel quel
 * (« moins de 5 ») ; « — » pour une valeur absente ou non finie, jamais une case vide.
 */
export function cellText(v: string | number | null | undefined, kind: CsvTable["columns"][number]["kind"]): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "—";
  switch (kind) {
    case "int":
    case "money":
      return int(v);
    case "dec1":
      return dec1(v);
    case "dec2":
      return dec2(v);
    case "hour":
      return hourLabel(v);
    case "text":
      return String(v);
  }
}
