/**
 * Section « Rapports » de « À propos » (lot 3, spec 5.8) : période, figures prises dans la scène,
 * nature des chiffres, règle des 5 unités, pas de conservation, la synthèse d'une page de la
 * Direction générale (R23), les constantes épinglées du plan (lieux des alertes et disposition des
 * étiquettes compris) et les limites connues. Module à part, comme aboutRef.ts : il ne sert qu'à la
 * page « À propos » (rendue par le serveur) et aux tests. Les valeurs des modules purs des rapports
 * sont lues ici ; celles de la figure, qui vit dans un module client (délai, taille, raisons, légende,
 * couleurs), sont recopiées, et tests/rapports-about.test.ts vérifie qu'elles le sont fidèlement.
 */
import { INDICE_MIN_UNITES } from "../zonage/usage";
import { DIRECTION_IDS, DIRECTIONS } from "../rapports/directions";
import { NON_OFFICIAL_LINE, UPDATE_AFTER_MS } from "../rapports/format";
import { BY_DIRECTION, BY_VISITOR } from "../rapports/journal";
import { CITY_BOUNDS, LABEL_W, MAX_LABELS, SEVERITY } from "../rapports/labels";
import { HORS_QUARTIER } from "../rapports/quartiers";
import { ENVS } from "./envs";

const dec = (x: number) => String(x).replace(".", ",");

/** Délai d'une figure (`FIGURE_TIMEOUT_MS`, src/client/territoire/rapports/figure.ts). */
export const FIGURE_TIMEOUT_S = 10;
/** Image de la figure : conteneur en px CSS et rapport de pixels (`FIGURE_CSS`, `FIGURE_RATIO`). */
export const FIGURE_SIZE = { css: [800, 450] as const, ratio: 2 };
/** Raisons d'une figure indisponible (`FIGURE_REASONS`). */
export const FIGURE_FAILURES = [
  "WebGL 2 indisponible dans ce navigateur",
  "la carte n'a pas démarré",
  "contexte WebGL perdu",
  "données de l'environnement indisponibles",
  "délai de 10 s dépassé",
] as const;
/** Suffixes de la légende de la figure, selon le mode (`MODE_SUFFIX`). */
export const FIGURE_SUFFIXES = { hic: "— inscriptions rendues dans la scène", classic: "— inscriptions redessinées sur l'image" } as const;
/** Couleurs d'une boîte d'étiquette (`LABEL_COLORS`, src/client/territoire/rapports/drawLabels.ts). */
export const LABEL_BOX_COLORS = { border: "#c9d2de", stripe: "#1f3a5f" } as const;

/** Les six mots de la nature d'un chiffre (`Nature`, src/lib/rapports/format.ts). */
export const NATURE_WORDS = ["réel", "estimé", "simulé", "taux de démo", "taux saisis", "indice"] as const;

