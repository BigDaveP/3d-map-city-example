/**
 * Constantes, table CUBF × groupe et limites du lot 2b (Zonage, Évaluation, rinçage ; spec 5.7),
 * montrées par « À propos ». Module à part de about.ts : about.ts est lu par des modules clients
 * (accueil, vues 3D, bandeau sans l'API), alors que ces constantes, qui tirent les modules du rinçage,
 * du scénario de bris, de l'évaluation et du zonage, ne servent qu'à la page « À propos » (rendue par
 * le serveur) et aux tests.
 */
import { RINCAGE } from "../aqueduc/rincage";
import { breakAt, scenarioSteps, SCENARIO_DAY } from "../aqueduc/scenario";
import { DEMO_RATES, FAMILY_LABEL, type CubfFamily } from "../evaluation/aggregate";
import { COMPATIBLE, INDICE_MIN_UNITES, NEUTRAL } from "../zonage/usage";
import { DATA_BUDGETS_GZIP } from "./budgets";
import { hourLabel } from "./day";

const nf = (n: number) => n.toLocaleString("fr-CA");
const dec = (x: number, d?: number) => (d === undefined ? String(x) : x.toFixed(d)).replace(".", ",");
const mo = (octets: number) => `${dec(octets / 1e6)} Mo`;
const families = (list: readonly CubfFamily[]) => list.map((f) => `${f} ${FAMILY_LABEL[f]}`).join(", ");
/** Remise en eau du scénario de bris (la même heure chaque jour). */
const RESTORED_AT = scenarioSteps(SCENARIO_DAY).find((s) => s.id === "retablissement")!.at;
const QUARTER = 15 * 60_000;

export interface RefConstant {
  env: "zonage" | "evaluation" | "rincage";
  label: string;
  value: string;
  /** d'où vient la valeur : « choix de la démo », « valeur de démo » (à vérifier), « taux de démo », « artifice de démo », « données » */
  status: string;
}

/**
 * Constantes épinglées du lot 2b (plan, « Pinned constants »), chacune avec sa valeur et son statut.
 * Les valeurs des modules purs sont lues ici ; celles des modules de la carte (codes au sol, couleurs,
 * cercle, caméras) sont recopiées, et tests/territoire-nav.test.ts vérifie qu'elles le sont fidèlement.
 */
