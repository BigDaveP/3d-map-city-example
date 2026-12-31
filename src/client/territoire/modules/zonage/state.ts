/**
 * État propre au Zonage (hors React pour la carte, hooks pour l'interface) : zone sélectionnée, zone
 * comparée, choix de la deuxième zone en cours, filtre par groupe d'usage et codes portés par une
 * inscription HTML au sol. Choisir une zone (ou la laisser) écrit le lieu commun (`place`), gardé d'un
 * environnement à l'autre (spec 5.4) ; une adresse sélectionnée reste tant qu'on reste dans sa zone.
 */
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { setPlace, territoireStore } from "../../store";

/**
 * Cadrage de l'environnement : le Centre-ville, assez près pour que les zones portent leur code au
 * sol (une douzaine de zones de plus de 140 px de large), incliné pour la perspective. Plus loin,
 * les petites zones du centre passent sous les 140 px au moindre quart de tour et l'ensemble des
 * codes au sol change plus souvent.
 */
export const ZONAGE_CAMERA = { center: [-72.5455, 46.3455] as [number, number], zoom: 16, pitch: 50, bearing: -20 };

export interface ZonageState {
  /** code de la zone sélectionnée (fiche, zone A d'une comparaison) */
  selection: string | null;
  /** code de la deuxième zone comparée (B) */
  compare: string | null;
  /** « Comparer » : le prochain clic sur une zone la choisit comme B */
  picking: boolean;
  /** groupe d'usage retenu par la légende ; les autres sont atténués */
  group: string | null;
  /** codes portés par une inscription HTML au sol (HTML-in-Canvas), 12 au plus */
  labelled: string[];
}

export const zonageStore = createStore<ZonageState>()(() => ({ selection: null, compare: null, picking: false, group: null, labelled: [] }));

export function useZonage<T>(sel: (s: ZonageState) => T): T {
  return useStore(zonageStore, sel);
}

/** Point d'étiquette de chaque zone (pour le lieu commun) ; posé au chargement du module. */
let pointOf: (code: string) => [number, number] | null = () => null;
export function setZonePoints(f: (code: string) => [number, number] | null) {
  pointOf = f;
}

/**
 * Sélectionne une zone (null : aucune) et quitte la comparaison. Le lieu commun suit : l'adresse
 * gardée reste si elle est dans cette zone, sinon le lieu devient la zone ; aucune zone, aucun lieu.
 */
export function selectZone(code: string | null) {
  zonageStore.setState({ selection: code, compare: null, picking: false });
  const place = territoireStore.getState().place;
  if (!code) return setPlace(null);
  if (place?.zone === code) return;
  const at = pointOf(code);
  setPlace(at ? { mat: null, zone: code, at, label: code } : null);
}

/** Clic sur une zone (carte ou code au sol) : la deuxième zone d'une comparaison, ou une sélection. */
export function clickZone(code: string | null) {
  const s = zonageStore.getState();
  if (s.picking) {
    if (code && code !== s.selection) zonageStore.setState({ compare: code, picking: false });
    return;
  }
  selectZone(code);
}

/** « Comparer » : attend le clic sur une deuxième zone. */
export const startCompare = () => zonageStore.setState({ picking: true, compare: null });
/** « Fermer la comparaison » (ou abandon du choix) : retour à une fiche. */
export const closeCompare = () => zonageStore.setState({ compare: null, picking: false });

/** Filtre de la légende : un groupe, ou un second clic qui le retire. */
export function toggleGroup(group: string) {
  zonageStore.setState((s) => ({ group: s.group === group ? null : group }));
}

/** Zones comparées [A, B], ou null. */
export function comparedPair(s: Pick<ZonageState, "selection" | "compare">): [string, string] | null {
  return s.selection && s.compare ? [s.selection, s.compare] : null;
}
