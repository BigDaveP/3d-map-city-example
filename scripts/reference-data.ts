// Prépare les données de référence du lot 2b. Étape « zonage » : zones réelles de la Ville, simplifiées
// (data/zonage/zones.json). Étape « evaluation » : unités du rôle d'évaluation foncière 2026 de
// Trois-Rivières, en colonnes, et l'index de la recherche (data/evaluation/{unites,recherche}.json),
// à partir de data/zonage/zones.json. Étape « rincage » : vannes et poteaux d'incendie réels sur le
// réseau d'aqueduc, et adresses du RQA par segment (data/aqueduc/rincage.json).
//   npm run reference:data                      toutes les étapes
//   npm run reference:data -- zonage evaluation  certaines étapes, dans l'ordre donné
// Les sources (rôle géoréférencé du Québec : archive de 573 Mo, GeoPackage de 2,8 Go ; RQA ; GeoJSON
// de la Ville) sont téléchargées une fois dans COLLECTE_CACHE (voir download-cache.ts), jamais dans
// le dépôt. Données non fiables : simple analyse (JSON, SQLite en lecture seule, DBF), rien n'est exécuté.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { decodeNetwork, type RawNetwork } from "../src/lib/aqueduc/network";
import type { RawRincage } from "../src/lib/aqueduc/rincageData";
import { lngLatToMtq } from "../src/lib/collecte/mtq";
import { addressLabel, streetLabel, type EvaluationData, type SearchIndex } from "../src/lib/evaluation/data";
import { labelPoint, pointInPolygon, type Polygon } from "../src/lib/territoire/geo";
import { zoneRings, type ZonageData, type ZoneRec } from "../src/lib/zonage/data";
import { cached, download, resolveGeoJson, RQA_PAGE, RQA_URL } from "./download-cache";

const CODE_MUN = "37067";
const DQ = "https://www.donneesquebec.ca/recherche/dataset";
const ZONAGE_PKG = "zonage-v3r";
const QUARTIERS_PKG = "quartier-nom-populaire-v3r";
const VANNES_PKG = "vanne-reseau-v3r";
const POTEAUX_PKG = "poteaux-incendie-v3r";
const ROLE_URL = "https://donneesouvertes.affmunqc.net/role/ROLE2026_GEOPACKAGE.zip";
const ROLE_PAGE = `${DQ}/roles-d-evaluation-fonciere-du-quebec`;
const ROLE_GPKG = "Role2026_geopackage/Role_2026_2.gpkg";
const DOMAINES = "Role2026_geopackage/Domaines de valeurs";

/** Tolérance de Douglas-Peucker, en mètres MTQ : moins qu'un trottoir, invisible à l'échelle de la rue. */
const SIMPLIFY_M = 1.5;
/** Distance maximale d'une adresse à sa conduite (comme SNAP_M de la collecte). */
const SNAP_M = 40;

const r6 = (v: number) => +v.toFixed(6);
const today = () => new Date().toISOString().slice(0, 10);
const fr = (v: number, d = 1) => v.toLocaleString("fr-CA", { maximumFractionDigits: d }).replace(/\u202f|\u00a0/g, " ");
const ko = (f: string) => {
  const b = readFileSync(f);
  return `${fr(b.length / 1e3, 0)} ko brut, ${fr(gzipSync(b).length / 1e3, 0)} ko gzip`;
};

interface Feature<G> {
  geometry: G | null;
  properties: Record<string, unknown>;
}
type PolygonGeom = { type: string; coordinates: number[][][] };
type PointGeom = { type: string; coordinates: number[] };

/** GeoJSON d'un jeu de la Ville (Données Québec), téléchargé une fois ; rend aussi son adresse. */
async function cityGeoJson<G>(pkg: string): Promise<{ url: string; features: Feature<G>[] }> {
  const url = await resolveGeoJson(pkg);
  const file = await download(url, `${pkg}.json`);
  return { url, features: (JSON.parse(readFileSync(file, "utf8")) as { features: Feature<G>[] }).features };
}

// ---------------------------------------------------------------------------------------------
// Géométrie

/** Indices gardés par Douglas-Peucker (itératif) sur des points plans ; le premier et le dernier toujours. */
function douglasPeucker(pts: [number, number][], tol: number): number[] {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [ax, ay] = pts[i];
    const [bx, by] = pts[j];
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let best = -1;
    let bestD = tol;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = pts[k];
      // distance au segment [a, b] (au point a quand a = b : anneau fermé)
      const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      const d = Math.hypot(ax + u * dx - px, ay + u * dy - py);
      if (d > bestD) [best, bestD] = [k, d];
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([i, best], [best, j]);
    }
  }
  return [...keep.keys()].filter((k) => keep[k]);
}

/**
 * Anneau [lng, lat] simplifié en mètres MTQ, arrondi à 6 décimales, sans sommets répétés, fermé et d'au
 * moins 4 points : la tolérance est réduite de moitié tant que l'anneau en a moins.
 */
function simplifyRing(ring: number[][]): [number, number][] {
  const mtq = ring.map(([lng, lat]) => lngLatToMtq(lng, lat));
  for (let tol = SIMPLIFY_M; ; tol /= 2) {
    const out: [number, number][] = [];
    for (const k of douglasPeucker(mtq, tol)) {
      const p: [number, number] = [r6(ring[k][0]), r6(ring[k][1])];
      const last = out[out.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
    }
    if (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1]) out.push(out[0]);
    if (out.length >= 4 || tol < 1e-3) return out;
  }
}

