// Environnements de la démo « gestion du territoire » : identifiants et métadonnées (sans React).

export type EnvId = "aqueduc" | "deneigement" | "collecte" | "zonage" | "evaluation";

export const ENVS: Record<EnvId, { title: string; icon: string; blurb: string }> = {
  aqueduc: { title: "Aqueduc", icon: "eau", blurb: "Conduites, capteurs et bris de conduite simulés sur le réseau d'eau potable" },
  deneigement: { title: "Déneigement", icon: "neige", blurb: "Interdiction de stationner la nuit, zones, ressources et prévision de neige" },
  collecte: { title: "Collecte", icon: "bac", blurb: "Tournées de collecte des ordures et du recyclage, camions et bacs oubliés" },
  zonage: { title: "Zonage", icon: "zone", blurb: "Zones du règlement de zonage, ce qui y est construit et comparaison de deux zones" },
  evaluation: { title: "Évaluation foncière", icon: "lot", blurb: "Unités du rôle d'évaluation 2026, valeurs foncières et bilan d'un secteur dessiné" },
};

/** Les cinq environnements, tous actifs, dans l'ordre de `ENVS`. */
export const ENV_IDS = Object.keys(ENVS) as EnvId[];

export const isEnvId = (s: string | null | undefined): s is EnvId => typeof s === "string" && Object.hasOwn(ENVS, s);

/** Genres d'éléments qu'un environnement sait mettre en avant (sélection et caméra). */
export interface FocusKinds {
  /** tronçon, capteur, secteur, bris ; « flush » : étape du rinçage planifié (id : son rang dans le plan) */
  aqueduc: "segment" | "sensor" | "sector" | "incident" | "flush";
  deneigement: "zone" | "resource";
  /** camion (id de sa tournée), tournée, signalements de bacs oubliés (« bacs » : la liste du jour ; ou « tournée:arête:côté ») */
  collecte: "truck" | "tour" | "report";
  /** zone (code), ou adresse (matricule de l'unité : la zone qui la contient) */
  zonage: "zone" | "address";
  /** unité d'évaluation (matricule) */
  evaluation: "unit";
}
/**
 * Élément mis en avant dans un environnement : alerte de la cloche, résultat de recherche. `label` :
 * ce que le visiteur a choisi, quand l'identifiant ne le dit pas (l'adresse cherchée d'une unité qui en
 * a plusieurs).
 */
export type EnvFocus = { [E in keyof FocusKinds]: { env: E; kind: FocusKinds[E]; id: string; label?: string } }[keyof FocusKinds];
