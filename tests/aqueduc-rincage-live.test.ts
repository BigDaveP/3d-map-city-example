import assert from "node:assert/strict";
import { test } from "node:test";
import { crewView, FLUSH_TAG_MAX, flushStateLabel, liveFlush, stackLevels, stepTags } from "../src/client/aqueduc/rincage/live";
import type { FlushCampaign } from "../src/lib/aqueduc/rincage";
import { schedule, type ActiveFlush } from "../src/lib/aqueduc/rincagePlan";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { atHour, type EnvAction } from "../src/lib/territoire/day";

const MIN = 60_000;
const at = (hhmm: string) => atHour(SCENARIO_DAY, hhmm);

// étape 0 : 3 vannes, 60 L/s, 5 min de rinçage ; étape 1 : 9 vannes (au-delà des 8 étiquettes) ; étape 2 : aucune vanne
const CAMPAIGN: FlushCampaign = {
  sectorId: "centre-ville",
  sectorName: "Centre-ville",
  steps: [
    { hydrant: "61P0223", at: [-72.54, 46.34], segs: [0], valves: ["V-A", "V-B", "V-C"], unvalved: 0, volumeM3: 4.2, flowLs: 60, velocity: 1.5, flushMin: 5, drop: false, addresses: 10 },
    { hydrant: "61P0224", at: [-72.53, 46.34], segs: [1], valves: Array.from({ length: 9 }, (_, i) => `W-${i}`), unvalved: 0, volumeM3: 12.5, flowLs: 26.507, velocity: 1.5, flushMin: 8, drop: true, addresses: 4 },
    { hydrant: "61P0225", at: [-72.52, 46.34], segs: [2], valves: [], unvalved: 1, volumeM3: 1, flowLs: 11.781, velocity: 1.5, flushMin: 5, drop: false, addresses: 2 },
  ],
  tranches: [[0, 3]],
  unflushed: 0,
  lengthM: 300,
  unflushedM: 0,
};
const plan = schedule(CAMPAIGN, 0, at("14:00"), new Set());
const f: ActiveFlush = { plan, plannedAt: at("13:20"), cancelledAt: null };
// vannes de l'étape 1 de plus en plus loin du poteau ; V-C sans position connue
const VALVES: Record<string, [number, number]> = {
  "V-A": [-72.5401, 46.34],
  "V-B": [-72.5402, 46.34],
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`W-${i}`, [-72.53 - (9 - i) * 0.0001, 46.34]])),
};

test("liveFlush : rinçage du jour et son état à l'heure t ; rien sans plan", () => {
  const actions: EnvAction[] = [{ at: at("13:20"), kind: "rincage", plan }];
  assert.equal(liveFlush(at("13:59"), actions)?.s.phase, "planifie");
  assert.equal(liveFlush(at("14:02"), actions)?.s.phase, "deplacement");
  assert.equal(liveFlush(at("14:02"), []), null);
});

test("flushStateLabel : la ligne d'état partagée par le panneau et l'alerte (départ, déplacement, manœuvre, rinçage)", () => {
  assert.equal(flushStateLabel(f, at("13:30")), "Départ à 14 h 00");
  assert.equal(flushStateLabel(f, at("14:02")), "Étape 1 sur 3 · équipe en route vers le poteau 61P0223 (simulé)");
  assert.equal(flushStateLabel(f, at("14:07")), "Étape 1 sur 3 · fermeture des vannes (simulé)");
  assert.equal(flushStateLabel(f, at("14:16")), "Étape 1 sur 3 · poteau 61P0223 ouvert (simulé)");
  assert.equal(flushStateLabel(f, plan.end + MIN), "");
});

test("crewView : titre, temps restant de l'étape, phase, vannes et poteau, volume et vannes de l'étape (P40)", () => {
  const go = crewView(f, at("14:02"), VALVES)!;
  assert.equal(go.title, "Équipe de rinçage · étape 1 sur 3");
  assert.equal(go.remaining, "18 min");
  assert.equal(go.phase, "Déplacement");
  assert.equal(go.state, "3 vannes à fermer · poteau 61P0223 fermé");
  assert.equal(go.volume, "4,2 m³ (estimé) · vannes V-A, V-B, V-C");

  const turn = crewView(f, at("14:07") + 30_000, VALVES)!;
  assert.equal(turn.phase, "Manœuvre des vannes");
  assert.equal(turn.remaining, "13 min");
  assert.equal(turn.state, "3 vannes fermées · poteau 61P0223 fermé");

  const flush = crewView(f, at("14:16"), VALVES)!;
  assert.equal(flush.phase, "Rinçage · 60 L/s");
  assert.equal(flush.remaining, "4 min");
  assert.equal(flush.state, "3 vannes fermées · poteau 61P0223 ouvert");

  // dernière minute entamée : « 1 min », jamais « 0 min »
  assert.equal(crewView(f, plan.steps[0].t1 - 10_000, VALVES)!.remaining, "1 min");
  // sans vanne : l'étape le dit ; une vanne : singulier
  const bare = crewView(f, plan.steps[2].t0 + 16 * MIN, VALVES)!;
  assert.equal(bare.state, "aucune vanne à fermer · poteau 61P0225 ouvert");
  assert.equal(bare.volume, "1 m³ (estimé)");
  assert.equal(bare.phase, "Rinçage · 12 L/s");
  // hors d'une étape : pas d'équipe
  assert.equal(crewView(f, at("13:59"), VALVES), null);
  assert.equal(crewView(f, plan.end, VALVES), null);
  assert.equal(crewView({ ...f, cancelledAt: at("14:10") }, at("14:16"), VALVES), null);
});

