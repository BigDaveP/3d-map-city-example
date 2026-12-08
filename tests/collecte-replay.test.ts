import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { COSTS } from "../src/lib/collecte/costs";
import type { RawRues } from "../src/lib/collecte/graph";
import { optimize, requiredArcs } from "../src/lib/collecte/optimize";
import type { Leg, Run, TourneesData } from "../src/lib/collecte/run";
import { atHour } from "../src/lib/territoire/day";
import { territoireStore } from "../src/client/territoire/store";
import { buildModel, comparison, leftTurnsOf, optimisedRun, optimisedWeekRun, planRun, weekRun } from "../src/client/territoire/modules/collecte/live";
import { advance, boundsOf, cutShort, gapMinutes, ghostWeeks, replayLimit, replayNow, replayRuns, replayStore, seek, setGhost, setReplaySpeed, start, stop, type ReplayState } from "../src/client/territoire/modules/collecte/replay";
import { optimisedRoute, type OptStore } from "../src/client/territoire/modules/collecte/optStore";

const at = (hhmm: string) => atHour(SCENARIO_DAY, hhmm);
const MIN = 60_000;

const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
const tournees = JSON.parse(readFileSync(new URL("../data/collecte/tournees.json", import.meta.url), "utf8")) as TourneesData;
const model = buildModel(raw, tournees);
const ID = "mar-ord-3";
const NOW = at("10:00");

const routes = new Map<string, ReturnType<typeof optimize>>();
/** Parcours de l'optimiseur pour une tournée (300 ms, mémorisé). */
function optRoute(id: string) {
  let r = routes.get(id);
  if (!r) {
    const tour = model.tours.get(id)!;
    r = optimize(model.g, requiredArcs(model.g, tour.edges, tour.truck), { truck: tour.truck, avoidLeft: false, capacity: tour.capacity, depot: model.sites.depot, dump: model.sites.dump }, 300);
    routes.set(id, r);
  }
  return r;
}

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
  // avec un parcours : roulé sous les aléas de la semaine rejouée
  const route = optRoute(ID);
  assert.equal(replayRuns(model, { ...s, ghost: { kind: "optimise" } }, [], route).ghost, optimisedWeekRun(model, ID, route, NOW, [], 1));
});

test("cette semaine, la relecture s'arrête à l'heure commune du lancement (la suite n'a pas eu lieu) ; une semaine passée va au bout", () => {
  const main = weekRun(model, ID, NOW, [], 0)!;
  const ghost = weekRun(model, ID, NOW, [], 1)!;
  assert.ok(main.end > NOW, "à 10 h, la tournée de cette semaine n'est pas finie");
  assert.equal(replayLimit(0, NOW), NOW);
  assert.equal(replayLimit(3, NOW), Infinity);
  assert.deepEqual(boundsOf(main, ghost, replayLimit(0, NOW)), [main.start, NOW]);
  assert.deepEqual(boundsOf(main, ghost, replayLimit(2, NOW)), [main.start, Math.max(main.end, ghost.end)]);
  assert.equal(cutShort({ bounds: [main.start, NOW] }, main, ghost), true);
  assert.equal(cutShort({ bounds: boundsOf(main, ghost) }, main, ghost), false);
  // après la fin de toutes les tournées (20 h) : rien à couper
  const late = weekRun(model, ID, at("20:00"), [], 0)!;
  assert.deepEqual(boundsOf(late, null, replayLimit(0, at("20:00"))), [late.start, late.end]);
  // seek ne dépasse jamais l'heure du lancement
  start({ tourId: ID, week: 0, ghost: { kind: "week", week: 1 }, at: NOW, bounds: boundsOf(main, ghost, replayLimit(0, NOW)), speed: 10 });
  seek(main.end);
  assert.equal(replayStore.getState().t, NOW);
  stop();
});

test("optimisedRoute : le seul sélecteur du parcours optimisé (recherche terminée, même tournée)", () => {
  const route = optRoute(ID);
  const base: OptStore = { state: "done", tourId: ID, avoidLeft: false, best: route, partials: 1, elapsedMs: 10, error: null };
  assert.equal(optimisedRoute(base, ID), route);
  assert.equal(optimisedRoute(base, "mar-ord-1"), null, "autre tournée");
  assert.equal(optimisedRoute(base, null), null);
  assert.equal(optimisedRoute({ ...base, state: "running" }, ID), null, "résultat partiel : pas pour la carte ni le fantôme");
  assert.equal(optimisedRoute({ ...base, state: "idle", best: null }, ID), null);
});

