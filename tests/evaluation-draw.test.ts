import assert from "node:assert/strict";
import { test } from "node:test";
import { drawReducer, DRAW_START, type DrawEvent, type DrawState } from "../src/client/territoire/modules/evaluation/draw";

/** Rejoue des événements depuis l'état vide ; les points sont déjà en px (projection identité). */
const run = (events: DrawEvent[], from: DrawState = DRAW_START) => events.reduce((s, e) => drawReducer(s, e), from);
const click = (x: number, y: number): DrawEvent => ({ kind: "click", at: [x, y] });
const dbl = (x: number, y: number): DrawEvent => ({ kind: "dblclick", at: [x, y] });
const key = (k: "Enter" | "Escape"): DrawEvent => ({ kind: "key", key: k });

test("drawReducer : deux sommets puis Entrée ne ferment pas le secteur", () => {
  const s = run([click(0, 0), click(100, 0), key("Enter")]);
  assert.equal(s.done, false);
  assert.deepEqual(s.vertices, [
    [0, 0],
    [100, 0],
  ]);
});

test("drawReducer : trois clics puis un double-clic au troisième sommet ferment avec 3 sommets", () => {
  const s = run([click(0, 0), click(100, 0), click(100, 100), dbl(100, 100)]);
  assert.equal(s.done, true);
  assert.equal(s.vertices.length, 3);
});

test("drawReducer : un vrai double-clic (clic, clic, double-clic au même point) n'ajoute aucun sommet en double (P20)", () => {
  const s = run([click(0, 0), click(100, 0), click(100, 100), click(100, 100), dbl(100, 100)]);
  assert.equal(s.done, true);
  assert.deepEqual(s.vertices, [
    [0, 0],
    [100, 0],
    [100, 100],
  ]);
  // à moins de 4 px du dernier sommet : ignoré ; à 4 px ou plus : un sommet
  assert.equal(run([click(0, 0), click(3, 2)]).vertices.length, 1);
  assert.equal(run([click(0, 0), click(4, 0)]).vertices.length, 2);
});

test("drawReducer : le double-clic qui suit deux clics seulement ne ferme pas ; Entrée ferme dès 3 sommets distincts", () => {
  const two = run([click(0, 0), click(100, 0), click(100, 0), dbl(100, 0)]);
  assert.equal(two.done, false);
  assert.equal(two.vertices.length, 2);
  // un sommet revenu sur le premier ne compte pas comme distinct
  assert.equal(run([click(0, 0), click(100, 0), click(0, 0), key("Enter")]).done, false);
  assert.equal(run([click(0, 0), click(100, 0), click(50, 80), key("Enter")]).done, true);
});

test("drawReducer : la projection donne la distance en px (sommets en degrés)", () => {
  // 1 degré = 1 000 px : 0,003° du dernier sommet font 3 px, ignorés
  const toPx = ([x, y]: [number, number]): [number, number] => [x * 1000, y * 1000];
  const s = [click(0, 0), click(0.003, 0)].reduce((st, e) => drawReducer(st, e, toPx), DRAW_START);
  assert.equal(s.vertices.length, 1);
});

test("drawReducer : Échap remet à zéro ; un secteur fermé n'accepte plus rien", () => {
  assert.deepEqual(run([click(0, 0), click(100, 0), key("Escape")]), DRAW_START);
  const done = run([click(0, 0), click(100, 0), click(100, 100), key("Enter")]);
  assert.equal(drawReducer(done, click(500, 500)), done);
  assert.equal(drawReducer(done, key("Enter")), done);
});
