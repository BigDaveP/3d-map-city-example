import assert from "node:assert/strict";
import { test } from "node:test";
import { CITY } from "../src/lib/aqueduc/city";
import { RINCAGE, type FlushCampaign, type FlushStep } from "../src/lib/aqueduc/rincage";
import { rincageAlerts } from "../src/lib/aqueduc/rincageAlerts";
import { activeFlush, defaultStart, flushAt, planNotes, schedule, startBounds, type FlushPlan } from "../src/lib/aqueduc/rincagePlan";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { atHour, hourLabel, type EnvAction } from "../src/lib/territoire/day";
import { hourLabel as homeHourLabel } from "../src/lib/territoire/home";

const MIN = 60_000;
const at = (hhmm: string, day = SCENARIO_DAY) => atHour(day, hhmm);
const BREAK_SEG = 900;

/** Étape de rinçage synthétique : `flushMin` choisi, poteau et vannes nommés par son rang. */
function step(k: number, flushMin: number, extra: Partial<FlushStep> = {}): FlushStep {
  return {
    hydrant: `P-${k}`,
    at: [-72.54 + k * 0.001, 46.34],
    segs: [100 + k, 200 + k],
    valves: [`V-${k}a`, `V-${k}b`],
    unvalved: 0,
    volumeM3: 2 + k,
    flowLs: 26.5,
    velocity: 1.5,
    flushMin,
    drop: false,
    addresses: 10 + k,
    ...extra,
  };
}

/** Campagne de 6 étapes en 2 tranches : la première dure 4 × (15 + 25) = 160 min. */
const CAMPAIGN: FlushCampaign = {
  sectorId: "centre-ville",
  sectorName: "Centre-ville",
  steps: [step(0, 25), step(1, 25, { drop: true }), step(2, 25, { segs: [102, BREAK_SEG, 202] }), step(3, 25), step(4, 10), step(5, 10)],
  tranches: [
    [0, 4],
    [4, 6],
  ],
  unflushed: 3,
  lengthM: 5000,
  unflushedM: 800,
};
const NO_BREAK = new Set<number>();
const BREAK = new Set([BREAK_SEG]);

// --- heures ---

test("hourLabel vit dans day.ts et home.ts le réexporte (P8)", () => {
  assert.equal(hourLabel(at("14:05")), "14 h 05");
  assert.equal(hourLabel(at("00:40", SCENARIO_DAY + 24 * 3_600_000)), "0 h 40");
  assert.equal(homeHourLabel, hourLabel);
});

test("defaultStart : prochaine heure pleine, au moins 8 h, au plus 23 h ; après 23 h, maintenant à la minute", () => {
  assert.equal(defaultStart(at("06:10")), at("08:00"));
  assert.equal(defaultStart(at("13:20")), at("14:00"));
  assert.equal(defaultStart(at("14:00")), at("15:00"));
  assert.equal(defaultStart(at("22:30")), at("23:00"));
  assert.equal(defaultStart(at("23:10")), at("23:10"));
  assert.equal(defaultStart(at("23:10") + 20_000), at("23:11"));
});

test("startBounds : de maintenant (à la minute) à 23 h, ou maintenant après 23 h (P11)", () => {
  assert.deepEqual(startBounds(at("13:20") + 1), { min: at("13:21"), max: at("23:00") });
  assert.deepEqual(startBounds(at("23:10")), { min: at("23:10"), max: at("23:10") });
});

// --- plan ---