export const REF_CONSTANTS: RefConstant[] = [
  {
    env: "zonage",
    label: "Budget des données (gzip)",
    value: `${mo(DATA_BUDGETS_GZIP.zonage)} au plus pour zones.json et construit.json`,
    status: "budget de la démo",
  },
  { env: "zonage", label: "Simplification du tracé des zones", value: "Douglas-Peucker à 1,5 m (mètres MTQ), au moins 4 points par anneau", status: "choix de la démo" },
  {
    env: "zonage",
    label: "Codes au sol (HTML-in-Canvas)",
    value:
      "12 au plus, les plus proches du centre de l'écran ; un code déjà affiché compte pour 0,8 × sa distance (hystérésis) ; candidat si son point d'étiquette est à l'écran, à 40 px du bord, et si l'emprise de la zone fait au moins 140 px de large ; choix refait à la fin d'un mouvement et toutes les 500 ms pendant",
    status: "choix de la démo",
  },
  { env: "zonage", label: "Orientation des codes au sol", value: "cap de la caméra arrondi à 45°, mis à jour avec le choix des codes (aucune recapture)", status: "choix de la démo" },
  { env: "zonage", label: "Étiquettes MapLibre des codes et contours des zones", value: "codes dès le zoom 13, contours dès le zoom 14", status: "choix de la démo" },
  {
    env: "zonage",
    label: "Familles CUBF (premier chiffre du code)",
    value: ([1, 2, 4, 5, 6, 7, 8, 9] as const).map((f) => (f === 2 ? "2 et 3 Industries manufacturières" : `${f} ${FAMILY_LABEL[f]}`)).join(" · "),
    status: "données (domaine du MAMH)",
  },
  { env: "zonage", label: "Familles neutres de l'indice d'usage", value: `${NEUTRAL.join(" et ")} (réseaux, terrains vacants) : hors du compte, au numérateur comme au dénominateur`, status: "choix de la démo" },
  {
    env: "zonage",
    label: "Indice d'usage",
    value: `calculé à partir de ${INDICE_MIN_UNITES} unités comptées dans la zone ; en deçà, « Non calculable (moins de ${INDICE_MIN_UNITES} unités comptées) », et la ligne « Utilisation » donne des nombres plutôt qu'un pourcentage`,
    status: "choix de la démo",
  },
  { env: "zonage", label: "Caméra d'arrivée", value: "centre-ville, zoom 16, inclinaison 50°", status: "choix de la démo" },
  {
    env: "evaluation",
    label: "Budget des données (gzip)",
    value: `${mo(DATA_BUDGETS_GZIP.evaluation)} au plus pour unites.json et recherche.json`,
    status: "budget de la démo",
  },
  {
    env: "evaluation",
    label: "Couleurs des unités",
    value: "7 classes par quantiles de la mesure choisie ; points de 1,5 px au zoom 11 à 7 px au zoom 17 ; gris quand la mesure manque au rôle",
    status: "choix de la démo",
  },
  { env: "evaluation", label: "Cercle au clavier", value: `centré sur la vue ; rayon de ${nf(500)} m par défaut, de ${nf(100)} m à ${nf(3000)} m par pas de ${nf(100)} m`, status: "choix de la démo" },
  {
    env: "evaluation",
    label: "Taux de taxe ($ par 100 $ d'évaluation)",
    value: `résiduel ${dec(DEMO_RATES.residuel, 2)} $ ; non résidentiel ${dec(DEMO_RATES.nonResidentiel, 2)} $ ; ordres de grandeur de villes québécoises, sans source revendiquée`,
    status: "taux de démo",
  },
  {
    env: "evaluation",
    label: "Résidentiel ou non résidentiel",
    value: "famille CUBF 1 au taux résiduel, toutes les autres au taux non résidentiel ; sans catégories d'immeubles ni exemptions",
    status: "choix de la démo",
  },
  { env: "evaluation", label: "Caméra d'arrivée", value: "toute la ville, zoom 10,6, vue du dessus", status: "choix de la démo" },
  {
    env: "rincage",
    label: "Budget des données (gzip)",
    value: `${mo(DATA_BUDGETS_GZIP.rincage)} au plus pour rincage.json et la réponse de /api/aqueduc/rincage`,
    status: "budget de la démo",
  },
  {
    env: "rincage",
    label: "Vitesse cible dans la conduite rincée",
    value: `${dec(RINCAGE.targetVelocity)} m/s (environ 5 pi/s, le minimum souvent cité pour le rinçage unidirectionnel)`,
    status: "valeur de démo",
  },
  { env: "rincage", label: "Volumes de conduite évacués par étape", value: `${RINCAGE.volumes} volumes (on cite souvent 2 à 3)`, status: "valeur de démo" },
  { env: "rincage", label: "Débit maximal d'un poteau d'incendie", value: `${RINCAGE.hydrantMaxLs} L/s (environ 950 gal US/min, poteau à deux sorties)`, status: "valeur de démo" },
  {
    env: "rincage",
    label: "Préparation et durée d'une étape",
    value: `${RINCAGE.setupMin} min de préparation, dont ${RINCAGE.travelMin} min de déplacement ; rinçage d'au moins ${RINCAGE.minFlushMin} min`,
    status: "valeur de démo",
  },
  { env: "rincage", label: "Journée de travail (tranche)", value: `${RINCAGE.trancheHours} h au plus ; un secteur entier est une campagne de plusieurs jours`, status: "choix de la démo" },
  {
    env: "rincage",
    label: "Baisse de pression simulée (modèle simplifié)",
    value: `quand le débit de l'étape dépasse ${dec(RINCAGE.feedVelocityMax)} m/s dans la conduite qui l'alimente`,
    status: "valeur de démo",
  },
  { env: "rincage", label: "Recherche d'une vanne au-delà d'une branche", value: `${RINCAGE.valveSearchM} m`, status: "choix de la démo" },
  {
    env: "rincage",
    label: "Adresses touchées",
    value: "adresses du RQA à moins de 40 m d'une conduite de distribution ou maîtresse rincée, chacune comptée une fois",
    status: "choix de la démo",
  },
  { env: "rincage", label: "Avis d'eau colorée", value: `du départ jusqu'à ${RINCAGE.noticeAfterH} h après la fin`, status: "choix de la démo" },
  {
    env: "rincage",
    label: "Heure de départ proposée",
    value: "la prochaine heure pleine après maintenant, au moins 8 h, au plus 23 h ; après 23 h, maintenant arrondi à la minute",
    status: "choix de la démo",
  },
  {
    env: "rincage",
    label: "Heures de départ permises",
    value: "de maintenant (à la minute) à 23 h de la journée simulée, ou maintenant passé 23 h ; un plan qui finit après minuit le dit, sans empêcher de planifier",
    status: "choix de la démo",
  },
  {
    env: "rincage",
    label: "Saison du rinçage",
    value: "mai à octobre ; la journée de démo est en novembre, d'où la note « Hors de la saison habituelle », jamais bloquante",
    status: "artifice de démo",
  },
  {
    env: "rincage",
    label: "Chevauchement avec le bris du scénario",
    value: `de ${hourLabel(breakAt(SCENARIO_DAY))} à ${hourLabel(RESTORED_AT)} (remise en eau) : un rinçage qui rince une conduite du bris dans cette fenêtre est signalé, avec un départ proposé au quart d'heure suivant, ${hourLabel(Math.ceil(RESTORED_AT / QUARTER) * QUARTER)}`,
    status: "choix de la démo",
  },
];

