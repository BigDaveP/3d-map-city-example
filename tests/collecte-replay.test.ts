import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import type { RawRues } from "../src/lib/collecte/graph";
import { optimize, requiredArcs } from "../src/lib/collecte/optimize";
import type { Leg, Run, TourneesData } from "../src/lib/collecte/run";
import { atHour } from "../src/lib/territoire/day";
import { territoireStore } from "../src/client/territoire/store";
import { buildModel, comparison, leftTurnsOf, optimisedRun, planRun, weekRun } from "../src/client/territoire/modules/collecte/live";
import { advance, gapMinutes, ghostWeeks, replayNow, replayRuns, replayStore, seek, setGhost, setReplaySpeed, start, stop, type ReplayState } from "../src/client/territoire/modules/collecte/replay";

const at = (hhmm: string) => atHour(SCENARIO_DAY, hhmm);
const MIN = 60_000;

const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
const tournees = JSON.parse(readFileSync(new URL("../data/collecte/tournees.json", import.meta.url), "utf8")) as TourneesData;
const model = buildModel(raw, tournees);
const ID = "mar-ord-3";
const NOW = at("10:00");

/** Démarre une relecture de la semaine dernière de mar-ord-3, avec la semaine d'avant en fantôme. */
function startSample(): { main: Run; ghost: Run } {
  const main = weekRun(model, ID, NOW, [], 1)!;
  const ghost = weekRun(model, ID, NOW, [], 2)!;
  start({ tourId: ID, week: 1, ghost: { kind: "week", week: 2 }, at: NOW, bounds: [main.start, Math.max(main.end, ghost.end)], speed: 10 });
  return { main, ghost };
}

test("relecture : start place t au départ, en lecture, à 10 min de tournée par seconde par défaut", () => {
  assert.equal(replayStore.getState().speed, 10, "vitesse par défaut");
  const { main } = startSample();
  const s = replayStore.getState();
  assert.equal(s.active, true);
  assert.equal(s.tourId, ID);
  assert.equal(s.week, 1);
  assert.equal(s.t, main.start);
  assert.equal(s.speed, 10);
  assert.equal(s.playing, true);
  assert.deepEqual(s.ghost, { kind: "week", week: 2 });
  stop();
});

test("replayStore.seek borne l'heure de la relecture à l'étendue des exécutions", () => {
  const { main, ghost } = startSample();
  const end = Math.max(main.end, ghost.end);
  seek(main.start - 3_600_000);
  assert.equal(replayStore.getState().t, main.start);
  seek(end + 3_600_000);
  assert.equal(replayStore.getState().t, end);
  assert.equal(replayStore.getState().playing, false, "au bout, la lecture s'arrête");
  seek(main.start + 90 * MIN);
  assert.equal(replayStore.getState().t, main.start + 90 * MIN);
  stop();
});

test("advance : la vitesse compte en minutes de tournée par seconde ; bornée à la fin", () => {
  const { main, ghost } = startSample();
  setReplaySpeed(60);
  advance(1000);
  assert.equal(replayStore.getState().t, main.start + 60 * MIN, "1 s à 1 h/s : une heure de tournée");
  setReplaySpeed(1);
  advance(2000);
  assert.equal(replayStore.getState().t, main.start + 62 * MIN);
  advance(1e9);
  assert.equal(replayStore.getState().t, Math.max(main.end, ghost.end));
  assert.equal(replayStore.getState().playing, false);
  stop();
});

test("replayNow : en lecture, l'heure suit l'horloge murale ; en pause, elle reste", () => {
  const { main } = startSample();
  const s = replayStore.getState();
  assert.equal(replayNow(s.wall + 500), main.start + 5 * MIN, "0,5 s à 10 min/s");
  seek(main.start + 30 * MIN);
  replayStore.setState({ playing: false });
  assert.equal(replayNow(Date.now() + 60_000), main.start + 30 * MIN);
  stop();
});

