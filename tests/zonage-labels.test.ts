import assert from "node:assert/strict";
import { test } from "node:test";
import { pickLabels } from "../src/lib/zonage/labels";

const code = (k: number) => `RES-${1000 + k}`;
const VINGT = Array.from({ length: 20 }, (_, k) => ({ code: code(k), dist: 10 * (k + 1) }));

test("pickLabels : sans étiquette affichée, les 12 plus proches", () => {
  assert.deepEqual(pickLabels(VINGT, []), Array.from({ length: 12 }, (_, k) => code(k)));
  assert.deepEqual(pickLabels(VINGT, [], 3), [code(0), code(1), code(2)]);
});

// 11 candidats de 1 à 11 px, le 12e à 100 px ; puis une étiquette déjà affichée
const ONZE = Array.from({ length: 11 }, (_, k) => ({ code: code(k), dist: k + 1 }));
const DOUZIEME = { code: "COR-1200", dist: 100 };

test("pickLabels : hystérésis, une étiquette affichée reste à 110 px (88 < 100)", () => {
  const out = pickLabels([...ONZE, DOUZIEME, { code: "PEV-5", dist: 110 }], ["PEV-5"]);
  assert.equal(out.length, 12);
  assert.ok(out.includes("PEV-5"));
  assert.ok(!out.includes("COR-1200"));
});

test("pickLabels : hystérésis, une étiquette affichée part à 130 px (104 > 100)", () => {
  const out = pickLabels([...ONZE, DOUZIEME, { code: "PEV-5", dist: 130 }], ["PEV-5"]);
  assert.ok(!out.includes("PEV-5"));
  assert.ok(out.includes("COR-1200"));
});

test("pickLabels : même résultat quel que soit l'ordre des candidats ; égalités par code", () => {
  const cands = [...ONZE, DOUZIEME, { code: "PEV-5", dist: 130 }, { code: "AER-2", dist: 100 }];
  const a = pickLabels(cands, ["PEV-5"]);
  assert.deepEqual(pickLabels([...cands].reverse(), ["PEV-5"]), a);
  assert.deepEqual(pickLabels([cands[5], ...cands.slice(6), ...cands.slice(0, 5)], ["PEV-5"]), a);
  // AER-2 et COR-1200 sont à égalité (100) : AER-2 passe avant
  assert.ok(a.includes("AER-2") && !a.includes("COR-1200"));
});

test("pickLabels : moins de candidats que le maximum, tous", () => {
  assert.deepEqual(pickLabels([{ code: "B", dist: 5 }, { code: "A", dist: 5 }], ["Z"]), ["A", "B"]);
  assert.deepEqual(pickLabels([], ["A"]), []);
});
