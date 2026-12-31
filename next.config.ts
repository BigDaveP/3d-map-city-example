import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { NextConfig } from "next";

/** Empreinte des données de la collecte, dans l'adresse de leurs requêtes (voir src/lib/collecte/dataUrl.ts). */
const collecteVersion = createHash("sha1")
  .update(["rues", "tournees", "resume"].map((f) => readFileSync(`data/collecte/${f}.json`, "utf8")).join("\n"))
  .digest("hex")
  .slice(0, 12);

/**
 * Empreinte des données de référence (zonage, rôle, recherche, rinçage), dans l'adresse de leurs
 * requêtes (voir src/lib/territoire/refDataUrl.ts) : chaque *.json de data/zonage et data/evaluation,
 * les vannes et poteaux (data/aqueduc/rincage.json), le réseau dont ils dépendent, et le module qui
 * calcule la réponse du rinçage (src/lib/aqueduc/rincage.ts, quand il existe).
 */
const refFiles = [
  ...["data/zonage", "data/evaluation"].flatMap((d) =>
    readdirSync(d)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .map((f) => `${d}/${f}`),
  ),
  "data/aqueduc/rincage.json",
  "data/aqueduc/trois-rivieres.json",
  ...["src/lib/aqueduc/rincage.ts"].filter((f) => existsSync(f)),
];
const refVersion = createHash("sha1")
  .update(refFiles.map((f) => `${f}\n${readFileSync(f, "utf8")}`).join("\n"))
  .digest("hex")
  .slice(0, 12);

const nextConfig: NextConfig = {
  // Build autonome pour l'image Docker (Coolify).
  output: "standalone",
  reactStrictMode: true,
  // versions des données de la collecte et des données de référence : leurs réponses sont en cache un
  // jour, l'adresse change avec elles
  env: { COLLECTE_DATA_VERSION: collecteVersion, REF_DATA_VERSION: refVersion },
  // Fichiers lus à l'exécution : réseau (data/aqueduc), zones et feux du déneigement (data/territoire),
  // rues, tournées et résumé de la collecte (data/collecte), zonage (data/zonage), rôle et index de la
  // recherche (data/evaluation), résultats du banc, worker de MapLibre.
  // « /* » vaut pour toutes les routes (picomatch, contains).
  outputFileTracingIncludes: { "/*": ["./data/aqueduc/**/*", "./data/territoire/**/*", "./data/collecte/**/*", "./data/zonage/**/*", "./data/evaluation/**/*"], "/bench": ["./bench/results/**/*"], "/bench/aqueduc.csv": ["./bench/results/**/*"], "/maplibre/[file]": ["./node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "./node_modules/maplibre-gl/dist/maplibre-gl-shared.mjs"] },
};

export default nextConfig;