/** Aire (m²) d'un anneau [lng, lat], par la formule du lacet en mètres MTQ. */
function ringAreaM2(ring: [number, number][]): number {
  const p = ring.map(([lng, lat]) => lngLatToMtq(lng, lat));
  let s = 0;
  for (let i = 1; i < p.length; i++) s += p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1];
  return Math.abs(s) / 2;
}

/** Polygones avec leur emprise, pour trouver vite celui qui contient un point. */
class PolygonIndex {
  private boxes: [number, number, number, number][];
  constructor(private polys: Polygon[]) {
    this.boxes = polys.map((p) => {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of p[0]) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      return [x0, y0, x1, y1];
    });
  }
  /** Indice du premier polygone qui contient le point, −1 sinon. */
  find(p: [number, number]): number {
    for (let i = 0; i < this.polys.length; i++) {
      const [x0, y0, x1, y1] = this.boxes[i];
      if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && pointInPolygon(p, this.polys[i])) return i;
    }
    return -1;
  }
}

/** Quartiers (nom populaire) de la Ville, triés par nom : noms et polygones. */
async function quartiers(): Promise<{ url: string; names: string[]; index: PolygonIndex }> {
  const { url, features } = await cityGeoJson<PolygonGeom>(QUARTIERS_PKG);
  const qs = features
    .map((f) => {
      if (f.geometry?.type !== "Polygon") throw new Error(`Quartier inattendu : ${JSON.stringify(f.properties)}`);
      return { name: String(f.properties.NOM), poly: f.geometry.coordinates.map((r) => r.map(([x, y]) => [x, y] as [number, number])) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return { url, names: qs.map((q) => q.name), index: new PolygonIndex(qs.map((q) => q.poly)) };
}

// ---------------------------------------------------------------------------------------------
// Zonage

async function zonage() {
  const { url, features } = await cityGeoJson<PolygonGeom>(ZONAGE_PKG);
  const quart = await quartiers();

  const labels = new Map<string, string>();
  const statuts = new Map<string, number>();
  let sommetsAvant = 0;
  let sommetsApres = 0;
  const recs: (Omit<ZoneRec, "g"> & { group: string })[] = [];
  for (const f of features) {
    const p = f.properties;
    if (f.geometry?.type !== "Polygon") throw new Error(`Zone ${p.ZONAGEMUNICIPALID} : géométrie ${f.geometry?.type}`);
    if (p.MUNICIPALITE !== CODE_MUN) throw new Error(`Zone ${p.ZONAGEMUNICIPALID} : municipalité ${p.MUNICIPALITE}`);
    const group = String(p.GROUPEUSAGE);
    const label = String(p.V_DESCRIPTION);
    if (labels.has(group) && labels.get(group) !== label) throw new Error(`Groupe ${group} : deux libellés`);
    labels.set(group, label);
    const st = String(p.STATUT);
    statuts.set(st, (statuts.get(st) ?? 0) + 1);

    const rings = f.geometry.coordinates.map(simplifyRing);
    sommetsAvant += f.geometry.coordinates.reduce((s, r) => s + r.length, 0);
    sommetsApres += rings.reduce((s, r) => s + r.length, 0);
    const area = Math.round(rings.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * ringAreaM2(r), 0));
    // point d'étiquette sur les anneaux tels que servis : il tombe dans la zone telle qu'on la dessine
    const lp0 = labelPoint(rings);
    const lp: [number, number] = [r6(lp0[0]), r6(lp0[1])];
    if (!pointInPolygon(lp, rings)) throw new Error(`Zone ${p.ZONAGEMUNICIPALID} : point d'étiquette hors de la zone`);
    recs.push({
      code: String(p.ZONAGEMUNICIPALID),
      group,
      no: Number(p.NO_ZONE),
      st,
      date: String(p.DATEDEBUT).slice(0, 10),
      area,
      lp,
      q: quart.index.find(lp),
      rings: rings.map((r) => r.flat()),
    });
  }
  recs.sort((a, b) => a.code.localeCompare(b.code));
  if (new Set(recs.map((r) => r.code)).size !== recs.length) throw new Error("Codes de zone en double");

  const groups = [...labels].map(([code, label]) => ({ code, label })).sort((a, b) => a.code.localeCompare(b.code));
  const gi = new Map(groups.map((g, i) => [g.code, i]));
  const extractedAt = today();
  const data: ZonageData = {
    v: 1,
    extractedAt,
    source: `${DQ}/${ZONAGE_PKG}`,
    groups,
    quartiers: quart.names,
    zones: recs.map(({ group, code, ...r }) => ({ code, g: gi.get(group)!, ...r })),
  };
  mkdirSync("data/zonage", { recursive: true });
  writeFileSync("data/zonage/zones.json", JSON.stringify(data));

  const sansQuartier = data.zones.filter((z) => z.q < 0).length;
  const parGroupe = groups.map((g, i) => `${g.code} ${g.label} (${data.zones.filter((z) => z.g === i).length})`).join(" ; ");
  writeFileSync(
    "data/zonage/SOURCE.md",
    `# Source des données du zonage

## Zones (réelles)

- **Jeu de données** : Zonage, Ville de Trois-Rivières
- **Page** : ${DQ}/${ZONAGE_PKG}
- **Fichier téléchargé** : ${url} (adresse trouvée par l'API CKAN \`package_show\`, ressource GeoJSON)
- **Licence** : CC-BY 4.0 (attribution : « Zonage : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »)
- **Extraction** : ${extractedAt}, par \`npm run reference:data -- zonage\` (fichier source gardé hors du dépôt, dans \`COLLECTE_CACHE\`)
- **Zones** : ${data.zones.length} entités, toutes des \`Polygon\` de Trois-Rivières (${CODE_MUN}), toutes conservées ; statut : ${[...statuts].map(([s, n]) => `« ${s} » ${n}`).join(", ")}.
- **Champs conservés** : \`ZONAGEMUNICIPALID\` (code de la zone, \`code\`), \`GROUPEUSAGE\` (groupe d'usage, \`g\`, indice dans \`groups\`), \`V_DESCRIPTION\` (libellé du groupe, dans \`groups\`), \`NO_ZONE\` (\`no\`), \`STATUT\` (\`st\`), \`DATEDEBUT\` (date d'entrée en vigueur, \`date\`, AAAA-MM-JJ), géométrie (\`rings\`).
- **Champs écartés** : \`ID\` (identifiant interne), \`MUNICIPALITE\` (toujours ${CODE_MUN}).
- **Groupes d'usage** (${groups.length}) : ${parGroupe}.
- **Simplification** : Douglas-Peucker à ${fr(SIMPLIFY_M)} m, calculé en mètres MTQ Lambert (EPSG:3798), sur chaque anneau (contour et trous), au moins 4 points par anneau fermé ; sommets : ${sommetsAvant} avant, ${sommetsApres} après. Coordonnées WGS84 arrondies à 6 décimales, sommets répétés après l'arrondi retirés.
- **Calculés** : \`area\`, superficie en m² (formule du lacet en mètres MTQ, trous déduits, sur les anneaux simplifiés) ; \`lp\`, point de l'étiquette à l'intérieur de la zone simplifiée (\`labelPoint\`, src/lib/territoire/geo.ts) ; \`q\`, quartier qui contient \`lp\` (−1 pour ${sansQuartier} zones hors des quartiers).
- **Taille** : \`zones.json\` ${ko("data/zonage/zones.json")}.

## Quartiers (réels)

- **Jeu de données** : Quartiers (nom populaire), Ville de Trois-Rivières
- **Page** : ${DQ}/${QUARTIERS_PKG}
- **Fichier téléchargé** : ${quart.url}
- **Licence** : CC-BY 4.0 (attribution : « Quartiers : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »)
- **Champs conservés** : \`NOM\` seulement, dans \`quartiers\` (${quart.names.length} noms, triés) ; les polygones servent au calcul de \`q\` et ne sont pas conservés.
`,
  );
  console.log({ zones: data.zones.length, groupes: groups.length, sommetsAvant, sommetsApres, sansQuartier, taille: ko("data/zonage/zones.json") });
}

// ---------------------------------------------------------------------------------------------
// Rôle d'évaluation

/** Table DBF (dBase III, UTF-8) → lignes { champ: valeur }. */
function readDbf(file: string): Record<string, string>[] {
  const b = readFileSync(file);
  const n = b.readUInt32LE(4);
  const header = b.readUInt16LE(8);
  const size = b.readUInt16LE(10);
  const fields: { name: string; len: number }[] = [];
  for (let o = 32; b[o] !== 0x0d; o += 32) fields.push({ name: b.toString("latin1", o, o + 11).replace(/\0.*$/s, ""), len: b[o + 16] });
  const rows: Record<string, string>[] = [];
  for (let k = 0; k < n; k++) {
    let o = header + k * size;
    if (b[o] === 0x2a) continue; // enregistrement supprimé
    o++;
    const row: Record<string, string> = {};
    for (const f of fields) {
      row[f.name] = b.toString("utf8", o, o + f.len).trim();
      o += f.len;
    }
    rows.push(row);
  }
  return rows;
}

const domaine = (file: string) => new Map(readDbf(file).map((r) => [r.CODE, r.DESCRIPTIO]));

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const xmlText = (s: string) => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(Number(e[1] === "x" ? `0${e.slice(1)}` : e.slice(1))) : (ENTITES[e] ?? m)));

