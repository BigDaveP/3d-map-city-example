import assert from "node:assert/strict";
import { test } from "node:test";
import { CREW_VALVES_MAX, crewLabel, crewView, FLUSH_TAG_MAX, liveFlush, stackBoxes, stackLevels, stepTags, stepVolume } from "../src/client/aqueduc/rincage/live";
import type { FlushCampaign } from "../src/lib/aqueduc/rincage";
import { rincageAlerts } from "../src/lib/aqueduc/rincageAlerts";
import { flushStateLabel, schedule, type ActiveFlush } from "../src/lib/aqueduc/rincagePlan";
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

test("flushStateLabel : la ligne d'état partagée par le panneau et l'alerte « rinçage en cours » (départ, déplacement, manœuvre, rinçage)", () => {
  assert.equal(flushStateLabel(f, at("13:30")), "Départ à 14 h 00");
  assert.equal(flushStateLabel(f, at("14:02")), "Étape 1 sur 3 · équipe en route vers le poteau 61P0223 (simulé)");
  assert.equal(flushStateLabel(f, at("14:07")), "Étape 1 sur 3 · fermeture des vannes (simulé)");
  assert.equal(flushStateLabel(f, at("14:16")), "Étape 1 sur 3 · poteau 61P0223 ouvert (simulé)");
  assert.equal(flushStateLabel(f, plan.end + MIN), "");
  // l'alerte « rinçage en cours » porte la même ligne, à chaque phase
  const actions: EnvAction[] = [{ at: at("13:20"), kind: "rincage", plan }];
  for (const t of [at("14:02"), at("14:07"), at("14:16"), plan.steps[1].t0 + 2 * MIN]) {
    const cours = rincageAlerts(t, actions).find((x) => x.id === "rincage-cours");
    assert.equal(cours?.detail, flushStateLabel(f, t));
  }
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
  // 9 vannes : la fiche n'en nomme que 3, « … +6 » ; la liste des étapes les nomme toutes
  const many = crewView(f, plan.steps[1].t0 + 2 * MIN, VALVES)!;
  assert.equal(CREW_VALVES_MAX, 3);
  assert.equal(many.volume, "12,5 m³ (estimé) · vannes W-0, W-1, W-2 … +6");
  assert.equal(stepVolume(plan.steps[1]), `12,5 m³ (estimé) · vannes ${plan.steps[1].valves.join(", ")}`);
  // hors d'une étape : pas d'équipe
  assert.equal(crewView(f, at("13:59"), VALVES), null);
  assert.equal(crewView(f, plan.end, VALVES), null);
  assert.equal(crewView({ ...f, cancelledAt: at("14:10") }, at("14:16"), VALVES), null);
});

test("stepVolume : 8 vannes, plafonnées à 3 pour la fiche (« … +5 ») ; une seule vanne, au singulier", () => {
  const eight = { volumeM3: 7.25, valves: Array.from({ length: 8 }, (_, i) => `13V00${i}`) };
  assert.equal(stepVolume(eight), `7,3 m³ (estimé) · vannes ${eight.valves.join(", ")}`);
  assert.equal(stepVolume(eight, 3), "7,3 m³ (estimé) · vannes 13V000, 13V001, 13V002 … +5");
  assert.equal(stepVolume({ volumeM3: 2, valves: ["13V3754"] }, 3), "2 m³ (estimé) · vanne 13V3754");
  assert.equal(stepVolume({ volumeM3: 2, valves: ["A", "B", "C"] }, 3), "2 m³ (estimé) · vannes A, B, C");
});