/** Ce que disent les rapports, en phrases (spec 5.2 à 5.8 ; R23 pour la Direction générale). */
export const REPORT_POINTS = [
  `Quatre rapports, un par direction, sous « Rapports » dans la barre : ${DIRECTION_IDS.map((d) => `${DIRECTIONS[d].title} (${DIRECTIONS[d].envs.length === 5 ? "les cinq environnements" : DIRECTIONS[d].envs.map((e) => ENVS[e].title).join(", ")})`).join(", ")}. Chacun donne ses chiffres clés, les décisions du jour, les alertes ouvertes, une figure prise dans la scène, ses tableaux (bouton « CSV »), sauf la Direction générale, qui n'en a pas, ses sources et ses limites, et s'imprime sur du papier lettre par « Imprimer / PDF ».`,
  `Période : de minuit de la journée simulée à l'heure simulée à l'ouverture du rapport, figée ensuite. Quand l'horloge s'en écarte de ${UPDATE_AFTER_MS / 60_000} min ou plus, en avant ou en arrière (retour dans la frise), le rapport propose « Mettre à jour (il est maintenant 14 h 35) » : la période repart du minuit du jour affiché, les décisions postérieures s'en vont et la figure est reprise. Une décision prise plus tard que l'heure du rapport n'y compte pas, et le rapport le dit.`,
  `Figures prises dans la scène : la carte 3D elle-même passe un instant à ${FIGURE_SIZE.css[0]} × ${FIGURE_SIZE.css[1]} px au rapport de pixels ${FIGURE_SIZE.ratio} (image de ${FIGURE_SIZE.css[0] * FIGURE_SIZE.ratio} × ${FIGURE_SIZE.css[1] * FIGURE_SIZE.ratio}), vue à plat sur toute la ville, avec les seules couches de l'environnement du rapport ; caméra, taille et rapport de pixels sont ensuite rendus. En HTML-in-Canvas, les inscriptions sont des surfaces HTML rendues dans la scène et capturées avec elle (« ${FIGURE_SUFFIXES.hic} ») ; en classique, les mêmes boîtes, aux mêmes places, sont redessinées sur l'image (« ${FIGURE_SUFFIXES.classic} »). Une figure qui ne peut pas être prise laisse « Figure indisponible : <raison> », et le reste du rapport est là ; « Imprimer / PDF » n'attend jamais la figure.`,
  `Nature de chaque chiffre, dite à côté de lui et dans les en-têtes des tableaux : « réel » (données ouvertes), « estimé » (règle de démo appliquée, par exemple les volumes du rinçage), « simulé », « taux de démo » ou « taux saisis » (revenu foncier estimé aux taux de la démo, ou à ceux que vous avez saisis dans l'Évaluation), « indice » (indice d'usage, à vérifier).`,
  `Règle des ${INDICE_MIN_UNITES} unités : le rôle est caviardé et sa licence interdit la réidentification. Un quartier de moins de ${INDICE_MIN_UNITES} unités montre « moins de 5 » dans la colonne des unités et « — » dans les autres colonnes tirées des unités, n'a pas d'étiquette sur la figure, et ses nombres ne quittent pas le serveur ; il compte quand même dans les totaux de la ville. Un secteur tracé de moins de ${INDICE_MIN_UNITES} unités n'est pas détaillé. Aucun rapport ne liste d'unités ni ne trie par indice d'usage ; aucun champ de propriétaire n'existe.`,
  "Pas de conservation : un rapport est calculé dans votre onglet, à partir des décisions gardées en mémoire ; rien n'est enregistré. Une seule chose part au serveur de la démo, pour les chiffres de l'aqueduc du rapport des Travaux publics : l'heure simulée du rapport et l'heure où vous avez isolé le tronçon du bris (rien s'il ne l'est pas), sans aucune donnée personnelle ; le serveur les lit pour répondre et ne les garde pas. Recharger la page efface vos décisions, et le rapport le dit (« Les décisions ne sont gardées que dans cet onglet : recharger la page les efface. »). Le CSV est produit par le navigateur ; l'impression est celle du navigateur.",
  "La « synthèse d'une page » de la Direction générale est sa première page imprimée : en-tête, chiffres clés, décisions et alertes. Avec une figure prise dans la scène, la figure commence volontairement la page 2 : la ville entière et la synthèse ne tiennent pas ensemble sur une page lettre sans des étiquettes illisibles. Sans JavaScript, la Direction générale n'a pas de figure prise et s'imprime sur une seule page.",
  "Sans JavaScript, chaque rapport est rendu par le serveur, sans vos décisions (« Les décisions prises pendant la visite apparaissent une fois la page chargée. ») et sans figure (« La figure se prépare une fois la page chargée. ») ; ni CSV ni barre d'actions.",
] as const;

export interface ReportConstant {
  label: string;
  value: string;
  /** « spec » : valeur de la conception ; « choix de la démo » : choix du plan, là où la conception la laisse libre */
  origin: "spec" | "choix de la démo" | "spec et choix de la démo";
}

const [[w, s], [e, n]] = CITY_BOUNDS;

