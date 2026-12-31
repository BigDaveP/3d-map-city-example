/**
 * Fiche de zone et comparaison de deux zones : lignes libellées, valeurs déjà formatées en français.
 * Une valeur que le rôle n'a pas s'écrit « Non inscrite au rôle », jamais NaN ni undefined. L'indice
 * d'usage est un pourcentage, sans liste d'unités, et seulement à partir de INDICE_MIN_UNITES unités
 * comptées (licence du rôle). Module pur.
 */
import { FAMILY_LABEL, moneyShort } from "../evaluation/aggregate";
import type { ZonageData } from "./data";
import { INDICE_MIN_UNITES, type ZoneBuilt } from "./usage";

export interface ZoneFiche {
  code: string;
  rows: { key: string; label: string; value: string }[];
}

/** Libellé de l'indice d'usage. */
export const INDEX_NOTE = "Indice, à vérifier : droits acquis, usages complémentaires et exceptions ne sont pas dans les données";

/** Ce que la fiche ne sait pas. */
export const RULES_NOTE = "Les usages permis et les normes sont dans la grille de spécifications du règlement de zonage, qui fait foi";

const NBSP = "\u00a0";
const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 2 });
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const AUCUNE = "Aucune unité au rôle";
const NON_INSCRITE = "Non inscrite au rôle";

/** « 2019-03-12 » → « 12 mars 2019 » ; « 1er » le premier du mois. */
function dateFr(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d === 1 ? "1er" : d} ${MOIS[m - 1]} ${y}`;
}

/** Superficie : m² sous un hectare, hectares sous un km², km² au-delà. */
function areaFr(m2: number): string {
  if (m2 < 10_000) return `${nf0.format(m2)}${NBSP}m²`;
  if (m2 < 1e6) return `${nf1.format(m2 / 10_000)}${NBSP}ha`;
  return `${nf2.format(m2 / 1e6)}${NBSP}km²`;
}

const pct = (share: number) => `${nf0.format(Math.round(share * 100))}${NBSP}%`;

/**
 * Part de l'utilisation principale : un pourcentage à partir de INDICE_MIN_UNITES unités comptées ;
 * en dessous, des nombres (« 1 unité sur 1 ») : « 100 % » d'une ou deux unités désignerait presque un
 * immeuble précis (P35, licence du rôle).
 */
function mainShare(units: number, b: ZoneBuilt): string {
  if (b.usage.counted >= INDICE_MIN_UNITES) return `${pct(units / b.units)} des unités`;
  return `${nf0.format(units)} ${units > 1 ? "unités" : "unité"} sur ${nf0.format(b.units)}`;
}

/** Fiche de la zone i, avec ce qui y est construit (`b`, null quand aucune unité n'y tombe). */
export function zoneFiche(d: ZonageData, b: ZoneBuilt | null, i: number): ZoneFiche {
  const z = d.zones[i];
  const g = d.groups[z.g];
  const top = b?.byFamily[0];
  const rows: [key: string, label: string, value: string][] = [
    ["groupe", "Groupe d'usage", g.code],
    ["description", "Description", g.label],
    ["statut", "Statut", z.st],
    ["vigueur", "En vigueur depuis", dateFr(z.date)],
    ["superficie", "Superficie", areaFr(z.area)],
    ["unites", "Unités d'évaluation", nf0.format(b?.units ?? 0)],
    ["logements", "Logements", !b ? "0" : b.dwellings > 0 ? nf0.format(b.dwellings) : "Non inscrits au rôle"],
    ["valeur", "Valeur foncière totale", moneyShort(b?.totalValue ?? 0)],
    ["mediane", "Valeur médiane", !b ? AUCUNE : b.medianValue === null ? NON_INSCRITE : moneyShort(b.medianValue)],
    ["annee", "Année de construction médiane", !b ? AUCUNE : b.medianYear === null ? NON_INSCRITE : String(b.medianYear)],
    ["usage", "Utilisation principale", !b ? AUCUNE : top ? `${FAMILY_LABEL[top.family]}, ${mainShare(top.units, b)}` : NON_INSCRITE],
    ["indice", "Indice d'usage", !b ? AUCUNE : b.usage.share === null ? `Non calculable (moins de ${INDICE_MIN_UNITES} unités comptées)` : pct(b.usage.share)],
  ];
  return { code: z.code, rows: rows.map(([key, label, value]) => ({ key, label, value })) };
}

/** Lignes de deux fiches alignées par clé, les différences marquées. */
export function compareRows(a: ZoneFiche, b: ZoneFiche): { key: string; label: string; a: string; b: string; differs: boolean }[] {
  const vb = new Map(b.rows.map((r) => [r.key, r.value]));
  return a.rows.map((r) => {
    const other = vb.get(r.key) ?? "";
    return { key: r.key, label: r.label, a: r.value, b: other, differs: r.value !== other };
  });
}
