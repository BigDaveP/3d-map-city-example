import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { UnitColumns } from "../src/lib/evaluation/data";
import type { ZonageData } from "../src/lib/zonage/data";
import { compareRows, INDEX_NOTE, RULES_NOTE, zoneFiche } from "../src/lib/zonage/fiche";
import { COMPATIBLE, INDICE_MIN_UNITES, NEUTRAL, usageIndex, zoneBuilt, type ZoneBuilt } from "../src/lib/zonage/usage";

/** Colonnes d'unités où seul le CUBF compte. */
function cubfs(list: number[]): UnitColumns {
  const z = () => list.map(() => 0);
  return { n: list.length, mat: list.map((_, i) => String(i).padStart(18, "0")), x: z(), y: z(), cubf: list, log: z(), vt: z(), vb: z(), vi: z(), an: z(), sup: z(), et: z(), zone: z(), q: z(), adr: list.map(() => "") };
}

test("usageIndex : part des unités hors groupe, familles 4 et 9 écartées", () => {
  // RES : 4 résidentielles, 1 commerciale, 2 terrains vacants
  const c = cubfs([1000, 1100, 1211, 1000, 5010, 9100, 9220]);
  assert.deepEqual(usageIndex("RES", c, [0, 1, 2, 3, 4, 5, 6]), { share: 0.2, counted: 5 });
  assert.deepEqual(usageIndex("COR", c, [0, 1, 2, 3, 4, 5, 6]), { share: 0.8, counted: 5 });
  assert.deepEqual(NEUTRAL, [4, 9]);
});

test("usageIndex : pas d'indice sous INDICE_MIN_UNITES unités comptées (P29)", () => {
  assert.equal(INDICE_MIN_UNITES, 5);
  // 4 comptées (3 résidentielles, 1 commerciale ; les terrains vacants ne comptent pas) : null
  const quatre = cubfs([1000, 1100, 1211, 5010, 9100, 9220]);
  assert.deepEqual(usageIndex("RES", quatre, [0, 1, 2, 3, 4, 5]), { share: null, counted: 4 });
  // 5 comptées : un nombre
  const cinq = cubfs([1000, 1100, 1211, 5010, 6000, 9100]);
  assert.deepEqual(usageIndex("RES", cinq, [0, 1, 2, 3, 4, 5]), { share: 0.4, counted: 5 });
});

test("usageIndex : rien de comptable, part nulle", () => {
  const c = cubfs([9100, 4500, 0]);
  assert.deepEqual(usageIndex("RES", c, [0, 1, 2]), { share: null, counted: 0 });
  assert.deepEqual(usageIndex("RES", c, []), { share: null, counted: 0 });
  // ZTP et AEP n'attendent aucune famille comptée : toute unité comptée est hors groupe
  assert.deepEqual(usageIndex("ZTP", cubfs([1000, 1000, 5010, 6000, 7000, 4500]), [0, 1, 2, 3, 4, 5]), { share: 1, counted: 5 });
});

test("COMPATIBLE : exactement les 25 groupes d'usage de zones.json", () => {
  const zonage = JSON.parse(readFileSync(new URL("../data/zonage/zones.json", import.meta.url), "utf8")) as ZonageData;
  assert.deepEqual(Object.keys(COMPATIBLE).sort(), zonage.groups.map((g) => g.code).sort());
  assert.equal(Object.keys(COMPATIBLE).length, 25);
  assert.deepEqual(COMPATIBLE.RES, [1]);
  assert.deepEqual(COMPATIBLE.CLI, [2, 3, 5, 6]);
  assert.deepEqual(COMPATIBLE.AEP, []);
  for (const fams of Object.values(COMPATIBLE)) for (const f of fams) assert.ok(!NEUTRAL.includes(f), "une famille neutre ne se compte pas");
});

test("usageIndex : groupe inconnu, erreur", () => {
  assert.throws(() => usageIndex("XYZ", cubfs([1000]), [0]), /XYZ/);
});

const DATA: ZonageData = {
  v: 1,
  extractedAt: "2026-12-31",
  source: "https://example.test",
  groups: [
    { code: "COR", label: "Commerciale régionale" },
    { code: "RES", label: "Résidentielle" },
  ],
  quartiers: ["Centre-ville"],
  zones: [
    { code: "RES-1234", g: 1, no: 1234, st: "En vigueur", date: "2019-03-12", area: 18_450, lp: [-72.55, 46.35], q: 0, rings: [] },
    { code: "RES-1250", g: 1, no: 1250, st: "En vigueur", date: "2019-03-12", area: 9_870, lp: [-72.55, 46.35], q: 0, rings: [] },
    { code: "COR-1200", g: 0, no: 1200, st: "En vigueur", date: "2021-11-02", area: 2_345_678, lp: [-72.55, 46.35], q: 0, rings: [] },
  ],
};

const BUILT: ZoneBuilt = {
  units: 12,
  dwellings: 30,
  totalValue: 3_400_000,
  medianValue: 312_400,
  medianYear: 1978,
  byFamily: [
    { family: 1, units: 10, value: 3_000_000 },
    { family: 5, units: 2, value: 400_000 },
  ],
  unknownUse: 0,
  usage: { share: 2 / 12, counted: 12 },
};

const KEYS = ["groupe", "description", "statut", "vigueur", "superficie", "unites", "logements", "valeur", "mediane", "annee", "usage", "indice"];