/** Point d'une géométrie GeoPackage MULTIPOINT ou POINT (en-tête GP + enveloppe + WKB) : le premier point. */
function gpkgFirstPoint(buf: Uint8Array): [number, number] {
  if (buf[0] !== 0x47 || buf[1] !== 0x50) throw new Error("Géométrie GPKG invalide");
  const env = [0, 32, 48, 48, 64][(buf[3] >> 1) & 7];
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = 8 + env;
  let le = buf[o] === 1;
  let type = dv.getUint32(o + 1, le) % 1000;
  if (type === 4) {
    if (dv.getUint32(o + 5, le) < 1) throw new Error("MULTIPOINT vide");
    o += 9;
    le = buf[o] === 1;
    type = dv.getUint32(o + 1, le) % 1000;
  }
  if (type !== 1) throw new Error(`Type WKB inattendu : ${type}`);
  return [dv.getFloat64(o + 5, le), dv.getFloat64(o + 13, le)];
}

interface RoleRow {
  id_provinc: string;
  mat18: string;
  rl0105a: string | null;
  rl0302a: number | null;
  rl0306a: number | null;
  rl0307a: string | null;
  rl0311a: number | null;
  rl0402a: number | null;
  rl0403a: number | null;
  rl0404a: number | null;
}
interface AdrRow {
  id_provinc: string;
  seq: number;
  rl0101a: string | null;
  rl0101b: string | null;
  rl0101e: string | null;
  rl0101f: string | null;
  rl0101g: string | null;
}

