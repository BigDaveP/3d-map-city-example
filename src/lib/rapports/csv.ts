/**
 * Tableaux des rapports en CSV (spec 5.7) : séparateur « ; », UTF-8 avec BOM, fins de ligne CRLF,
 * point décimal sans séparateur de milliers, guillemets doublés quand une case contient « ; », « " »
 * ou un saut de ligne ; première ligne « # … » (rapport, période, démo non officielle). Module pur.
 */
import type { DirectionId } from "./directions";
import { fileStamp, hhmm, NON_OFFICIAL_LINE } from "./format";

export interface CsvTable {
  /** identifiant du tableau dans le nom du fichier (`secteurs-aqueduc`, `quartiers`…) */
  slug: string;
  columns: { label: string; kind: "text" | "int" | "dec1" | "dec2" | "money" | "hour" }[];
  /** une valeur par colonne ; `hour` : un instant (ms) ; null : « — » */
  rows: (string | number | null)[][];
}

const NONE = "—";
const CRLF = "\r\n";

function quote(s: string): string {
  return /[;"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function cell(v: string | number | null | undefined, kind: CsvTable["columns"][number]["kind"]): string {
  if (v === null || v === undefined) return NONE;
  if (typeof v === "string") return quote(v);
  if (!Number.isFinite(v)) return NONE;
  switch (kind) {
    case "int":
      return String(Math.round(v));
    case "dec1":
      return v.toFixed(1);
    case "dec2":
      return v.toFixed(2);
    case "money":
      return String(Math.round(v * 100) / 100);
    case "hour":
      return hhmm(v);
    case "text":
      return quote(String(v));
  }
}

/** Texte du fichier : BOM, « # <head> », en-tête, une ligne par rangée, chaque ligne terminée par CRLF. */
export function csvText(head: string, t: CsvTable): string {
  const lines = [`# ${head}`, t.columns.map((c) => quote(c.label)).join(";"), ...t.rows.map((r) => t.columns.map((c, i) => cell(r[i], c.kind)).join(";"))];
  return `\uFEFF${lines.map((l) => l + CRLF).join("")}`;
}

/**
 * Première ligne d'un CSV de rapport, sans le « # » que `csvText` ajoute : « Rapport Travaux publics —
 * Journée simulée du mardi 24 novembre 2026, de 0 h 00 à 14 h 05 — Démo non officielle — … ».
 */
export function csvHead(recipient: string, periodLabel: string): string {
  return `Rapport ${recipient} — ${periodLabel} — ${NON_OFFICIAL_LINE}`;
}

/** « rapport-travaux-publics-2026-11-24-1405-secteurs-aqueduc.csv » */
export function csvName(d: DirectionId, t0: number, slug: string): string {
  return `rapport-${d}-${fileStamp(t0)}-${slug}.csv`;
}
