import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { co2Kg, COSTS, fuelLitres, HAZARDS, type Stream, type TruckType } from "../src/lib/collecte/costs";
import { collecteAlerts, lateAt, toursOn } from "../src/lib/collecte/alerts";
import { decodeGraph, type DirEdge, type RawRues } from "../src/lib/collecte/graph";
import { cityRoute, requiredArcs } from "../src/lib/collecte/optimize";
import {
  breakdownOf,
  daySetOf,
  nominalFor,
  packSteps,
  passLeg,
  pastWeeks,
  plannedFor,
  positionAt,
  ROTATION,
  simulateRun,
  slotSeed,
  snowSlowZones,
  unpackSteps,
  weekLabel,
  weekIndex,
  weekSeed,
  weekSlot,
  weekStartOf,
  type ResumeData,
  type Run,
  type TourneesData,
  type TourRoute,
} from "../src/lib/collecte/run";
import { atHour, dayStartOf, type EnvAction, type ZoneId } from "../src/lib/territoire/day";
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

test("weekSeed : propre à la tournée et à la case de la rotation (compte continu des semaines mod 8)", () => {
  const w = weekStartOf(SCENARIO_DAY);
  const week = 7 * 24 * HOUR;
  assert.equal(weekSlot(w), 151 % ROTATION);
  assert.equal(weekSeed("lun-ord-1", w), slotSeed("lun-ord-1", 7));
  assert.equal(weekSeed("lun-ord-1", w), weekSeed("lun-ord-1", weekStartOf(w - 8 * week + 2 * 24 * HOUR)), "8 semaines plus tôt : même case");
  assert.notEqual(weekSeed("lun-ord-1", w), weekSeed("lun-ord-2", w));
  assert.notEqual(weekSeed("lun-ord-1", w), weekSeed("lun-ord-1", weekStartOf(w - week + 2 * 24 * HOUR)));
  assert.equal(new Set(Array.from({ length: ROTATION }, (_, k) => slotSeed("lun-ord-1", k))).size, ROTATION);
  assert.ok(Number.isInteger(weekSeed("lun-ord-1", w)) && weekSeed("lun-ord-1", w) >= 0);
});