test("stop() rend active: false et efface la relecture", () => {
  startSample();
  setReplaySpeed(60);
  stop();
  const s = replayStore.getState();
  assert.equal(s.active, false);
  assert.equal(s.speed, 60, "la vitesse choisie reste pour la prochaine relecture");
  assert.equal(s.tourId, null);
  assert.equal(s.ghost, null);
  assert.equal(s.playing, false);
});

test("une relecture ne déplace jamais l'horloge commune (égalité profonde avant et après)", () => {
  territoireStore.setState({ clock: { t0: NOW, speed: 60, startedAt: 1_700_000_000_000 } });
  const before = structuredClone(territoireStore.getState().clock);
  const actions = territoireStore.getState().actions;
  const { main } = startSample();
  seek(main.start + 120 * MIN);
  setReplaySpeed(60);
  advance(1500);
  setGhost({ kind: "week", week: 3 }, [main.start, main.end + 3_600_000]);
  replayStore.setState({ playing: false });
  stop();
  assert.deepEqual(territoireStore.getState().clock, before);
  assert.equal(territoireStore.getState().actions, actions);
});

test("replayRuns : la semaine rejouée et son fantôme (semaine, optimisé), à partir du départ figé au lancement", () => {
  const s: ReplayState = { ...replayStore.getState(), active: true, tourId: ID, week: 1, at: NOW, ghost: { kind: "week", week: 2 } };
  const r = replayRuns(model, s, [], null);
  assert.equal(r.main, weekRun(model, ID, NOW, [], 1));
  assert.equal(r.ghost, weekRun(model, ID, NOW, [], 2));
  // le fantôme optimisé exige un parcours de l'optimiseur pour cette tournée
  assert.equal(replayRuns(model, { ...s, ghost: { kind: "optimise" } }, [], null).ghost, null);
  assert.equal(replayRuns(model, { ...s, active: false }, [], null).main, null);
});

