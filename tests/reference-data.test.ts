import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { DATA_BUDGETS_GZIP } from "../src/lib/territoire/budgets";
import { decodeNetwork, type RawNetwork } from "../src/lib/aqueduc/network";
import type { RawRincage } from "../src/lib/aqueduc/rincageData";
import { addressLabel, formatMatricule, streetLabel, titleCase, unitAt, type EvaluationData, type SearchIndex } from "../src/lib/evaluation/data";
import { refFiles } from "../next.config";
import { refDataUrl } from "../src/lib/territoire/refDataUrl";
import { pointInPolygon } from "../src/lib/territoire/geo";
import { zoneIndex, zoneRings, zonesGeoJSON, type ZonageData } from "../src/lib/zonage/data";
import { REF_TOTALS } from "../src/lib/territoire/refTotals";
import { zoneBuilt, type ZoneBuiltData } from "../src/lib/zonage/usage";
import { getEvaluationData } from "../src/server/evaluation";
import { getZonageBuilt, getZonageData } from "../src/server/zonage";

const raw = (f: string) => readFileSync(new URL(`../data/${f}`, import.meta.url));
const read = <T>(f: string): T => JSON.parse(raw(f).toString("utf8")) as T;

const zonage = read<ZonageData>("zonage/zones.json");
const unites = read<EvaluationData>("evaluation/unites.json");
const recherche = read<SearchIndex>("evaluation/recherche.json");
const rincage = read<RawRincage>("aqueduc/rincage.json");
const net = decodeNetwork(read<RawNetwork>("aqueduc/trois-rivieres.json"));

const sixDecimales = (v: number) => v === +v.toFixed(6);

