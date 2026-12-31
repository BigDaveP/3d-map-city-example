// Cache des téléchargements des scripts de données (collecte:data, reference:data). Les fichiers
// sources (archives de 0,5 à 1 Go, GeoJSON de la Ville) sont téléchargés une fois dans COLLECTE_CACHE
// (par défaut, un dossier du répertoire temporaire), jamais dans le dépôt.
import { execFileSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const CACHE = process.env.COLLECTE_CACHE ?? join(tmpdir(), "collecte-cache");

/** Référentiel québécois des adresses (MRNF), lu par collecte:data et reference:data. */
export const RQA_URL = "https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/GPKG/RQA_GPKG.zip";
export const RQA_PAGE = "https://www.donneesquebec.ca/recherche/dataset/referentiel-quebecois-des-adresses";

/** Écrit la réponse de `url` dans `file`, en flux, par un fichier `.part` renommé à la fin. */
async function fetchTo(url: string, file: string): Promise<void> {
  console.log(`Téléchargement de ${url}…`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Téléchargement impossible : HTTP ${res.status} (${url})`);
  await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(`${file}.part`));
  renameSync(`${file}.part`, file);
}

/** Télécharge `url` une fois dans le cache, sous le nom `name` ; rend son chemin. */
export async function download(url: string, name: string): Promise<string> {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, name);
  if (!existsSync(file)) await fetchTo(url, file);
  return file;
}

/**
 * Télécharge l'archive `url` une fois dans le cache (`name.zip`) et en extrait les entrées demandées
 * dans `CACHE/name/`, en gardant celles déjà extraites ; rend leurs chemins, dans l'ordre demandé.
 * Archive non fiable : seules les entrées attendues sont extraites, d'abord dans un dossier vide, puis
 * déplacées à leur place (une extraction interrompue ne laisse pas de fichier tronqué).
 */
export async function cached(url: string, name: string, inner: string | string[]): Promise<string[]> {
  const entries = typeof inner === "string" ? [inner] : inner;
  const dir = join(CACHE, name);
  const files = entries.map((e) => join(dir, e));
  const missing = entries.filter((_, i) => !existsSync(files[i]));
  if (!missing.length) return files;
  const zip = await download(url, `${name}.zip`);
  const tmp = mkdtempSync(join(CACHE, `${name}.part-`));
  try {
    execFileSync("unzip", ["-q", zip, ...missing, "-d", tmp]);
    for (const e of missing) {
      mkdirSync(dirname(join(dir, e)), { recursive: true });
      renameSync(join(tmp, e), join(dir, e));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return files;
}

/** Adresse de la ressource GeoJSON d'un jeu de Données Québec (API CKAN `package_show`). */
export async function resolveGeoJson(packageId: string): Promise<string> {
  const api = `https://www.donneesquebec.ca/recherche/api/3/action/package_show?id=${encodeURIComponent(packageId)}`;
  const res = await fetch(api);
  if (!res.ok) throw new Error(`Jeu ${packageId} introuvable : HTTP ${res.status}`);
  const body = (await res.json()) as { result?: { resources?: { format?: string; url?: string }[] } };
  const geo = (body.result?.resources ?? []).filter((r) => r.format === "GeoJSON" && r.url);
  if (geo.length !== 1) throw new Error(`Jeu ${packageId} : ${geo.length} ressources GeoJSON, une attendue`);
  return geo[0].url!;
}