/** Constantes épinglées du lot 3 (plan, « Pinned constants »), chacune avec sa valeur et son origine. */
export const REPORT_CONSTANTS: ReportConstant[] = [
  {
    label: "Pages",
    value: `/carte/rapports (index, quatre cartes) ; /carte/rapports/${DIRECTION_IDS.join(", /carte/rapports/")} ; tout autre nom : page introuvable (404)`,
    origin: "spec",
  },
  { label: "Période", value: "de 0 h 00 de la journée simulée à l'heure simulée à l'ouverture, figée", origin: "spec" },
  { label: "« Mettre à jour »", value: `proposé quand l'horloge s'écarte de ${UPDATE_AFTER_MS / 60_000} min ou plus de l'heure du rapport, en avant comme en arrière`, origin: "spec et choix de la démo" },
  { label: "Qui a décidé", value: `« ${BY_VISITOR} » ; l'interdiction décidée automatiquement à 10 h 00 : « ${BY_DIRECTION} »`, origin: "spec" },
  {
    label: "Image de la figure",
    value: `${FIGURE_SIZE.css[0] * FIGURE_SIZE.ratio} × ${FIGURE_SIZE.css[1] * FIGURE_SIZE.ratio} px : carte à ${FIGURE_SIZE.css[0]} × ${FIGURE_SIZE.css[1]} px CSS au rapport de pixels ${FIGURE_SIZE.ratio} ; cadrée sur l'emprise des unités du rôle (${dec(w)} à ${dec(e)} de longitude, ${dec(s)} à ${dec(n)} de latitude), 24 px de marge, à plat, nord en haut`,
    origin: "spec et choix de la démo",
  },
  { label: "Délai de la figure", value: `${FIGURE_TIMEOUT_S} s de la demande à l'image, attente du démarrage de la carte comprise`, origin: "spec" },
  { label: "Échéance des inscriptions (HTML-in-Canvas)", value: "4 s après le repos de la carte, au plus tard 9 s après la demande ; une inscription pas prête quitte l'image et la légende le compte (« 2 inscriptions pas prêtes à temps : absentes de l'image »)", origin: "choix de la démo" },
  { label: "Raisons d'une figure indisponible", value: FIGURE_FAILURES.map((r) => `« ${r} »`).join(", "), origin: "spec et choix de la démo" },
  {
    label: "Étiquettes de la figure",
    value: `${MAX_LABELS} au plus ; boîte de ${LABEL_W} px CSS de large et de 12 + 14 px par ligne (2 à 4 lignes : 4 au secteur du bris quand un rinçage y est planifié), blanche, bord de 1 px ${LABEL_BOX_COLORS.border}, coins de 4 px, bande gauche de 4 px ${LABEL_BOX_COLORS.stripe} ; première ligne à 12 px en gras, les autres à 11 px ; une ligne trop longue finit par « … »`,
    origin: "spec et choix de la démo",
  },
  {
    label: "Disposition des étiquettes",
    value:
      "gloutonne, dans l'ordre des rangs, la même dans les deux modes : au-dessus du point, au-dessous, à droite, à gauche, puis les 8 directions à 24, 48 … 168 px ; la première place dans l'image (marge de 8 px) à 4 px des boîtes déjà posées ; à défaut, l'étiquette n'est pas posée (ni boîte, ni point, ni trait) et la légende la compte et la nomme (« 1 inscription non placée : … ») ; un trait de rappel quand la boîte ne couvre pas son point",
    origin: "choix de la démo",
  },
  { label: "Points et traits de rappel", value: `couches MapLibre dans les deux modes : points de 4 px ${LABEL_BOX_COLORS.stripe} cerclés de blanc, traits de 1,5 px`, origin: "choix de la démo" },
  { label: "Inscriptions rendues dans la scène", value: "surfaces posées au sol au centre de leur boîte, cap 0, sans brouillard, ombre ni transition, non focalisables", origin: "choix de la démo" },
  {
    label: "Lieux des alertes (Direction générale)",
    value: `alertes de l'aqueduc : le Centre-ville, secteur du tronçon du bris ; du rinçage : le secteur du rinçage planifié ; interdiction en vigueur : une étiquette par zone, à son point d'étiquette ; décision de l'interdiction, décision tardive et alertes de la Collecte : sans lieu, dites dans la légende « Sans lieu sur la carte : … ». Par gravité (${Object.values(SEVERITY).join(", ")}), puis la plus récente ; au-delà de ${MAX_LABELS} étiquettes : « Et N autres alertes, listées plus haut. »`,
    origin: "choix de la démo",
  },
  {
    label: "Étiquettes des autres figures",
    value: `Travaux publics : les 10 secteurs de l'aqueduc (nom, état ; puis, chacun sur sa ligne, les adresses touchées par le bris et « rinçage planifié ») ; Aménagement : les ${MAX_LABELS} quartiers qui comptent le plus de zones ; Évaluation et finances : les ${MAX_LABELS} quartiers les plus valorisés, au point médian de leurs unités (ou des points d'étiquette de leurs zones) ; jamais « ${HORS_QUARTIER} » ni un quartier de moins de ${INDICE_MIN_UNITES} unités`,
    origin: "spec et choix de la démo",
  },
  {
    label: "CSV",
    value: `point-virgule, UTF-8 avec BOM, fins de ligne CRLF, point décimal, sans séparateur de milliers ; première ligne « # Rapport <direction> — <période> — ${NON_OFFICIAL_LINE} » ; heures en 14:05 ; nom rapport-<direction>-<aaaa-mm-jj>-<hhmm>-<tableau>.csv`,
    origin: "spec et choix de la démo",
  },
  {
    label: "Impression",
    value: `papier lettre US, marges de 14 mm (18 mm en bas) ; sur chaque page, le pied « ${NON_OFFICIAL_LINE} · <période> », dans une bande réservée que le texte ne recouvre jamais ; scène, barre, frise et boutons masqués ; rangées de tableau insécables`,
    origin: "spec et choix de la démo",
  },
];

