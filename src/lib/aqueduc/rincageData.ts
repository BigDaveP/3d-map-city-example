/**
 * Vannes et poteaux d'incendie réels de la Ville, et adresses touchées par segment
 * (data/aqueduc/rincage.json, préparé par `npm run reference:data -- rincage`). Module pur.
 */
export interface RawRincage {
  v: 1;
  extractedAt: string;
  /** vannes de réseau de la Ville : étiquette, conduite (identifiant de segment), nœud de la conduite le plus proche, diamètre (mm) */
  valves: [label: string, pipe: string, node: string, diameter: number][];
  /** nœuds du réseau qui sont des poteaux d'incendie */
  hydrants: string[];
  /** adresses du RQA rattachées à chaque segment, dans l'ordre des segments de trois-rivieres.json */
  adr: number[];
}
