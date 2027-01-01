/**
 * Lignes de la fiche d'une unité d'évaluation (spec 5.2) : adresse, matricule, utilisation, logements,
 * valeurs (terrain, bâtiment, totale), année de construction, superficie du terrain, étages. Une
 * valeur inconnue (0 dans les colonnes) se lit « Non inscrit au rôle » : le rôle n'inscrit jamais 0
 * logement (P25b) ; une valeur du bâtiment à 0 se lit « Aucun bâtiment au rôle » (P38 : 4 241 des
 * 4 930 sont des terrains vagues). Aucune ligne d'indice (la fiche ne montre jamais l'indice d'usage).
 * Aussi : la lecture d'un taux saisi. Module pur.
 */
import { formatMatricule, type EvaluationData } from "@/lib/evaluation/data";

export const NON_INSCRIT = "Non inscrit au rôle";
export const AUCUN_BATIMENT = "Aucun bâtiment au rôle";

const NBSP = "\u00a0";
const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });

/** Montant entier : « 312 400 $ » (espaces insécables). */
export const money = (v: number) => `${nf0.format(Math.round(v))}${NBSP}$`;

/** Valeur connue (> 0) mise en forme, ou « Non inscrit au rôle ». */
const known = (v: number, fmt: (v: number) => string) => (v > 0 ? fmt(v) : NON_INSCRIT);

/**
 * Lignes de l'unité i. `address` : l'adresse choisie dans la recherche (P37), à la place de la
 * première adresse de l'unité au rôle.
 */
export function unitRows(d: EvaluationData, i: number, address?: string): { label: string; value: string }[] {
  const cubf = d.cubf[i];
  return [
    { label: "Adresse", value: address || d.adr[i] || NON_INSCRIT },
    { label: "Matricule", value: formatMatricule(d.mat[i]) },
    { label: "Utilisation", value: known(cubf, (c) => `${c} · ${d.cubfLabels[String(c)] ?? "libellé absent du domaine CUBF"}`) },
    { label: "Logements", value: known(d.log[i], nf0.format) },
    { label: "Terrain", value: known(d.vt[i], money) },
    { label: "Bâtiment", value: d.vb[i] > 0 ? money(d.vb[i]) : AUCUN_BATIMENT },
    { label: "Totale", value: known(d.vi[i], money) },
    { label: "Année de construction", value: known(d.an[i], String) },
    { label: "Superficie du terrain", value: known(d.sup[i], (s) => `${nf0.format(s)}${NBSP}m²`) },
    { label: "Étages", value: known(d.et[i], nf0.format) },
  ];
}

/** Taux saisi, en $ par 100 $ : virgule ou point décimal ; null si vide, négatif ou illisible. */
export function parseRate(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return null;
  return Number(t);
}

/** Taux affiché à la française (« 0,75 »). */
export const rateText = (r: number) => String(r).replace(".", ",");

/**
 * Texte du champ d'un taux quand le taux change : gardé s'il dit déjà ce taux (la saisie en cours
 * vient de le poser : « 2. », « 0,50 »), sinon repris du taux (changé d'ailleurs : taux de démo).
 */
export function rateFieldText(text: string, rate: number): string {
  return parseRate(text) === rate ? text : rateText(rate);
}