test("crewView : le contenu (sa clé) ne change qu'à une minute ou une phase", () => {
  const k = (t: number) => crewView(f, t, VALVES)!.key;
  assert.equal(k(at("14:02") + 1_000), k(at("14:02") + 50_000));
  assert.notEqual(k(at("14:02") + 50_000), k(at("14:03") + 1_000));
  // passage du déplacement à la manœuvre, à la même minute restante près
  assert.notEqual(k(at("14:05") - 1_000), k(at("14:05")));
});

test("stepTags : étiquettes de l'étape en cours seulement ; vannes fermées puis poteau ouvert ; 8 au plus, les plus proches du poteau, « +N »", () => {
  const st = (t: number) => liveFlush(t, [{ at: at("13:20"), kind: "rincage", plan }])!.s;
  assert.deepEqual(stepTags(f, st(at("14:02")), VALVES), { tags: [], more: 0 });
  // manœuvre : vannes fermées seulement ; V-C sans position n'a pas d'étiquette et compte dans « +N »
  const turn = stepTags(f, st(at("14:07")), VALVES);
  assert.deepEqual(turn.tags.map((x) => [x.key, x.text]), [
    ["valve:V-A", "Fermée"],
    ["valve:V-B", "Fermée"],
  ]);
  assert.equal(turn.more, 1);
  // rinçage : le poteau d'abord, puis les vannes les plus proches de lui
  const flush = stepTags(f, st(at("14:16")), VALVES);
  assert.deepEqual(flush.tags.map((x) => x.key), ["hydrant:61P0223", "valve:V-A", "valve:V-B"]);
  assert.deepEqual(flush.tags[0].at, [-72.54, 46.34]);
  assert.equal(flush.tags[0].text, "Ouvert");
  // 9 vannes et un poteau : 8 étiquettes en tout, les 7 vannes les plus proches, « +2 »
  const many = stepTags(f, st(plan.steps[1].t0 + 16 * MIN), VALVES);
  assert.equal(FLUSH_TAG_MAX, 8);
  assert.equal(many.tags.length, 8);
  assert.deepEqual(many.tags.slice(1).map((x) => x.id), ["W-8", "W-7", "W-6", "W-5", "W-4", "W-3", "W-2"]);
  assert.equal(many.more, 2);
  assert.equal(crewView(f, plan.steps[1].t0 + 16 * MIN, VALVES)!.more, 2);
  // fini, planifié ou annulé : aucune
  assert.deepEqual(stepTags(f, st(plan.end), VALVES), { tags: [], more: 0 });
});

test("stackLevels : des étiquettes qui se recouvrent à l'écran s'empilent ; la fiche de l'équipe passe au-dessus de celles qu'elle recouvrirait", () => {
  const tag = { w: 128, h: 26 };
  const card = { w: 264, h: 118 };
  // trois étiquettes au même endroit, une quatrième loin : 0, 1, 2 puis 0 ; la fiche au poteau, au niveau 3
  const near = [
    { x: 500, y: 400 },
    { x: 510, y: 402 },
    { x: 490, y: 398 },
    { x: 900, y: 400 },
  ];
  assert.deepEqual(stackLevels(near, tag, { x: 500, y: 400 }, card), { levels: [0, 1, 2, 0], crew: 3 });
  // deux étiquettes côte à côte sans se toucher : même niveau ; aucune étiquette : la fiche au niveau 0
  assert.deepEqual(stackLevels([{ x: 100, y: 100 }, { x: 240, y: 100 }], tag, null, card), { levels: [0, 0], crew: 0 });
  assert.deepEqual(stackLevels([], tag, { x: 0, y: 0 }, card), { levels: [], crew: 0 });
  // une étiquette au niveau 0, une autre juste au-dessus à l'écran (déjà dégagée) : niveau 0 aussi
  assert.deepEqual(stackLevels([{ x: 100, y: 100 }, { x: 100, y: 60 }], tag, null, card).levels, [0, 0]);
});
