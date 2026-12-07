import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { co2Kg, COSTS, fuelLitres, type Stream, type TruckType } from "../src/lib/collecte/costs";
import { decodeGraph, type DirEdge, type RawRues } from "../src/lib/collecte/graph";
import { cityRoute, requiredArcs } from "../src/lib/collecte/optimize";
import {
  daySetOf,
  isoWeek,
  packSteps,
  positionAt,
  simulateRun,
  snowSlowZones,
  unpackSteps,
  weekSeed,
  weekStartOf,
  type ResumeData,
  type Run,
  type TourneesData,
  type TourRoute,
} from "../src/lib/collecte/run";
import { atHour, dayStartOf, type EnvAction } from "../src/lib/territoire/day";
import { distanceM } from "../src/lib/territoire/geo";

const HOUR = 3_600_000;
const raw = JSON.parse(readFileSync(new URL("../data/collecte/rues.json", import.meta.url), "utf8")) as RawRues;
const g = decodeGraph(raw);
const tournees = JSON.parse(readFileSync(new URL("../data/collecte/tournees.json", import.meta.url), "utf8")) as TourneesData;
const resumeUrl = new URL("../data/collecte/resume.json", import.meta.url);

/** Mardi 24 novembre 2026, journée de référence de la démo. */
const day = dayStartOf(SCENARIO_DAY);
const seven = atHour(day, "07:00");
const none = { slowZones: null, returns: [] };

/** Parcours planifié (de proche en proche) d'une tournée de tournees.json, recalculé ici. */
function routeOf(tourId: string): TourRoute {
  const set = tournees.daySets.find((s) => s.tours.some((t) => t.id === tourId))!;
  const tour = set.tours.find((t) => t.id === tourId)!;
  const truck: TruckType = set.truck;
  const stream: Stream = set.stream;
  const r = cityRoute(g, requiredArcs(g, tour.edges, truck), { truck, avoidLeft: false, capacity: COSTS.capacity[stream], depot: tournees.sites.depot.node, dump: tournees.sites.dump.node });
  return { tourId, stream, steps: r.steps, dumpAt: r.dumpAt };
}

const ORD = routeOf("lun-ord-1");
/** Une tournée de recyclage : plus de bacs par camion, au moins un vidage en cours de route si possible. */
const REC = routeOf("lun-rec-p-1");

/** Distance (m) d'un point à la géométrie d'une arête. */
function distToEdge(p: [number, number], de: DirEdge): number {
  const geom = g.edges[de.e].geom;
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 111_320;
  let best = Infinity;
  for (let i = 1; i < geom.length; i++) {
    const [ax, ay] = [(geom[i - 1][0] - p[0]) * kx, (geom[i - 1][1] - p[1]) * ky];
    const [bx, by] = [(geom[i][0] - p[0]) * kx, (geom[i][1] - p[1]) * ky];
    const dx = bx - ax;
    const dy = by - ay;
    const L = dx * dx + dy * dy;
    const u = L > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(ax + u * dx, ay + u * dy));
  }
  return best;
}

const legAt = (run: Run, t: number) => run.legs.findLast((l) => l.t0 <= t)!;

test("weekSeed : déterministe, propre à la tournée et à la semaine", () => {
  const w = weekStartOf(SCENARIO_DAY);
  assert.equal(weekSeed("lun-ord-1", w), weekSeed("lun-ord-1", w));
  assert.notEqual(weekSeed("lun-ord-1", w), weekSeed("lun-ord-2", w));
  assert.notEqual(weekSeed("lun-ord-1", w), weekSeed("lun-ord-1", w - 7 * 24 * HOUR));
  assert.ok(Number.isInteger(weekSeed("lun-ord-1", w)) && weekSeed("lun-ord-1", w) >= 0);
});

