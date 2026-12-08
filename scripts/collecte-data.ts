// Prépare les données de la Collecte (data/collecte/*). Étape « rues » : réseau routier AQréseau de
// Trois-Rivières et bacs estimés par côté de rue à partir des adresses du RQA. Étape « zones » : zone
// de stationnement de nuit de chaque arête, dans rues.json. Étape « secteurs » : jeux de jours et
// tournées (secteurs) dans tournees.json, à partir de rues.json. Étape « tournees » : parcours planifié
// et historique de chaque tournée dans tournees.json, et résumé de la semaine en cours dans resume.json.
//   npm run collecte:data            toutes les étapes
//   npm run collecte:data -- rues    une étape
// Les archives (80 Mo et 1 Go) sont téléchargées une fois dans COLLECTE_CACHE (par défaut, un dossier
// du répertoire temporaire), jamais dans le dépôt.
import { execFileSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DatabaseSync } from "node:sqlite";
import { COSTS, HAZARDS } from "../src/lib/collecte/costs";
import { decodeGraph, type RawEdge, type RawRues, type StreetClass } from "../src/lib/collecte/graph";
import { lngLatToMtq, mtqToLngLat } from "../src/lib/collecte/mtq";
import { cityRoute, requiredArcs, serviceEstimate } from "../src/lib/collecte/optimize";
import { packSteps, passLeg, ROTATION, simulateRun, slotSeed, weekSlot, weekStartOf, type ResumeData, type ResumeSlot, type ResumeTimes, type Run, type RunTotals, type TourneesData, type TourRoute, type TourSlot, type WeekTotals } from "../src/lib/collecte/run";
import { daySets, nearestNode, SITES } from "../src/lib/collecte/sectors";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { atHour, dayStartOf, DAY_TIMES, type ZoneId } from "../src/lib/territoire/day";
import { pointInPolygon } from "../src/lib/territoire/geo";
import { ZONES, type Zone } from "../src/lib/territoire/neige";

const AQRESEAU_URL = "https://diffusion.mern.gouv.qc.ca/Diffusion/RGQ/Vectoriel/Carte_Topo/Local/AQReseau/OGC(GPKG)/AQreseau_GPKG.zip";
const AQRESEAU_PAGE = "https://www.donneesquebec.ca/recherche/dataset/adresses-quebec";
const RQA_URL = "https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/GPKG/RQA_GPKG.zip";
const RQA_PAGE = "https://www.donneesquebec.ca/recherche/dataset/referentiel-quebecois-des-adresses";
const CODE_MUN = "37067";
const CACHE = process.env.COLLECTE_CACHE ?? join(tmpdir(), "collecte-cache");

/** Distance maximale d'une adresse à son segment. */
const SNAP_M = 40;
/** Numéros civiques par bac : immeubles à plusieurs logements qui partagent des bacs. */
const CIVIQUES_PAR_BAC = 1.6;
/** Un segment sans adresse à plus de cette distance de toute adresse de la ville est écarté. */
const LOIN_M = 400;

/** Classes AQréseau (ClsRte) gardées, ramenées aux trois classes de la collecte. */
const CLASSES: Record<string, StreetClass> = {
  Locale: "local",
  "Accès aux ressources": "local",
  "Accès aux ressources et aux localités isolées": "local",
  "Collectrice municipale": "collectrice",
  Collectrice: "collectrice",
  "Collectrice de transit": "collectrice",
  Artère: "artere",
  Régionale: "artere",
  Nationale: "artere",
};
/** Caractéristiques (CaractRte) gardées ; les autres (bretelle, fermée, projetée, privée…) sont écartées. */
const CARACT_OK = new Set(["", "Carrefour giratoire", "Demi-tour autorisé", "Conflit SDA", "Saisonnier"]);

const arrondi = (v: number) => +v.toFixed(5);

