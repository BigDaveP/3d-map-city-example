/**
 * Lignes de la fiche d'une unité d'évaluation (spec 5.2) : adresse, matricule, utilisation, logements,
 * valeurs (terrain, bâtiment, totale), année de construction, superficie du terrain, étages. Une
 * valeur inconnue (0 dans les colonnes) se lit « Non inscrit au rôle » : le rôle n'inscrit jamais 0
 * logement (P25b) ; aucune ligne d'indice (la fiche ne montre jamais l'indice d'usage). Module pur.
 */
import { formatMatricule, type EvaluationData } from "@/lib/evaluation/data";

export const NON_INSCRIT = "Non inscrit au rôle";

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
    { label: "Bâtiment", value: known(d.vb[i], money) },
    { label: "Totale", value: known(d.vi[i], money) },
    { label: "Année de construction", value: known(d.an[i], String) },
    { label: "Superficie du terrain", value: known(d.sup[i], (s) => `${nf0.format(s)}${NBSP}m²`) },
    { label: "Étages", value: known(d.et[i], nf0.format) },
  ];
}