test("schedule : étapes bout à bout, avis jusqu'à 2 h après la fin, adresses de la tranche", () => {
  const p = schedule(CAMPAIGN, 0, at("14:00"), NO_BREAK);
  assert.equal(p.sectorId, "centre-ville");
  assert.equal(p.sectorName, "Centre-ville");
  assert.equal(p.tranche, 0);
  assert.equal(p.tranches, 2);
  assert.equal(p.steps.length, 4);
  assert.equal(p.start, at("14:00"));
  assert.equal(p.steps[0].t0, at("14:00"));
  assert.equal(p.steps[0].t1, at("14:40"));
  for (let i = 1; i < p.steps.length; i++) assert.equal(p.steps[i].t0, p.steps[i - 1].t1);
  assert.equal(p.end, at("16:40"));
  assert.equal(p.noticeEnd, at("18:40"));
  assert.equal(p.addresses, 10 + 11 + 12 + 13);
  // P7 : débit et volume copiés de la campagne
  assert.equal(p.steps[2].flowLs, 26.5);
  assert.equal(p.steps[2].volumeM3, 4);
  // l'équipe arrive au premier poteau de la graine du secteur, puis de poteau en poteau
  assert.deepEqual(p.steps[0].prev, CITY.sectorSeeds[0].at);
  assert.deepEqual(p.steps[1].prev, p.steps[0].at);
  const second = schedule(CAMPAIGN, 1, at("09:00"), NO_BREAK);
  assert.equal(second.steps.length, 2);
  assert.equal(second.steps[0].hydrant, "P-4");
  assert.deepEqual(second.steps[0].prev, CAMPAIGN.steps[3].at);
  assert.equal(second.end, at("09:50"));
});

test("planNotes : fin après minuit, saison, aucun conflit hors de la fenêtre du bris", () => {
  const late = schedule(CAMPAIGN, 0, at("22:00"), NO_BREAK);
  assert.equal(late.end, at("00:40", SCENARIO_DAY + 24 * 3_600_000));
  assert.deepEqual(planNotes(late), {
    afterMidnight: "Se termine à 0 h 40 : la journée simulée s'arrête à minuit",
    season: "Hors de la saison habituelle (mai à octobre) : risque de gel des poteaux d'incendie ; à éviter un soir d'opération de déneigement",
    conflict: null,
  });
  const june = Date.UTC(2026, 5, 15, 4, 0); // 15 juin, minuit heure avancée de l'Est
  const summer = schedule(CAMPAIGN, 0, atHour(june, "09:00"), NO_BREAK);
  assert.deepEqual(planNotes(summer), { afterMidnight: null, season: null, conflict: null });
});

test("planNotes : un rinçage sur les conduites du bris pendant la panne propose 18 h 45", () => {
  const p = schedule(CAMPAIGN, 0, at("14:00"), BREAK);
  assert.deepEqual(
    p.steps.map((s) => s.conflict),
    [false, false, true, false],
  );
  const notes = planNotes(p);
  assert.equal(notes.conflict?.proposeAt, at("18:45"));
  assert.equal(notes.conflict?.text, `Chevauche le bris de conduite ${CITY.breakSegment} (14 h à 18 h 43) sur 1 étape : départ proposé à 18 h 45, après la remise en eau`);
  // sur les mêmes conduites, mais après la remise en eau : rien
  assert.equal(planNotes(schedule(CAMPAIGN, 0, at("19:00"), BREAK)).conflict, null);
  // pendant la panne, mais sur d'autres conduites : rien
  assert.equal(planNotes(schedule(CAMPAIGN, 0, at("14:00"), NO_BREAK)).conflict, null);
});

test("planNotes : conflit sur plusieurs étapes, au pluriel", () => {
  const c: FlushCampaign = { ...CAMPAIGN, steps: CAMPAIGN.steps.map((s) => ({ ...s, segs: [...s.segs, BREAK_SEG] })) };
  assert.match(planNotes(schedule(c, 0, at("14:00"), BREAK)).conflict!.text, / sur 4 étapes : départ proposé à 18 h 45,/);
});

// --- état à l'heure t ---

const PLAN: FlushPlan = schedule(CAMPAIGN, 0, at("14:00"), NO_BREAK);
const planned: EnvAction = { at: at("13:00"), kind: "rincage", plan: PLAN };
const cancelled: EnvAction = { at: at("14:20"), kind: "rincage-annule" };
const ACTIONS: EnvAction[] = [{ at: at("10:00"), kind: "isolate" }, planned, cancelled];