/** Limites connues des rapports, dites telles quelles. */
export const REPORT_LIMITS = [
  `Règle des ${INDICE_MIN_UNITES} unités : aucun quartier réel n'a moins de ${INDICE_MIN_UNITES} unités (18 au moins pour l'Aménagement, 29 pour l'Évaluation et finances) ; la règle n'est donc pas exercée par les vraies données. Elle est vérifiée par des tests unitaires, sur un quartier de démonstration de l'Évaluation et finances.`,
  `Totaux de la ville : un quartier de moins de ${INDICE_MIN_UNITES} unités y compte toujours ; s'il n'y en avait qu'un, ses nombres se retrouveraient par soustraction. Aucun quartier ne l'est aujourd'hui.`,
  `Étiquettes : un titre plus large que la boîte de ${LABEL_W} px finit par « … » : aux données de la démo, « Notre-Dame-des-Sept-Allégresses » (Travaux publics) et les titres longs des alertes de la Direction générale (« Rinçage en cours dans le secteur Centre-ville », « Avis d'eau colorée : 8 adresses ») ; les tableaux et la liste des alertes les donnent en entier. Les autres lignes (état, chiffres, nature) tiennent toutes, « 31 adresses touchées (simulé) » compris : le smoke et les preuves le vérifient.`,
  "Direction générale : une alerte est placée au point de son secteur (graine du secteur de l'aqueduc) ou de sa zone (point d'étiquette), pas à son adresse exacte ; les alertes sans lieu sont dans la légende, pas sur la carte.",
  "Aménagement et Évaluation : les quartiers de l'Aménagement regroupent les zones par leur point d'étiquette, ceux de l'Évaluation les unités par leur point ; leurs totaux diffèrent un peu.",
  "Travaux publics : les tournées viennent du résumé statique de la Collecte ; heures de fin seulement, ni kilomètres ni CO₂ du jour.",
  "Mesures : les figures sont prises sans GPU dans les preuves (SwiftShader) ; une machine lente peut atteindre le délai de 10 s.",
] as const;