/** Télécharge `url` une fois dans le cache, l'extrait dans son propre dossier vide, rend le chemin de `inner`. */
async function cached(url: string, name: string, inner: string): Promise<string> {
  mkdirSync(CACHE, { recursive: true });
  const dir = join(CACHE, name);
  const file = join(dir, inner);
  if (existsSync(file)) return file;
  const zip = join(CACHE, `${name}.zip`);
  if (!existsSync(zip)) {
    console.log(`Téléchargement de ${url}…`);
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`Téléchargement impossible : HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(`${zip}.part`));
    execFileSync("mv", [`${zip}.part`, zip]);
  }
  // archive non fiable : extraite dans un dossier vide, seulement le fichier attendu
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  execFileSync("unzip", ["-q", zip, inner, "-d", dir]);
  return file;
}

/** LineString WKB d'une géométrie GeoPackage (en-tête GP + enveloppe + WKB) → [x, y][]. */
function gpkgLine(buf: Uint8Array): [number, number][] {
  if (buf[0] !== 0x47 || buf[1] !== 0x50) throw new Error("Géométrie GPKG invalide");
  const env = [0, 32, 48, 48, 64][(buf[3] >> 1) & 7];
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = 8 + env;
  const le = buf[o] === 1;
  const type = dv.getUint32(o + 1, le);
  const dims = { 2: 2, 1002: 3, 2002: 3, 3002: 4 }[type];
  if (!dims) throw new Error(`Type WKB inattendu : ${type}`);
  const n = dv.getUint32(o + 5, le);
  o += 9;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++, o += 8 * dims) pts.push([dv.getFloat64(o, le), dv.getFloat64(o + 8, le)]);
  return pts;
}

interface Seg {
  id: string;
  name: string;
  cls: StreetClass;
  rond: boolean;
  pts: [number, number][]; // MTQ Lambert
  civ: [Set<string>, Set<string>];
}

/** Rattachement d'une adresse : segment, côté (0 gauche, 1 droite, sens a → b) et méthode. */
interface Attache {
  seg: number;
  cote: 0 | 1;
  via: "lien" | "rayon";
}

/** Distance (m) de p au segment [a, b] et côté : >0 à gauche du sens a → b. */
function projete(p: [number, number], a: [number, number], b: [number, number]): [number, number] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  const d = Math.hypot(a[0] + u * dx - p[0], a[1] + u * dy - p[1]);
  return [d, dx * (p[1] - a[1]) - dy * (p[0] - a[0])];
}

/** Index en grille de cases de `cell` m. */
class Grille<T> {
  private cases = new Map<string, T[]>();
  constructor(private cell: number) {}
  private k(x: number, y: number) {
    return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;
  }
  add(x: number, y: number, v: T) {
    const k = this.k(x, y);
    const l = this.cases.get(k);
    if (l) l.push(v);
    else this.cases.set(k, [v]);
  }
  /** Éléments des cases voisines (rayon ≤ cell). */
  near(x: number, y: number): T[] {
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    const out: T[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(this.cases.get(`${cx + i},${cy + j}`) ?? []));
    return out;
  }
}

async function rues() {
  const rqaFile = await cached(RQA_URL, "RQA_GPKG", "RQA.gpkg");
  const aqFile = await cached(AQRESEAU_URL, "AQreseau_GPKG", "AQreseau.gpkg");

  // 1. Adresses certifiées et en vigueur de Trois-Rivières (RQA, NAD83 SCRS en degrés)
  const rqa = new DatabaseSync(rqaFile, { readOnly: true });
  const rqaVersion = String((rqa.prepare("select max(date_diffusion_version) v from RQA").get() as { v: string }).v).slice(0, 10);
  const adresses = (
    rqa
      .prepare(
        `select longitude lng, latitude lat, seqodo, numero_municipal num, coalesce(numero_municipal_suffixe, '') suf,
                identifiant_reseau_routier idrte, cote_route cote
         from RQA where code_municipalite = ? and etat = 'Certifiée' and date_fin is null and numero_municipal is not null`,
      )
      .all(CODE_MUN) as { lng: number; lat: number; seqodo: number; num: number; suf: string; idrte: string | null; cote: string | null }[]
  ).map((a) => ({ ...a, p: lngLatToMtq(a.lng, a.lat) }));
  rqa.close();
  if (adresses.length < 50_000) throw new Error(`Trop peu d'adresses pour ${CODE_MUN} : ${adresses.length}`);

  // 2. Segments AQréseau dans l'emprise des adresses (+ 1 km), filtrés par classe et caractéristique
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { p } of adresses) [x0, y0, x1, y1] = [Math.min(x0, p[0]), Math.min(y0, p[1]), Math.max(x1, p[0]), Math.max(y1, p[1])];
  const aq = new DatabaseSync(aqFile, { readOnly: true });
  const aqVersion = String((aq.prepare("select max(Version) v from AQ_ROUTES").get() as { v: string }).v);
  const rows = aq
    .prepare(
      `select r.IdRte id, r.NomRte nom, r.ClsRte cls, coalesce(r.CaractRte, '') caract, r.geom geom
       from AQ_ROUTES r join rtree_AQ_ROUTES_geom t on t.id = r.fid
       where t.maxx >= ? and t.minx <= ? and t.maxy >= ? and t.miny <= ? order by r.IdRte`,
    )
    .all(x0 - 1000, x1 + 1000, y0 - 1000, y1 + 1000) as { id: string; nom: string | null; cls: string; caract: string; geom: Uint8Array }[];
  aq.close();
  const segs: Seg[] = [];
  for (const r of rows) {
    const cls = CLASSES[r.cls];
    if (!cls || !CARACT_OK.has(r.caract)) continue;
    segs.push({ id: r.id, name: r.nom ?? "", cls, rond: r.caract === "Carrefour giratoire", pts: gpkgLine(r.geom), civ: [new Set(), new Set()] });
  }

  // 3. Rattachement : le lien du RQA (segment et côté) d'abord ; sinon le segment le plus proche à
  // moins de SNAP_M, du côté où se trouve l'adresse. Cases de 2·SNAP_M, pièces échantillonnées tous les
  // SNAP_M / 2 : une adresse à moins de SNAP_M d'une pièce est à moins de 1,25·SNAP_M d'un échantillon,
  // donc dans une case voisine.
  const pieces = new Grille<[number, number]>(2 * SNAP_M);
  segs.forEach((s, i) => {
    for (let k = 1; k < s.pts.length; k++) {
      const [a, b] = [s.pts[k - 1], s.pts[k]];
      const pas = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (SNAP_M / 2)));
      const vus = new Set<string>();
      for (let t = 0; t <= pas; t++) {
        const x = a[0] + ((b[0] - a[0]) * t) / pas;
        const y = a[1] + ((b[1] - a[1]) * t) / pas;
        const key = `${Math.floor(x / (2 * SNAP_M))},${Math.floor(y / (2 * SNAP_M))}`;
        if (!vus.has(key)) vus.add(key), pieces.add(x, y, [i, k]);
      }
    }
  });
  /** Segment permis le plus proche à moins de SNAP_M et côté (0 gauche, 1 droite), ou null. */
  const accroche = (p: [number, number], permis: (i: number) => boolean): Attache | null => {
    let best: [number, number, number] = [Infinity, -1, 0];
    for (const [i, k] of pieces.near(p[0], p[1])) {
      if (!permis(i)) continue;
      const [d, cross] = projete(p, segs[i].pts[k - 1], segs[i].pts[k]);
      if (d < best[0]) best = [d, i, cross];
    }
    return best[0] <= SNAP_M ? { seg: best[1], cote: best[2] > 0 ? 0 : 1, via: "rayon" } : null;
  };
  /** Distance (m) de p au segment i et côté géométrique. */
  const mesure = (p: [number, number], i: number): [number, 0 | 1] => {
    let best: [number, number] = [Infinity, 0];
    for (let k = 1; k < segs[i].pts.length; k++) {
      const [d, cross] = projete(p, segs[i].pts[k - 1], segs[i].pts[k]);
      if (d < best[0]) best = [d, cross];
    }
    return [best[0], best[1] > 0 ? 0 : 1];
  };
  const parId = new Map(segs.map((s, i) => [s.id, i]));
  const stats = { liens: 0, lien: 0, lienLoin: 0, lienCoteGeo: 0, rayon: 0, ecartees: 0 };
  const parAdresse = new Grille<[number, number]>(LOIN_M);
  const attaches: (Attache | null)[] = adresses.map((ad) => {
    parAdresse.add(ad.p[0], ad.p[1], ad.p);
    const i = ad.idrte ? parId.get(ad.idrte) : undefined;
    if (i !== undefined && (ad.cote === "G" || ad.cote === "D")) {
      const cote = ad.cote === "G" ? 0 : 1;
      stats.liens++;
      const [d, geo] = mesure(ad.p, i);
      if (d > SNAP_M) stats.lienLoin++;
      if (geo === cote) stats.lienCoteGeo++;
      return { seg: i, cote, via: "lien" };
    }
    return accroche(ad.p, () => true);
  });
  const remplir = () => {
    for (const s of segs) s.civ[0].clear(), s.civ[1].clear();
    attaches.forEach((t, k) => t && segs[t.seg].civ[t.cote].add(`${adresses[k].seqodo}|${adresses[k].num}|${adresses[k].suf}`));
  };
  remplir();

  // 4. Nœuds : extrémités communes (au décimètre près)
  const cleNoeud = new Map<string, number>();
  const posNoeud: [number, number][] = [];
  const noeud = (p: [number, number]) => {
    const k = `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
    let n = cleNoeud.get(k);
    if (n === undefined) cleNoeud.set(k, (n = posNoeud.length)), posNoeud.push(p);
    return n;
  };
  const ends = segs.map((s) => [noeud(s.pts[0]), noeud(s.pts[s.pts.length - 1])] as [number, number]);

  // 5. Sens des giratoires : antihoraire autour du centre de leur anneau
  const oneway = segs.map(() => 0 as 0 | 1 | -1);
  const parent = new Map<number, number>();
  const racine = (n: number): number => {
    while ((parent.get(n) ?? n) !== n) n = parent.get(n)!;
    return n;
  };
  segs.forEach((s, i) => s.rond && parent.set(racine(ends[i][0]), racine(ends[i][1])));
  const anneaux = new Map<number, number[]>();
  segs.forEach((s, i) => s.rond && anneaux.set(racine(ends[i][0]), [...(anneaux.get(racine(ends[i][0])) ?? []), i]));
  for (const membres of anneaux.values()) {
    const pts = membres.flatMap((i) => segs[i].pts);
    const cx = pts.reduce((v, p) => v + p[0], 0) / pts.length;
    const cy = pts.reduce((v, p) => v + p[1], 0) / pts.length;
    for (const i of membres) {
      let aire = 0;
      const q = segs[i].pts;
      for (let k = 1; k < q.length; k++) aire += (q[k - 1][0] - cx) * (q[k][1] - cy) - (q[k][0] - cx) * (q[k - 1][1] - cy);
      oneway[i] = aire > 0 ? 1 : -1;
    }
  }

  // 6. Périmètre : segments qui portent des adresses, et liens utiles entre eux
  const aAdresses = (i: number) => segs[i].civ[0].size + segs[i].civ[1].size > 0;
  const pres = (s: Seg) => s.pts.some((p) => parAdresse.near(p[0], p[1]).some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) <= LOIN_M));
  const garde = segs.map((s, i) => ends[i][0] !== ends[i][1] && (aAdresses(i) || pres(s)));
  // retire, tant qu'il y en a, les culs-de-sac sans adresse
  for (let change = true; change; ) {
    change = false;
    const deg = new Int32Array(posNoeud.length);
    segs.forEach((_, i) => garde[i] && (deg[ends[i][0]]++, deg[ends[i][1]]++));
    segs.forEach((_, i) => {
      if (garde[i] && !aAdresses(i) && (deg[ends[i][0]] === 1 || deg[ends[i][1]] === 1)) (garde[i] = false), (change = true);
    });
  }
  // plus grande composante fortement connexe (en bacs), sens des giratoires compris
  const comp = composantes(posNoeud.length, segs.map((_, i) => i).filter((i) => garde[i]), ends, oneway);
  const poids = new Map<number, number>();
  segs.forEach((s, i) => garde[i] && comp[ends[i][0]] === comp[ends[i][1]] && poids.set(comp[ends[i][0]], (poids.get(comp[ends[i][0]]) ?? 0) + s.civ[0].size + s.civ[1].size));
  const meilleure = [...poids].sort((a, b) => b[1] - a[1])[0][0];
  const finaux = segs.map((_, i) => i).filter((i) => garde[i] && comp[ends[i][0]] === meilleure && comp[ends[i][1]] === meilleure);
  // une adresse rattachée hors du réseau retenu va au segment retenu le plus proche à moins de SNAP_M
  const retenus = new Set(finaux);
  for (let k = 0; k < attaches.length; k++) {
    const t = attaches[k];
    if (t && !retenus.has(t.seg)) attaches[k] = accroche(adresses[k].p, (i) => retenus.has(i));
  }
  remplir();
  for (const t of attaches) {
    if (!t) stats.ecartees++;
    else if (!retenus.has(t.seg)) throw new Error("Adresse rattachée hors du réseau retenu");
    else if (t.via === "lien") stats.lien++;
    else stats.rayon++;
  }

  // 7. Sortie compacte
  const index = new Map<number, number>();
  const nodes: [number, number][] = [];
  const idx = (n: number) => {
    let v = index.get(n);
    if (v === undefined) {
      const [lng, lat] = mtqToLngLat(...posNoeud[n]);
      index.set(n, (v = nodes.length));
      nodes.push([arrondi(lng), arrondi(lat)]);
    }
    return v;
  };
  const edges: RawEdge[] = finaux.map((i) => {
    const s = segs[i];
    const [a, b] = [idx(ends[i][0]), idx(ends[i][1])];
    const geom: [number, number][] = [nodes[a]];
    for (const p of s.pts.slice(1, -1)) {
      const [lng, lat] = mtqToLngLat(...p);
      const q: [number, number] = [arrondi(lng), arrondi(lat)];
      const last = geom[geom.length - 1];
      if (q[0] !== last[0] || q[1] !== last[1]) geom.push(q);
    }
    geom.push(nodes[b]);
    let lenM = 0;
    for (let k = 1; k < s.pts.length; k++) lenM += Math.hypot(s.pts[k][0] - s.pts[k - 1][0], s.pts[k][1] - s.pts[k - 1][1]);
    const civ: [number, number] = [s.civ[0].size, s.civ[1].size];
    return {
      id: s.id,
      a,
      b,
      name: s.name,
      cls: s.cls,
      oneway: oneway[i],
      lenM: +lenM.toFixed(1),
      geom,
      bins: [Math.round(civ[0] / CIVIQUES_PAR_BAC), Math.round(civ[1] / CIVIQUES_PAR_BAC)],
      civ,
    };
  });

  const extractedAt = new Date().toISOString().slice(0, 10);
  const out: RawRues = { nodes, edges, extractedAt };
  mkdirSync("data/collecte", { recursive: true });
  writeFileSync("data/collecte/rues.json", JSON.stringify(out));

  const civ = edges.reduce((v, e) => v + e.civ[0] + e.civ[1], 0);
  const bins = edges.reduce((v, e) => v + e.bins[0] + e.bins[1], 0);
  const parCls = (c: StreetClass) => edges.filter((e) => e.cls === c).length;
  const bilan = {
    adresses: adresses.length,
    parLien: stats.lien,
    liensLus: stats.liens,
    lienAPlusDe40m: stats.lienLoin,
    lienCoteGeometriqueConcorde: stats.lienCoteGeo,
    parRayon: stats.rayon,
    ecartees: stats.ecartees,
    civiquesDistincts: civ,
    segmentsCandidats: segs.length,
    segmentsEcartes: segs.length - retenus.size,
    aretes: edges.length,
    noeuds: nodes.length,
    local: parCls("local"),
    collectrice: parCls("collectrice"),
    artere: parCls("artere"),
    giratoires: edges.filter((e) => e.oneway !== 0).length,
    bacs: bins,
    km: +(edges.reduce((v, e) => v + e.lenM, 0) / 1000).toFixed(1),
    octets: statSync("data/collecte/rues.json").size,
  };
  console.log(bilan);

  writeFileSync(
    "data/collecte/SOURCE.md",
    `# Source des données de la collecte

## Réseau routier (réel)

- **Jeu de données** : AQréseau (gamme Adresses Québec), ministère des Ressources naturelles et des Forêts
- **Page** : ${AQRESEAU_PAGE}
- **Fichier téléchargé** : ${AQRESEAU_URL} (table \`AQ_ROUTES\`, version ${aqVersion})
- **Licence** : CC-BY 4.0 (attribution : « Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »)
- **Extraction** : ${extractedAt}, par \`npm run collecte:data\` (archives gardées hors du dépôt, dans \`COLLECTE_CACHE\`)
- **Champs conservés** : \`IdRte\` (identifiant du segment), \`NomRte\` (nom de la rue), \`ClsRte\` (classe de route), \`CaractRte\` (caractéristique), géométrie (MTQ Lambert, EPSG:3798, sur NAD83), reprojetée en longitude et latitude NAD83, prises telles quelles pour du WGS84 (les deux diffèrent de moins de 2 m à Trois-Rivières, sans effet à 5 décimales près), puis arrondie à 5 décimales.
- **Classes** : Locale et accès aux ressources → \`local\` ; Collectrice municipale, Collectrice, Collectrice de transit → \`collectrice\` ; Artère, Régionale, Nationale → \`artere\`. Les autoroutes et leurs bretelles sont écartées (aucune adresse, aucun bac à y ramasser), comme les rues piétonnes, les segments sans classe, les voies de desserte, les routes fermées, projetées, privées et les autres aménagements spéciaux.
- **Sens uniques** : AQréseau ne porte pas le sens de circulation. Toutes les rues sont donc à double sens, sauf les carrefours giratoires, parcourus dans le sens antihoraire (déduit de leur géométrie).
- **Périmètre** : segments qui portent des adresses de Trois-Rivières (code municipal ${CODE_MUN}), segments à moins de ${LOIN_M} m d'une de ces adresses qui les relient, sans les culs-de-sac sans adresse, puis la plus grande composante fortement connexe.
- **Résultat** : ${edges.length} arêtes (${bilan.local} locales, ${bilan.collectrice} collectrices, ${bilan.artere} artères ; ${bilan.giratoires} dans des giratoires), ${nodes.length} nœuds, ${bilan.km} km.

## Adresses (réelles) et bacs par côté de rue (estimation, simulation)

- **Jeu de données** : Référentiel québécois des adresses (RQA), ministère des Ressources naturelles et des Forêts
- **Page** : ${RQA_PAGE}
- **Fichier téléchargé** : ${RQA_URL} (table \`RQA\`, diffusion du ${rqaVersion})
- **Licence** : CC-BY 4.0 (attribution : « Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »)
- **Champs lus** : \`code_municipalite\` (${CODE_MUN}), \`etat\` (« Certifiée »), \`date_fin\` (vide), \`seqodo\` (rue), \`numero_municipal\` et \`numero_municipal_suffixe\` (numéro civique), \`identifiant_reseau_routier\` et \`cote_route\` (segment et côté), \`longitude\` et \`latitude\` (NAD83, prises pour du WGS84 comme le réseau). Aucun champ n'est conservé dans les données servies, seulement des comptes par côté de rue.
- **Rattachement** : chaque adresse va d'abord au segment et au côté que le RQA lui donne (\`identifiant_reseau_routier\`, \`cote_route\` : G gauche, D droite, dans le sens de numérisation du segment) : ${bilan.parLien} adresses sur ${bilan.adresses}. Quand ce lien manque ou vise un segment hors du réseau retenu, l'adresse va au segment retenu le plus proche à moins de ${SNAP_M} m, du côté où elle se trouve : ${bilan.parRayon} adresses. Les ${bilan.ecartees} autres sont écartées. Contrôle : sur ${bilan.liensLus} liens lus, le côté du RQA est aussi le côté géométrique de l'adresse dans ${bilan.lienCoteGeometriqueConcorde} cas ; ${bilan.lienAPlusDe40m} de ces adresses sont à plus de ${SNAP_M} m de leur segment (retrait, grand terrain) et comptent quand même.
- **Bacs (simulation)** : les bacs par côté sont une **estimation** tirée des points d'adresse du RQA, et non des tranches d'adresses d'AQréseau (qui n'en porte pas). Nombre de numéros civiques distincts du côté (rue, numéro, suffixe ; les logements d'un même numéro comptent pour un), divisé par ${String(CIVIQUES_PAR_BAC).replace(".", ",")} pour les immeubles à plusieurs logements qui partagent des bacs, puis arrondi. Une artère n'a de bacs que du côté où elle porte des adresses.
- **Résultat** : ${bilan.civiquesDistincts} numéros civiques distincts rattachés au réseau retenu ; ${bilan.bacs} bacs estimés.
`,
  );
}

