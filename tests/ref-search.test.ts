import assert from "node:assert/strict";
import { test } from "node:test";
import type { SearchIndex } from "../src/lib/evaluation/data";
import { refHits } from "../src/lib/evaluation/search";

// petit index : 4 zones, 5 unités (la 4e partage l'adresse de la 1re : un condo), 5 adresses
const IDX: SearchIndex = {
  v: 1,
  zones: ["COR-1200", "RES-1234", "RES-1250", "RES-2000"],
  streets: ["boulevard des Forges", "rue des Forges", "rue des Recollets", "6e Rue", "rue Notre-Dame Centre", "rang de l’Acadie"],
  mat: ["603077111300000000", "603077111400000000", "603077111400000001", "700012340000000000", "800000000000000000"],
  x: [0, 0, 0, 0, 0],
  y: [0, 0, 0, 0, 0],
  zone: [1, 2, -1, 1, 0],
  addr: [
    [0, 1, 1234, "A"],
    [1, 2, 12, ""],
    [2, 0, 1234, ""],
    [3, 1, 1234, "A"],
    [4, 3, 340, ""],
    [4, 4, 1234, ""],
    [4, 5, 45, ""],
  ],
};

const zoneIds = (raw: string) => refHits(IDX, raw, null).filter((h) => h.focus.kind === "zone").map((h) => h.focus.id);
const labels = (raw: string, env: Parameters<typeof refHits>[2] = null) => refHits(IDX, raw, env).filter((h) => h.focus.kind !== "zone").map((h) => h.label);

test("refHits : code de zone tel qu'on le tape (Review Focus 5)", () => {
  assert.deepEqual(zoneIds("res1234"), ["RES-1234"]);
  assert.deepEqual(zoneIds("RES 1234"), ["RES-1234"]);
  assert.deepEqual(zoneIds(" Res - 1234 "), ["RES-1234"]);
  assert.deepEqual(zoneIds("RES-12"), ["RES-1234", "RES-1250"]);
  const [h] = refHits(IDX, "RES-12", null);
  assert.deepEqual(h.focus, { env: "zonage", kind: "zone", id: "RES-1234" });
  assert.equal(h.label, "RES-1234");
  assert.deepEqual(zoneIds("RES"), []);
});

test("refHits : adresse avec numéro, suffixe et rue sans générique (Review Focus 5)", () => {
  assert.ok(labels("1234 des forges").includes("1234A rue des Forges"));
  assert.deepEqual(labels("1234a Forges"), ["1234A rue des Forges"]);
  assert.deepEqual(labels("1234 A forges"), ["1234A rue des Forges"]);
  // le générique de la saisie est ignoré ; celui qui correspond vient d'abord
  assert.deepEqual(labels("1234 boulevard des forges"), ["1234 boulevard des Forges", "1234A rue des Forges"]);
  assert.deepEqual(labels("1234 boul. des Forges"), ["1234 boulevard des Forges", "1234A rue des Forges"]);
  assert.deepEqual(labels("1234 rue des forges"), ["1234A rue des Forges", "1234 boulevard des Forges"]);
  assert.deepEqual(labels("340 6e rue"), ["340 6e Rue"]);
});

test("refHits : accents et casse repliés des deux côtés (P28)", () => {
  assert.deepEqual(labels("12 RÉCOLLETS"), ["12 rue des Recollets"]);
  assert.deepEqual(labels("12, rue des Récollets"), ["12 rue des Recollets"]);
});

test("refHits : tirets et apostrophes valent des espaces, des deux côtés (P30)", () => {
  for (const q of ["1234 notre dame", "1234 Notre-Dame", "1234 rue notre dame centre"]) assert.deepEqual(labels(q), ["1234 rue Notre-Dame Centre"], q);
  for (const q of ["45 de l'acadie", "45 de l’acadie", "45 rang de l'Acadie", "45 l'acadie", "45 l’acadie", "45 acadie"]) assert.deepEqual(labels(q), ["45 rang de l’Acadie"], q);
});

test("refHits : un numéro seul ou une rue d'un caractère ne donne pas d'adresse (P13)", () => {
  assert.deepEqual(refHits(IDX, "12", null), []);
  assert.deepEqual(labels("12 r"), []);
  assert.deepEqual(labels("12 rue"), []);
  assert.deepEqual(labels("13 recollets"), []);
});