async function evaluation() {
  if (!existsSync("data/zonage/zones.json")) throw new Error("data/zonage/zones.json manque : lancer d'abord l'étape « zonage »");
  const zonageData = JSON.parse(readFileSync("data/zonage/zones.json", "utf8")) as ZonageData;
  const zoneIdx = new PolygonIndex(zonageData.zones.map(zoneRings));
  const quart = await quartiers();
  if (quart.names.join("\n") !== zonageData.quartiers.join("\n")) throw new Error("Les quartiers ont changé depuis l'étape « zonage » : la relancer");

  const [gpkg, cubfXml, genDbf, lienDbf] = await cached(ROLE_URL, "ROLE2026_GEOPACKAGE", [
    ROLE_GPKG,
    `${DOMAINES}/CODE_UTILISATION_CUBF_3.xml`,
    `${DOMAINES}/CODE_GENERIQUE_ADRESSE.dbf`,
    `${DOMAINES}/CODE_LIEN_ADRESSE.dbf`,
  ]);
  const db = new DatabaseSync(gpkg, { readOnly: true });
  const points = db
    .prepare("select id_provinc, mat18, historique, date_fin, rejet, geom from rol_unite_p_2026 where code_mun = ?")
    .all(CODE_MUN) as { id_provinc: string; mat18: string; historique: string | null; date_fin: string | null; rejet: number | null; geom: Uint8Array }[];
  const attrs = new Map(
    (
      db
        .prepare("select id_provinc, mat18, rl0105a, rl0302a, rl0306a, rl0307a, rl0311a, rl0402a, rl0403a, rl0404a from b05v_unite_evaln_2026 where code_mun = ?")
        .all(CODE_MUN) as unknown as RoleRow[]
    ).map((r) => [r.id_provinc, r]),
  );
  const adrRows = db
    .prepare(
      `select id_provinc, cast(no_seq_adr as integer) seq, rl0101a, rl0101b, rl0101e, rl0101f, rl0101g
       from b05v_adr_unite_evaln_2026 where code_mun = ? order by id_provinc, seq`,
    )
    .all(CODE_MUN) as unknown as AdrRow[];
  db.close();

  // unités en vigueur : sans année de fin (date_fin vide ou « 0 ») et avec leurs caractéristiques
  const compte = (f: (p: (typeof points)[number]) => unknown) => {
    const m = new Map<string, number>();
    for (const p of points) m.set(String(f(p)), (m.get(String(f(p))) ?? 0) + 1);
    return [...m].map(([k, n]) => `${k} : ${n}`).join(", ");
  };
  const constats = { historique: compte((p) => p.historique), date_fin: compte((p) => p.date_fin), rejet: compte((p) => p.rejet) };
  const actifs = points.filter((p) => p.date_fin === null || p.date_fin === "0");
  const sansCarac = actifs.filter((p) => !attrs.has(p.id_provinc)).length;
  const unites = actifs.filter((p) => attrs.has(p.id_provinc)).sort((a, b) => (a.mat18 < b.mat18 ? -1 : a.mat18 > b.mat18 ? 1 : 0));
  if (unites.length < 40_000) throw new Error(`Trop peu d'unités pour ${CODE_MUN} : ${unites.length}`);

  // adresses : rues normalisées, libellés
  const generiques = domaine(genDbf);
  const liens = domaine(lienDbf);
  const streets = new Map<string, number>();
  const parUnite = new Map<string, { street: string; num: number; suf: string }[]>();
  let sansNumero = 0;
  for (const a of adrRows) {
    if (!a.rl0101g) continue;
    const street = streetLabel(generiques.get(a.rl0101e ?? "") ?? "", liens.get(a.rl0101f ?? "") ?? "", a.rl0101g);
    const num = Number.parseInt(a.rl0101a ?? "", 10);
    if (!(num > 0)) sansNumero++;
    streets.set(street, 0);
    const l = parUnite.get(a.id_provinc) ?? [];
    l.push({ street, num: num > 0 ? num : 0, suf: (a.rl0101b ?? "").trim() });
    parUnite.set(a.id_provinc, l);
  }
  const streetList = [...streets.keys()].sort((a, b) => a.localeCompare(b, "fr"));
  streetList.forEach((s, i) => streets.set(s, i));

  // libellés CUBF
  const cubfDomaine = new Map<string, string>();
  for (const m of readFileSync(cubfXml, "utf8").matchAll(/<fme:Code>([^<]*)<\/fme:Code>\s*<fme:Descriptio>([^<]*)<\/fme:Descriptio>/g)) cubfDomaine.set(m[1].trim(), xmlText(m[2]).trim());

  const n = unites.length;
  const cols = { mat: [] as string[], x: [] as number[], y: [] as number[], cubf: [] as number[], log: [] as number[], vt: [] as number[], vb: [] as number[], vi: [] as number[], an: [] as number[], sup: [] as number[], et: [] as number[], zone: [] as number[], q: [] as number[], adr: [] as string[] };
  const cubfLabels: Record<string, string> = {};
  const addr: SearchIndex["addr"] = [];
  const int = (v: number | string | null | undefined) => {
    const x = Math.round(Number(v ?? 0));
    return Number.isFinite(x) && x > 0 ? x : 0;
  };
  let sansCubfLibelle = 0;
  unites.forEach((p, i) => {
    const r = attrs.get(p.id_provinc)!;
    const [lng, lat] = gpkgFirstPoint(p.geom);
    const pt: [number, number] = [r6(lng), r6(lat)];
    cols.mat.push(p.mat18);
    cols.x.push(Math.round(pt[0] * 1e6));
    cols.y.push(Math.round(pt[1] * 1e6));
    const cubf = int(r.rl0105a);
    cols.cubf.push(cubf);
    if (cubf) {
      const l = cubfDomaine.get(String(cubf));
      if (l) cubfLabels[cubf] = l;
      else sansCubfLibelle++;
    }
    cols.log.push(int(r.rl0311a));
    cols.vt.push(int(r.rl0402a));
    cols.vb.push(int(r.rl0403a));
    cols.vi.push(int(r.rl0404a));
    const an = int(r.rl0307a);
    cols.an.push(an);
    // superficie au m² près ; un terrain inscrit de moins de 0,5 m² compte 1 m², pas « inconnu »
    cols.sup.push(r.rl0302a && r.rl0302a > 0 ? Math.max(1, Math.round(r.rl0302a)) : 0);
    cols.et.push(int(r.rl0306a));
    cols.zone.push(zoneIdx.find(pt));
    cols.q.push(quart.index.find(pt));
    const adrs = parUnite.get(p.id_provinc) ?? [];
    cols.adr.push(adrs.length ? addressLabel(adrs[0].num, adrs[0].suf, adrs[0].street) : "");
    const vus = new Set<string>();
    for (const a of adrs) {
      const t: SearchIndex["addr"][number] = [i, streets.get(a.street)!, a.num, a.suf];
      const k = t.join("|");
      if (!vus.has(k)) vus.add(k), addr.push(t);
    }
  });

  const extractedAt = today();
  const data: EvaluationData = {
    v: 1,
    extractedAt,
    source: ROLE_PAGE,
    cubfLabels: Object.fromEntries(Object.entries(cubfLabels).sort(([a], [b]) => Number(a) - Number(b))),
    zones: zonageData.zones.map((z) => z.code),
    quartiers: quart.names,
    n,
    ...cols,
  };
  const index: SearchIndex = { v: 1, zones: data.zones, streets: streetList, mat: cols.mat, x: cols.x, y: cols.y, zone: cols.zone, addr };
  mkdirSync("data/evaluation", { recursive: true });
  writeFileSync("data/evaluation/unites.json", JSON.stringify(data));
  writeFileSync("data/evaluation/recherche.json", JSON.stringify(index));

  const logZero = unites.filter((p) => attrs.get(p.id_provinc)!.rl0311a === 0).length;
  const inconnus = (k: "cubf" | "log" | "vt" | "vb" | "vi" | "an" | "sup" | "et") => cols[k].filter((v) => v === 0).length;
  const horsZone = cols.zone.filter((z) => z < 0).length;
  const horsQuartier = cols.q.filter((z) => z < 0).length;
  const sansAdresse = cols.adr.filter((a) => !a).length;
  const total = cols.vi.reduce((s, v) => s + v, 0);
  const gz = (f: string) => gzipSync(readFileSync(f)).length;
  const budget = gz("data/evaluation/unites.json") + gz("data/evaluation/recherche.json");
  writeFileSync(
    "data/evaluation/SOURCE.md",
    `# Source des données de l'évaluation foncière

## Rôle d'évaluation foncière 2026 (réel, caviardé)

- **Jeu de données** : Rôles d'évaluation foncière du Québec, rôle géoréférencé 2026, ministère des Affaires municipales et de l'Habitation (MAMH)
- **Page** : ${ROLE_PAGE}
- **Fichier téléchargé** : ${ROLE_URL} (archive de 573 Mo ; GeoPackage \`${ROLE_GPKG}\` de 2,8 Go, et les domaines de valeurs \`CODE_UTILISATION_CUBF_3.xml\`, \`CODE_GENERIQUE_ADRESSE.dbf\`, \`CODE_LIEN_ADRESSE.dbf\`), gardés hors du dépôt, dans \`COLLECTE_CACHE\`
- **Licence** : CC-BY 4.0 (attribution : « Rôle d'évaluation foncière 2026 : ministère des Affaires municipales et de l'Habitation, Données Québec, CC-BY 4.0 »). Rôle **caviardé ; réidentification interdite par la licence** : aucun champ de propriétaire n'est lu ni conservé, et les données servies ne permettent pas de lister des unités par indice d'usage.
- **Extraction** : ${extractedAt}, par \`npm run reference:data -- evaluation\`, lu en SQLite depuis Node (\`node:sqlite\`, lecture seule, sans GDAL)
- **Tables lues** (Trois-Rivières, \`code_mun\` = ${CODE_MUN}, jointes par \`id_provinc\`, code municipal suivi du matricule) : \`rol_unite_p_2026\` (un point par unité, \`MULTIPOINT\` à un point, NAD83 en degrés, srs 4269), \`b05v_unite_evaln_2026\` (caractéristiques) et \`b05v_adr_unite_evaln_2026\` (adresses).
- **Unités** : ${points.length} points ; ${n} conservées. Constats sur les points, qui fondent la règle : \`date_fin\` vaut ${constats.date_fin} (jamais vide : la règle de repli « \`date_fin\` vide » n'aurait rien gardé ; « 0 » veut dire sans année de fin) ; \`rejet\` vaut ${constats.rejet} (domaine \`CODE_DOM_REJET\` : 0 = « Le point est bien géolocalisé ») ; \`historique\`, absent de la documentation du MAMH, vaut ${constats.historique}, et toutes ces unités, quelle que soit cette valeur, sont au rôle 2026 (\`anrole\` = 2026). Règle : garder les unités sans année de fin (\`date_fin\` vide ou « 0 ») qui ont leurs caractéristiques ; ${points.length - actifs.length} écartées pour une année de fin, ${sansCarac} sans caractéristiques. Aucune unité retirée n'a été trouvée.
- **Champs conservés** (colonnes de \`unites.json\`, triées par matricule) : \`mat18\` (\`mat\`), point (\`x\`, \`y\` : longitude et latitude × 10⁶, entiers), \`rl0105a\` CUBF (\`cubf\`), \`rl0311a\` logements (\`log\`), \`rl0402a\` valeur du terrain (\`vt\`), \`rl0403a\` valeur du bâtiment (\`vb\`), \`rl0404a\` valeur de l'immeuble (\`vi\`), \`rl0307a\` année de construction (\`an\`), \`rl0302a\` superficie du terrain en m², arrondie au m² (\`sup\`), \`rl0306a\` étages (\`et\`), adresse principale (\`adr\`, l'adresse de plus petit \`no_seq_adr\`). Une valeur absente vaut 0 (\`""\` pour l'adresse).
- **Valeurs absentes** (sur ${n}) : CUBF ${inconnus("cubf")}, logements ${inconnus("log")}, valeur du terrain ${inconnus("vt")}, du bâtiment ${inconnus("vb")}, de l'immeuble ${inconnus("vi")}, année ${inconnus("an")}, superficie ${inconnus("sup")}, étages ${inconnus("et")}, adresse ${sansAdresse}. Unités inscrites avec 0 logement au rôle : ${logZero}${logZero ? "" : " ; 0 logement veut donc dire « non inscrit »"}.
- **Champs écartés** : tous les autres (dossier, unité de voisinage, front, zonage agricole, valeurs du rôle antérieur, répartition fiscale, lots, etc.) ; les tables \`b05v_lot_cadst_2026\` et \`b05v_repar_fisc_2026\` ne sont pas lues.
- **Calculés** : \`zone\`, zone de data/zonage/zones.json qui contient le point (préfiltre par emprise ; −1 pour ${horsZone} unités) ; \`q\`, quartier qui contient le point (−1 pour ${horsQuartier} unités).
- **Libellés CUBF** : \`cubfLabels\`, ceux des ${Object.keys(cubfLabels).length} codes présents, tirés de \`CODE_UTILISATION_CUBF_3.xml\` (${cubfDomaine.size} codes au domaine${sansCubfLibelle ? ` ; ${sansCubfLibelle} unités ont un code absent du domaine` : ""}).
- **Projection** : les points du rôle sont en NAD83 (srs 4269) et sont gardés tels quels comme du WGS84 : les deux diffèrent de moins de 2 m à Trois-Rivières. Arrondis à 6 décimales.
- **Matricule** : 18 chiffres, division (4), section (2), emplacement (4), chiffre autovérificateur (1), bâtiment (3), local (4), affiché « 6030-77-1113-0-000-0000 ». Vérifié sur l'unité 603077111300000000, dont le XML municipal \`RL37067_2026.xml\` donne \`RL0104A\` 6030, \`RL0104B\` 77, \`RL0104C\` 1113 ; le reste suit l'ordre de la structure d'attributs du MAMH.
- **Valeur foncière totale** (somme de \`vi\`) : ${fr(total, 0)} $.

## Index de la recherche

- **Fichier** : \`recherche.json\` : codes des zones, rues, et dans l'ordre de \`unites.json\` les matricules, points et zones des unités ; puis toutes les adresses du rôle, [unité, rue, numéro, suffixe].
- **Adresses** : choix du plan, ce sont les adresses du rôle lui-même (\`b05v_adr_unite_evaln_2026\`, toutes les séquences \`no_seq_adr\`, de 1 à ${Math.max(...adrRows.map((a) => a.seq))} ici, au-delà des 1 à 4 de la documentation), liées à leur unité par le matricule, sans jointure spatiale. ${adrRows.length} lignes, ${addr.length} adresses distinctes (unité, rue, numéro, suffixe ; les locaux d'un même numéro comptent pour un), ${sansNumero} lignes sans numéro (numéro 0). Rue : générique (\`rl0101e\`, domaine \`CODE_GENERIQUE_ADRESSE\`) et lien (\`rl0101f\`, domaine \`CODE_LIEN_ADRESSE\`) en minuscules, nom (\`rl0101g\`) en casse de titre ; ${streetList.length} rues. L'orientation (\`rl0101h\`) n'est jamais remplie à Trois-Rivières. Les noms du rôle sont en capitales sans accents (« CREPUSCULE ») : ils sont gardés sans accents ; un nom de personne garde sa particule en majuscule (« rue De Bienville », « rue D'Iberville »).
- **Tailles** : \`unites.json\` ${ko("data/evaluation/unites.json")} ; \`recherche.json\` ${ko("data/evaluation/recherche.json")} ; budget de l'évaluation, ${fr(budget / 1e6, 2)} Mo gzip sur 3 Mo.
`,
  );
  console.log({ points: points.length, unites: n, sansCarac, horsZone, horsQuartier, adresses: addr.length, rues: streetList.length, total, unitesJson: ko("data/evaluation/unites.json"), rechercheJson: ko("data/evaluation/recherche.json") });
}

