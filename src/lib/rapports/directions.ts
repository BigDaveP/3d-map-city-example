/**
 * Les quatre directions destinataires des rapports (spec 1 et 5.1) : identifiants d'URL, titres,
 * environnements couverts et phrase de la carte de l'index. Module pur, sans React ni navigateur.
 */
import { ENV_IDS, type EnvId } from "../territoire/envs";
import type { Mode } from "../territoire/home";

export type DirectionId = "direction-generale" | "travaux-publics" | "amenagement" | "evaluation-finances";

export interface Direction {
  title: string;
  /** environnements couverts par le rapport, dans l'ordre de `ENVS` */
  envs: readonly EnvId[];
  /** phrase de la carte de l'index `/carte/rapports` */
  blurb: string;
}

/** Taux du revenu foncier de l'Évaluation : ceux de la démo, ou ceux que le visiteur a saisis (une `Nature`). */
export type RatesNature = "taux de démo" | "taux saisis";

const evaluationBlurb = (rates: RatesNature) => `La valeur foncière par quartier et le revenu estimé aux ${rates}.`;

export const DIRECTIONS: Record<DirectionId, Direction> = {
  "direction-generale": {
    title: "Direction générale",
    envs: ENV_IDS,
    blurb: "Synthèse d'une page de la ville entière : alertes, décisions et état des cinq environnements.",
  },
  "travaux-publics": {
    title: "Travaux publics",
    envs: ["aqueduc", "deneigement", "collecte"],
    blurb: "Aqueduc, Déneigement et Collecte : incident, rinçage, stationnement de nuit et tournées.",
  },
  amenagement: {
    title: "Aménagement et urbanisme",
    envs: ["zonage"],
    blurb: "Le Zonage par quartier et par groupe d'usage, avec ce qui est construit au rôle.",
  },
  "evaluation-finances": {
    title: "Évaluation et finances",
    envs: ["evaluation"],
    blurb: evaluationBlurb("taux de démo"),
  },
};

/**
 * Phrase de la carte de l'index : celle de la direction ; pour l'Évaluation et finances, aux taux du
 * panneau, comme son rapport (« taux saisis » dès que le visiteur les a changés).
 */
export const indexBlurb = (d: DirectionId, rates: RatesNature): string => (d === "evaluation-finances" ? evaluationBlurb(rates) : DIRECTIONS[d].blurb);

/** Les quatre directions, dans l'ordre de l'index. */
export const DIRECTION_IDS = Object.keys(DIRECTIONS) as DirectionId[];

export const isDirectionId = (s: string | null | undefined): s is DirectionId => typeof s === "string" && Object.hasOwn(DIRECTIONS, s);

/** Direction métier (hors Direction générale) dont le rapport couvre l'environnement. */
export function directionOfEnv(env: EnvId): Exclude<DirectionId, "direction-generale"> {
  const d = DIRECTION_IDS.find((x): x is Exclude<DirectionId, "direction-generale"> => x !== "direction-generale" && DIRECTIONS[x].envs.includes(env));
  // chaque environnement a une direction métier (vérifié par les tests)
  return d!;
}

/** `href` avec le `?mode` (classique / HTML-in-Canvas) de la page, gardé d'un lien à l'autre. */
export const withMode = (href: string, mode: Mode | null = null): string => (mode ? `${href}?mode=${mode}` : href);

/** Lien d'un rapport, ou de l'index (`"index"`), `?mode` gardé. */
export const reportHref = (d: DirectionId | "index", mode: Mode | null = null): string => withMode(d === "index" ? "/carte/rapports" : `/carte/rapports/${d}`, mode);