test("refHits : une lettre seule après le numéro, relue comme début de rue, doit commencer un mot", () => {
  const idx: SearchIndex = {
    v: 1,
    zones: ["RES-1234"],
    streets: ["boulevard de la Gabelle", "rue de l’Acadie"],
    mat: ["100000000000000000", "200000000000000000"],
    x: [0, 0],
    y: [0, 0],
    zone: [0, 0],
    addr: [
      [0, 0, 13129, ""],
      [1, 1, 45, ""],
    ],
  };
  const l = (raw: string) => refHits(idx, raw, null).map((h) => h.label);
  // « a gabelle » n'est pas un début de mot de « de la gabelle » (l·a gabelle) : ni suffixe A, ni rue
  assert.deepEqual(l("13129a Gabelle"), []);
  assert.deepEqual(l("13129 a gabelle"), []);
  // la deuxième lecture reste valide quand la lettre commence un mot de la rue
  assert.deepEqual(l("45 l acadie"), ["45 rue de l’Acadie"]);
  assert.deepEqual(l("13129 la gabelle"), ["13129 boulevard de la Gabelle"]);
  // sans lettre seule, une seule lecture : la sous-chaîne suffit toujours
  assert.deepEqual(l("13129 abelle"), ["13129 boulevard de la Gabelle"]);
});

test("refHits : une adresse partagée (condo) donne un résultat, la première unité", () => {
  const h = refHits(IDX, "1234a forges", "evaluation");
  assert.equal(h.length, 1);
  assert.deepEqual(h[0].focus, { env: "evaluation", kind: "unit", id: "603077111300000000", label: "1234A rue des Forges" });
});

test("refHits : l'adresse mène à la zone dans le Zonage, à l'unité ailleurs", () => {
  const [z] = refHits(IDX, "1234a forges", "zonage");
  assert.deepEqual(z.focus, { env: "zonage", kind: "address", id: "603077111300000000", label: "1234A rue des Forges" });
  assert.equal(z.kind, "Adresse · zone RES-1234");
  for (const env of [null, "evaluation", "aqueduc"] as const) {
    const [u] = refHits(IDX, "1234a forges", env);
    assert.deepEqual(u.focus, { env: "evaluation", kind: "unit", id: "603077111300000000", label: "1234A rue des Forges" });
    assert.equal(u.kind, "Adresse · zone RES-1234");
  }
  const [hors] = refHits(IDX, "1234 boulevard des forges", null);
  assert.equal(hors.kind, "Adresse · hors zone");
});

test("refHits : une unité à plusieurs adresses, le focus porte l'adresse cherchée (P37)", () => {
  // l'unité 4 a trois adresses ; sa première au rôle est « 340 6e Rue »
  const [h] = refHits(IDX, "1234 notre dame", "zonage");
  assert.equal(h.label, "1234 rue Notre-Dame Centre");
  assert.deepEqual(h.focus, { env: "zonage", kind: "address", id: "800000000000000000", label: "1234 rue Notre-Dame Centre" });
  const [e] = refHits(IDX, "45 acadie", "evaluation");
  assert.deepEqual(e.focus, { env: "evaluation", kind: "unit", id: "800000000000000000", label: "45 rang de l’Acadie" });
});

test("refHits : matricule avec espaces ou tirets, par préfixe (Review Focus 5)", () => {
  const m = (raw: string) => refHits(IDX, raw, "zonage").filter((h) => h.focus.kind === "unit").map((h) => h.focus.id);
  assert.deepEqual(m("6030 77 1113"), ["603077111300000000"]);
  assert.deepEqual(m("6030-77"), ["603077111300000000", "603077111400000000", "603077111400000001"]);
  assert.deepEqual(m("6030-77-1113-0-000-0000"), ["603077111300000000"]);
  assert.deepEqual(m("603"), []); // moins de 4 chiffres
  const [h] = refHits(IDX, "6030 77 1113", null);
  assert.deepEqual(h.focus, { env: "evaluation", kind: "unit", id: "603077111300000000" });
  assert.equal(h.label, "6030-77-1113-0-000-0000");
  assert.equal(h.kind, "Matricule · zone RES-1234");
});

test("refHits : au plus 3 zones, 5 adresses et 5 matricules", () => {
  const n = 12;
  const big: SearchIndex = {
    v: 1,
    zones: Array.from({ length: n }, (_, k) => `RES-${100 + k}`),
    streets: ["rue des Forges"],
    mat: Array.from({ length: n }, (_, k) => `6030${String(k).padStart(14, "0")}`),
    x: Array(n).fill(0),
    y: Array(n).fill(0),
    zone: Array(n).fill(0),
    addr: Array.from({ length: n }, (_, k) => [k, 0, 1000, String.fromCharCode(65 + k)] as [number, number, number, string]),
  };
  const kinds = (raw: string) => refHits(big, raw, null).map((h) => h.focus.kind);
  assert.deepEqual(kinds("res1"), ["zone", "zone", "zone"]);
  assert.equal(kinds("1000 forges").length, 5);
  assert.deepEqual(kinds("6030"), ["unit", "unit", "unit", "unit", "unit"]);
});

test("refHits : rien pour une saisie vide", () => {
  assert.deepEqual(refHits(IDX, "", null), []);
  assert.deepEqual(refHits(IDX, "   ", "zonage"), []);
});