test("zonage : 1 600 à 1 700 zones aux codes uniques, 25 groupes d'usage", () => {
  assert.ok(zonage.zones.length >= 1600 && zonage.zones.length <= 1700, `${zonage.zones.length} zones`);
  assert.equal(new Set(zonage.zones.map((z) => z.code)).size, zonage.zones.length);
  assert.equal(zonage.groups.length, 25);
  for (const z of zonage.zones) {
    assert.ok(z.g >= 0 && z.g < zonage.groups.length, z.code);
    assert.match(z.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(z.q >= -1 && z.q < zonage.quartiers.length, z.code);
  }
  assert.equal(zoneIndex(zonage).get(zonage.zones[7].code), 7);
});

test("zonage : anneaux fermés d'au moins 4 points, 6 décimales au plus", () => {
  for (const z of zonage.zones) {
    assert.ok(z.rings.length >= 1, z.code);
    for (const ring of z.rings) {
      assert.ok(ring.length % 2 === 0 && ring.length >= 8, `${z.code} : ${ring.length / 2} points`);
      assert.deepEqual(ring.slice(-2), ring.slice(0, 2), `${z.code} : anneau ouvert`);
      for (const v of ring) assert.ok(sixDecimales(v), `${z.code} : ${v}`);
    }
    assert.ok(sixDecimales(z.lp[0]) && sixDecimales(z.lp[1]), z.code);
  }
});

test("zonage : point d'étiquette dans la zone, superficie positive", () => {
  for (const z of zonage.zones) {
    assert.ok(pointInPolygon(z.lp, zoneRings(z)), `${z.code} : étiquette hors de la zone`);
    assert.ok(z.area > 0, z.code);
  }
});

test("zonage : GeoJSON des zones, identifiant = indice", () => {
  const fc = zonesGeoJSON(zonage);
  assert.equal(fc.features.length, zonage.zones.length);
  const f = fc.features[3];
  assert.equal(f.id, 3);
  assert.deepEqual(f.properties, { i: 3, code: zonage.zones[3].code, g: zonage.groups[zonage.zones[3].g].code });
  assert.equal(f.geometry.type, "Polygon");
  assert.deepEqual(f.geometry.coordinates, zoneRings(zonage.zones[3]));
});

const COLONNES = ["mat", "x", "y", "cubf", "log", "vt", "vb", "vi", "an", "sup", "et", "zone", "q", "adr"] as const;

test("rôle : colonnes de même longueur, 40 000 à 90 000 unités", () => {
  const n = unites.n;
  assert.ok(n >= 40_000 && n <= 90_000, `${n} unités`);
  for (const k of COLONNES) assert.equal(unites[k].length, n, k);
  for (const k of ["x", "y", "cubf", "log", "vt", "vb", "vi", "an", "sup", "et", "zone", "q"] as const)
    assert.ok(unites[k].every((v) => Number.isInteger(v)), `${k} : entiers attendus`);
});

test("rôle : seulement les champs prévus (aucun propriétaire)", () => {
  assert.deepEqual(
    Object.keys(unites).sort(),
    ["v", "extractedAt", "source", "cubfLabels", "zones", "quartiers", "n", ...COLONNES].sort(),
  );
});

test("rôle : matricules de 18 chiffres, uniques", () => {
  assert.ok(unites.mat.every((m) => /^\d{18}$/.test(m)));
  assert.equal(new Set(unites.mat).size, unites.n);
});

test("rôle : points dans l'emprise des zones (+ 1 km), zone connue pour 95 % des unités", () => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const z of zonage.zones)
    for (let i = 0; i < z.rings[0].length; i += 2) {
      [x0, x1] = [Math.min(x0, z.rings[0][i]), Math.max(x1, z.rings[0][i])];
      [y0, y1] = [Math.min(y0, z.rings[0][i + 1]), Math.max(y1, z.rings[0][i + 1])];
    }
  const dLng = 1000 / (111_320 * Math.cos((46.35 * Math.PI) / 180));
  const dLat = 1000 / 111_320;
  for (let i = 0; i < unites.n; i++) {
    const [lng, lat] = unitAt(unites, i);
    assert.ok(lng >= x0 - dLng && lng <= x1 + dLng && lat >= y0 - dLat && lat <= y1 + dLat, `${unites.mat[i]} : ${lng}, ${lat}`);
  }
  const dansUneZone = unites.zone.filter((z) => z >= 0).length;
  assert.ok(dansUneZone >= 0.95 * unites.n, `${dansUneZone} / ${unites.n}`);
  assert.ok(unites.zone.every((z) => z >= -1 && z < unites.zones.length));
  assert.deepEqual(unites.zones, zonage.zones.map((z) => z.code));
  assert.ok(unites.vi.reduce((s, v) => s + v, 0) > 0);
});

test("recherche : matricules dans l'ordre des unités, renvois valides", () => {
  assert.deepEqual(recherche.mat, unites.mat);
  assert.deepEqual(recherche.x, unites.x);
  assert.deepEqual(recherche.y, unites.y);
  assert.deepEqual(recherche.zone, unites.zone);
  assert.deepEqual(recherche.zones, unites.zones);
  assert.ok(recherche.addr.length >= unites.n * 0.9, `${recherche.addr.length} adresses`);
  for (const [u, s, num, suf] of recherche.addr) {
    assert.ok(Number.isInteger(u) && u >= 0 && u < unites.n);
    assert.ok(Number.isInteger(s) && s >= 0 && s < recherche.streets.length);
    assert.ok(Number.isInteger(num) && num >= 0);
    assert.equal(typeof suf, "string");
  }
});

test("rinçage : vannes de réseau sur une conduite, fermées à une de ses extrémités", () => {
  assert.ok(rincage.valves.length >= 6000, `${rincage.valves.length} vannes`);
  const nodeIdx = new Map(net.nodes.map((id, i) => [id, i]));
  for (const [label, pipe, node, diameter] of rincage.valves) {
    const s = net.byId.get(pipe);
    assert.ok(s !== undefined, `${label} : conduite ${pipe} absente`);
    const seg = net.segments[s];
    assert.ok([seg.a, seg.b].includes(nodeIdx.get(node)!), `${label} : ${node} n'est pas une extrémité de ${pipe}`);
    assert.ok(diameter >= 0);
  }
});