/** Composantes fortement connexes (Kosaraju itératif) ; rend l'étiquette de chaque nœud. */
function composantes(n: number, arcs: number[], ends: [number, number][], oneway: (0 | 1 | -1)[]): Int32Array {
  const succ: number[][] = Array.from({ length: n }, () => []);
  const pred: number[][] = Array.from({ length: n }, () => []);
  for (const i of arcs) {
    const [a, b] = ends[i];
    if (oneway[i] !== -1) succ[a].push(b), pred[b].push(a);
    if (oneway[i] !== 1) succ[b].push(a), pred[a].push(b);
  }
  const ordre: number[] = [];
  const vu = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (vu[s] || succ[s].length === 0) continue;
    const pile: [number, number][] = [[s, 0]];
    vu[s] = 1;
    while (pile.length) {
      const top = pile[pile.length - 1];
      if (top[1] < succ[top[0]].length) {
        const v = succ[top[0]][top[1]++];
        if (!vu[v]) (vu[v] = 1), pile.push([v, 0]);
      } else ordre.push(pile.pop()![0]);
    }
  }
  const comp = new Int32Array(n).fill(-1);
  let c = 0;
  for (let k = ordre.length - 1; k >= 0; k--) {
    const s = ordre[k];
    if (comp[s] >= 0) continue;
    const pile = [s];
    comp[s] = c;
    while (pile.length) for (const v of pred[pile.pop()!]) if (comp[v] < 0) (comp[v] = c), pile.push(v);
    c++;
  }
  return comp;
}

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi"];
const TITRE_SECTEURS = "## Secteurs et tournées (simulation)";

