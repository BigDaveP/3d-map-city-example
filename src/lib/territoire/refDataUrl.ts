/**
 * Adresse des données de référence statiques (zonage, rôle, recherche, rinçage), marquée de leur
 * version : les réponses sont gardées un jour en cache (`max-age=86400`), et des données régénérées
 * doivent être relues tout de suite. La version, une empreinte des fichiers (et du code qui calcule
 * la réponse du rinçage : src/lib/aqueduc, le lecteur serveur, la route), est posée au build par
 * next.config.ts (`REF_DATA_VERSION`) ; la route l'ignore.
 */
export type RefDataFile = "zonage/zones" | "zonage/construit" | "evaluation/unites" | "evaluation/recherche" | "aqueduc/rincage";

export function refDataUrl(f: RefDataFile, version = process.env.REF_DATA_VERSION): string {
  return `/api/${f}${version ? `?v=${version}` : ""}`;
}