test("activeFlush : le dernier plan posé, et l'annulation qui le suit", () => {
  assert.equal(activeFlush(at("12:00"), ACTIONS), null);
  assert.deepEqual(activeFlush(at("13:30"), ACTIONS), { plan: PLAN, plannedAt: at("13:00"), cancelledAt: null });
  assert.deepEqual(activeFlush(at("14:25"), ACTIONS), { plan: PLAN, plannedAt: at("13:00"), cancelledAt: at("14:20") });
  // un nouveau plan après l'annulation l'emporte
  const again: EnvAction = { at: at("15:00"), kind: "rincage", plan: schedule(CAMPAIGN, 1, at("15:30"), NO_BREAK) };
  const f = activeFlush(at("15:10"), [...ACTIONS, again])!;
  assert.equal(f.plannedAt, at("15:00"));
  assert.equal(f.cancelledAt, null);
  // le lendemain, plus rien
  assert.equal(activeFlush(at("13:30") + 24 * 3_600_000, ACTIONS), null);
});

test("flushAt : planifié, déplacement, manœuvre, rinçage, fini", () => {
  const f = activeFlush(at("13:30"), [planned])!;
  assert.deepEqual(flushAt(f, at("13:30")), { phase: "planifie", step: null, crew: null, closed: [], open: null });

  const s0 = PLAN.steps[0];
  const moving = flushAt(f, s0.t0 + 2 * MIN);
  assert.equal(moving.phase, "deplacement");
  assert.equal(moving.step, 0);
  assert.deepEqual(moving.closed, []);
  assert.equal(moving.open, null);
  for (const k of [0, 1]) {
    const lo = Math.min(s0.prev[k], s0.at[k]);
    const hi = Math.max(s0.prev[k], s0.at[k]);
    assert.ok(moving.crew![k] > lo && moving.crew![k] < hi, `équipe entre prev et at (${k})`);
  }

  const setup = flushAt(f, s0.t0 + 10 * MIN);
  assert.equal(setup.phase, "manoeuvre");
  assert.deepEqual(setup.crew, s0.at);
  assert.deepEqual(setup.closed, s0.valves);
  assert.equal(setup.open, null);

  const flushing = flushAt(f, s0.t0 + 16 * MIN);
  assert.equal(flushing.phase, "rincage");
  assert.deepEqual(flushing.closed, s0.valves);
  assert.equal(flushing.open, s0.hydrant);
  assert.deepEqual(flushing.crew, s0.at);

  assert.equal(flushAt(f, PLAN.steps[1].t0 + RINCAGE.setupMin * MIN).step, 1);
  assert.deepEqual(flushAt(f, PLAN.end), { phase: "fini", step: null, crew: null, closed: [], open: null });
});

test("flushAt : l'annulation rouvre les vannes et retire l'équipe ; reculer avant elle la fait disparaître", () => {
  const after = activeFlush(at("14:25"), ACTIONS)!;
  assert.deepEqual(flushAt(after, at("14:25")), { phase: "annule", step: null, crew: null, closed: [], open: null });
  const before = activeFlush(at("13:59"), ACTIONS)!;
  assert.equal(before.cancelledAt, null);
  assert.equal(flushAt(before, at("13:59")).phase, "planifie");
  assert.equal(activeFlush(at("12:00"), ACTIONS), null);
});

// --- alertes ---

const ids = (t: number, actions: readonly EnvAction[]) => rincageAlerts(t, actions).map((a) => a.id);

test("alertes : avis dès le plan, en cours au départ, pression pendant l'étape qui la prévoit", () => {
  const actions = [planned];
  assert.deepEqual(ids(at("12:59"), actions), []);
  assert.deepEqual(ids(at("13:00"), actions), ["rincage-avis"]);
  const avis = rincageAlerts(at("13:00"), actions)[0];
  assert.equal(avis.env, "aqueduc");
  assert.equal(avis.severity, "info");
  assert.equal(avis.title, `Avis d'eau colorée : ${PLAN.addresses} adresses`);
  assert.equal(avis.detail, "Eau colorée possible de 14 h 00 à 18 h 40 (simulé). Aucun avis n'est envoyé (démo).");
  assert.deepEqual(avis.focus, { env: "aqueduc", kind: "flush", id: "0" }); // P24 : avant le départ, la première étape

  assert.deepEqual(ids(at("14:00"), actions), ["rincage-avis", "rincage-cours"]);
  const cours = rincageAlerts(at("14:00"), actions)[1];
  assert.equal(cours.title, "Rinçage en cours dans le secteur Centre-ville");
  // la ligne d'état du panneau (flushStateLabel) : à 14:00, l'équipe part vers le premier poteau
  assert.equal(cours.detail, "Étape 1 sur 4 · équipe en route vers le poteau P-0 (simulé)");

  // étape 2 (rang 1) : baisse de pression, seulement pendant elle
  const [s1, s2] = [PLAN.steps[1], PLAN.steps[2]];
  assert.deepEqual(ids(s1.t0 - 1, actions), ["rincage-avis", "rincage-cours"]);
  assert.deepEqual(ids(s1.t0, actions), ["rincage-avis", "rincage-cours", "rincage-pression"]);
  const drop = rincageAlerts(s1.t0 + MIN, actions)[2];
  assert.equal(drop.severity, "attention");
  assert.equal(drop.title, "Baisse de pression simulée · étape 2");
  assert.deepEqual(drop.focus, { env: "aqueduc", kind: "flush", id: "1" });
  assert.deepEqual(ids(s2.t0, actions), ["rincage-avis", "rincage-cours"]);

  // après la fin, l'avis seul jusqu'à noticeEnd
  assert.deepEqual(ids(PLAN.end, actions), ["rincage-avis"]);
  assert.deepEqual(ids(PLAN.noticeEnd, actions), []);
});