// ---------------------------------------------------------------------------------------------
// Rinçage

/** Début de la section de data/aqueduc/SOURCE.md écrite par cette étape. */
const SECTION_RINCAGE = "## Vannes et poteaux d'incendie (rinçage)";

async function rincage() {
  const net = decodeNetwork(JSON.parse(readFileSync("data/aqueduc/trois-rivieres.json", "utf8")) as RawNetwork);
  const nodeIdx = new Map(net.nodes.map((id, i) => [id, i]));
  const d2 = (a: [number, number], lng: number, lat: number) => {
    const [x, y] = lngLatToMtq(lng, lat);
    return (a[0] - x) ** 2 + (a[1] - y) ** 2;
  };

  // 1. Vannes de réseau de la Ville, sur une conduite du réseau ; fermée à l'extrémité la plus proche
  const vannes = await cityGeoJson<PointGeom>(VANNES_PKG);
  const valves: RawRincage["valves"] = [];
  const ecartees = { type: 0, proprietaire: 0, conduite: 0 };
  for (const f of vannes.features) {
    const p = f.properties;
    if (p.TYPE !== "Réseau") {
      ecartees.type++;
      continue;
    }
    if (p.PROPRIETAIRE !== "Ville") {
      ecartees.proprietaire++;
      continue;
    }
    const s = net.byId.get(String(p.REFERENCED_PIPE));
    if (s === undefined || f.geometry?.type !== "Point") {
      ecartees.conduite++;
      continue;
    }
    const seg = net.segments[s];
    const c = seg.coords;
    const v = lngLatToMtq(f.geometry.coordinates[0], f.geometry.coordinates[1]);
    const node = d2(v, c[0], c[1]) <= d2(v, c[c.length - 2], c[c.length - 1]) ? seg.a : seg.b;
    valves.push([String(p.LABEL), seg.id, net.nodes[node], Number(p.DIAMETER__VALVE_) || 0]);
  }
  valves.sort((a, b) => a[0].localeCompare(b[0]));

  // 2. Poteaux d'incendie qui sont des nœuds du réseau : chacun au bout d'un branchement
  const poteaux = await cityGeoJson<PointGeom>(POTEAUX_PKG);
  const ids = [...new Set(poteaux.features.map((f) => String(f.properties.ID_POT_INC)))];
  const hydrants = ids.filter((id) => nodeIdx.has(id)).sort();
  const horsBranchement = hydrants.filter((h) => {
    const a = net.adj[nodeIdx.get(h)!];
    return a.length !== 1 || net.segments[a[0]].cls !== "branchement";
  });
  if (horsBranchement.length) throw new Error(`Poteaux hors d'un bout de branchement : ${horsBranchement.slice(0, 10).join(", ")}`);

  // 3. Adresses du RQA (requête de la collecte), chacune comptée une fois, au segment de distribution
  //    ou de conduite maîtresse le plus proche à moins de SNAP_M
  const [rqaFile] = await cached(RQA_URL, "RQA_GPKG", "RQA.gpkg");
  const rqa = new DatabaseSync(rqaFile, { readOnly: true });
  const rqaVersion = String((rqa.prepare("select max(date_diffusion_version) v from RQA").get() as { v: string }).v).slice(0, 10);
  const lignes = rqa
    .prepare(
      `select longitude lng, latitude lat, seqodo, numero_municipal num, coalesce(numero_municipal_suffixe, '') suf
       from RQA where code_municipalite = ? and etat = 'Certifiée' and date_fin is null and numero_municipal is not null`,
    )
    .all(CODE_MUN) as { lng: number; lat: number; seqodo: number; num: number; suf: string }[];
  rqa.close();
  const adresses = new Map<string, [number, number]>();
  for (const a of lignes) {
    const k = `${a.seqodo}|${a.num}|${a.suf}`;
    if (!adresses.has(k)) adresses.set(k, lngLatToMtq(a.lng, a.lat));
  }
  if (adresses.size < 50_000) throw new Error(`Trop peu d'adresses pour ${CODE_MUN} : ${adresses.size}`);

  // pièces des conduites en mètres MTQ, dans une grille de cases de SNAP_M : une adresse à moins de
  // SNAP_M d'une pièce a une extrémité de la pièce, ou un échantillon pris tous les SNAP_M, dans une case voisine
  const cell = SNAP_M;
  const grid = new Map<string, number[]>();
  const pieces: { seg: number; a: [number, number]; b: [number, number] }[] = [];
  for (const s of net.segments) {
    if (s.cls !== "distribution" && s.cls !== "maitresse") continue;
    const c = s.coords;
    for (let k = 2; k < c.length; k += 2) {
      const a = lngLatToMtq(c[k - 2], c[k - 1]);
      const b = lngLatToMtq(c[k], c[k + 1]);
      const id = pieces.push({ seg: s.idx, a, b }) - 1;
      const pas = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (cell / 2)));
      const cases = new Set<string>();
      for (let t = 0; t <= pas; t++) cases.add(`${Math.floor((a[0] + ((b[0] - a[0]) * t) / pas) / cell)},${Math.floor((a[1] + ((b[1] - a[1]) * t) / pas) / cell)}`);
      for (const key of cases) {
        const l = grid.get(key);
        if (l) l.push(id);
        else grid.set(key, [id]);
      }
    }
  }
  const adr = new Array<number>(net.segments.length).fill(0);
  let rattachees = 0;
  for (const p of adresses.values()) {
    const cx = Math.floor(p[0] / cell);
    const cy = Math.floor(p[1] / cell);
    let best = -1;
    let bestD = SNAP_M;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const id of grid.get(`${cx + i},${cy + j}`) ?? []) {
          const { a, b, seg } = pieces[id];
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const l2 = dx * dx + dy * dy;
          const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
          const d = Math.hypot(a[0] + u * dx - p[0], a[1] + u * dy - p[1]);
          if (d <= bestD) [best, bestD] = [seg, d];
        }
    if (best >= 0) adr[best]++, rattachees++;
  }

  const extractedAt = today();
  const data: RawRincage = { v: 1, extractedAt, valves, hydrants, adr };
  writeFileSync("data/aqueduc/rincage.json", JSON.stringify(data));

  const nVannes = vannes.features.length;
  const section = `${SECTION_RINCAGE}

Écrite par \`npm run reference:data -- rincage\` (fichier \`rincage.json\`) ; \`npm run aqueduc:data\` la garde telle quelle.

- **Vannes de réseau (réelles)** : jeu « Vannes de réseau », Ville de Trois-Rivières, ${DQ}/${VANNES_PKG}, fichier ${vannes.url}. Licence CC-BY 4.0 (attribution : « Vannes : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »). Extraction ${extractedAt}.
  - ${nVannes} vannes lues ; ${valves.length} conservées : type « Réseau », propriétaire « Ville », et \`REFERENCED_PIPE\` qui est un segment de \`trois-rivieres.json\`. Écartées : ${ecartees.type} d'un autre type (poteau d'incendie, purge, inconnu), ${ecartees.proprietaire} d'un autre propriétaire (privée, abandonnée, APTR), ${ecartees.conduite} dont la conduite n'est pas au réseau.
  - Champs conservés : \`LABEL\`, \`REFERENCED_PIPE\` (segment), \`DIAMETER__VALVE_\` (mm), et le nœud : l'extrémité de la conduite la plus proche du point de la vanne (mètres MTQ). Écartés : le point, \`OBJECTID\`, \`TYPE\`, \`PROPRIETAIRE\`, \`PARTIELLEMENT_FERMEE\` (${vannes.features.filter((f) => f.properties.PARTIELLEMENT_FERMEE === "Oui").length} « Oui » parmi toutes les vannes lues).
- **Poteaux d'incendie (réels)** : jeu « Poteaux d'incendie », Ville de Trois-Rivières, ${DQ}/${POTEAUX_PKG}, fichier ${poteaux.url}. Licence CC-BY 4.0 (attribution : « Poteaux d'incendie : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »). Extraction ${extractedAt}.
  - ${poteaux.features.length} poteaux lus (${ids.length} identifiants) ; ${hydrants.length} conservés : ceux dont \`ID_POT_INC\` est un nœud du réseau, chacun au bout (degré 1) d'un branchement. ${ids.length - hydrants.length} écartés, hors du réseau.
  - Champ conservé : \`ID_POT_INC\` (le nœud). Écartés : le point (celui du nœud sert), le modèle, les sorties, l'année, le propriétaire.
- **Adresses touchées (réelles, rattachement calculé)** : Référentiel québécois des adresses (RQA), MRNF, ${RQA_PAGE}, fichier ${RQA_URL} (diffusion du ${rqaVersion}), CC-BY 4.0 (attribution : « Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »). Requête de la collecte : Trois-Rivières (${CODE_MUN}), « Certifiée », en vigueur, avec un numéro ; ${lignes.length} lignes, ${adresses.size} adresses distinctes (rue, numéro, suffixe), chacune comptée une fois au segment de distribution ou de conduite maîtresse le plus proche à moins de ${SNAP_M} m (mètres MTQ ; points NAD83 pris pour du WGS84, moins de 2 m d'écart ici) : ${rattachees} rattachées, ${adresses.size - rattachees} trop loin d'une conduite. \`adr\` donne le compte par segment, dans l'ordre de \`trois-rivieres.json\` ; aucune adresse n'est conservée.
- **Taille** : \`rincage.json\` ${ko("data/aqueduc/rincage.json")}.
`;
  const avant = readFileSync("data/aqueduc/SOURCE.md", "utf8");
  const i = avant.indexOf(SECTION_RINCAGE);
  const fin = i < 0 ? -1 : avant.indexOf("\n## ", i + SECTION_RINCAGE.length);
  const apres = i < 0 ? `${avant.trimEnd()}\n\n${section}` : `${avant.slice(0, i)}${section}${fin < 0 ? "" : avant.slice(fin)}`;
  writeFileSync("data/aqueduc/SOURCE.md", apres);
  console.log({ vannes: valves.length, ecartees, poteaux: hydrants.length, adresses: adresses.size, rattachees, taille: ko("data/aqueduc/rincage.json"), octets: statSync("data/aqueduc/rincage.json").size });
}

const ETAPES: Record<string, () => Promise<void>> = { zonage, evaluation, rincage };

async function main() {
  const demandees = process.argv.slice(2);
  for (const nom of demandees.length ? demandees : Object.keys(ETAPES)) {
    const etape = ETAPES[nom];
    if (!etape) throw new Error(`Étape inconnue : ${nom} (connues : ${Object.keys(ETAPES).join(", ")})`);
    console.log(`Étape « ${nom} »`);
    await etape();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