test("semaines : lundi local, semaine ISO, jeux de la fin de semaine", () => {
  const monday = weekStartOf(SCENARIO_DAY);
  assert.equal(monday, Date.UTC(2026, 10, 23, 5, 0)); // lundi 23 novembre 2026, minuit à Montréal
  assert.equal(weekStartOf(monday), monday);
  assert.equal(weekStartOf(monday + 7 * 24 * HOUR - 1), monday);
  assert.equal(isoWeek(SCENARIO_DAY), 48);
  assert.equal(isoWeek(Date.UTC(2027, 0, 1, 17)), 53); // vendredi 1er janvier 2027 : semaine 53 de 2026
  assert.equal(isoWeek(Date.UTC(2026, 0, 1, 17)), 1);
  // changement d'heure (dimanche 1er novembre 2026) : la semaine commence au lundi 26 octobre
  assert.equal(weekStartOf(Date.UTC(2026, 10, 1, 15)), Date.UTC(2026, 9, 26, 4, 0));
  const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 17);
  assert.deepEqual(daySetOf(at(2026, 11, 23)), { day: 0, parity: 0 }); // lundi, semaine 48
  assert.deepEqual(daySetOf(at(2026, 11, 27)), { day: 4, parity: 0 }); // vendredi
  assert.deepEqual(daySetOf(at(2026, 11, 28)), { day: 0, parity: 0 }); // samedi reprend lundi
  assert.deepEqual(daySetOf(at(2026, 11, 29)), { day: 1, parity: 0 }); // dimanche reprend mardi
  assert.deepEqual(daySetOf(at(2026, 12, 1)), { day: 1, parity: 1 }); // mardi, semaine 49
});

test("packSteps / unpackSteps : aller-retour exact", () => {
  const packed = packSteps(REC.steps);
  assert.ok(packed.every((v) => Number.isInteger(v) && v >= 0));
  assert.deepEqual(unpackSteps(packed), REC.steps);
});

test("simulateRun : la même graine donne la même exécution", () => {
  const a = simulateRun(g, ORD, seven, 42, none);
  const b = simulateRun(g, ORD, seven, 42, none);
  assert.deepEqual(a, b);
  const c = simulateRun(g, ORD, seven, 43, none);
  assert.notEqual(a.totals.seconds, c.totals.seconds);
});

test("simulateRun : aléas bornés, bacs oubliés aux identifiants stables, pause de 15 min vers 3 h", () => {
  const sides = new Set(ORD.steps.filter((s) => s.serve).flatMap((s) => (s.serve === "LR" ? ["L", "R"] : [s.serve!]).map((side) => `${s.de.e}:${side}`)));
  const counts = new Set<number>();
  for (let seed = 1; seed <= 30; seed++) {
    const run = simulateRun(g, ORD, seven, seed, none);
    assert.equal(run.tourId, "lun-ord-1");
    assert.ok(run.blocked.length <= 2);
    assert.ok(run.forgotten.length <= 3);
    counts.add(run.forgotten.length);
    for (const id of run.forgotten) {
      const [tour, e, side] = id.split(":");
      assert.equal(tour, "lun-ord-1");
      assert.ok(sides.has(`${e}:${side}`), id);
    }
    // une rue bloquée n'est plus parcourue
    for (const e of run.blocked) assert.ok(!run.legs.some((l) => l.de.e === e && !l.halt), `rue ${e} bloquée`);
    const pauses = run.legs.filter((l) => l.halt === "pause");
    assert.equal(pauses.length, 1);
    assert.equal(pauses[0].t1 - pauses[0].t0, 15 * 60_000);
    const after = (pauses[0].t0 - run.start) / HOUR;
    assert.ok(after >= 2.75 && after <= 3.5, `pause après ${after} h`);
    // les legs se suivent sans trou
    for (let i = 1; i < run.legs.length; i++) assert.equal(run.legs[i].t0, run.legs[i - 1].t1);
    assert.equal(run.legs[0].t0, run.start);
    assert.equal(run.legs.at(-1)!.t1, run.end);
  }
  assert.ok(counts.size >= 3, "le nombre de bacs oubliés varie selon la graine");
});

