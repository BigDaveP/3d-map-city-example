import assert from "node:assert/strict";
import { test } from "node:test";
import { AUCUN_BATIMENT, parseRate, rateFieldText, rateText, unitRows } from "../src/client/territoire/modules/evaluation/rows";
import type { EvaluationData } from "../src/lib/evaluation/data";

const NON = "Non inscrit au rôle";

/** Deux unités : la première complète, la seconde sans superficie, année ni CUBF, ni logement. */
function data(): EvaluationData {
  return {
    v: 1,
    extractedAt: "2026-12-31",
    source: "test",
    cubfLabels: { "1000": "Logement" },
    zones: ["RES-1234"],
    quartiers: ["Centre-ville"],
    n: 2,
    mat: ["603077111300000000", "603077111400000000"],
    x: [-72545500, -72545600],
    y: [46345500, 46345600],
    cubf: [1000, 0],
    log: [3, 0],
    vt: [80_000, 50_000],
    vb: [232_400, 120_000],
    vi: [312_400, 170_000],
    an: [1952, 0],
    sup: [412, 0],
    et: [2, 1],
    zone: [0, -1],
    q: [0, -1],
    adr: ["225 rue des Forges", "rue des Forges"],
  };
}

const value = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

test("unitRows : une unité complète, dans l'ordre de la fiche", () => {
  const rows = unitRows(data(), 0);
  assert.deepEqual(
    rows.map((r) => r.label),
    ["Adresse", "Matricule", "Utilisation", "Logements", "Terrain", "Bâtiment", "Totale", "Année de construction", "Superficie du terrain", "Étages"],
  );
  assert.equal(value(rows, "Adresse"), "225 rue des Forges");
  assert.equal(value(rows, "Matricule"), "6030-77-1113-0-000-0000");
  assert.equal(value(rows, "Utilisation"), "1000 · Logement");
  assert.equal(value(rows, "Logements"), "3");
  assert.equal(value(rows, "Totale"), "312\u00a0400\u00a0$");
  assert.equal(value(rows, "Année de construction"), "1952");
  assert.equal(value(rows, "Superficie du terrain"), "412\u00a0m²");
  assert.equal(value(rows, "Étages"), "2");
});

test("unitRows : superficie, année et CUBF à 0 donnent « Non inscrit au rôle » trois fois ; jamais NaN, undefined ni indice", () => {
  const d = data();
  d.log[1] = 2; // P25b : on isole les trois champs du test
  const rows = unitRows(d, 1);
  assert.equal(rows.filter((r) => r.value === NON).length, 3);
  for (const label of ["Utilisation", "Année de construction", "Superficie du terrain"]) assert.equal(value(rows, label), NON, label);
  for (const r of rows) {
    assert.doesNotMatch(r.value, /NaN|undefined|Indice/i, r.label);
    assert.doesNotMatch(r.label, /indice/i);
  }
});

test("unitRows : 0 logement se lit « Non inscrit au rôle », jamais « 0 » (P25b)", () => {
  assert.equal(value(unitRows(data(), 1), "Logements"), NON);
});

test("unitRows : l'adresse choisie dans la recherche remplace la première adresse au rôle (P37)", () => {
  assert.equal(value(unitRows(data(), 0, "227 rue des Forges"), "Adresse"), "227 rue des Forges");
});

test("unitRows : valeur du bâtiment à 0 → « Aucun bâtiment au rôle » (P38) ; terrain et totale à 0 restent « Non inscrit au rôle »", () => {
  const d = data();
  d.vb[0] = 0;
  d.vt[0] = 0;
  d.vi[0] = 0;
  const rows = unitRows(d, 0);
  assert.equal(AUCUN_BATIMENT, "Aucun bâtiment au rôle");
  assert.equal(value(rows, "Bâtiment"), AUCUN_BATIMENT);
  assert.equal(value(rows, "Terrain"), NON);
  assert.equal(value(rows, "Totale"), NON);
});

test("parseRate : virgule ou point décimal, espaces ; vide, négatif ou texte → null", () => {
  assert.equal(parseRate("2,5"), 2.5);
  assert.equal(parseRate("1.5"), 1.5);
  assert.equal(parseRate(" 0,75 "), 0.75);
  assert.equal(parseRate("0"), 0);
  assert.equal(parseRate(""), null);
  assert.equal(parseRate("-1"), null);
  assert.equal(parseRate("abc"), null);
  assert.equal(parseRate("2,5,1"), null);
});

test("champ d'un taux : le texte tapé reste affiché ; il ne suit le taux que s'il ne le dit plus", () => {
  assert.equal(rateText(0.75), "0,75");
  assert.equal(rateText(2), "2");
  // saisie en cours : le taux qu'elle vient de poser ne remplace pas le texte (« 2. », « 0,50 »)
  assert.equal(rateFieldText("2.", 2), "2.");
  assert.equal(rateFieldText("0,50", 0.5), "0,50");
  // taux changé d'ailleurs (retour aux taux de démo) : le texte repart du taux
  assert.equal(rateFieldText("0,7552", 0.75), "0,75");
  assert.equal(rateFieldText("", 1.5), "1,5");
  assert.equal(rateFieldText(",", 0.75), "0,75");
  // séquence du champ : vider, commencer par une virgule ; seul un texte lisible pose un taux
  let rate = 0.75;
  let text = rateText(rate);
  const type = (t: string) => {
    text = t;
    const v = parseRate(t);
    if (v !== null) rate = v;
  };
  type("");
  assert.deepEqual([text, rate], ["", 0.75]);
  type(",");
  assert.deepEqual([text, rate], [",", 0.75]);
  type(",5");
  assert.deepEqual([text, rate], [",5", 0.5]);
  assert.equal(rateFieldText(text, rate), ",5");
  // la sortie du champ remet le texte du taux
  assert.equal(rateText(rate), "0,5");
});