/**
 * Étape « secteurs » : partage les rues résidentielles en jeux de jours et tournées, rattache les sites
 * simulés au réseau et écrit tournees.json. L'étape « tournees » y ajoute, par tournée, le parcours
 * planifié et l'historique.
 */
async function secteurs() {
  const raw = JSON.parse(readFileSync("data/collecte/rues.json", "utf8")) as RawRues;
  const g = decodeGraph(raw);
  const bins = (edges: number[]) => edges.reduce((v, e) => v + g.edges[e].bins[0] + g.edges[e].bins[1], 0);
  const km = (edges: number[]) => +(edges.reduce((v, e) => v + g.edges[e].lenM, 0) / 1000).toFixed(1);
  const site = (s: { name: string; lngLat: [number, number] }) => {
    const node = nearestNode(g, s.lngLat);
    return { name: s.name, node, lngLat: g.nodes[node] };
  };
  /** Morceaux d'une tournée : ses rues, reliées entre elles par les rues sans bacs. */
  const morceaux = (edges: number[]) => {
    const parent = new Map<number, number>();
    const racine = (n: number): number => {
      while ((parent.get(n) ?? n) !== n) n = parent.get(n)!;
      return n;
    };
    const lie = (a: number, b: number) => parent.set(racine(a), racine(b));
    for (const e of edges) lie(g.edges[e].a, g.edges[e].b);
    g.edges.forEach((e) => e.bins[0] + e.bins[1] === 0 && lie(e.a, e.b));
    return new Set(edges.map((e) => racine(g.edges[e].a))).size;
  };
  const sets = daySets(g);
  const sites = { depot: site(SITES.depot), dump: site(SITES.dump) };
  const out = {
    version: 1,
    rues: { extractedAt: raw.extractedAt, edges: raw.edges.length },
    sites,
    daySets: sets.map((s) => {
      const truck = COSTS.truck[s.stream];
      return {
        day: s.day,
        label: JOURS[s.day],
        stream: s.stream,
        parity: s.parity,
        truck,
        tours: s.tours.map((t) => ({
          id: t.id,
          bins: bins(t.edges),
          km: km(t.edges),
          serviceMin: Math.round(t.edges.reduce((v, e) => v + serviceEstimate(g, e, truck), 0) / 60),
          edges: t.edges,
        })),
      };
    }),
  };
  writeFileSync("data/collecte/tournees.json", JSON.stringify(out));
  const pieces = sets.flatMap((s) => s.tours.map((t) => morceaux(t.edges)));
  const entieres = pieces.filter((p) => p === 1).length;

  const fr = (v: number, d = 1) => v.toFixed(d).replace(".", ",");
  const plage = (l: number[], d = 1) => `${fr(Math.min(...l), d)} à ${fr(Math.max(...l), d)}`;
  const lignes = out.daySets.map((s) => {
    const t = s.tours.map((x) => x.serviceMin);
    const moyenne = t.reduce((v, x) => v + x, 0) / t.length;
    const ecart = Math.max(...t.map((x) => Math.abs(x - moyenne) / moyenne));
    // durée du parcours planifié simulé (de proche en proche, vidages compris)
    const heures = s.tours.map((x) => {
      const r = cityRoute(g, requiredArcs(g, x.edges, s.truck), { truck: s.truck, avoidLeft: false, capacity: COSTS.capacity[s.stream], depot: sites.depot.node, dump: sites.dump.node });
      return r.seconds / 3600;
    });
    const semaine = s.parity === null ? "toutes" : s.parity === 0 ? "paires" : "impaires";
    return `| ${s.label} | ${s.stream} | ${semaine} | ${s.tours.length} | ${plage(s.tours.map((x) => x.bins), 0)} | ${plage(t.map((x) => x / 60))} h | ${fr(ecart * 100)} % | ${plage(s.tours.map((x) => x.km))} | ${plage(heures)} h |`;
  });
  console.log(lignes.join("\n"));
  console.log({ tournees: pieces.length, dUnSeulTenant: entieres, morceauxMax: Math.max(...pieces), octets: statSync("data/collecte/tournees.json").size });
  const source = readFileSync("data/collecte/SOURCE.md", "utf8");
  const debut = source.indexOf(TITRE_SECTEURS);
  writeFileSync(
    "data/collecte/SOURCE.md",
    `${(debut >= 0 ? source.slice(0, debut) : source).trimEnd()}

${TITRE_SECTEURS}

- **Fichier** : \`tournees.json\`, produit par \`npm run collecte:data -- secteurs\` à partir de \`rues.json\` (extraction du ${raw.extractedAt}).
- **Jeux de jours** : les rues résidentielles (celles qui ont des bacs) sont partagées en ${COSTS.daySets} régions, une par jour de lundi à vendredi, d'ouest en est. Chaque région est partagée en ${COSTS.fleet.ordures} tournées d'ordures (chargement arrière, chaque semaine). Pour le recyclage (bras automatisé, aux deux semaines), elle est coupée en deux moitiés, semaines paires et impaires (compte continu des semaines depuis le lundi 1er janvier 2024), chacune partagée en ${COSTS.fleet.recyclage} tournées. La fin de semaine reprend lundi et mardi.
- **Partage** : croissance de régions équilibrée depuis des germes éloignés par le réseau, appliquée récursivement, sur le temps de service estimé (bacs × temps d'arrêt, plus les passages qui servent à ${COSTS.serviceKmh} km/h) ; chaque tournée est à ±15 % de la moyenne de son jeu, et les tournées rurales ont donc moins de bacs. ${entieres} tournées sur ${pieces.length} sont d'un seul tenant par leurs rues et les rues sans bacs${entieres === pieces.length ? "" : pieces.length - entieres === 1 ? ` ; l'autre compte ${Math.max(...pieces)} morceaux, reliés par les rues d'une tournée voisine` : ` ; les autres comptent au plus ${Math.max(...pieces)} morceaux, reliés par les rues d'une tournée voisine`}.
- **Sites (simulés)** : « ${SITES.depot.name} » et « ${SITES.dump.name} », placés dans des zones industrielles plausibles et rattachés au nœud le plus proche. Ce ne sont pas les emplacements réels.

Durée planifiée : parcours de proche en proche (simulation du parcours de la Ville), roulage à vide, service, virages, trajets au site de dépôt et ${COSTS.unloadOnSiteSeconds / 60} min sur place compris.

| Jour | Matière | Semaines | Tournées | Bacs par tournée | Service estimé | Écart max. du service à la moyenne | Km de rues | Durée planifiée |
|---|---|---|---|---|---|---|---|---|
${lignes.join("\n")}
`,
  );
}

/** Milieu d'une géométrie [lng, lat], à mi-longueur (plan local). */
function milieu(geom: [number, number][]): [number, number] {
  const kx = Math.cos((geom[0][1] * Math.PI) / 180);
  const seg = (i: number) => Math.hypot((geom[i][0] - geom[i - 1][0]) * kx, geom[i][1] - geom[i - 1][1]);
  let reste = 0;
  for (let i = 1; i < geom.length; i++) reste += seg(i);
  reste /= 2;
  for (let i = 1; i < geom.length; i++) {
    const l = seg(i);
    if (reste <= l || i === geom.length - 1) {
      const u = l > 0 ? Math.min(1, reste / l) : 0;
      return [geom[i - 1][0] + (geom[i][0] - geom[i - 1][0]) * u, geom[i - 1][1] + (geom[i][1] - geom[i - 1][1]) * u];
    }
    reste -= l;
  }
  return geom[0];
}

/**
 * Étape « zones » : la zone de stationnement de nuit (data/territoire/stationnement-nuit.json) qui
 * contient le milieu de chaque arête, écrite dans rues.json (`zone`, null hors des zones). Elle sert au
 * ralentissement de la collecte après une nuit de neige ; calculée ici, jamais à l'exécution.
 */
async function zones() {
  const raw = JSON.parse(readFileSync("data/collecte/rues.json", "utf8")) as RawRues;
  const polys = (JSON.parse(readFileSync("data/territoire/stationnement-nuit.json", "utf8")) as { zones: Zone[] }).zones;
  const comptes: Record<string, number> = { A: 0, B: 0, C: 0, aucune: 0 };
  for (const e of raw.edges) {
    const m = milieu(e.geom);
    e.zone = polys.find((z) => pointInPolygon(m, z.polygon))?.id ?? null;
    comptes[e.zone ?? "aucune"]++;
  }
  writeFileSync("data/collecte/rues.json", JSON.stringify(raw));
  console.log({ zones: comptes });
}

const TITRE_TOURNEES = "## Exécutions, historique et résumé (simulation)";
const H = 3_600_000;
/** Délai entre le passage du camion et la décision de retour sur un bac oublié, dans l'historique. */
const RETOUR_APRES_MIN = 15;
/** Semaine de calcul : n'importe laquelle (sans neige, les totaux ne dépendent pas de la date) ; celle de SCENARIO_DAY. */
const SEMAINE_CALCUL = weekStartOf(SCENARIO_DAY);

/** Départ (7 h) du jour `day` (0 lundi … 4 vendredi) de la semaine qui commence le lundi `w`. */
const depart = (w: number, day: number) => atHour(dayStartOf(w + (day * 24 + 12) * H), DAY_TIMES.collecteStart);

/** Fin du passage prévu sur le côté d'un bac (« tournée:arête:côté »), voir `passLeg`. */
const passage = (run: Run, bin: string): number => passLeg(run, bin)!.t1;

/** Départ vers le site de dépôt de chaque vidage (le premier pas à vide après le dernier passage qui sert) et fin du vidage. */
function vidages(run: Run): [number, number][] {
  const out: [number, number][] = [];
  run.legs.forEach((l, h) => {
    if (l.halt !== "vidage") return;
    let j = h;
    while (j > 0 && !run.legs[j - 1].serving && !run.legs[j - 1].halt) j--;
    out.push([run.legs[j].t0, l.t1]);
  });
  return out;
}

const totaux = (t: RunTotals): WeekTotals => ({
  km: +t.km.toFixed(2),
  deadKm: +t.deadKm.toFixed(2),
  seconds: Math.round(t.seconds),
  dumps: t.dumps,
  bins: t.bins,
  litres: +t.litres.toFixed(1),
  co2: +t.co2.toFixed(1),
});

/** Parties non vides d'une liste de zones, dans l'ordre A, B, C. */
const parties = (zs: ZoneId[]): ZoneId[][] => zs.reduce<ZoneId[][]>((acc, z) => [...acc, ...acc.map((p) => [...p, z]), [z]], []).sort((a, b) => a.length - b.length || a.join("").localeCompare(b.join("")));

/**
 * Étape « tournees » : pour chaque tournée de tournees.json, le parcours planifié de la Ville
 * (`cityRoute`, étapes compactes) et les 8 cases de la rotation des aléas (décision C5 ; recyclage :
 * les 4 cases de sa parité) : dans tournees.json, l'exécution passée (sans neige, chaque bac oublié
 * ayant eu son retour en chemin, décidé 15 min après le passage) ; dans resume.json, l'exécution sans
 * retour, sans neige et avec la neige de chaque combinaison de zones qui touche la tournée.
 */
async function tournees() {
  const raw = JSON.parse(readFileSync("data/collecte/rues.json", "utf8")) as RawRues;
  if (raw.edges.some((e) => e.zone === undefined)) throw new Error("rues.json sans zones : lancer d'abord l'étape « zones »");
  const g = decodeGraph(raw);
  const data = JSON.parse(readFileSync("data/collecte/tournees.json", "utf8")) as TourneesData;
  // champs d'une version antérieure de l'étape (semaine de démo fixe)
  for (const set of data.daySets) {
    delete (set as { weekStart?: number }).weekStart;
    for (const t of set.tours) delete (t as { weeks?: unknown }).weeks;
  }
  const none = { slowZones: null, returns: [] };
  const resume: ResumeData = { version: 2, daySets: [] };
  const ecarts: number[] = [];
  /** écarts des exécutions sans panne (C14) : les bornes de C5 valent pour elles */
  const ecartsSansPanne: number[] = [];
  const durees: number[] = [];

  for (const set of data.daySets) {
    const start = depart(SEMAINE_CALCUL, set.day);
    const min = (t: number) => +(420 + (t - start) / 60_000).toFixed(1);
    const cases = Array.from({ length: ROTATION }, (_, k) => k).filter((k) => set.parity === null || k % 2 === set.parity);
    const resumeTours: ResumeData["daySets"][number]["tours"] = [];
    for (const tour of set.tours) {
      const r = cityRoute(g, requiredArcs(g, tour.edges, set.truck), { truck: set.truck, avoidLeft: false, capacity: COSTS.capacity[set.stream], depot: data.sites.depot.node, dump: data.sites.dump.node });
      const route: TourRoute = { tourId: tour.id, stream: set.stream, steps: r.steps, dumpAt: r.dumpAt };
      tour.route = { steps: packSteps(r.steps), dumpAt: r.dumpAt, km: +r.km.toFixed(2), deadKm: +r.deadKm.toFixed(2), seconds: Math.round(r.seconds), dumps: r.dumps, leftTurns: r.leftTurns, uTurns: r.uTurns };
      const runs = new Map(cases.map((k) => [k, simulateRun(g, route, start, slotSeed(tour.id, k), none)]));
      // parcours nominal, sans aléa (C6) : la graine n'y change rien
      const nominal = (slowZones: ZoneId[] | null) => simulateRun(g, route, start, 0, { slowZones, returns: [], hazards: false });
      const nominalEnd = nominal(null).end;
      // zones dont la neige change quelque chose à la tournée (sur une case au moins, ou au parcours nominal)
      const snowZones = ZONES.filter((z) => nominal([z]).end !== nominalEnd || cases.some((k) => simulateRun(g, route, start, slotSeed(tour.id, k), { slowZones: [z], returns: [] }).end !== runs.get(k)!.end));
      const nominalSnow = Object.fromEntries(parties(snowZones).map((zs) => [zs.join(""), min(nominal(zs).end)]));

      tour.slots = Array.from({ length: ROTATION }, (_, k): TourSlot | null => {
        const sans = runs.get(k);
        if (!sans) return null;
        // retour décidé 15 min après le passage, au plus tard au départ du dernier vidage, à la minute : fait en chemin
        const dernier = vidages(sans).at(-1)![0];
        const returns = sans.forgotten.map((bin) => ({ bin, at: Math.floor(Math.min(passage(sans, bin) + RETOUR_APRES_MIN * 60_000, dernier) / 60_000) * 60_000 }));
        const run = simulateRun(g, route, start, slotSeed(tour.id, k), { slowZones: null, returns });
        // écart au plan nominal, pause prévue comprise (C12)
        ecarts.push((run.totals.seconds - (nominalEnd - start) / 1000) / 60);
        if (!run.breakdown) ecartsSansPanne.push(ecarts[ecarts.length - 1]);
        durees.push(run.totals.seconds / 3600);
        return { returns: returns.map((x) => ({ bin: x.bin, atMin: min(x.at) })), totals: totaux(run.totals) };
      });

      const times = (run: Run): ResumeTimes => ({
        endMin: min(run.end),
        dumps: vidages(run).map(([a, b]): [number, number] => [min(a), min(b)]),
        passMin: run.forgotten.map((id) => min(passage(run, id))),
        ...(run.breakdown && { breakdown: [min(run.breakdown[0]), min(run.breakdown[1])] as [number, number] }),
      });
      resumeTours.push({
        id: tour.id,
        snowZones,
        slots: Array.from({ length: ROTATION }, (_, k): ResumeSlot | null => {
          const run = runs.get(k);
          if (!run) return null;
          const seed = slotSeed(tour.id, k);
          const base = times(run);
          return {
            plannedStartMin: 420,
            plannedEndMin: base.endMin,
            hazards: {
              forgotten: run.forgotten,
              blockedEdge: run.blocked[0] ?? null,
              closure: run.closure && [min(run.closure[0]), min(run.closure[1])],
              bins: run.forgotten.map((id, i) => {
                const avec = simulateRun(g, route, start, seed, { slowZones: null, returns: [{ bin: id, at: passage(run, id) }] });
                return { id, street: g.edges[Number(id.split(":")[1])].name, passMin: base.passMin[i], returnMin: +((avec.totals.seconds - run.totals.seconds) / 60).toFixed(1) };
              }),
              ...(base.breakdown && { breakdown: base.breakdown }),
            },
            dumps: base.dumps,
            snow: Object.fromEntries(parties(snowZones).map((zs) => [zs.join(""), times(simulateRun(g, route, start, seed, { slowZones: zs, returns: [] }))])),
            nominalEndMin: min(nominalEnd),
            nominalSnow,
          };
        }),
      });
    }
    resume.daySets.push({ day: set.day, stream: set.stream, parity: set.parity, tours: resumeTours });
  }

  writeFileSync("data/collecte/tournees.json", JSON.stringify(data));
  writeFileSync("data/collecte/resume.json", JSON.stringify(resume));

  // contrôles et documentation
  const fr = (v: number, d = 1) => v.toFixed(d).replace(".", ",");
  const plage = (l: number[], d = 1) => `${fr(Math.min(...l), d)} à ${fr(Math.max(...l), d)}`;
  const mediane = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
  const lignes = data.daySets.map((s, k) => {
    const semaine = s.parity === null ? "toutes" : s.parity === 0 ? "paires" : "impaires";
    const slots = s.tours.flatMap((t) => t.slots.filter((x): x is TourSlot => x !== null).map((x) => ({ x, planned: t.route.seconds + COSTS.pause.seconds })));
    const neige = resume.daySets[k].tours.flatMap((t) => t.slots.filter((x): x is ResumeSlot => x !== null).map((x) => (x.snow[t.snowZones.join("")]?.endMin ?? x.plannedEndMin) - x.plannedEndMin));
    return `| ${s.label} | ${s.stream} | ${semaine} | ${plage(slots.map((v) => v.x.totals.seconds / 3600))} h | ${plage(slots.map((v) => (v.x.totals.seconds - v.planned) / 60), 0)} min | ${plage(neige, 0)} min | ${plage(slots.map((v) => v.x.totals.co2), 0)} kg |`;
  });
  console.log(lignes.join("\n"));
  const nominaux = resume.daySets.flatMap((d) => d.tours.flatMap((t) => t.slots.filter((x): x is ResumeSlot => x !== null)));
  const retards = (100 * nominaux.filter((x) => x.plannedEndMin - x.nominalEndMin > COSTS.lateAlertMinutes).length) / nominaux.length;
  const pannes = nominaux.filter((x) => x.hazards.breakdown);
  const retardsSansPanne = nominaux.filter((x) => !x.hazards.breakdown && x.plannedEndMin - x.nominalEndMin > COSTS.lateAlertMinutes).length;
  const stats = {
    retardsPct: +retards.toFixed(1),
    pannes: pannes.length,
    pannesPct: +((100 * pannes.length) / nominaux.length).toFixed(1),
    ecartMedianMin: +mediane(ecarts).toFixed(1),
    ecartMaxMin: +Math.max(...ecarts).toFixed(1),
    ecartMaxSansPanneMin: +Math.max(...ecartsSansPanne).toFixed(1),
    ecartMinMin: +Math.min(...ecarts).toFixed(1),
    dureeMaxH: +Math.max(...durees).toFixed(2),
    executions: ecarts.length,
  };
  // matinée de démo documentée (preuves, vidéo) : mardi de SCENARIO_DAY, sa case, neige de la nuit dans toutes les zones de la tournée
  const caseDemo = weekSlot(SCENARIO_DAY);
  // à la minute entamée, comme les heures de l'interface (« depuis 9 h 20 »)
  const hm = (m: number) => `${Math.floor(m / 60)} h ${String(Math.floor(m % 60)).padStart(2, "0")}`;
  const demo = resume.daySets
    .filter((d) => d.day === 1)
    .flatMap((d) => d.tours.map((t) => ({ id: t.id, x: t.slots[caseDemo], key: t.snowZones.join("") })))
    .filter((t) => t.x?.hazards.breakdown)
    .map(({ id, x, key }) => {
      const [a, b] = (key ? x!.snow[key].breakdown : x!.hazards.breakdown)!;
      return `\`${id}\` en panne de ${hm(a)} à ${hm(b)} (${Math.round(b - a)} min)`;
    });
  const taille = (f: string) => statSync(`data/collecte/${f}`).size;
  console.log({ ...stats, demo, tourneesOctets: taille("tournees.json"), resumeOctets: taille("resume.json") });
  const source = readFileSync("data/collecte/SOURCE.md", "utf8");
  const debut = source.indexOf(TITRE_TOURNEES);
  writeFileSync(
    "data/collecte/SOURCE.md",
    `${(debut >= 0 ? source.slice(0, debut) : source).trimEnd()}

${TITRE_TOURNEES}

- **Fichiers** : \`tournees.json\` (parcours et historique, ajoutés à chaque tournée) et \`resume.json\`, produits par \`npm run collecte:data -- tournees\` ; la zone de chaque arête vient de l'étape \`zones\`.
- **Zones de nuit** : chaque arête de \`rues.json\` porte la zone de stationnement de nuit (A, B, C, ou aucune) qui contient son milieu (\`data/territoire/stationnement-nuit.json\`, Ville de Trois-Rivières). Elle sert au ralentissement de la collecte après une nuit d'interdiction : vitesses × ${fr(COSTS.snow.speedFactor)} et temps d'arrêt × ${fr(COSTS.snow.stopFactor, 2)} dans les zones touchées, jusqu'à ${COSTS.snow.untilHour} h.
- **Parcours planifié (simulation)** : celui de la Ville, de proche en proche (\`cityRoute\`), en étapes compactes : (2 × arête + sens) × 4 + côté servi (0 aucun, 1 gauche, 2 droite, 3 les deux).
- **Exécution (simulation)** : le parcours roulé à partir de 7 h, avec des aléas tirés d'une graine par tournée et par case de rotation : 0 à 2 rues fermées pendant une même fenêtre de 2 h et contournées, 0 à 3 bacs oubliés, 5 à 25 % des rues (le plus souvent près de 5 %, quelques semaines chargées) ralenties de 5 à 15 %. Rarement, une panne (bris mécanique, décision C14) : ${stats.pannes} des ${nominaux.length} cases (${fr(stats.pannesPct)} %), un arrêt de ${HAZARDS.breakdown.minutes[0]} à ${HAZARDS.breakdown.minutes[1]} min (à la minute) au premier pas après ${Math.round(HAZARDS.breakdown.atShare[0] * 100)} à ${Math.round(HAZARDS.breakdown.atShare[1] * 100)} % de la durée du plan nominal, sans travail prévu accompli. La pause de ${COSTS.pause.seconds / 60} min est du travail prévu, pas un aléa : le plan la place à ${COSTS.pause.plannedAfterH} h 00 de tournée, l'équipe la prend entre 2 h 45 et 3 h 15 selon la semaine. Vidage : 12 min sur place.
- **Panne de la matinée de démo (choix délibéré)** : la panne est tirée de la graine de la case avec un sel à part (\`HAZARDS.breakdown.salt\` = ${HAZARDS.breakdown.salt}), sans toucher aux autres aléas. Ce sel a été choisi parmi les premiers qui donnent 3,5 à 7 % de cases en panne et une seule panne le mardi de la case ${caseDemo}, celle de la journée de démo documentée (mardi 24 novembre 2026, preuves et vidéo), commencée entre 8 h 20 et 9 h 40 sur une équipe d'ordures visible dans « Aujourd'hui » : ${demo.join(" ; ") || "aucune"}, avec la neige de la nuit. Le retard se déclare au début de la panne et dure jusqu'à la fin de la tournée.
- **Rotation des semaines** : on compte les semaines sans interruption depuis le lundi 1er janvier 2024 (heure locale), et la graine d'une semaine est celle de ce compte modulo ${ROTATION} ; la parité du recyclage est ce compte modulo 2. Un numéro de semaine ISO ferait se suivre deux semaines de même case au passage d'une année de 53 semaines (2026 en a 53). Les fichiers portent les ${ROTATION} cases (recyclage : les 4 de sa parité). La semaine en cours prend la case de la date réelle, et l'historique les semaines précédentes, avec des libellés relatifs (« cette semaine », « semaine dernière », « il y a 3 semaines »).
- **Historique** : chaque case, telle qu'elle s'est passée, sans neige : totaux (km, km à vide, durée, vidages, bacs, carburant et CO₂ estimés) et retours, chaque bac oublié ayant eu son retour en chemin, décidé ${RETOUR_APRES_MIN} min après le passage (au plus tard au départ du dernier vidage) et fait au point du parcours restant le plus proche du bac. Le client rejoue une semaine depuis le parcours, la graine et les retours.
- **Résumé** (\`resume.json\`) : pour chaque case, sans retour : départ et fin prévue (minutes depuis minuit), bacs oubliés (rue, passage, minutes qu'ajoute un retour), première rue fermée et sa fenêtre, fenêtres de vidage ; et les mêmes moments avec la neige de chaque combinaison des zones qui ralentissent la tournée. Plus la fin du parcours nominal, sans aucun aléa (ni ralentissement, ni fermeture, ni bac oublié), avec la pause de ${COSTS.pause.seconds / 60} min prévue à ${COSTS.pause.plannedAfterH} h 00 de tournée (décision C12), sans neige et avec chaque combinaison : c'est le plan du répartiteur, qui tient compte de la neige connue à 7 h ; une tournée est en retard quand la fin projetée de son exécution le dépasse de plus de ${COSTS.lateAlertMinutes} min (${fr(retards)} % des cases sans neige ni retour, ${retardsSansPanne ? `dont ${retardsSansPanne} sans panne` : "toutes sur une panne : les autres aléas d'une semaine restent sous ce seuil"}). Les alertes et l'accueil le lisent sans charger \`rues.json\`.
- **Identifiants des bacs oubliés** : « tournée:arête:côté » (par exemple \`mar-ord-7:5722:L\`), où l'arête est son **indice** dans \`rues.json\` (et non l'\`IdRte\` d'AQréseau) et le côté L (gauche) ou R (droite) dans le sens de l'arête, de a vers b. Régénérer \`rues.json\` change ces indices : \`tournees.json\` et \`resume.json\` doivent alors être régénérés avec lui (\`npm run collecte:data\`).
- **Carburant et CO₂ (estimation)** : ${fr(COSTS.fuel.litresPerKm, 2)} L par km roulé, plus ${fr(COSTS.fuel.litresPerHour)} L par heure de collecte, de vidage ou de pause ; ${fr(COSTS.co2KgPerLitre, 2)} kg de CO₂ par litre.
- **Écart de l'exécution au planifié** (plan nominal, pause prévue comprise ; ${stats.executions} exécutions de l'historique) : médiane ${fr(stats.ecartMedianMin)} min, de ${fr(stats.ecartMinMin)} à ${fr(stats.ecartMaxMin)} min ; sans panne, au plus ${fr(stats.ecartMaxSansPanneMin)} min ; exécution la plus longue ${fr(stats.dureeMaxH, 2)} h. Bornes de la décision C5 : médiane au plus 25 min, écart au plus 60 min, exécution au plus 9 h ; elles tiennent, sauf l'écart d'une exécution en panne, que la panne peut porter jusqu'à 60 + ${HAZARDS.breakdown.minutes[1]} min.

| Jour | Matière | Semaines | Durée exécutée (historique) | Écart au planifié | Neige de la nuit (toutes ses zones) | CO₂ par exécution |
|---|---|---|---|---|---|---|
${lignes.join("\n")}
`,
  );
}

const ETAPES: Record<string, () => Promise<void>> = { rues, zones, secteurs, tournees };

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