test("simulateRun : totaux tirés des legs ; carburant sur les heures de collecte, de vidage et de pause seulement", () => {
  const run = simulateRun(g, REC, seven, 7, none);
  const moving = run.legs.filter((l) => !l.halt);
  const km = moving.reduce((s, l) => s + g.edges[l.de.e].lenM, 0) / 1000;
  const deadKm = moving.filter((l) => !l.serving).reduce((s, l) => s + g.edges[l.de.e].lenM, 0) / 1000;
  const idleH = run.legs.filter((l) => l.serving || l.halt).reduce((s, l) => s + (l.t1 - l.t0), 0) / HOUR;
  assert.ok(Math.abs(run.totals.km - km) < 1e-9);
  assert.ok(Math.abs(run.totals.deadKm - deadKm) < 1e-9);
  assert.equal(run.totals.seconds, (run.end - run.start) / 1000);
  assert.equal(run.totals.dumps, run.legs.filter((l) => l.halt === "vidage").length);
  assert.equal(run.totals.dumps, REC.dumpAt.length);
  assert.ok(Math.abs(run.totals.litres - fuelLitres(km, idleH)) < 1e-9);
  assert.ok(Math.abs(run.totals.co2 - co2Kg(run.totals.litres)) < 1e-9);
  // les heures de roulage à vide ne sont pas comptées deux fois
  assert.ok(run.totals.litres < fuelLitres(km, run.totals.seconds / 3600));
  const planned = REC.steps.filter((s) => s.serve).reduce((s, st) => s + (st.serve === "L" ? g.edges[st.de.e].bins[0] : st.serve === "R" ? g.edges[st.de.e].bins[1] : g.edges[st.de.e].bins[0] + g.edges[st.de.e].bins[1]), 0);
  assert.equal(run.totals.bins, planned - run.forgotten.length);
  for (const l of run.legs.filter((x) => x.halt === "vidage")) assert.equal(l.t1 - l.t0, COSTS.unloadOnSiteSeconds * 1000);
});

test("positionAt : avant le départ, sur la géométrie du leg pendant la tournée, fini après", () => {
  const run = simulateRun(g, ORD, seven, 3, none);
  const before = positionAt(g, run, run.start - 60_000);
  assert.equal(before.state, "avant");
  assert.equal(before.progress, 0);
  const after = positionAt(g, run, run.end + 60_000);
  assert.equal(after.state, "fini");
  assert.equal(after.progress, 1);
  const states = new Set<string>();
  for (let t = run.start; t < run.end; t += 97_000) {
    const p = positionAt(g, run, t);
    const leg = legAt(run, t);
    states.add(p.state);
    assert.ok(distToEdge(p.at, leg.de) < 2, `à ${new Date(t).toISOString()}, ${distToEdge(p.at, leg.de)} m`);
    assert.ok(p.progress >= 0 && p.progress <= 1);
    assert.ok(p.bearing >= 0 && p.bearing < 360);
    assert.equal(p.state, leg.halt ?? (leg.serving ? "collecte" : "route"));
  }
  for (const s of ["route", "collecte", "vidage", "pause"]) assert.ok(states.has(s), s);
  // le camion part du garage et y revient
  assert.ok(distanceM(before.at, g.nodes[tournees.sites.depot.node]) < 1);
  assert.ok(distanceM(after.at, g.nodes[tournees.sites.depot.node]) < 1);
});

test("positionAt : le remplissage croît entre deux vidages et retombe à 0 après un vidage", () => {
  const run = simulateRun(g, REC, seven, 5, none);
  let prev = 0;
  let inDump = false;
  let resets = 0;
  for (let t = run.start; t <= run.end; t += 30_000) {
    const p = positionAt(g, run, t);
    assert.ok(p.fill >= 0 && p.fill <= 1.05, `remplissage ${p.fill}`);
    if (p.state === "vidage") inDump = true;
    else {
      if (inDump) {
        assert.equal(p.fill, 0, "vide après le vidage");
        resets++;
        inDump = false;
      } else assert.ok(p.fill >= prev - 1e-12, `remplissage décroissant à ${t}`);
      prev = p.fill;
    }
  }
  assert.equal(resets, REC.dumpAt.length);
});