test("pastWeeks : historique relatif à la date réelle, libellés relatifs", () => {
  // mardi 24 novembre 2026 (151 semaines après le lundi 1er janvier 2024 : case 7, impaire)
  const ord = pastWeeks(SCENARIO_DAY, null);
  assert.equal(ord.length, 8);
  assert.deepEqual(ord.map((w) => w.weeksAgo), [8, 7, 6, 5, 4, 3, 2, 1]);
  assert.equal(ord.at(-1)!.weekStart, Date.UTC(2026, 10, 16, 5));
  assert.equal(ord.at(-1)!.label, "semaine dernière");
  assert.equal(ord[0].label, "il y a 8 semaines");
  assert.equal(ord[0].weekStart, Date.UTC(2026, 8, 28, 4)); // lundi 28 septembre, heure avancée
  assert.deepEqual(ord.map((w) => w.slot), [7, 0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(ord.map((w) => w.slot), ord.map((w) => weekSlot(w.weekStart)));
  // recyclage : les 4 passages précédents de la parité du compte des semaines
  const pair = pastWeeks(SCENARIO_DAY, 0);
  assert.deepEqual(pair.map((w) => w.weeksAgo), [7, 5, 3, 1]);
  assert.deepEqual(pair.map((w) => weekIndex(w.weekStart) % 2), [0, 0, 0, 0]);
  const impair = pastWeeks(SCENARIO_DAY, 1);
  assert.deepEqual(impair.map((w) => w.weeksAgo), [8, 6, 4, 2]);
  assert.deepEqual(impair.map((w) => w.slot % 2), [1, 1, 1, 1]);
  assert.equal(weekLabel(0), "cette semaine");
  assert.equal(weekLabel(3), "il y a 3 semaines");
  // au passage de l'année (2026 a 53 semaines ISO, la 53e commence le 28 décembre) : les cases se suivent
  const jan = pastWeeks(Date.UTC(2027, 0, 13, 17), null);
  assert.deepEqual(jan.slice(-3).map((w) => w.weekStart), [Date.UTC(2026, 11, 21, 5), Date.UTC(2026, 11, 28, 5), Date.UTC(2027, 0, 4, 5)]);
  assert.deepEqual(jan.slice(-3).map((w) => w.slot), [3, 4, 5]);
});

test("compte des semaines (C13) : lundis depuis le 1er janvier 2024, continu ; case = compte mod 8, parité = compte mod 2", () => {
  const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 17);
  assert.equal(weekIndex(at(2024, 1, 1)), 0, "lundi de référence");
  assert.equal(weekIndex(at(2024, 1, 7)), 0, "son dimanche");
  assert.equal(weekIndex(at(2024, 1, 8)), 1);
  assert.equal(weekIndex(SCENARIO_DAY), 151);
  assert.equal(weekIndex(at(2026, 12, 28)), 156, "semaine ISO 53 de 2026");
  assert.equal(weekIndex(at(2027, 1, 4)), 157, "semaine ISO 1 de 2027 : la suivante");
  // aucune collision au passage de l'année ni au changement d'heure : chaque semaine avance d'une case
  // et change de parité, sur trois ans
  const week = 7 * 24 * HOUR;
  let prev = weekStartOf(at(2025, 6, 2));
  for (let n = 0; n < 160; n++) {
    const next = weekStartOf(prev + week + 2 * 24 * HOUR);
    assert.equal(weekIndex(next), weekIndex(prev) + 1);
    assert.equal(weekSlot(next), (weekSlot(prev) + 1) % ROTATION, new Date(next).toISOString());
    assert.notEqual(daySetOf(next).parity, daySetOf(prev).parity, new Date(next).toISOString());
    prev = next;
  }
  // avant la référence : toujours une case de 0 à 7
  assert.equal(weekSlot(at(2023, 12, 25)), 7);
  assert.equal(daySetOf(at(2023, 12, 25)).parity, 1);
});

test("semaines : lundi local, parité du compte des semaines, jeux de la fin de semaine", () => {
  const monday = weekStartOf(SCENARIO_DAY);
  assert.equal(monday, Date.UTC(2026, 10, 23, 5, 0)); // lundi 23 novembre 2026, minuit à Montréal
  assert.equal(weekStartOf(monday), monday);
  assert.equal(weekStartOf(monday + 7 * 24 * HOUR - 1), monday);
  // changement d'heure (dimanche 1er novembre 2026) : la semaine commence au lundi 26 octobre
  assert.equal(weekStartOf(Date.UTC(2026, 10, 1, 15)), Date.UTC(2026, 9, 26, 4, 0));
  const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 17);
  assert.deepEqual(daySetOf(at(2026, 11, 23)), { day: 0, parity: 1 }); // lundi, semaine 151
  assert.deepEqual(daySetOf(at(2026, 11, 27)), { day: 4, parity: 1 }); // vendredi
  assert.deepEqual(daySetOf(at(2026, 11, 28)), { day: 0, parity: 1 }); // samedi reprend lundi
  assert.deepEqual(daySetOf(at(2026, 11, 29)), { day: 1, parity: 1 }); // dimanche reprend mardi
  assert.deepEqual(daySetOf(at(2026, 12, 1)), { day: 1, parity: 0 }); // mardi, semaine 152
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
    // une rue fermée n'est pas parcourue pendant sa fermeture de 2 h, qui commence dans les 5 premières heures
    assert.equal(run.closure === null, run.blocked.length === 0);
    if (run.closure) {
      const [from, to] = run.closure;
      assert.equal(to - from, 2 * HOUR);
      assert.ok(from >= run.start && from <= run.start + 5 * HOUR);
      for (const e of run.blocked) assert.ok(!run.legs.some((l) => l.de.e === e && !l.halt && l.t0 >= from && l.t0 < to), `rue ${e} fermée`);
    }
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

test("simulateRun : garde des retours, un retour décidé avant le passage sur le côté du bac est ignoré", () => {
  // une graine avec un bac oublié passé après 8 h (assez tard pour dater un retour avant)
  const pick = Array.from({ length: 60 }, (_, k) => k + 1)
    .map((seed) => ({ seed, run: simulateRun(g, ORD, seven, seed, none) }))
    .map((x) => ({ ...x, bin: x.run.forgotten.find((b) => passLeg(x.run, b)!.t1 > seven + HOUR) }))
    .find((x) => x.bin)!;
  assert.ok(pick, "un bac oublié passé après 8 h");
  const { seed, run: base, bin } = pick;
  const pass = passLeg(base, bin!)!.t1;
  const withReturn = (at: number) => simulateRun(g, ORD, seven, seed, { slowZones: null, returns: [{ bin: bin!, at }] });
  // décidé 10 min avant le passage : ignoré, l'exécution est celle sans retour
  assert.deepEqual(withReturn(pass - 10 * 60_000), base);
  // décidé après le passage : un bac de plus ramassé, la tournée s'allonge
  const after = withReturn(pass + 5 * 60_000);
  assert.equal(after.totals.bins, base.totals.bins + 1);
  assert.ok(after.end > base.end);
  // à une minute près (décisions datées à la minute, comme l'historique) : il compte encore
  assert.equal(withReturn(pass - 30_000).totals.bins, base.totals.bins + 1);
  // deux retours pour le même bac, le premier trop tôt : la garde passe avant le dédoublonnage, le
  // retour valable compte (quel que soit l'ordre donné), comme dans les alertes (`toursOn`)
  const valid = withReturn(pass + 5 * 60_000);
  const both = (order: number[]) => simulateRun(g, ORD, seven, seed, { slowZones: null, returns: order.map((at) => ({ bin: bin!, at })) });
  assert.deepEqual(both([pass - 10 * 60_000, pass + 5 * 60_000]), valid);
  assert.deepEqual(both([pass + 5 * 60_000, pass - 10 * 60_000]), valid);
  // deux retours valables : le premier décidé compte, une seule fois
  assert.deepEqual(both([pass + 20 * 60_000, pass + 5 * 60_000]), valid);
  // un côté que le parcours ne sert pas n'a pas de passage : ignoré
  const unserved = g.edges.findIndex((_, e) => !ORD.steps.some((s) => s.de.e === e && s.serve));
  assert.deepEqual(simulateRun(g, ORD, seven, seed, { slowZones: null, returns: [{ bin: `lun-ord-1:${unserved}:L`, at: seven + 3 * HOUR }] }), base);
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

/** Départ à 7 h du jour du jeu, la semaine de SCENARIO_DAY (sans neige, les totaux ne dépendent pas de la date). */
const startOf = (setDay: number) => atHour(dayStartOf(weekStartOf(SCENARIO_DAY) + (setDay * 24 + 12) * HOUR), "07:00");
const minutes = (start: number, t: number) => 420 + (t - start) / 60_000;
const atOf = (start: number, atMin: number) => start + (atMin - 420) * 60_000;

const unpackRoute = (h: { set: TourneesData["daySets"][number]; tour: TourneesData["daySets"][number]["tours"][number] }): TourRoute => ({ tourId: h.tour.id, stream: h.set.stream, steps: unpackSteps(h.tour.route.steps), dumpAt: h.tour.route.dumpAt });

/** Chaque exécution de l'historique, rejouée depuis le parcours, la graine de sa case et ses retours. */
const history = tournees.daySets.flatMap((set) =>
  set.tours.flatMap((tour) => {
    const route: TourRoute = { tourId: tour.id, stream: set.stream, steps: unpackSteps(tour.route.steps), dumpAt: tour.route.dumpAt };
    const start = startOf(set.day);
    return tour.slots.flatMap((slot, k) => (slot ? [{ set, tour, slot, k, replay: () => simulateRun(g, route, start, slotSeed(tour.id, k), { slowZones: null, returns: slot.returns.map((r) => ({ bin: r.bin, at: atOf(start, r.atMin) })) }) }] : []));
  }),
);

test("tournees.json : parcours planifié et 8 cases de rotation par tournée", () => {
  for (const set of tournees.daySets) {
    for (const tour of set.tours) {
      assert.ok(tour.route.steps.length > 0, tour.id);
      assert.equal(tour.slots.length, ROTATION, tour.id);
      tour.slots.forEach((slot, k) => assert.equal(slot === null, set.parity !== null && k % 2 !== set.parity, `${tour.id} case ${k}`));
    }
  }
  assert.equal(history.length, 50 * 8 + 50 * 4);
});

test("tournees.json : une case de l'historique se rejoue à l'identique, sans repartir du garage", () => {
  for (const h of [history[3], history[217], history[455]]) {
    const run = h.replay();
    assert.equal(h.slot.totals.seconds, Math.round(run.totals.seconds));
    assert.equal(h.slot.totals.km, +run.totals.km.toFixed(2));
    assert.equal(h.slot.totals.bins, run.totals.bins);
    assert.equal(h.slot.returns.length, run.forgotten.length);
    // retours faits en chemin : pas d'attente, la tournée ne reprend pas après son retour au garage
    assert.equal(run.totals.seconds, (run.end - run.start) / 1000);
  }
});

test("exécutions plausibles (C5, C14) : écart au planifié médian ≤ 25 min, max ≤ 60 min (60 + 60 avec une panne), aucune au-delà de 9 h", () => {
  const gaps: number[] = [];
  const withBreakdown: number[] = [];
  let longest = 0;
  for (const h of history) {
    const run = h.replay();
    assert.equal(Math.round(run.totals.seconds), h.slot.totals.seconds, `${h.tour.id} case ${h.k}`);
    assert.equal(run.totals.seconds, (run.end - run.start) / 1000, `${h.tour.id} case ${h.k} : retours en chemin`);
    // contre le plan nominal, pause prévue comprise (C12)
    const gap = (run.totals.seconds - h.tour.route.seconds - COSTS.pause.seconds) / 60;
    (run.breakdown ? withBreakdown : gaps).push(gap);
    longest = Math.max(longest, run.totals.seconds / 3600);
  }
  const all = [...gaps, ...withBreakdown].sort((a, b) => a - b);
  gaps.sort((a, b) => a - b);
  const median = all[Math.floor(all.length / 2)];
  assert.ok(median <= 25, `écart médian ${median.toFixed(1)} min`);
  assert.ok(gaps.at(-1)! <= 60, `écart max sans panne ${gaps.at(-1)!.toFixed(1)} min`);
  // une panne ajoute 30 à 60 min d'arrêt : au plus 60 + 60
  assert.ok(Math.max(...withBreakdown) <= 60 + HAZARDS.breakdown.minutes[1], `écart max avec une panne ${Math.max(...withBreakdown).toFixed(1)} min`);
  assert.ok(withBreakdown.length > 0, "l'historique a des pannes");
  assert.ok(gaps[0] > 0, "l'exécution n'est jamais plus courte que le planifié");
  assert.ok(longest <= 9, `exécution la plus longue ${longest.toFixed(2)} h`);
});

test("routes /api/collecte/{rues,tournees,resume} : statiques, elles servent les fichiers, en cache un jour", async () => {
  const routes = { rues: await import("../src/app/api/collecte/rues/route"), tournees: await import("../src/app/api/collecte/tournees/route"), resume: await import("../src/app/api/collecte/resume/route") };
  const { getCollecteData } = await import("../src/server/collecte");
  assert.equal(getCollecteData(), getCollecteData(), "mémorisé");
  for (const [name, route] of Object.entries(routes)) {
    assert.equal(route.dynamic, "force-static", name);
    const res = await route.GET();
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    // comme /api/aqueduc/network : le worker de l'optimiseur ne recharge pas les rues à chaque lancement
    assert.equal(res.headers.get("cache-control"), "public, max-age=86400", name);
    assert.deepEqual(await res.json(), JSON.parse(readFileSync(new URL(`../data/collecte/${name}.json`, import.meta.url), "utf8")), name);
  }
});

test("resume.json : chaque case concorde avec simulateRun sur la même graine, sans neige et avec", () => {
  assert.ok(existsSync(resumeUrl), "resume.json existe");
  const resume = JSON.parse(readFileSync(resumeUrl, "utf8")) as ResumeData;
  assert.equal(resume.daySets.length, tournees.daySets.length);
  for (const [id, slot] of [["lun-ord-3", 0], ["lun-rec-p-2", 6], ["mar-rec-i-4", 3]] as const) {
    const k = tournees.daySets.findIndex((s) => s.tours.some((t) => t.id === id));
    const set = tournees.daySets[k];
    const tour = set.tours.find((t) => t.id === id)!;
    const rt = resume.daySets[k].tours.find((t) => t.id === id)!;
    const entry = rt.slots[slot]!;
    const route: TourRoute = { tourId: id, stream: set.stream, steps: unpackSteps(tour.route.steps), dumpAt: tour.route.dumpAt };
    // n'importe quel jour : celui d'une semaine réelle de cette case, avant le changement d'heure ou après
    const week = pastWeeks(SCENARIO_DAY, null).find((w) => w.slot === slot)!.weekStart;
    const start = atHour(dayStartOf(week + (set.day * 24 + 12) * HOUR), "07:00");
    const seed = weekSeed(id, weekStartOf(start));
    assert.equal(seed, slotSeed(id, slot));
    const run = simulateRun(g, route, start, seed, none);
    assert.equal(entry.plannedStartMin, 420);
    assert.ok(Math.abs(entry.plannedEndMin - minutes(start, run.end)) <= 1, id);
    assert.deepEqual(entry.hazards.forgotten, run.forgotten);
    assert.equal(entry.hazards.blockedEdge, run.blocked[0] ?? null);
    assert.equal(entry.hazards.closure === null, run.closure === null);
    if (run.closure) assert.ok(Math.abs(entry.hazards.closure![0] - minutes(start, run.closure[0])) <= 0.1);
    assert.equal(entry.hazards.bins.length, run.forgotten.length);
    for (const b of entry.hazards.bins) assert.equal(b.street, g.edges[Number(b.id.split(":")[1])].name);
    assert.equal(entry.dumps.length, run.totals.dumps);
    for (const [s, e] of entry.dumps) assert.ok(s >= 420 && e > s && e <= entry.plannedEndMin);
    // C5 : le plan du jour tient compte de la neige connue à 7 h, zone par zone
    assert.deepEqual(plannedFor(entry, rt.snowZones, null).endMin, entry.plannedEndMin);
    for (const zones of [["A"], ["B"], ["C"], ["A", "B"], ["A", "B", "C"]] as ZoneId[][]) {
      const snowy = simulateRun(g, route, start, seed, { slowZones: zones, returns: [] });
      const plan = plannedFor(entry, rt.snowZones, zones);
      assert.ok(Math.abs(plan.endMin - minutes(start, snowy.end)) <= 1, `${id} ${zones.join("")}`);
      assert.equal(plan.dumps.length, snowy.totals.dumps);
      assert.equal(plan.passMin.length, entry.hazards.bins.length);
      if (zones.some((z) => rt.snowZones.includes(z))) assert.ok(plan.endMin > entry.plannedEndMin, `${id} ${zones.join("")} ralentie`);
    }
  }
});

/** Premier pas qui sert le côté d'un bac, trouvé ici sans `passLeg`. */
const sideLeg = (run: Run, bin: string) => {
  const [, e, side] = bin.split(":");
  return run.legs.find((l) => l.serving && l.de.e === Number(e) && (l.side === side || l.side === "LR"))!;
};
const resumeData = JSON.parse(readFileSync(resumeUrl, "utf8")) as ResumeData;
/** Chaque case du résumé, avec de quoi la rejouer sans retour. */
const resumeSlots = tournees.daySets.flatMap((set, k) =>
  set.tours.flatMap((tour, i) => {
    const route: TourRoute = { tourId: tour.id, stream: set.stream, steps: unpackSteps(tour.route.steps), dumpAt: tour.route.dumpAt };
    const rt = resumeData.daySets[k].tours[i];
    const start = startOf(set.day);
    return rt.slots.flatMap((entry, slot) => (entry ? [{ set, tour, rt, entry, slot, route, start, run: (cond: { slowZones: ZoneId[] | null; hazards?: boolean } = none) => simulateRun(g, route, start, slotSeed(tour.id, slot), { returns: [], ...cond }) }] : []));
  }),
);

test("simulateRun : chaque pas qui sert porte son côté, et passLeg prend le passage du bon côté", () => {
  const run = simulateRun(g, REC, seven, 5, none);
  for (const l of run.legs) assert.equal(l.side !== undefined, l.serving);
  // une rue servie un côté à la fois : deux passages, chacun le sien
  const twice = REC.steps.find((s) => s.serve === "L" && REC.steps.some((t) => t.de.e === s.de.e && t.serve === "R"))!;
  assert.ok(twice, "une rue servie des deux côtés en deux passages");
  const left = passLeg(run, `lun-rec-p-1:${twice.de.e}:L`)!;
  const right = passLeg(run, `lun-rec-p-1:${twice.de.e}:R`)!;
  assert.equal(left.side, "L");
  assert.equal(right.side, "R");
  assert.notEqual(left.t1, right.t1);
});

test("resume.json : chaque passMin est la fin du passage qui sert le côté du bac, avec et sans neige", () => {
  let twoSided = 0;
  for (const c of resumeSlots) {
    const run = c.run();
    c.entry.hazards.bins.forEach((b, i) => {
      const leg = sideLeg(run, b.id);
      assert.ok(b.passMin >= minutes(c.start, leg.t1) - 0.06 && b.passMin <= minutes(c.start, leg.t1) + 0.06, `${b.id} : ${b.passMin} ≠ ${minutes(c.start, leg.t1)}`);
      const e = Number(b.id.split(":")[1]);
      if (run.legs.some((l) => l.serving && l.de.e === e && l !== leg)) twoSided++;
      assert.equal(c.entry.hazards.forgotten[i], b.id);
    });
  }
  assert.ok(twoSided > 50, `bacs sur des rues servies en deux passages : ${twoSided}`);
  // avec la neige : les passages se décalent, toujours du bon côté
  for (const c of resumeSlots.filter((_, i) => i % 37 === 0)) {
    for (const key of Object.keys(c.entry.snow)) {
      const run = c.run({ slowZones: key.split("") as ZoneId[] });
      c.entry.snow[key].passMin.forEach((p, i) => assert.ok(Math.abs(p - minutes(c.start, sideLeg(run, c.entry.hazards.bins[i].id).t1)) <= 0.06, `${c.tour.id} ${key}`));
    }
  }
});

test("tournees.json : chaque retour de l'historique est décidé après le passage du bon côté", () => {
  let n = 0;
  for (const h of history) {
    const run = simulateRun(g, unpackRoute(h), startOf(h.set.day), slotSeed(h.tour.id, h.k), none);
    for (const r of h.slot.returns) {
      assert.ok(atOf(startOf(h.set.day), r.atMin) >= sideLeg(run, r.bin).t1 - 60_000, `${r.bin} décidé avant son passage`);
      n++;
    }
  }
  assert.ok(n > 300);
});

test("simulateRun sans aléa : le parcours nominal, de la durée de Route.seconds plus la pause prévue à 3 h 00 (C12)", () => {
  for (const id of ["lun-ord-1", "lun-rec-p-1"]) {
    const set = tournees.daySets.find((s) => s.tours.some((t) => t.id === id))!;
    const r = cityRoute(g, requiredArcs(g, set.tours.find((t) => t.id === id)!.edges, set.truck), { truck: set.truck, avoidLeft: false, capacity: COSTS.capacity[set.stream], depot: tournees.sites.depot.node, dump: tournees.sites.dump.node });
    const route: TourRoute = { tourId: id, stream: set.stream, steps: r.steps, dumpAt: r.dumpAt };
    for (const seed of [1, 2, 3]) {
      const run = simulateRun(g, route, seven, seed, { slowZones: null, returns: [], hazards: false });
      assert.deepEqual([run.forgotten, run.blocked, run.closure], [[], [], null]);
      // la pause est du travail prévu (C12) : 15 min, au premier pas après 3 h 00 de tournée
      const pauses = run.legs.filter((l) => l.halt === "pause");
      assert.equal(pauses.length, 1, `${id} : une pause au plan`);
      assert.equal(pauses[0].t1 - pauses[0].t0, COSTS.pause.seconds * 1000);
      const before = run.legs[run.legs.indexOf(pauses[0]) - 1];
      assert.ok(pauses[0].t0 - seven >= COSTS.pause.plannedAfterH * 3_600_000, "pas avant 3 h 00");
      assert.ok(before.t0 - seven < COSTS.pause.plannedAfterH * 3_600_000, "au premier pas après 3 h 00");
      // au millième de seconde près : les instants sont des millisecondes flottantes, additionnées
      assert.ok(Math.abs(run.totals.seconds - (r.seconds + COSTS.pause.seconds)) < 1e-3, `${id} : ${run.totals.seconds} ≠ ${r.seconds} + pause`);
      assert.deepEqual(run.legs.filter((l) => !l.halt).map((l) => l.de), r.steps.map((s) => s.de), "les mêmes pas que le parcours");
    }
  }
});

test("nominalFor : concorde avec le parcours nominal rejoué, sans neige et avec", () => {
  for (const c of resumeSlots.filter((_, i) => i % 23 === 0)) {
    assert.ok(Math.abs(nominalFor(c.entry, c.rt.snowZones, null) - minutes(c.start, c.run({ slowZones: null, hazards: false }).end)) <= 0.06, c.tour.id);
    // le plan du répartiteur compte la pause prévue (C12)
    assert.ok(Math.abs(c.entry.nominalEndMin - (420 + (c.tour.route.seconds + COSTS.pause.seconds) / 60)) <= 0.06, c.tour.id);
    for (const zones of [["A"], ["B"], ["C"], ["A", "C"], ["A", "B", "C"]] as ZoneId[][]) {
      const nominal = c.run({ slowZones: zones, hazards: false });
      assert.ok(Math.abs(nominalFor(c.entry, c.rt.snowZones, zones) - minutes(c.start, nominal.end)) <= 0.06, `${c.tour.id} ${zones.join("")}`);
    }
  }
});

test("retards (C6, C12, C14) : sans panne, les aléas seuls restent sous 20 min ; une panne met en retard ; des retours planifiés peuvent faire passer le seuil", () => {
  for (const zones of [null, ["A"], ["A", "B"], ["A", "B", "C"]] as (ZoneId[] | null)[]) {
    const plans = resumeSlots.map((c) => ({ p: plannedFor(c.entry, c.rt.snowZones, zones), nominal: nominalFor(c.entry, c.rt.snowZones, zones) }));
    // une panne de 30 à 60 min fait passer le seuil, quelle que soit la neige
    for (const { p, nominal } of plans.filter((x) => x.p.breakdown)) assert.ok(p.endMin - nominal > COSTS.lateAlertMinutes, `panne sans retard : ${(p.endMin - nominal).toFixed(1)} min`);
    const gaps = plans.filter((x) => !x.p.breakdown).map(({ p, nominal }) => p.endMin - nominal);
    // l'exécution n'est pas en avance sur le plan nominal, pause comprise (à une minute près : un bac oublié
    // raccourcit un passage), et ses aléas seuls ne la mettent jamais en retard
    assert.ok(Math.min(...gaps) > -1, `neige ${zones?.join("") ?? "aucune"} : ${Math.min(...gaps).toFixed(1)} min`);
    assert.ok(Math.max(...gaps) <= COSTS.lateAlertMinutes, `neige ${zones?.join("") ?? "aucune"} : ${Math.max(...gaps).toFixed(1)} min`);
  }
  // avec tous ses retours planifiés, une case peut passer le seuil : l'alerte reste atteignable
  const withReturns = resumeSlots.filter((c) => c.entry.plannedEndMin + c.entry.hazards.bins.reduce((v, b) => v + b.returnMin, 0) - c.entry.nominalEndMin > COSTS.lateAlertMinutes);
  assert.ok(withReturns.length >= 1, "aucune case ne peut passer en retard");
});

test("panne (C14) : 30 des 600 cases (5 %), arrêt de 30 à 60 min sans travail prévu, toutes en retard", () => {
  const broken = resumeSlots.filter((c) => c.entry.hazards.breakdown);
  assert.equal(resumeSlots.length, 600);
  assert.equal(broken.length, 30);
  const late = resumeSlots.filter((c) => c.entry.plannedEndMin - c.entry.nominalEndMin > COSTS.lateAlertMinutes);
  assert.deepEqual(late.map((c) => `${c.tour.id}#${c.slot}`), broken.map((c) => `${c.tour.id}#${c.slot}`));
  const pct = (100 * late.length) / resumeSlots.length;
  assert.ok(pct >= 3 && pct <= 8, `${pct} % en retard`);
  for (const c of broken.slice(0, 6)) {
    const run = c.run();
    const legs = run.legs.filter((l) => l.halt === "panne");
    assert.equal(legs.length, 1, c.tour.id);
    const [leg] = legs;
    assert.deepEqual(run.breakdown, [leg.t0, leg.t1]);
    const min = (leg.t1 - leg.t0) / 60_000;
    assert.ok(Number.isInteger(min) && min >= 30 && min <= 60, `${min} min`);
    assert.equal(leg.work, 0, "une panne n'accomplit aucun travail prévu");
    assert.equal(positionAt(g, run, (leg.t0 + leg.t1) / 2).state, "panne");
    // sans aléa, aucune panne
    assert.equal(c.run({ slowZones: null, hazards: false }).breakdown, null);
    // la panne ne change aucun autre tirage de la graine
    const salt = HAZARDS.breakdown.salt;
    try {
      (HAZARDS.breakdown as { salt: number }).salt = salt + 1;
      const other = c.run();
      assert.deepEqual([other.forgotten, other.blocked, other.closure], [run.forgotten, run.blocked, run.closure]);
    } finally {
      (HAZARDS.breakdown as { salt: number }).salt = salt;
    }
  }
  // tirage : rare, borné, et sans panne pour une graine qui n'en tire pas
  let n = 0;
  for (let seed = 0; seed < 20_000; seed++) {
    const b = breakdownOf(seed, 6 * 3600);
    if (!b) continue;
    n++;
    assert.ok(b.afterS >= 0.15 * 6 * 3600 && b.afterS <= 0.85 * 6 * 3600);
    assert.ok(b.seconds >= 30 * 60 && b.seconds <= 60 * 60 && b.seconds % 60 === 0);
  }
  assert.ok(n / 20_000 > 0.03 && n / 20_000 < 0.05, `${n} pannes sur 20 000`);
});

test("matinée de démo (C14) : mar-ord-3 tombe en panne à 9 h 20, en retard dès ce moment et jusqu'à la fin de sa tournée", () => {
  const at = (hhmm: string) => atHour(day, hhmm);
  const late = (t: number) => toursOn(t, [], resumeData, snowSlowZones(t, [])).filter((x) => x.lateSince !== null && t >= x.lateSince && t < x.end);
  const x = toursOn(at("10:00"), [], resumeData, snowSlowZones(at("10:00"), [])).find((y) => y.id === "mar-ord-3")!;
  assert.ok(x.breakdown, "panne de la matinée de démo");
  // minutes du résumé au dixième : 9 h 20,8, lue « 9 h 20 » (minute entamée, comme « depuis »)
  assert.ok(x.breakdown.start >= at("09:20") && x.breakdown.start < at("09:21"), new Date(x.breakdown.start).toISOString());
  assert.ok(Math.abs(x.breakdown.minutes - 47) < 1e-6, `${x.breakdown.minutes} min`);
  assert.equal(x.lateSince, x.breakdown.start, "le retard se déclare au début de la panne");
  assert.deepEqual(late(at("10:00")).map((y) => y.id), ["mar-ord-3"]);
  assert.deepEqual(late(at("14:05")).map((y) => y.id), ["mar-ord-3"]);
  // avant la panne, personne ne la connaît : à l'heure, fin projetée sans elle
  const before = toursOn(at("09:00"), [], resumeData, snowSlowZones(at("09:00"), [])).find((y) => y.id === "mar-ord-3")!;
  assert.deepEqual(late(at("09:00")), []);
  assert.ok(before.lateMin <= COSTS.lateAlertMinutes && Math.abs(x.lateMin - before.lateMin - 47) < 1e-6, `${before.lateMin} → ${x.lateMin}`);
  assert.ok(Math.abs(before.end - (x.end - 47 * 60_000)) < 1, "fin projetée sans la panne");
  // l'alerte de la cloche, avec la panne
  const alert = collecteAlerts(at("10:00"), [], resumeData, snowSlowZones(at("10:00"), [])).find((a) => a.id === "collecte-retard-mar-ord-3")!;
  assert.equal(alert.at, x.breakdown.start);
  assert.match(alert.detail, /panne de 47 min à 9 h 20/);
  // en direct : le camion est arrêté à 10 h 00 (exécution du jour, neige de la nuit comprise)
  const c = resumeSlots.find((y) => y.tour.id === "mar-ord-3" && y.slot === weekSlot(SCENARIO_DAY))!;
  const run = simulateRun(g, c.route, seven, weekSeed("mar-ord-3", SCENARIO_DAY), { slowZones: snowSlowZones(at("10:00"), []), returns: [] });
  assert.equal(positionAt(g, run, at("10:00")).state, "panne");
  assert.ok(Math.abs(run.breakdown![0] - x.breakdown.start) < 3_000 && Math.abs(run.breakdown![1] - x.breakdown.end) < 3_000, "même panne que le résumé (au dixième de minute)");
});

/** Résumé sans JavaScript rendu à l'heure t, dans un processus sans la condition react-server (react-dom/server y est refusé). */
function renderCollecteSummary(t: number): string {
  const code = `
    import { readFileSync } from "node:fs";
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import { CollecteSummaryView } from "./src/app/carte/[env]/CollecteSummaryView.tsx";
    const resume = JSON.parse(readFileSync("data/collecte/resume.json", "utf8"));
    process.stdout.write(renderToStaticMarkup(createElement(CollecteSummaryView, { t: ${t}, resume })));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { encoding: "utf8" });
}

test("en retard seulement à partir de lateSince (C14) : résumé sans JavaScript avant et pendant la panne de démo", () => {
  const at = (hhmm: string) => atHour(day, hhmm);
  const tours = (t: number) => toursOn(t, [], resumeData, snowSlowZones(t, []));
  const x9 = tours(at("09:00")).find((y) => y.id === "mar-ord-3")!;
  // la panne est connue d'avance dans le résumé : lateSince est dans le futur à 9 h
  assert.ok(x9.lateSince !== null && x9.lateSince > at("09:00"));
  assert.equal(lateAt(x9, at("09:00")), false);
  assert.equal(lateAt(tours(at("10:00")).find((y) => y.id === "mar-ord-3")!, at("10:00")), true);
  assert.equal(tours(at("00:30")).filter((y) => lateAt(y, at("00:30"))).length, 0);
  // la ligne de mar-ord-3 du résumé : pas en alerte à minuit ni à 9 h, en alerte à 10 h
  const row = (html: string) => /<tr><th scope="row">mar-ord-3 [^]*?<\/tr>/.exec(html)?.[0] ?? "";
  for (const hhmm of ["00:30", "09:00"]) {
    const html = renderCollecteSummary(at(hhmm));
    assert.ok(row(html), `ligne mar-ord-3 à ${hhmm}`);
    assert.doesNotMatch(row(html), /aq-warn/, `pas en retard à ${hhmm}`);
    assert.doesNotMatch(html, /aq-num aq-warn/, `aucune tournée en retard à ${hhmm}`);
  }
  const ten = renderCollecteSummary(at("10:00"));
  assert.match(row(ten), /aq-num aq-warn">\+45 min/);
});

test("adresses des données de la collecte : marquées de l'empreinte des fichiers (cache d'un jour), posée par next.config.ts en build comme en développement ; sans empreinte, adresse nue", async () => {
  const { collecteDataUrl } = await import("../src/lib/collecte/dataUrl");
  assert.equal(collecteDataUrl("resume", "abc123"), "/api/collecte/resume?v=abc123");
  assert.equal(collecteDataUrl("rues", undefined), "/api/collecte/rues");
  // next.config.ts pose l'empreinte des trois fichiers
  const config = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
  assert.match(config, /COLLECTE_DATA_VERSION: collecteVersion/);
});