test("fantôme optimisé à armes égales : le parcours optimisé roulé sous les aléas de la même semaine", () => {
  for (const week of [0, 1, 2, 3]) {
    const base = weekRun(model, ID, NOW, [], week)!;
    const route = optRoute(ID);
    const run = optimisedWeekRun(model, ID, route, NOW, [], week)!;
    assert.equal(optimisedWeekRun(model, ID, route, NOW, [], week), run, "mémorisée par parcours et par semaine");
    // mêmes bacs oubliés (même côté de la même rue), mêmes rues fermées pendant la même fenêtre
    assert.deepEqual([...run.forgotten].sort(), [...base.forgotten].sort(), `semaine ${week} : bacs oubliés`);
    assert.deepEqual(run.blocked, base.blocked, `semaine ${week} : rues fermées`);
    assert.deepEqual(run.closure, base.closure);
    // la pause de 15 min au même temps de tournée
    const pause = (r: Run) => r.legs.find((l) => l.halt === "pause");
    assert.equal(!!pause(run), !!pause(base), `semaine ${week} : pause`);
    // les retours enregistrés de la semaine : autant de bacs ramassés que de bacs à ramasser
    const all = model.tours.get(ID)!.bins;
    assert.equal(base.totals.bins, run.totals.bins, `semaine ${week} : mêmes bacs ramassés (oubliés, retours)`);
    assert.ok(run.totals.bins <= all);
    // les aléas coûtent du temps aussi au parcours optimisé
    const free = optimisedRun(model, ID, route, NOW);
    assert.ok(run.totals.seconds > free.totals.seconds, `semaine ${week} : ${run.totals.seconds} ≤ ${free.totals.seconds}`);
  }
});