test("simulateRun : la neige de la nuit ralentit les rues de la zone, jusqu'à 11 h", () => {
  const inA = (r: TourRoute) => r.steps.filter((s) => g.edges[s.de.e].zone === "A").length;
  const tourA = tournees.daySets.flatMap((s) => s.tours).find((t) => t.edges.filter((e) => g.edges[e].zone === "A").length > t.edges.length / 2)!;
  assert.ok(tourA, "une tournée en zone A");
  const route = routeOf(tourA.id);
  assert.ok(inA(route) > 0);
  const dry = simulateRun(g, route, seven, 11, none);
  const snow = simulateRun(g, route, seven, 11, { slowZones: ["A"], returns: [] });
  assert.ok(snow.totals.seconds > dry.totals.seconds + 60, `${snow.totals.seconds} > ${dry.totals.seconds}`);
  // une autre zone ne change rien à une tournée qui n'y passe pas
  if (!route.steps.some((s) => g.edges[s.de.e].zone === "C")) assert.equal(simulateRun(g, route, seven, 11, { slowZones: ["C"], returns: [] }).totals.seconds, dry.totals.seconds);
  // après 11 h, la neige ne compte plus
  const noon = atHour(day, "11:00");
  assert.equal(simulateRun(g, route, noon, 11, { slowZones: ["A"], returns: [] }).totals.seconds, simulateRun(g, route, noon, 11, none).totals.seconds);
});

test("simulateRun : un retour planifié à 10 h ajoute après 10 h un leg qui sert ce bac", () => {
  const base = simulateRun(g, ORD, seven, 9, none);
  const step = ORD.steps.find((s) => s.serve === "R" || s.serve === "LR")!;
  const bin = `lun-ord-1:${step.de.e}:R`;
  const ten = atHour(day, "10:00");
  const withReturn = simulateRun(g, ORD, seven, 9, { slowZones: null, returns: [{ bin, at: ten }] });
  const serving = (r: Run) => r.legs.filter((l) => l.serving && l.de.e === step.de.e);
  assert.equal(serving(withReturn).length, serving(base).length + 1, "les passages prévus et le retour");
  const extra = serving(withReturn).filter((l) => l.t0 >= ten && Math.abs(l.fill1 - l.fill0 - 1 / COSTS.capacity.ordures) < 1e-12);
  assert.ok(extra.length >= 1, "un passage après 10 h qui ramasse un bac");
  assert.ok(withReturn.totals.seconds > base.totals.seconds);
  assert.equal(withReturn.totals.bins, base.totals.bins + 1);
  assert.deepEqual(withReturn.forgotten, base.forgotten);
  // avant 10 h, rien ne change
  const until = (r: Run) => r.legs.filter((l) => l.t1 <= ten);
  assert.deepEqual(until(withReturn), until(base));
  // un retour pour une autre tournée est ignoré
  assert.deepEqual(simulateRun(g, ORD, seven, 9, { slowZones: null, returns: [{ bin: `lun-ord-2:${step.de.e}:R`, at: ten }] }), base);
});

test("snowSlowZones : zones de la nuit précédente en vigueur, sinon null", () => {
  const prev = dayStartOf(day - 12 * HOUR);
  const banAB: EnvAction[] = [{ at: atHour(prev, "08:00"), kind: "ban", zones: ["A", "B"] }];
  const noBan: EnvAction[] = [{ at: atHour(prev, "08:00"), kind: "ban", zones: [] }];
  assert.deepEqual(snowSlowZones(atHour(day, "08:00"), banAB), ["A", "B"]);
  assert.equal(snowSlowZones(atHour(day, "08:00"), noBan), null);
  // sans décision du visiteur, la direction interdit les trois zones à 10 h la veille
  assert.deepEqual(snowSlowZones(atHour(day, "08:00"), []), ["A", "B", "C"]);
  // une décision du jour même (pour la nuit suivante) ne change pas la matinée
  assert.deepEqual(snowSlowZones(atHour(day, "09:00"), [...banAB, { at: atHour(day, "08:30"), kind: "ban", zones: [] }]), ["A", "B"]);
});