test("alertes : « 1 adresse » au singulier ; vitesse de la règle tirée de RINCAGE (P32 c)", () => {
  const one = schedule({ ...CAMPAIGN, steps: CAMPAIGN.steps.map((s, k) => ({ ...s, addresses: k === 0 ? 1 : 0 })) }, 0, at("14:00"), NO_BREAK);
  const [avis] = rincageAlerts(at("13:00"), [{ at: at("13:00"), kind: "rincage", plan: one }]);
  assert.equal(avis.title, "Avis d'eau colorée : 1 adresse");
  const drop = rincageAlerts(PLAN.steps[1].t0, [planned]).find((a) => a.id === "rincage-pression")!;
  assert.match(drop.detail, /dépasse 2,4 m\/s \(modèle simplifié\)\.$/);
});

test("schedule : une campagne sans étape donne un plan vide, sans erreur (P32 d)", () => {
  const empty: FlushCampaign = { ...CAMPAIGN, steps: [], tranches: [], unflushed: 0, lengthM: 0, unflushedM: 0 };
  const p = schedule(empty, 0, at("14:00"), NO_BREAK);
  assert.deepEqual(p.steps, []);
  assert.equal(p.end, p.start);
  assert.equal(p.addresses, 0);
  assert.equal(p.tranches, 0);
  assert.deepEqual(planNotes(p).conflict, null);
});

test("schedule : chaque étape garde ses branches sans vanne (P31)", () => {
  const c: FlushCampaign = { ...CAMPAIGN, steps: CAMPAIGN.steps.map((s, k) => ({ ...s, unvalved: k === 1 ? 2 : 0 })) };
  assert.deepEqual(
    schedule(c, 0, at("14:00"), NO_BREAK).steps.map((s) => s.unvalved),
    [0, 2, 0, 0],
  );
});

test("alertes : conflit pendant le chevauchement du bris", () => {
  const p = schedule(CAMPAIGN, 0, at("14:00"), BREAK);
  const actions: EnvAction[] = [{ at: at("13:00"), kind: "rincage", plan: p }];
  const s2 = p.steps[2];
  assert.ok(!ids(s2.t0 - 1, actions).includes("rincage-conflit"));
  const all = rincageAlerts(s2.t0, actions);
  const conflict = all.find((a) => a.id === "rincage-conflit")!;
  assert.equal(conflict.severity, "attention");
  assert.equal(conflict.title, "Rinçage et bris de conduite sur les mêmes conduites");
  assert.deepEqual(conflict.focus, { env: "aqueduc", kind: "flush", id: "2" });
  assert.ok(!ids(s2.t1, actions).includes("rincage-conflit"));
});

test("alertes : plus rien après l'annulation ; elles reviennent en reculant avant elle", () => {
  assert.deepEqual(ids(at("14:20"), ACTIONS), []);
  assert.deepEqual(ids(at("16:00"), ACTIONS), []);
  assert.deepEqual(ids(at("14:19"), ACTIONS), ["rincage-avis", "rincage-cours"]);
});
