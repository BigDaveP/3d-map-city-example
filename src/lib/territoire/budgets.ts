/**
 * Budgets des données versionnées du lot 2b, en octets gzip (spec 3.3) : zonage (zones.json et
 * construit.json), évaluation (unites.json et recherche.json), rinçage (rincage.json et la réponse de
 * /api/aqueduc/rincage). Vérifiés par tests/reference-data.test.ts et tests/aqueduc-rincage.test.ts,
 * dits dans « À propos ».
 */
export const DATA_BUDGETS_GZIP = { zonage: 1_500_000, evaluation: 3_000_000, rincage: 500_000 } as const;
