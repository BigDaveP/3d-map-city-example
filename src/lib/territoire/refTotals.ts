/**
 * Totaux des données de référence pour l'accueil et les vignettes, sans charger les données : zones
 * et groupes d'usage du zonage, unités et valeur foncière totale ($) du rôle 2026. Recopiés de la
 * sortie de `npm run reference:data -- agregats` ; tests/reference-data.test.ts vérifie qu'ils sont
 * ceux des fichiers de data/.
 */
export const REF_TOTALS = {
  zones: 1665,
  groups: 25,
  units: 52147,
  valueTotal: 23_577_706_129,
} as const;
