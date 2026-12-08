import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

/** Empreinte des données de la collecte, dans l'adresse de leurs requêtes (voir src/lib/collecte/dataUrl.ts). */
const collecteVersion = createHash("sha1")
  .update(["rues", "tournees", "resume"].map((f) => readFileSync(`data/collecte/${f}.json`, "utf8")).join("\n"))
  .digest("hex")
  .slice(0, 12);

const nextConfig: NextConfig = {
  // Build autonome pour l'image Docker (Coolify).
  output: "standalone",
  reactStrictMode: true,
  // version des données de la collecte : leurs réponses sont en cache un jour, l'adresse change avec elles
  env: { COLLECTE_DATA_VERSION: collecteVersion },
  // Fichiers lus à l'exécution : réseau (data/aqueduc), zones et feux du déneigement (data/territoire),
  // rues, tournées et résumé de la collecte (data/collecte), résultats du banc, worker de MapLibre.
  // « /* » vaut pour toutes les routes (picomatch, contains).
  outputFileTracingIncludes: { "/*": ["./data/aqueduc/**/*", "./data/territoire/**/*", "./data/collecte/**/*"], "/bench": ["./bench/results/**/*"], "/bench/aqueduc.csv": ["./bench/results/**/*"], "/maplibre/[file]": ["./node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "./node_modules/maplibre-gl/dist/maplibre-gl-shared.mjs"] },
};

export default nextConfig;
