/**
 * « Ce qui est construit ici » et indice d'usage d'une zone : agrégat des unités du rôle dont le point
 * tombe dans la zone, et part de ces unités dont la famille CUBF ne correspond pas au groupe d'usage.
 * La table de correspondance est un choix du plan, approximatif (« À propos ») : la grille de
 * spécifications du règlement fait foi. Module pur.
 */
import { aggregate, familyOf, type Aggregate, type CubfFamily } from "../evaluation/aggregate";
import type { UnitColumns } from "../evaluation/data";

/** Familles CUBF attendues dans chaque groupe d'usage (approximatif). */
export const COMPATIBLE: Record<string, readonly CubfFamily[]> = {
  // résidentiel et villageois
  RES: [1],
  RSA: [1, 8],
  RSR: [1, 8],
  NOV: [1, 5, 6],
  // commercial
  COL: [1, 5, 6],
  COR: [5, 6],
  CLI: [2, 3, 5, 6],
  // industriel
  IND: [2, 3],
  IDF: [2, 3],
  INA: [2, 3, 8],
  INR: [2, 3, 8],
  IRV: [2, 3],
  // public et récréatif
  PIL: [6, 7],
  PIR: [6, 7],
  PEV: [7],
  REC: [7],
  AER: [7],
  // naturel et rural ; ZTP : toute unité comptée est hors groupe
  CNA: [7],
  ZTP: [],
  RUR: [1, 8],
  // agricole, extraction, aéroport ; AEP : seule la famille neutre 4 est attendue
  AGD: [1, 8],
  AGF: [1, 8],
  EXA: [8],
  EXT: [8],
  AEP: [],
};

/** Familles neutres, hors du numérateur et du dénominateur : réseaux (4) et terrains vacants (9), partout. */
export const NEUTRAL: readonly CubfFamily[] = [4, 9];

/**
 * Unités comptées au moins pour calculer l'indice (P29) : sous ce seuil, un pourcentage de 1 à 4 unités
 * désignerait presque des immeubles précis (licence du rôle : pas de réidentification).
 */
export const INDICE_MIN_UNITES = 5;

/**
 * Indice d'usage : `share` = unités hors groupe / unités comptées ; null sous INDICE_MIN_UNITES unités
 * comptées.
 */
export interface UsageIndex {
  share: number | null;
  counted: number;
}

/**
 * Indice d'usage du groupe `group` sur les unités `idx` (sans CUBF ou neutres : non comptées) ; part
 * nulle sous INDICE_MIN_UNITES unités comptées.
 */
export function usageIndex(group: string, c: UnitColumns, idx: readonly number[]): UsageIndex {
  const ok = COMPATIBLE[group];
  if (!ok) throw new Error(`Groupe d'usage inconnu : ${group}`);
  let counted = 0;
  let off = 0;
  for (const i of idx) {
    const f = familyOf(c.cubf[i]);
    if (f === null || NEUTRAL.includes(f)) continue;
    counted++;
    if (!ok.includes(f)) off++;
  }
  return { share: counted >= INDICE_MIN_UNITES ? off / counted : null, counted };
}

/** Ce qui est construit dans une zone : agrégat et indice d'usage. */
export type ZoneBuilt = Aggregate & { usage: UsageIndex };

/** data/zonage/construit.json : une entrée par zone, dans l'ordre de zones.json ; null sans unité. */
export interface ZoneBuiltData {
  v: 1;
  byZone: (ZoneBuilt | null)[];
}

/** Agrégat et indice d'usage des unités `idx` d'une zone du groupe `group`. */
export function zoneBuilt(group: string, c: UnitColumns, idx: readonly number[]): ZoneBuilt {
  return { ...aggregate(c, idx), usage: usageIndex(group, c, idx) };
}