test("zoneFiche : lignes de la fiche, dans l'ordre", () => {
  const f = zoneFiche(DATA, BUILT, 0);
  assert.equal(f.code, "RES-1234");
  assert.deepEqual(f.rows.map((r) => r.key), KEYS);
  const v = Object.fromEntries(f.rows.map((r) => [r.key, r.value]));
  assert.equal(v.groupe, "RES");
  assert.equal(v.description, "Résidentielle");
  assert.equal(v.statut, "En vigueur");
  assert.equal(v.vigueur, "12 mars 2019");
  assert.equal(v.superficie, "1,8\u00a0ha");
  assert.equal(v.unites, "12");
  assert.equal(v.logements, "30");
  assert.equal(v.valeur, "3,4\u00a0M$");
  assert.equal(v.mediane, "312\u00a0400\u00a0$");
  assert.equal(v.annee, "1978");
  assert.equal(v.usage, "Résidentiel, 83\u00a0% des unités");
  assert.equal(v.indice, "17\u00a0%");
  assert.equal(zoneFiche(DATA, BUILT, 2).rows.find((r) => r.key === "superficie")!.value, "2,35\u00a0km²");
});

test("zoneFiche : zone sans unité ou aux valeurs inconnues, jamais NaN ni undefined (Review Focus 1)", () => {
  const vide = zoneFiche(DATA, null, 1);
  assert.deepEqual(vide.rows.map((r) => r.key), KEYS);
  const trous = zoneFiche(DATA, { ...BUILT, medianValue: null, medianYear: null, byFamily: [], unknownUse: 12, usage: { share: null, counted: 0 } }, 1);
  for (const f of [vide, trous])
    for (const r of f.rows) {
      assert.ok(r.value.length > 0, r.key);
      assert.doesNotMatch(r.value, /NaN|undefined|null|Infinity/, `${r.key} : ${r.value}`);
    }
  const v = Object.fromEntries(vide.rows.map((r) => [r.key, r.value]));
  assert.equal(v.unites, "0");
  assert.equal(v.superficie, "9\u00a0870\u00a0m²");
  const t = Object.fromEntries(trous.rows.map((r) => [r.key, r.value]));
  assert.equal(t.indice, "Non calculable (moins de 5 unités comptées)");
  assert.equal(v.indice, "Aucune unité au rôle");
  assert.equal(t.mediane, "Non inscrite au rôle");
  assert.equal(t.annee, "Non inscrite au rôle");
});

test("zoneFiche : 59 unités dont 3 comptées, l'indice dit « comptées » (P29b)", () => {
  const b: ZoneBuilt = { ...BUILT, units: 59, byFamily: [{ family: 9, units: 56, value: 0 }, { family: 1, units: 3, value: 900_000 }], usage: { share: null, counted: 3 } };
  const v = Object.fromEntries(zoneFiche(DATA, b, 0).rows.map((r) => [r.key, r.value]));
  assert.equal(v.unites, "59");
  assert.equal(v.indice, "Non calculable (moins de 5 unités comptées)");
  // sans unité au rôle, rien à compter
  assert.equal(zoneFiche(DATA, null, 0).rows.find((r) => r.key === "indice")!.value, "Aucune unité au rôle");
});

test("zoneFiche : sous INDICE_MIN_UNITES unités comptées, l'utilisation principale en nombres, pas en % (P35)", () => {
  const une: ZoneBuilt = { ...BUILT, units: 1, dwellings: 0, byFamily: [{ family: 6, units: 1, value: 49_400_000 }], usage: { share: null, counted: 1 } };
  const u = Object.fromEntries(zoneFiche(DATA, une, 2).rows.map((r) => [r.key, r.value]));
  assert.equal(u.usage, "Services, 1 unité sur 1");
  const quatre: ZoneBuilt = { ...BUILT, units: 4, byFamily: [{ family: 1, units: 3, value: 900_000 }, { family: 5, units: 1, value: 100_000 }], usage: { share: null, counted: 4 } };
  const q = Object.fromEntries(zoneFiche(DATA, quatre, 0).rows.map((r) => [r.key, r.value]));
  assert.equal(q.usage, "Résidentiel, 3 unités sur 4");
  assert.doesNotMatch(q.usage, /%/);
  // à partir de 5 unités comptées : le pourcentage
  assert.match(Object.fromEntries(zoneFiche(DATA, BUILT, 0).rows.map((r) => [r.key, r.value])).usage, /%/);
});

test("compareRows : mêmes lignes alignées, différences marquées", () => {
  const a = zoneFiche(DATA, BUILT, 0);
  const pareil = compareRows(a, a);
  assert.deepEqual(pareil.map((r) => r.key), KEYS);
  assert.ok(pareil.every((r) => !r.differs && r.a === r.b));
  const b = zoneFiche(DATA, BUILT, 1);
  const rows = compareRows(a, b);
  assert.deepEqual(rows.filter((r) => r.differs).map((r) => r.key), ["superficie"]);
  const sup = rows.find((r) => r.key === "superficie")!;
  assert.deepEqual([sup.a, sup.b], ["1,8\u00a0ha", "9\u00a0870\u00a0m²"]);
  assert.equal(sup.label, a.rows.find((r) => r.key === "superficie")!.label);
});

test("notes de la fiche", () => {
  assert.equal(INDEX_NOTE, "Indice, à vérifier : droits acquis, usages complémentaires et exceptions ne sont pas dans les données");
  assert.equal(RULES_NOTE, "Les usages permis et les normes sont dans la grille de spécifications du règlement de zonage, qui fait foi");
});

test("zoneBuilt : agrégat et indice d'usage d'une zone", () => {
  const c = cubfs([1000, 5010, 9100, 1000, 1000, 1100]);
  const b = zoneBuilt("RES", c, [0, 1, 2, 3, 4, 5]);
  assert.equal(b.units, 6);
  assert.deepEqual(b.usage, { share: 0.2, counted: 5 });
  assert.deepEqual(zoneBuilt("RES", c, [0, 1, 2]).usage, { share: null, counted: 2 });
});
