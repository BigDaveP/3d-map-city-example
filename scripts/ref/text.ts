// Petits outils de texte des scripts de données de référence : arrondis, nombres français, tailles,
// entités XML et sections de SOURCE.md.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

/** Arrondi à 6 décimales (coordonnées WGS84). */
export const r6 = (v: number) => +v.toFixed(6);

/** Date du jour, AAAA-MM-JJ. */
export const today = () => new Date().toISOString().slice(0, 10);

/** Nombre à la française, espaces ordinaires (pour SOURCE.md). */
export const fr = (v: number, d = 1) => v.toLocaleString("fr-CA", { maximumFractionDigits: d }).replace(/\u202f|\u00a0/g, " ");

/** Taille brute et gzip d'un fichier, en ko. */
export const ko = (f: string) => {
  const b = readFileSync(f);
  return `${fr(b.length / 1e3, 0)} ko brut, ${fr(gzipSync(b).length / 1e3, 0)} ko gzip`;
};

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** Texte d'un nœud XML, entités décodées. */
export const xmlText = (s: string) => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(Number(e[1] === "x" ? `0${e.slice(1)}` : e.slice(1))) : (ENTITES[e] ?? m)));

/** Section de `file` qui commence par `heading`, jusqu'au titre `## ` suivant ; "" si le fichier ou la section manque. */
export function sectionOf(file: string, heading: string): string {
  const s = existsSync(file) ? readFileSync(file, "utf8") : "";
  const i = s.indexOf(heading);
  if (i < 0) return "";
  const fin = s.indexOf("\n## ", i + heading.length);
  return fin < 0 ? s.slice(i) : s.slice(i, fin + 1);
}

/**
 * Remplace dans `file` la section qui commence par `heading` (jusqu'au titre `## ` suivant) par
 * `section`, ou l'ajoute à la fin s'il n'y en a pas.
 */
export function writeSection(file: string, heading: string, section: string): void {
  const avant = readFileSync(file, "utf8");
  const i = avant.indexOf(heading);
  const fin = i < 0 ? -1 : avant.indexOf("\n## ", i + heading.length);
  const apres = i < 0 ? `${avant.trimEnd()}\n\n${section}` : `${avant.slice(0, i)}${section}${fin < 0 ? "" : avant.slice(fin)}`;
  writeFileSync(file, apres);
}