test("ghostWeeks : semaines −1 à −7 en ordures (−8 reprend la case de cette semaine), passages −2, −4, −6 en recyclage", () => {
  assert.deepEqual(ghostWeeks(model, ID, NOW, 0).map((w) => w.weeksAgo), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(ghostWeeks(model, ID, NOW, 3).map((w) => w.weeksAgo), [1, 2, 4, 5, 6, 7], "la semaine rejouée n'est pas son propre fantôme");
  assert.deepEqual(ghostWeeks(model, "mar-rec-p-1", NOW, 0).map((w) => w.weeksAgo), [2, 4, 6]);
});

// --- écart au fantôme
/**
 * Exécution factice à partir de tronçons [début, fin] (min après 7 h) : `serve` ramasse une part
 * `share` des bacs, `pause` s'arrête, sinon roulage à vide.
 */
function runOf(parts: { from: number; to: number; serve?: number; pause?: boolean }[]): Run {
  const s = at("07:00");
  const de = { e: 0, dir: 1 as const };
  let fill = 0;
  const legs: Leg[] = parts.map((x) => {
    const f0 = fill;
    fill += x.serve ?? 0;
    const leg: Leg = { t0: s + x.from * MIN, t1: s + x.to * MIN, de, serving: x.serve !== undefined, fill0: f0, fill1: fill };
    if (x.serve !== undefined) leg.side = "R";
    if (x.pause) leg.halt = "pause";
    return leg;
  });
  const end = parts[parts.length - 1].to;
  return { tourId: "x", start: s, end: s + end * MIN, legs, forgotten: [], blocked: [], closure: null, totals: { km: 0, deadKm: 0, seconds: end * 60, dumps: 0, bins: 0, litres: 0, co2: 0 } };
}

/** Un seul pas de service de `serveFrom` à `serveTo` (min après 7 h), trajets à vide avant et après. */
const fakeRun = (serveFrom: number, serveTo: number, end = serveTo + 10) =>
  runOf([
    { from: 0, to: serveFrom },
    { from: serveFrom, to: serveTo, serve: 0.5 },
    { from: serveTo, to: end },
  ]);

test("gapMinutes : au même nombre de bacs, à la position du moins avancé ; > 0 : le fantôme est en avance", () => {
  const main = fakeRun(10, 110); // sert de 7 h 10 à 8 h 50
  const ghost = fakeRun(10, 90); // plus rapide : de 7 h 10 à 8 h 30
  assert.equal(gapMinutes(main, ghost, at("07:05")), 0, "personne n'a encore ramassé : à égalité");
  // à 8 h 00 : le camion (le moins avancé) a fait 50 % en 60 min ; le fantôme avait atteint 50 % à 7 h 50
  assert.ok(Math.abs(gapMinutes(main, ghost, at("08:00")) - 10) < 1e-9, String(gapMinutes(main, ghost, at("08:00"))));
  // les deux au bout : l'écart de leurs derniers bacs
  assert.ok(Math.abs(gapMinutes(main, ghost, at("09:00")) - 20) < 1e-9);
  // inversé : le fantôme est en retard
  assert.ok(Math.abs(gapMinutes(ghost, main, at("08:00")) + 10) < 1e-9);
  assert.ok(Math.abs(gapMinutes(ghost, main, at("09:00")) + 20) < 1e-9);
  // service plus tardif (trajet plus long) : le temps perdu compte dès que l'autre a commencé
  assert.equal(gapMinutes(fakeRun(20, 120), fakeRun(10, 110), at("07:15")), 5);
});

test("gapMinutes ne regarde pas l'avenir : une pause que le moins avancé n'a pas encore prise ne compte pas avant d'avoir lieu", () => {
  const main = runOf([
    { from: 0, to: 10 },
    { from: 10, to: 70, serve: 0.5 },
  ]);
  // le fantôme (moins avancé) avec une pause à venir de 7 h 60 à 8 h 15, et le même sans la pause
  const withPause = runOf([
    { from: 0, to: 10 },
    { from: 10, to: 60, serve: 0.25 },
    { from: 60, to: 75, pause: true },
    { from: 75, to: 125, serve: 0.25 },
  ]);
  const noPause = runOf([
    { from: 0, to: 10 },
    { from: 10, to: 60, serve: 0.25 },
    { from: 60, to: 110, serve: 0.25 },
  ]);
  // à 7 h 40 : même passé, même écart (le fantôme à 30 % que le camion avait atteint à 7 h 28)
  assert.equal(gapMinutes(main, withPause, at("07:40")), gapMinutes(main, noPause, at("07:40")));
  assert.ok(Math.abs(gapMinutes(main, withPause, at("07:40")) + 12) < 1e-9, String(gapMinutes(main, withPause, at("07:40"))));
  // pendant la pause (passée, cette fois), le fantôme perd du temps minute par minute
  const during = [at("08:01"), at("08:05"), at("08:10")].map((x) => gapMinutes(main, withPause, x));
  assert.ok(during[0] > during[1] && during[1] > during[2], during.join(" "));
  assert.ok(Math.abs(during[1] - during[2] - 5) < 1e-9, "5 min de pause : 5 min de retard en plus");
});

test("gapMinutes sur des exécutions réelles : nul au départ, et identique si l'on retire l'avenir des deux exécutions", () => {
  // l'avenir retiré : seulement les pas déjà commencés à x
  const cut = (r: Run, x: number): Run => ({ ...r, legs: r.legs.filter((l) => l.t0 < x) });
  for (const [id, w, gw] of [[ID, 1, 2], ["mar-ord-7", 0, 1]] as const) {
    const main = weekRun(model, id, NOW, [], w)!;
    const ghost = weekRun(model, id, NOW, [], gw)!;
    assert.equal(gapMinutes(main, ghost, main.start), 0);
    const end = Math.max(main.end, ghost.end);
    for (let x = main.start + 5 * MIN; x <= end; x += 5 * MIN) {
      const g = gapMinutes(main, ghost, x);
      assert.ok(Number.isFinite(g) && Math.abs(g) < 120, `${id} : ${g}`);
      // la part des bacs se normalise sur toute la tournée : on compare sur les mêmes totaux
      const total = (r: Run) => r.legs.reduce((v, l) => v + (l.serving ? Math.max(0, l.fill1 - l.fill0) : 0), 0);
      const pad = (r: Run, c: Run): Run => ({ ...c, legs: [...c.legs, { t0: r.end + 1e9, t1: r.end + 2e9, de: { e: 0, dir: 1 }, serving: true, side: "R", fill0: 0, fill1: total(r) - total(c) }] });
      const past = gapMinutes(pad(main, cut(main, x)), pad(ghost, cut(ghost, x)), x);
      assert.ok(Math.abs(g - past) < 1e-6, `${id} à ${(x - main.start) / MIN} min : ${g} ≠ ${past} (l'avenir compte)`);
    }
  }
});

// --- comparaison : réel, planifié, optimisé (heuristique), simulés de façon comparable
test("leftTurnsOf : les virages à gauche d'une exécution sans aléa du plan sont ceux du plan", () => {
  for (const id of [ID, "mar-rec-p-1", "lun-ord-1"]) {
    const tour = model.tours.get(id)!;
    const run = planRun(model, id, NOW);
    assert.equal(leftTurnsOf(model.g, run), tour.plan.leftTurns, id);
    assert.equal(Math.round(run.totals.seconds), tour.plan.seconds + COSTS.pause.seconds, `${id} : durée nominale du plan, pause prévue comprise (C12)`);
    assert.equal(+run.totals.km.toFixed(2), tour.plan.km, `${id} : km du plan`);
  }
});

test("comparison : trois colonnes (réel de cette semaine, planifié, optimisé) et sept rangées, carburant et CO₂ compris ; écarts optimisé − planifié", () => {
  const real = weekRun(model, ID, NOW, [], 0)!;
  const plan = planRun(model, ID, NOW);
  const route = optRoute(ID);
  const opt = optimisedRun(model, ID, route, NOW);
  assert.equal(optimisedRun(model, ID, route, NOW), opt, "mémorisée par parcours");
  assert.equal(Math.round(opt.totals.seconds), Math.round(route.seconds + COSTS.pause.seconds), "sans aléa : la durée de l'optimiseur, pause prévue comprise");
  const rows = comparison(model.g, real, plan, opt);
  assert.deepEqual(rows.map((r) => r.key), ["km", "deadKm", "seconds", "dumps", "leftTurns", "litres", "co2"]);
  // carburant et CO₂ estimés : ceux de chaque exécution (facteurs de costs.ts)
  assert.equal(rows.find((r) => r.key === "litres")!.plan, plan.totals.litres);
  assert.equal(rows.find((r) => r.key === "co2")!.opt, opt.totals.co2);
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