test("rinçage : poteaux d'incendie au bout d'un branchement", () => {
  assert.ok(rincage.hydrants.length >= 4900, `${rincage.hydrants.length} poteaux`);
  const nodeIdx = new Map(net.nodes.map((id, i) => [id, i]));
  for (const h of rincage.hydrants) {
    const n = nodeIdx.get(h);
    assert.ok(n !== undefined, `${h} absent du réseau`);
    assert.equal(net.adj[n].length, 1, `${h} : degré ${net.adj[n].length}`);
    assert.equal(net.segments[net.adj[n][0]].cls, "branchement", h);
  }
});

test("rinçage : adresses touchées par segment, 40 000 à 80 000 en tout", () => {
  assert.equal(rincage.adr.length, net.segments.length);
  const total = rincage.adr.reduce((s, v) => s + v, 0);
  assert.ok(total >= 40_000 && total <= 80_000, `${total} adresses`);
  assert.ok(rincage.adr.every((v) => Number.isInteger(v) && v >= 0));
});

test("budgets gzip : zonage 1,5 Mo, évaluation 3 Mo, rinçage 0,5 Mo", () => {
  const gz = (f: string) => gzipSync(raw(f)).length;
  const zon = gz("zonage/zones.json") + gz("zonage/construit.json");
  assert.ok(zon <= DATA_BUDGETS_GZIP.zonage, `zonage ${zon}`);
  const ev = gz("evaluation/unites.json") + gz("evaluation/recherche.json");
  assert.ok(ev <= DATA_BUDGETS_GZIP.evaluation, `évaluation ${ev}`);
  assert.ok(gz("aqueduc/rincage.json") <= DATA_BUDGETS_GZIP.rincage, `rinçage ${gz("aqueduc/rincage.json")}`);
});

test("construit : une entrée par zone, null sans unité ; 20 zones égales au calcul sur les unités", () => {
  const construit = read<ZoneBuiltData>("zonage/construit.json");
  assert.equal(construit.v, 1);
  assert.equal(construit.byZone.length, zonage.zones.length);
  const parZone = new Map<number, number[]>();
  for (let i = 0; i < unites.n; i++) {
    const z = unites.zone[i];
    if (z < 0) continue;
    const l = parZone.get(z);
    if (l) l.push(i);
    else parZone.set(z, [i]);
  }
  construit.byZone.forEach((b, z) => assert.equal(b === null, !parZone.has(z), zonage.zones[z].code));
  // 20 zones réparties sur la liste, plus la plus peuplée
  const plusPeuplee = [...parZone].sort((a, b) => b[1].length - a[1].length)[0][0];
  const choix = [...Array.from({ length: 19 }, (_, k) => Math.floor((k * zonage.zones.length) / 19)), plusPeuplee];
  for (const z of choix) {
    const idx = parZone.get(z) ?? [];
    const attendu = idx.length ? zoneBuilt(zonage.groups[zonage.zones[z].g].code, unites, idx) : null;
    assert.deepEqual(construit.byZone[z], attendu, zonage.zones[z].code);
  }
  assert.ok(construit.byZone.filter(Boolean).length > 1000, "la plupart des zones ont des unités");
});

test("REF_TOTALS : les totaux de l'accueil sont ceux des données", () => {
  assert.deepEqual(REF_TOTALS, {
    zones: zonage.zones.length,
    groups: zonage.groups.length,
    units: unites.n,
    valueTotal: unites.vi.reduce((s, v) => s + v, 0),
  });
});