/** Table de correspondance CUBF × groupe d'usage de l'indice d'usage : approximative (choix de la démo). */
export const COMPATIBLE_TABLE: { group: string; families: string }[] = Object.entries(COMPATIBLE).map(([group, list]) => ({
  group,
  families: list.length ? families(list) : "Aucune : toute unité compte comme un écart",
}));

/** Limites connues et reports du lot 2b, dits tels quels dans « À propos ». */
export const REF_LIMITS = [
  "Couverture du rinçage : une conduite sans poteau d'incendie en aval ne peut pas être rincée dans un seul sens. La campagne du Centre-ville rince ainsi 18 km sur 29 km de conduites de distribution et maîtresses ; le résumé du plan donne cette couverture pour chaque secteur.",
  `Isolation : une branche sans vanne à moins de ${RINCAGE.valveSearchM} m n'est pas fermée ; l'étape le dit (« aucune vanne à moins de ${RINCAGE.valveSearchM} m : rinçage sans isolation »). Les vannes plus éloignées ne sont pas cherchées.`,
  "Étiquettes du rinçage : les étiquettes des vannes et du poteau peuvent se chevaucher quand la caméra est peu inclinée ou éloignée ; une étiquette qu'un empilement pousserait hors de l'écran ou élargirait trop reste à sa place.",
  "Codes au sol du Zonage : aucune règle de collision ; deux codes voisins peuvent se toucher.",
  "Codes au sol du Zonage sous un toit plat : un code posé sous le toit d'un grand bâtiment (PIR-3057 dans la preuve) est dessiné en fantôme mais reçoit le pointeur en son milieu ; les codes derrière un mur ne le reçoivent pas.",
  "Valeur du bâtiment : 0 au rôle s'affiche « Aucun bâtiment au rôle » (terrain vacant, le plus souvent, ou valeur absente : le rôle ne les distingue pas).",
  "Logements : le rôle n'inscrit jamais 0 logement ; un nombre absent s'affiche « Non inscrit au rôle », même pour un commerce sans logement.",
  `Indice d'usage : un indice, « à vérifier » (droits acquis, usages complémentaires et exceptions ne sont pas dans les données), jamais calculé sous ${INDICE_MIN_UNITES} unités comptées (« Non calculable (moins de ${INDICE_MIN_UNITES} unités comptées) ») ; la ligne « Utilisation » y donne des nombres. Aucune liste d'unités par indice.`,
  "Noms de rue du rôle : en capitales sans accents à la source ; ils restent sans accents, et la recherche ignore accents, tirets et apostrophes.",
  "Règlement de zonage : aucune adresse stable de la grille de spécifications n'a été trouvée ; la fiche renvoie au règlement sans lien.",
] as const;
