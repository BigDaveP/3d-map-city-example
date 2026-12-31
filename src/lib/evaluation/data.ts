/**
 * Rôle d'évaluation foncière 2026 de Trois-Rivières (data/evaluation, préparé par
 * `npm run reference:data`) : format en colonnes des unités, index de recherche et libellés.
 * Le rôle est caviardé et sa licence interdit la réidentification : aucun champ de propriétaire.
 * Module pur.
 */

/**
 * Unités d'évaluation en colonnes, triées par matricule. Une valeur inconnue vaut 0 (`""` pour
 * `adr`) ; `zone` et `q` valent −1 quand l'unité n'est dans aucune zone ou aucun quartier.
 */
export interface UnitColumns {
  n: number;
  /** matricule à 18 chiffres */
  mat: string[];
  /** longitude et latitude en degrés × 1e6, entiers */
  x: number[];
  y: number[];
  /** code d'utilisation prédominante (CUBF) */
  cubf: number[];
  /** nombre de logements */
  log: number[];
  /** valeurs au rôle, $ : terrain, bâtiment, immeuble (totale) */
  vt: number[];
  vb: number[];
  vi: number[];
  /** année de construction */
  an: number[];
  /** superficie du terrain, m² */
  sup: number[];
  /** nombre d'étages */
  et: number[];
  /** indice de la zone (dans `zones`) */
  zone: number[];
  /** indice du quartier (dans `quartiers`) */
  q: number[];
  /** adresse principale (première adresse du rôle) */
  adr: string[];
}

export interface EvaluationData extends UnitColumns {
  v: 1;
  extractedAt: string;
  source: string;
  /** code CUBF → libellé, pour les codes présents */
  cubfLabels: Record<string, string>;
  /** codes des zones, dans l'ordre de data/zonage/zones.json */
  zones: string[];
  quartiers: string[];
}

/**
 * Index de la recherche de la barre : codes de zone, rues, matricules et points des unités (dans
 * l'ordre de unites.json), et toutes les adresses du rôle [unité, rue, numéro, suffixe].
 */
export interface SearchIndex {
  v: 1;
  zones: string[];
  streets: string[];
  mat: string[];
  x: number[];
  y: number[];
  zone: number[];
  addr: [unit: number, street: number, num: number, suffix: string][];
}

/** Point [lng, lat] de l'unité i, en degrés. */
export function unitAt(c: Pick<UnitColumns, "x" | "y">, i: number): [number, number] {
  return [c.x[i] / 1e6, c.y[i] / 1e6];
}

/** Matricule à 18 chiffres → division-section-emplacement-chiffre autovérificateur-bâtiment-local. */
export function formatMatricule(m18: string): string {
  return [m18.slice(0, 4), m18.slice(4, 6), m18.slice(6, 10), m18.slice(10, 11), m18.slice(11, 14), m18.slice(14, 18)].join("-");
}

/** Mots de liaison laissés en minuscules, sauf en tête. */
const PARTICULES = new Set(["de", "du", "des", "la", "le", "les", "et", "au", "aux", "à", "en", "sur", "sous"]);

/** Nom en capitales du rôle → casse de titre française : « NOTRE-DAME CENTRE » → « Notre-Dame Centre ». */
export function titleCase(s: string): string {
  let first = true;
  return s.toLowerCase().replace(/[\p{L}\p{N}]+/gu, (w, at: number, all: string) => {
    const elision = all[at + w.length] === "'" || all[at + w.length] === "’";
    const keep = !first && (PARTICULES.has(w) || (elision && (w === "d" || w === "l")));
    first = false;
    return keep ? w : w[0].toUpperCase() + w.slice(1);
  });
}

/** Rue : générique et lien en minuscules, nom en casse de titre (« rue des Forges », « rang de l’Acadie »). */
export function streetLabel(generic: string, link: string, name: string): string {
  const head = [generic.toLowerCase(), link.toLowerCase()].filter(Boolean).join(" ");
  const sep = /['’]$/.test(head) ? "" : " ";
  return head ? `${head}${sep}${titleCase(name)}` : titleCase(name);
}

/** Adresse : « 1234A rue des Forges », ou la rue seule sans numéro. */
export function addressLabel(num: number, suffix: string, street: string): string {
  return num > 0 ? `${num}${suffix} ${street}` : street;
}