test("formats : matricule, rue, adresse", () => {
  assert.equal(formatMatricule("603077111300000000"), "6030-77-1113-0-000-0000");
  assert.equal(streetLabel("Rue", "des", "FORGES"), "rue des Forges");
  assert.equal(streetLabel("Rue", "", "DE BIENVILLE"), "rue De Bienville");
  assert.equal(streetLabel("Rang", "de l’", "ACADIE"), "rang de l’Acadie");
  assert.equal(streetLabel("", "", "NOTRE-DAME OUEST"), "Notre-Dame Ouest");
  assert.equal(titleCase("NOTRE-DAME CENTRE"), "Notre-Dame Centre");
  assert.equal(titleCase("SAINT-JEAN-DE-LA-LANDE"), "Saint-Jean-de-la-Lande");
  assert.equal(titleCase("D'YOUVILLE"), "D'Youville");
  assert.equal(addressLabel(1234, "A", "rue des Forges"), "1234A rue des Forges");
  assert.equal(addressLabel(0, "", "rue X"), "rue X");
});

test("unitAt rend des degrés", () => {
  assert.deepEqual(unitAt({ x: [-72546123], y: [46345678] }, 0), [-72.546123, 46.345678]);
});

test("adresses des données de référence, marquées de leur version", () => {
  assert.equal(refDataUrl("zonage/zones", "abc"), "/api/zonage/zones?v=abc");
  assert.equal(refDataUrl("evaluation/recherche", "abc"), "/api/evaluation/recherche?v=abc");
  assert.equal(refDataUrl("aqueduc/rincage", ""), "/api/aqueduc/rincage");
  // par défaut, la version posée au build ; le test ne dépend pas de l'environnement qui le lance
  const avant = process.env.REF_DATA_VERSION;
  try {
    process.env.REF_DATA_VERSION = "f00d";
    assert.equal(refDataUrl("zonage/construit"), "/api/zonage/construit?v=f00d");
    delete process.env.REF_DATA_VERSION;
    assert.equal(refDataUrl("evaluation/unites", undefined), "/api/evaluation/unites");
  } finally {
    if (avant === undefined) delete process.env.REF_DATA_VERSION;
    else process.env.REF_DATA_VERSION = avant;
  }
});

test("lecteurs serveur : mêmes données que les fichiers", () => {
  assert.equal(getZonageData().zones.length, zonage.zones.length);
  assert.equal(getZonageBuilt().byZone.length, zonage.zones.length);
  assert.equal(getZonageBuilt(), getZonageBuilt());
  const { unites: u, recherche: r } = getEvaluationData();
  assert.equal(u.n, unites.n);
  assert.equal(r.addr.length, recherche.addr.length);
  assert.equal(getEvaluationData(), getEvaluationData());
});

/** Modules de src/ qu'importe `file`, transitivement (import, import type, export … from). */
function srcClosure(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const text = readFileSync(file, "utf8");
  for (const [, spec] of text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^"';]*?from\s*"([^"]+)"/g)) {
    let base: string;
    if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
    else if (spec.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
    else continue;
    const hit = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(f));
    assert.ok(hit, `${file} importe ${spec}, introuvable`);
    srcClosure(hit, seen);
  }
  return seen;
}

test("version des données de référence : couvre chaque module de src/ qu'importe la route du rinçage", () => {
  const route = "src/app/api/aqueduc/rincage/route.ts";
  const closure = [...srcClosure(route)];
  // la fermeture comprend bien le calcul (réseau, modèle, campagnes) et le lecteur serveur
  for (const f of ["src/lib/aqueduc/city.ts", "src/lib/aqueduc/graph.ts", "src/lib/aqueduc/network.ts", "src/lib/aqueduc/sim.ts", "src/lib/aqueduc/rincage.ts", "src/lib/aqueduc/rincageData.ts", "src/server/aqueduc.ts"])
    assert.ok(closure.includes(f), `${f} hors de la fermeture`);
  const manquants = closure.filter((f) => !refFiles.includes(f));
  assert.deepEqual(manquants, [], "modules de la route hors de l'empreinte REF_DATA_VERSION");
  // et les données qu'il lit
  for (const f of ["data/aqueduc/rincage.json", "data/aqueduc/trois-rivieres.json"]) assert.ok(refFiles.includes(f), f);
});