test("ghostWeeks : semaines −1 à −7 en ordures (−8 reprend la case de cette semaine), passages −2, −4, −6 en recyclage", () => {
  assert.deepEqual(ghostWeeks(model, ID, NOW, 0).map((w) => w.weeksAgo), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(ghostWeeks(model, ID, NOW, 3).map((w) => w.weeksAgo), [1, 2, 4, 5, 6, 7], "la semaine rejouée n'est pas son propre fantôme");
  assert.deepEqual(ghostWeeks(model, "mar-rec-p-1", NOW, 0).map((w) => w.weeksAgo), [2, 4, 6]);
});

// --- écart au fantôme
/** Exécution factice : un seul pas de service de `t0` à `t1` (min après 7 h), remplissage 0 → 1. */
function fakeRun(serveFrom: number, serveTo: number, end = serveTo + 10): Run {
  const s = at("07:00");
  const de = { e: 0, dir: 1 as const };
  const legs: Leg[] = [
    { t0: s, t1: s + serveFrom * MIN, de, serving: false, fill0: 0, fill1: 0 },
    { t0: s + serveFrom * MIN, t1: s + serveTo * MIN, de, serving: true, side: "R", fill0: 0, fill1: 0.5 },
    { t0: s + serveTo * MIN, t1: s + end * MIN, de, serving: false, fill0: 0.5, fill1: 0.5 },
  ];
  return { tourId: "x", start: s, end: s + end * MIN, legs, forgotten: [], blocked: [], closure: null, totals: { km: 0, deadKm: 0, seconds: end * 60, dumps: 0, bins: 0, litres: 0, co2: 0 } };
}

test("gapMinutes : écart au même point de la tournée (part des bacs ramassés) ; > 0 : le fantôme est en avance", () => {
  const main = fakeRun(10, 110); // sert de 7 h 10 à 8 h 50
  const ghost = fakeRun(10, 90); // plus rapide : de 7 h 10 à 8 h 30
  assert.equal(gapMinutes(main, ghost, at("07:05")), 0, "personne n'a encore ramassé : à égalité");
  // à 8 h 00 : le fantôme a fait 50/80 = 62,5 %, que le camion atteint à 7 h 10 + 62,5 min
  assert.ok(Math.abs(gapMinutes(main, ghost, at("08:00")) - 12.5) < 1e-9, String(gapMinutes(main, ghost, at("08:00"))));
  // fin du service : 20 min d'écart
  assert.ok(Math.abs(gapMinutes(main, ghost, at("09:00")) - 20) < 1e-9);
  // inversé : le fantôme est en retard
  assert.ok(Math.abs(gapMinutes(ghost, main, at("09:00")) + 20) < 1e-9);
  // départ plus tardif du service (trajet plus long) : déjà de l'écart avant le premier bac du camion
  assert.ok(gapMinutes(fakeRun(20, 120), fakeRun(10, 110), at("07:15")) > 0);
});

test("gapMinutes sur des exécutions réelles : nul au départ, fini et borné à la fin", () => {
  const main = weekRun(model, ID, NOW, [], 1)!;
  const ghost = weekRun(model, ID, NOW, [], 2)!;
  assert.equal(gapMinutes(main, ghost, main.start), 0);
  const end = Math.max(main.end, ghost.end);
  const g = gapMinutes(main, ghost, end);
  assert.ok(Number.isFinite(g) && Math.abs(g) < 120, String(g));
});

// --- comparaison : réel, planifié, optimisé (heuristique), simulés de façon comparable
test("leftTurnsOf : les virages à gauche d'une exécution sans aléa du plan sont ceux du plan", () => {
  for (const id of [ID, "mar-rec-p-1", "lun-ord-1"]) {
    const tour = model.tours.get(id)!;
    const run = planRun(model, id, NOW);
    assert.equal(leftTurnsOf(model.g, run), tour.plan.leftTurns, id);
    assert.equal(Math.round(run.totals.seconds), tour.plan.seconds, `${id} : durée nominale du plan`);
    assert.equal(+run.totals.km.toFixed(2), tour.plan.km, `${id} : km du plan`);
  }
});

test("comparison : trois colonnes (réel de cette semaine, planifié, optimisé) et six rangées ; écarts optimisé − planifié", () => {
  const tour = model.tours.get(ID)!;
  const real = weekRun(model, ID, NOW, [], 0)!;
  const plan = planRun(model, ID, NOW);
  const route = optimize(model.g, requiredArcs(model.g, tour.edges, tour.truck), { truck: tour.truck, avoidLeft: false, capacity: tour.capacity, depot: model.sites.depot, dump: model.sites.dump }, 300);
  const opt = optimisedRun(model, ID, route, NOW);
  assert.equal(optimisedRun(model, ID, route, NOW), opt, "mémorisée par parcours");
  assert.equal(Math.round(opt.totals.seconds), Math.round(route.seconds), "sans aléa : la durée de l'optimiseur");
  const rows = comparison(model.g, real, plan, opt);
  assert.deepEqual(rows.map((r) => r.key), ["km", "deadKm", "seconds", "dumps", "leftTurns", "co2"]);
  for (const r of rows) {
    assert.equal(r.diff, r.opt! - r.plan);
    assert.ok(Number.isFinite(r.real) && Number.isFinite(r.plan));
  }
  const sec = rows.find((r) => r.key === "seconds")!;
  assert.ok(sec.opt! <= sec.plan + 1, `l'optimiseur ne fait pas pire que le plan : ${sec.opt} > ${sec.plan}`);
  assert.equal(rows.find((r) => r.key === "leftTurns")!.real, leftTurnsOf(model.g, real));
  // sans résultat de l'optimiseur : colonne vide
  assert.ok(comparison(model.g, real, plan, null).every((r) => r.opt === null && r.diff === null));
});