test("tournees.json : parcours planifié et historique par tournée", () => {
  for (const set of tournees.daySets) {
    for (const tour of set.tours) {
      assert.ok(tour.route.steps.length > 0, tour.id);
      assert.equal(tour.weeks.length, set.stream === "ordures" ? 9 : 5, tour.id);
      assert.equal(tour.weeks.at(-1)!.weekStart, set.weekStart);
      for (let i = 1; i < tour.weeks.length; i++) assert.equal(isoWeek(tour.weeks[i].weekStart) - isoWeek(tour.weeks[i - 1].weekStart), set.stream === "ordures" ? 1 : 2);
      if (set.parity !== null) for (const w of tour.weeks) assert.equal(isoWeek(w.weekStart) % 2, set.parity);
      assert.equal(tour.weeks.at(-1)!.returns.length, 0, "la semaine en cours : pas de retour planifié d'avance");
    }
  }
});

test("tournees.json : une semaine passée se rejoue à l'identique depuis le parcours et la graine", () => {
  const set = tournees.daySets[0];
  const tour = set.tours[2];
  const w = tour.weeks[3];
  const route: TourRoute = { tourId: tour.id, stream: set.stream, steps: unpackSteps(tour.route.steps), dumpAt: tour.route.dumpAt };
  const run = simulateRun(g, route, w.start, weekSeed(tour.id, w.weekStart), { slowZones: null, returns: w.returns });
  assert.equal(w.totals.seconds, Math.round(run.totals.seconds));
  assert.equal(w.totals.km, +run.totals.km.toFixed(2));
  assert.equal(w.totals.bins, run.totals.bins);
  assert.equal(w.returns.length, run.forgotten.length);
});

test("routes /api/collecte/{rues,tournees,resume} : statiques, elles servent les fichiers", async () => {
  const routes = { rues: await import("../src/app/api/collecte/rues/route"), tournees: await import("../src/app/api/collecte/tournees/route"), resume: await import("../src/app/api/collecte/resume/route") };
  const { getCollecteData } = await import("../src/server/collecte");
  assert.equal(getCollecteData(), getCollecteData(), "mémorisé");
  for (const [name, route] of Object.entries(routes)) {
    assert.equal(route.dynamic, "force-static", name);
    const res = await route.GET();
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    assert.deepEqual(await res.json(), JSON.parse(readFileSync(new URL(`../data/collecte/${name}.json`, import.meta.url), "utf8")), name);
  }
});

test("resume.json : l'entrée d'une tournée concorde avec simulateRun sur la même graine", () => {
  assert.ok(existsSync(resumeUrl), "resume.json existe");
  const resume = JSON.parse(readFileSync(resumeUrl, "utf8")) as ResumeData;
  assert.equal(resume.daySets.length, tournees.daySets.length);
  for (const [k, id] of [[0, "lun-ord-3"], [5, "lun-rec-p-2"]] as const) {
    const set = tournees.daySets[k];
    const tour = set.tours.find((t) => t.id === id)!;
    const entry = resume.daySets[k].tours.find((t) => t.id === id)!;
    assert.equal(resume.daySets[k].weekStart, set.weekStart);
    const route: TourRoute = { tourId: id, stream: set.stream, steps: unpackSteps(tour.route.steps), dumpAt: tour.route.dumpAt };
    const start = atHour(dayStartOf(set.weekStart + (set.day * 24 + 12) * HOUR), "07:00");
    const run = simulateRun(g, route, start, weekSeed(id, set.weekStart), none);
    assert.equal(entry.plannedStartMin, 420);
    assert.ok(Math.abs(entry.plannedEndMin - (420 + (run.end - run.start) / 60_000)) <= 1, id);
    assert.deepEqual(entry.hazards.forgotten, run.forgotten);
    assert.equal(entry.hazards.blockedEdge, run.blocked[0] ?? null);
    assert.equal(entry.hazards.bins.length, run.forgotten.length);
    for (const b of entry.hazards.bins) assert.equal(b.street, g.edges[Number(b.id.split(":")[1])].name);
    assert.equal(entry.dumps.length, run.totals.dumps);
    for (const [s, e] of entry.dumps) assert.ok(s >= 420 && e > s && e <= entry.plannedEndMin);
  }
});
