/**
 * Vignettes des environnements : captures de la scène 3D (accueil et sélecteur), produites par
 * `npm run thumbs:territoire` (scripts/territoire-thumbs.ts) dans public/territoire : la vue de
 * l'environnement dans un état réel de la journée, avec une légende d'un chiffre. Le Zonage (codes de
 * zone posés au sol) et l'Évaluation (unités du rôle colorées) sont de vraies captures, comme les
 * autres ; leur légende vient des totaux des données de référence (`REF_TOTALS`). Module pur.
 */
import { COSTS } from "../collecte/costs";
import type { EnvId } from "./envs";
import { REF_TOTALS } from "./refTotals";

export interface Thumb {
  src: string;
  /** dimensions du fichier (2× la taille affichée sur l'accueil) */
  width: number;
  height: number;
  alt: string;
  /** légende courte : ce que montre la capture, un seul chiffre */
  caption: string;
}

/** Feux d'interdiction simulés (data/territoire/feux.json) et tronçons réels (data/aqueduc). */
export const LIGHTS_TOTAL = 427;
export const SEGMENTS_TOTAL = 24137;

const nf = (n: number) => n.toLocaleString("fr-CA");
const W = 1152;
const H = 480;

export const THUMBS: Record<EnvId, Thumb> = {
  aqueduc: {
    src: "/territoire/mini-aqueduc.webp",
    width: W,
    height: H,
    alt: "Vue 3D du centre-ville à 12 h : conduites colorées selon la pression, étiquettes des capteurs et marquage du secteur dans la scène",
    caption: `Tracé réel de ${nf(SEGMENTS_TOTAL)} tronçons`,
  },
  deneigement: {
    src: "/territoire/mini-deneigement.webp",
    width: W,
    height: H,
    alt: "Vue 3D de la ville à 23 h 30 : les trois zones de stationnement de nuit en vigueur, feux d'interdiction allumés",
    caption: `${nf(LIGHTS_TOTAL)} feux allumés à 23 h 30 (simulé)`,
  },
  collecte: {
    src: "/territoire/mini-collecte.webp",
    width: W,
    height: H,
    alt: "Vue 3D de quartiers de Trois-Rivières à 10 h : rues du jour colorées selon l'avancement de la collecte, camions simulés et leurs fiches dans la scène",
    caption: `${COSTS.fleet.ordures + COSTS.fleet.recyclage} camions en tournée à 10 h (simulé)`,
  },
  zonage: {
    src: "/territoire/mini-zonage.webp",
    width: W,
    height: H,
    alt: "Vue 3D du centre-ville : zones de zonage colorées selon leur groupe d'usage, codes de zone posés au sol dans la scène, entre les bâtiments",
    caption: `${nf(REF_TOTALS.zones)} zones en vigueur`,
  },
  evaluation: {
    src: "/territoire/mini-evaluation.webp",
    width: W,
    height: H,
    alt: "Vue du dessus de Trois-Rivières, de part et d'autre de la rivière Saint-Maurice : les unités du rôle 2026 en points colorés selon la valeur au mètre carré de terrain, bleu pâle à la campagne, bleu foncé dans les quartiers denses",
    caption: `${nf(REF_TOTALS.units)} unités du rôle 2026`,
  },
};