test("crewLabel : le nom accessible de la fiche garde la casse des unités (« L/s »)", () => {
  const v = crewView(f, at("14:16"), VALVES)!;
  assert.equal(
    crewLabel(v),
    "Équipe de rinçage · étape 1 sur 3 : 4 min restantes, rinçage · 60 L/s ; 3 vannes fermées · poteau 61P0223 ouvert ; 4,2 m³ (estimé) · vannes V-A, V-B, V-C (simulé). Ouvrir l'étape dans le plan du rinçage.",
  );
  assert.match(crewLabel(crewView(f, at("14:07"), VALVES)!), /, manœuvre des vannes ;/);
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

test("stackBoxes : la boîte de chaque niveau telle qu'elle serait dessinée ; la fiche, agrandie en montant (perspective), passe au-dessus de l'étiquette qu'elle atteindrait", () => {
  const A = { x0: 0, y0: 0, x1: 100, y1: 20 };
  const B = { x0: 0, y0: -30, x1: 100, y1: -10 };
  // deux étiquettes au même point : 0 puis 1
  const tagAt = (_: number, level: number) => (level === 0 ? A : level === 1 ? B : { x0: 0, y0: -60, x1: 100, y1: -40 });
  // la fiche s'élargit vers la gauche en montant : au niveau 1 elle atteint B, au niveau 2 elle est dégagée
  const crewAt = (level: number) => [{ x0: 90, y0: -50, x1: 400, y1: 10 }, { x0: 80, y0: -90, x1: 400, y1: -25 }, { x0: 70, y0: -130, x1: 400, y1: -65 }][level] ?? null;
  assert.deepEqual(stackBoxes(2, tagAt, crewAt), { levels: [0, 1], crew: 2 });
  // une fiche qui ne s'élargit pas (bord gauche à 101 px) reste au niveau 0, à côté des étiquettes
  assert.deepEqual(stackBoxes(2, tagAt, (level) => ({ ...crewAt(level)!, x0: 101 })), { levels: [0, 1], crew: 0 });
  // vue de dessus : monter rapproche de la caméra sans remonter à l'écran ; la fiche reste au niveau 0
  const grow = (level: number) => ({ x0: 50 - 10 * level, y0: -10 - 10 * level, x1: 150 + 10 * level, y1: 30 + 10 * level });
  assert.deepEqual(stackBoxes(1, () => A, grow), { levels: [0], crew: 0 });
  // hors de l'écran (derrière la caméra) : niveau 0, et pas d'obstacle pour les suivantes
  assert.deepEqual(stackBoxes(2, (i, level) => (i === 0 ? null : tagAt(i, level)), null), { levels: [0, 0], crew: 0 });
});

/**
 * Caméra à perspective (P42) : écran `VIEW`, focale 800 px, cible au sol au centre de l'écran à 300 m,
 * inclinée de `pitch` degrés depuis la verticale. Une surface face caméra de w × h px (0,375 m par px au
 * sol) est posée au point `at` (m), son bas élevé de 14 px plus 30 px par niveau, comme `liftPx`.
 */
const VIEW = { w: 1280, h: 800 };
function billboards(pitch: number) {
  const th = (pitch * Math.PI) / 180;
  const D = 300;
  const F = 800;
  const M = D / F;
  const cam = [0, -D * Math.sin(th), D * Math.cos(th)];
  const fwd = [0, Math.sin(th), -Math.cos(th)];
  const up = [0, Math.cos(th), Math.sin(th)];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const screen = (p: number[]): [number, number] | null => {
    const q = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
    const z = dot(q, fwd);
    return z <= 1 ? null : [VIEW.w / 2 + (F * q[0]) / z, VIEW.h / 2 - (F * dot(q, up)) / z];
  };
  return (at: [number, number], size: { w: number; h: number }, level: number) => {
    const lift = (14 + level * 30) * M;
    const pts: [number, number][] = [];
    for (const u of [-size.w / 2, size.w / 2])
      for (const v of [0, size.h]) {
        const q = screen([at[0] + u * M, at[1] + v * M * up[1], lift + v * M * up[2]]);
        if (!q) return null;
        pts.push(q);
      }
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
}

test("stackBoxes (P42) : 7 vannes et un poteau au même point ; aucune montée n'agrandit une boîte de plus de 1,25 fois ni ne la pousse hors de l'écran (niveau 0 sinon)", () => {
  const tag = { w: 128, h: 26 };
  const card = { w: 264, h: 118 };
  const width = (b: { x0: number; x1: number }) => b.x1 - b.x0;
  const onScreen = (b: { x0: number; y0: number; x1: number; y1: number }) => b.x0 >= 0 && b.y0 >= 0 && b.x1 <= VIEW.w && b.y1 <= VIEW.h;
  // 10° : vue presque de dessus, monter rapproche de la caméra (670 px de large à la re-revue) ;
  // 58° (par défaut) au centre ou plus loin : la fiche sortait par le haut (−84 px à la re-revue)
  for (const [pitch, y] of [[10, 0], [10, 100], [58, 0], [58, 60], [58, 120]] as const) {
    const box = billboards(pitch);
    const at: [number, number] = [0, y];
    const r = stackBoxes(8, (_, level) => box(at, tag, level), (level) => box(at, card, level), VIEW);
    const all = [...r.levels.map((level) => [tag, level] as const), [card, r.crew] as const];
    for (const [size, level] of all) {
      const b = box(at, size, level)!;
      const b0 = box(at, size, 0)!;
      assert.ok(width(b) <= 1.25 * width(b0), `${pitch}° y=${y} : ${width(b).toFixed(0)} px au niveau ${level}, ${width(b0).toFixed(0)} px au sol`);
      assert.ok(onScreen(b), `${pitch}° y=${y} : boîte au niveau ${level} hors de l'écran (haut ${b.y0.toFixed(0)} px)`);
    }
  }
  // à 58° près du centre, l'empilement reste là où il tient : deux étiquettes, puis la fiche au-dessus
  const box = billboards(58);
  assert.deepEqual(stackBoxes(2, (_, level) => box([0, 0], tag, level), (level) => box([0, 0], card, level), VIEW), { levels: [0, 1], crew: 2 });
  // une boîte déjà coupée au sol par un bord ne compte pas comme poussée hors de l'écran par ce bord
  const low = (_: number, level: number) => ({ x0: 0, y0: 790 - 30 * level, x1: 100, y1: 810 - 30 * level });
  assert.deepEqual(stackBoxes(2, low, null, VIEW), { levels: [0, 1], crew: 0 });
});

test("stackBoxes (P42) : une boîte déjà coupée au sol par le haut n'est pas montée plus loin hors de l'écran ; le débordement compte, pas seulement le bord franchi", () => {
  // deux étiquettes au même point, la première coupée de 1 px par le haut au niveau 0 : la seconde
  // monterait de 30 px de plus hors de l'écran, elle reste au niveau 0 (recouvrement accepté)
  const top = (_: number, level: number) => ({ x0: 500, y0: -1 - 30 * level, x1: 600, y1: 19 - 30 * level });
  assert.deepEqual(stackBoxes(2, top, null, VIEW), { levels: [0, 0], crew: 0 });
  // la fiche de l'équipe au poteau, son haut à 1 px au-dessus de l'écran : elle ne monte pas au-dessus des étiquettes
  const tag = (_: number, level: number) => ({ x0: 500, y0: 140 - 30 * level, x1: 600, y1: 160 - 30 * level });
  const crew = (level: number) => ({ x0: 450, y0: -1 - 30 * level, x1: 714, y1: 117 - 30 * level });
  const r = stackBoxes(3, tag, crew, VIEW);
  assert.equal(r.crew, 0);
  // même règle à gauche : une montée qui déborde davantage par la gauche (perspective) est refusée
  const left = (_: number, level: number) => ({ x0: -2 - 5 * level, y0: 400 - 30 * level, x1: 98 + 5 * level, y1: 420 - 30 * level });
  assert.deepEqual(stackBoxes(2, left, null, VIEW), { levels: [0, 0], crew: 0 });
});

test("stackLevels (P42, mode classique) : marqueurs de taille fixe ; une montée qui sortirait par le haut de l'écran reste au niveau 0, ailleurs l'empilement tient", () => {
  const tag = { w: 128, h: 26 };
  const card = { w: 264, h: 118 };
  const view = { w: 1280, h: 800 };
  // au milieu de l'écran : trois étiquettes au même point s'empilent, la fiche passe au-dessus
  const mid = [{ x: 600, y: 400 }, { x: 600, y: 400 }, { x: 600, y: 400 }];
  assert.deepEqual(stackLevels(mid, tag, { x: 600, y: 400 }, card, view), { levels: [0, 1, 2], crew: 3 });
  // près du haut (y = 120) : la fiche au niveau 3 (bas à 120 − 90, haut à −88) sortirait de l'écran,
  // elle reste au niveau 0 ; les étiquettes tiennent (haut à 120 − 60 − 26 = 34 px)
  const high = [{ x: 600, y: 120 }, { x: 600, y: 120 }, { x: 600, y: 120 }];
  assert.deepEqual(stackLevels(high, tag, { x: 600, y: 120 }, card, view), { levels: [0, 1, 2], crew: 0 });
  // tout en haut (y = 40) : la deuxième étiquette (haut à 40 − 30 − 26 = −16) sortirait, niveau 0 ;
  // sans écran donné (ancien appel), l'empilement l'aurait montée
  const top = [{ x: 600, y: 40 }, { x: 600, y: 40 }];
  assert.deepEqual(stackLevels(top, tag, null, card, view).levels, [0, 0]);
  assert.deepEqual(stackLevels(top, tag, null, card).levels, [0, 1]);
});
