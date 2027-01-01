import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CITY } from "../src/lib/aqueduc/city";
import type { FlushPlan } from "../src/lib/aqueduc/rincagePlan";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import type { ResumeData } from "../src/lib/collecte/resume";
import { applyRates, DEMO_RATES, estimateRevenue, isDemoRates, revenueBases } from "../src/lib/evaluation/aggregate";
import { aqueducReport } from "../src/lib/rapports/aqueduc";
import { csvText } from "../src/lib/rapports/csv";
import { DIRECTION_IDS, type DirectionId } from "../src/lib/rapports/directions";
import { int } from "../src/lib/rapports/format";
import { alertLegend, alertPlaces, CITY_BOUNDS, layoutLabels, quartierLabels, labelHeight } from "../src/lib/rapports/labels";
import { buildReport, type ReportInput } from "../src/lib/rapports/model";
import { amenagementSeed, evaluationSeed, median } from "../src/lib/rapports/quartiers";
import { allAlerts, type Alert } from "../src/lib/territoire/alerts";
import { atHour, type EnvAction } from "../src/lib/territoire/day";
import { snowSource } from "../src/lib/territoire/neige";
import { QUARTIERS_ATTRIBUTION, SOURCES } from "../src/lib/territoire/about";
import { REF_TOTALS } from "../src/lib/territoire/refTotals";
import { getCollecteData } from "../src/server/collecte";
import { getCampaignLengths, getModel } from "../src/server/aqueduc";
import { getEvaluationData } from "../src/server/evaluation";
import { reportSeed } from "../src/server/rapports";
import { getZonageBuilt, getZonageData } from "../src/server/zonage";
import { FIXTURE_UNITS, SMALL_VALUE } from "./fixtures/rapports-units";

const D = SCENARIO_DAY;
const at = (h: string) => atHour(D, h);
const SIM = snowSource(null);
const inside = ([x, y]: [number, number]) => x >= CITY_BOUNDS[0][0] && x <= CITY_BOUNDS[1][0] && y >= CITY_BOUNDS[0][1] && y <= CITY_BOUNDS[1][1];

// ---------------------------------------------------------------- revenu

test("revenueBases puis applyRates redonnent estimateRevenue (fixture et 1 000 unités réelles)", () => {
  const all = Array.from({ length: FIXTURE_UNITS.n }, (_, i) => i);
  for (const r of [DEMO_RATES, { residuel: 1, nonResidentiel: 3 }]) {
    assert.deepEqual(estimateRevenue(FIXTURE_UNITS, all, r), applyRates(revenueBases(FIXTURE_UNITS, all), r));
  }
  const real = getEvaluationData().unites;
  const idx = Array.from({ length: 1000 }, (_, i) => i * 50);
  assert.deepEqual(estimateRevenue(real, idx, DEMO_RATES), applyRates(revenueBases(real, idx), DEMO_RATES));
  assert.deepEqual(estimateRevenue(real, idx, { residuel: 0.9, nonResidentiel: 2.2 }), applyRates(revenueBases(real, idx), { residuel: 0.9, nonResidentiel: 2.2 }));
  assert.equal(isDemoRates(DEMO_RATES), true);
  assert.equal(isDemoRates({ residuel: 1, nonResidentiel: 3 }), false);
});

// ---------------------------------------------------------------- quartiers

test("median : impair, pair, vide", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
});

test("evaluationSeed (fixture) : le quartier de 3 unités reste au serveur, mais compte dans la ville", () => {
  const seed = evaluationSeed(FIXTURE_UNITS);
  assert.deepEqual(
    seed.quartiers.map((r) => r.name),
    ["Grand", "Petit", "Hors quartier"],
  );
  const small = seed.quartiers[1];
  assert.equal(small.small, true);
  assert.equal(small.units, null);
  assert.equal(small.value, null);
  assert.equal(small.dwellings, null);
  assert.equal(small.bases, null);
  assert.equal(small.at, null);
  const json = JSON.stringify(seed);
  assert.ok(!json.includes(String(SMALL_VALUE)));
  for (const v of [111_113, 222_223, 333_334]) assert.ok(!json.includes(String(v)));
  const total = FIXTURE_UNITS.vi.reduce((a, b) => a + b, 0);
  assert.equal(seed.cityTotal, total);
  assert.equal(seed.units, FIXTURE_UNITS.n);
  const big = seed.quartiers[0];
  assert.equal(big.small, false);
  assert.equal(big.units, 6);
  assert.equal(big.value, 3_000_000);
  assert.equal(big.dwellings, 8);
  assert.deepEqual(big.bases, { residuel: 1_250_000, nonResidentiel: 1_750_000 });
  assert.deepEqual(big.at, [-72.525, 46.365]);
  assert.equal(seed.quartiers[2].q, -1);
  assert.equal(seed.quartiers[2].small, true);
});

test("evaluationSeed (rôle réel) : 30 rangées, « Hors quartier » en dernier, totaux du rôle", () => {
  const seed = evaluationSeed(getEvaluationData().unites);
  assert.equal(seed.quartiers.length, 30);
  assert.equal(seed.quartiers.at(-1)!.name, "Hors quartier");
  assert.equal(seed.quartiers.at(-1)!.q, -1);
  assert.equal(seed.quartiers.reduce((a, r) => a + (r.value ?? 0), 0), REF_TOTALS.valueTotal);
  assert.equal(seed.quartiers.reduce((a, r) => a + (r.units ?? 0), 0), REF_TOTALS.units);
  assert.equal(seed.cityTotal, REF_TOTALS.valueTotal);
  for (const r of seed.quartiers) if (r.at) assert.ok(inside(r.at), r.name);
});

test("amenagementSeed (zonage réel) : 1 665 zones, 25 groupes, points dans la ville", () => {
  const seed = amenagementSeed(getZonageData(), getZonageBuilt());
  assert.equal(seed.quartiers.reduce((a, r) => a + r.zones, 0), 1665);
  assert.equal(seed.totals.zones, 1665);
  assert.equal(seed.groups.length, 25);
  assert.equal(seed.totals.groups, 25);
  assert.equal(seed.groups.reduce((a, g) => a + g.zones, 0), 1665);
  assert.equal(seed.quartiers.at(-1)!.name, "Hors quartier");
  assert.ok(seed.totals.indexable > 0 && seed.totals.indexable < 1665);
  for (const r of seed.quartiers) if (r.at) assert.ok(inside(r.at), r.name);
  assert.ok(seed.quartiers.filter((r) => r.q >= 0).every((r) => r.at !== null));
});

test("graine envoyée par le serveur : l'Aménagement sans assiettes de revenu (inutilisées), l'Évaluation avec", () => {
  const au = JSON.stringify(reportSeed("amenagement"));
  assert.doesNotMatch(au, /"bases"|residuel|nonResidentiel/);
  assert.ok(reportSeed("amenagement").amenagement!.quartiers.every((r) => !("bases" in r)));
  const ef = reportSeed("evaluation-finances").evaluation!;
  assert.ok(ef.quartiers.filter((r) => !r.small).every((r) => r.bases && r.bases.residuel + r.bases.nonResidentiel === r.value));
});

test("quartierLabels : au plus 12, sans petit quartier ni « Hors quartier », rangés par la mesure", () => {
  const ev = evaluationSeed(getEvaluationData().unites);
  const byValue = quartierLabels(ev.quartiers, "value", ev.cityTotal);
  assert.equal(byValue.length, 12);
  const value = (k: string) => ev.quartiers.find((r) => `q:${r.q}` === k)!.value!;
  for (let i = 1; i < byValue.length; i++) assert.ok(value(byValue[i - 1].key) >= value(byValue[i].key));
  assert.deepEqual(
    byValue.map((l) => l.rank),
    byValue.map((_, i) => i),
  );
  assert.match(byValue[0].lines[1], /^\d+(,\d)?\s[GM]\$ · \d+,\d % de la ville$/u);

  const au = amenagementSeed(getZonageData(), getZonageBuilt());
  const byZones = quartierLabels(au.quartiers, "zones");
  assert.equal(byZones.length, 12);
  const zones = (k: string) => au.quartiers.find((r) => `q:${r.q}` === k)!.zones;
  for (let i = 1; i < byZones.length; i++) assert.ok(zones(byZones[i - 1].key) >= zones(byZones[i].key));
  assert.match(byZones[0].lines[1], /^\d+ zones · [\d\s]+ logements$/u);
  for (const l of [...byValue, ...byZones]) assert.notEqual(l.key, "q:-1");

  // fixture : le petit quartier et « Hors quartier » n'ont pas d'étiquette
  const fx = evaluationSeed(FIXTURE_UNITS);
  assert.deepEqual(
    quartierLabels(fx.quartiers, "value", fx.cityTotal).map((l) => l.lines[0]),
    ["Grand"],
  );
});

// ---------------------------------------------------------------- lieux des alertes

const ZP = { A: [-72.6, 46.3], B: [-72.55, 46.35], C: [-72.5, 46.4] } as Record<"A" | "B" | "C", [number, number]>;
const resume = () => getCollecteData().resume;

test("alertPlaces : le bris sur la graine du Centre-ville, la collecte et la décision de neige sans lieu", () => {
  const t = at("15:00");
  const alerts = allAlerts(t, [], SIM, resume());
  const r = alertPlaces(alerts, t, [], SIM, ZP);
  const bris = r.placed.find((l) => l.key.startsWith("aqueduc-bris"));
  assert.ok(bris);
  assert.deepEqual(bris.at, CITY.sectorSeeds.find((s) => s.id === "centre-ville")!.at);
  assert.deepEqual(bris.lines, ["Bris de conduite 13C1949 · Centre-ville", "Critique · 14 h 01"]);
  assert.ok(r.unplaced.some((a) => a.id.startsWith("collecte-")));
  assert.ok(r.unplaced.every((a) => a.id.startsWith("collecte-") || a.id.startsWith("neige-")));
  assert.equal(r.overflow, 0);

  const morning = allAlerts(at("08:00"), [], SIM, null);
  const m = alertPlaces(morning, at("08:00"), [], SIM, ZP);
  assert.deepEqual(
    m.unplaced.map((a) => a.id),
    ["neige-decision"],
  );
  assert.deepEqual(m.placed, []);
});

test("alertPlaces : interdiction en vigueur dans A et C, une étiquette par zone, au point de la zone", () => {
  const actions: EnvAction[] = [{ at: at("11:00"), kind: "ban", zones: ["A", "C"] }];
  const t = at("23:30");
  const r = alertPlaces(allAlerts(t, actions, SIM, null), t, actions, SIM, ZP);
  const snow = r.placed.filter((l) => l.key.startsWith("neige-vigueur"));
  assert.equal(snow.length, 2);
  assert.deepEqual(
    snow.map((l) => l.at),
    [ZP.A, ZP.C],
  );
  assert.deepEqual(
    snow.map((l) => l.lines[0]),
    ["Interdiction en vigueur · Zone A", "Interdiction en vigueur · Zone C"],
  );
  assert.equal(snow[0].lines[1], "Info · 23 h 00");
});

test("alertPlaces : 15 alertes plaçables, 12 placées par gravité, 3 de trop dites dans la légende", () => {
  const sev = ["info", "attention", "critique"] as const;
  const alerts: Alert[] = Array.from({ length: 15 }, (_, i) => ({
    id: `aqueduc-test-${i}`,
    env: "aqueduc",
    severity: sev[i % 3],
    title: `Alerte ${i}`,
    detail: "",
    at: at("14:00") + i * 60_000,
  }));
  const r = alertPlaces(alerts, at("15:00"), [], SIM, ZP);
  assert.equal(r.placed.length, 12);
  assert.equal(r.overflow, 3);
  const rank = { critique: 0, attention: 1, info: 2 };
  const placedSev = r.placed.map((l) => alerts.find((a) => `${a.id}` === l.key)!.severity);
  for (let i = 1; i < placedSev.length; i++) assert.ok(rank[placedSev[i - 1]] <= rank[placedSev[i]]);
  assert.equal(placedSev.filter((s) => s === "info").length, 2);
  assert.deepEqual(
    r.placed.map((l) => l.rank),
    r.placed.map((_, i) => i),
  );
  assert.equal(alertLegend(r.unplaced, r.overflow).at(-1), "Et 3 autres alertes, listées plus haut.");
  assert.deepEqual(alertLegend([], 0), []);
});

// ---------------------------------------------------------------- disposition des étiquettes

type Box = [number, number, number, number];
const contains = ([x, y, w, h]: Box, [px, py]: [number, number]) => px >= x && px <= x + w && py >= y && py <= y + h;
const apart = (a: Box, b: Box) => a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1];

test("layoutLabels : 12 points sur un pixel restent dans l'image, séparés, ou non posés ; un trait quand le point est hors de la boîte", () => {
  const points = Array.from({ length: 12 }, (): [number, number] => [400, 225]);
  const heights = points.map((_, i) => labelHeight(i % 2 ? 3 : 2));
  const out = layoutLabels(points, heights, [800, 450]);
  assert.equal(out.length, 12);
  out.forEach(({ box, leader }, i) => {
    assert.equal(box[2], 184);
    assert.equal(box[3], heights[i]);
    assert.ok(box[0] >= 8 && box[1] >= 8 && box[0] + box[2] <= 792 && box[1] + box[3] <= 442, `boîte ${i} dans l'image`);
    assert.equal(leader, !contains(box, points[i]));
  });
  // les boîtes posées ne se touchent jamais (4 px d'écart) : aucune n'en cache une autre
  const placed = out.filter((o) => o.placed);
  placed.forEach((a, i) => placed.slice(0, i).forEach((b) => assert.ok(apart(a.box, [b.box[0] - 4, b.box[1] - 4, b.box[2] + 8, b.box[3] + 8]), `${i}`)));
  // la première prend la place au-dessus du point, sans trait
  assert.deepEqual(out[0].box, [308, 225 - heights[0], 184, heights[0]]);
  assert.equal(out[0].leader, false);
  assert.ok(out.some((o) => o.leader));
});

test("layoutLabels : sans place libre, l'étiquette n'est pas posée (placed faux) et ne gêne pas les suivantes", () => {
  // image de 200 × 100 : une seule boîte de 184 × 40 y tient
  const two = layoutLabels(
    [
      [100, 30],
      [100, 30],
    ],
    [40, 40],
    [200, 100],
  );
  assert.deepEqual(
    two.map((o) => o.placed),
    [true, false],
  );
  // la deuxième (190 px de haut) ne tient nulle part ; la troisième prend la place libre qu'elle aurait recouverte
  const three = layoutLabels(
    [
      [100, 150],
      [100, 100],
      [100, 40],
    ],
    [40, 190, 40],
    [200, 200],
  );
  assert.deepEqual(
    three.map((o) => o.placed),
    [true, false, true],
  );
  assert.deepEqual(three[2].box, [8, 40, 184, 40]);
});

test("layoutLabels : un point isolé a sa boîte au-dessus de lui, sans trait ; le calcul est déterministe", () => {
  const [one] = layoutLabels([[300, 200]], [40], [800, 450]);
  assert.deepEqual(one, { box: [208, 160, 184, 40], leader: false, placed: true });
  const pts: [number, number][] = [
    [100, 100],
    [110, 105],
    [120, 100],
    [790, 440],
    [5, 5],
  ];
  const h = pts.map(() => 40);
  const out = layoutLabels(pts, h, [800, 450]);
  assert.deepEqual(layoutLabels(pts, h, [800, 450]), out);
  out.forEach(({ box, leader }, i) => {
    assert.ok(box[0] >= 8 && box[1] >= 8 && box[0] + box[2] <= 792 && box[1] + box[3] <= 442, `boîte ${i} dans l'image`);
    assert.equal(leader, !contains(box, pts[i]));
  });
});

// ---------------------------------------------------------------- aqueducReport

test("aqueducReport (modèle réel) : bris non isolé à 15 h, 10 secteurs dans l'ordre de CITY, rien à 9 h", () => {
  const m = getModel();
  const lengths = getCampaignLengths();
  const r = aqueducReport(m, at("15:00"), null, lengths);
  assert.ok(r.incident);
  assert.equal(r.incident.closed, false);
  assert.equal(r.incident.sectorId, "centre-ville");
  assert.equal(r.incident.startedAt, at("14:00"));
  assert.ok(r.impact.withoutWaterAddresses >= 0);
  assert.ok(r.impact.lowPressureAddresses > 0);
  assert.deepEqual(
    r.sectors.map((s) => s.id),
    CITY.sectorSeeds.map((s) => s.id),
  );
  assert.ok(r.sectors.every((s) => s.name && s.served > 0 && Number.isFinite(s.flowLs) && s.nightRatio > 0));
  assert.deepEqual(Object.keys(r.lengths!).sort(), CITY.sectorSeeds.map((s) => s.id).sort());
  const early = aqueducReport(m, at("09:00"), null, null);
  assert.equal(early.incident, null);
  assert.deepEqual(early.impact, { lowPressureAddresses: 0, withoutWaterAddresses: 0 });
  // isolé par le visiteur à 14:30 : vannes fermées à 15:00
  assert.equal(aqueducReport(m, at("15:00"), at("14:30"), null).incident!.closed, true);
});

// ---------------------------------------------------------------- buildReport

const seeds = new Map<DirectionId, ReturnType<typeof reportSeed>>();
const seedOf = (d: DirectionId) => seeds.get(d) ?? (seeds.set(d, reportSeed(d)), seeds.get(d)!);

function input(direction: DirectionId, over: Partial<ReportInput> = {}): ReportInput {
  return { direction, t0: at("08:00"), actions: [], forecast: null, resume: null, aqueduc: null, seed: seedOf(direction), rates: DEMO_RATES, sector: null, mode: null, ...over };
}

test("buildReport, premier passage à 08:00 sans rien (Review Focus 1) : chaque rapport s'affiche en entier", () => {
  for (const d of DIRECTION_IDS) {
    const r = buildReport(input(d));
    const json = JSON.stringify(r);
    assert.doesNotMatch(json, /NaN|undefined|Infinity/, d);
    assert.equal(r.scene, "Scène : non chargée (rendu serveur)");
    assert.equal(r.title, "Bilan de la journée simulée du mardi 24 novembre 2026, à 8 h 00");
    assert.equal(r.alertsTitle, "Alertes ouvertes à 8 h 00");
    assert.deepEqual(r.journal, []);
    assert.ok(r.alerts.every((a) => a.title.length > 0));
    assert.ok(r.figures.length >= 3, d);
    for (const f of r.figures) assert.ok(f.label && f.value && f.nature, `${d} : ${f.label}`);
    assert.ok(r.limits.length >= 2 && r.limits.length <= 3, d);
    assert.ok(r.sources[0].startsWith("Démo non officielle."));
    assert.equal(r.figure.t0, at("08:00"));
    assert.equal(r.figure.incidentActive, false);
    assert.ok(r.figure.labels.length <= 12);
    for (const t of r.tables) for (const row of t.rows) for (const c of row) assert.notEqual(c, "");
  }
  const tp = buildReport(input("travaux-publics"));
  assert.equal(tp.figures.find((f) => f.label === "Précipitations")!.nature, "simulé");
  assert.equal(tp.figures.find((f) => f.label === "Précipitations")!.value, "Neige attendue d'ici la nuit : 12 cm");
  const tours = tp.tables.find((t) => t.slug === "tournees-collecte")!;
  assert.deepEqual(tours.rows, []);
  assert.equal(tours.empty, "Tournées du jour indisponibles (simulé)");
  const sectors = tp.tables.find((t) => t.slug === "secteurs-aqueduc")!;
  assert.deepEqual(sectors.rows, []);
  assert.equal(sectors.empty, "Données de l'aqueduc indisponibles");
  assert.equal(tp.figures[0].value, "Données de l'aqueduc indisponibles");
  assert.ok(tp.figure.labels.every((l) => l.lines.length === 1));
  assert.equal(tp.figure.labels.length, 10);
  assert.equal(buildReport(input("travaux-publics", { aqueduc: "chargement" })).figures[0].value, "Données de l'aqueduc en chargement");
  assert.equal(buildReport(input("travaux-publics", { aqueduc: "erreur" })).tables[0].empty, "Données de l'aqueduc indisponibles");
  // m8 : la figure attend les chiffres de l'aqueduc (aucune prise jetée) ; une erreur ne la fait pas attendre
  assert.equal(buildReport(input("travaux-publics", { aqueduc: "chargement" })).figure.waiting, true);
  assert.equal(buildReport(input("travaux-publics", { aqueduc: "erreur" })).figure.waiting, false);
  assert.equal(tp.figure.waiting, false);
  for (const d of DIRECTION_IDS) assert.equal(buildReport(input(d)).figure.waiting, false, d);
});

test("buildReport : l'Aménagement et l'Évaluation créditent les quartiers (CC-BY 4.0) qu'ils affichent ; les autres non", () => {
  assert.equal(QUARTIERS_ATTRIBUTION, "Quartiers (nom populaire) : Ville de Trois-Rivières, Données Québec, CC-BY 4.0");
  assert.ok(readFileSync("data/zonage/SOURCE.md", "utf8").includes(`attribution : « ${QUARTIERS_ATTRIBUTION} »`));
  for (const d of ["amenagement", "evaluation-finances"] as const) assert.ok(buildReport(input(d)).sources.includes(QUARTIERS_ATTRIBUTION), d);
  for (const d of ["direction-generale", "travaux-publics"] as const) assert.ok(!buildReport(input(d)).sources.includes(QUARTIERS_ATTRIBUTION), d);
  // « À propos » : le jeu sert aux tableaux et figures des rapports, plus « aucun affichage »
  const q = SOURCES.find((s) => s.dataset === "Quartiers (nom populaire)")!;
  assert.doesNotMatch(q.use, /aucun affichage/);
  assert.match(q.use, /rapports/);
});

test("buildReport : une journée sans tournée dit « Aucune tournée aujourd'hui (simulé). »", () => {
  const none: ResumeData = { version: 2, daySets: [] };
  const tp = buildReport(input("travaux-publics", { t0: at("10:00"), resume: none }));
  const tours = tp.tables.find((t) => t.slug === "tournees-collecte")!;
  assert.deepEqual(tours.rows, []);
  assert.equal(tours.empty, "Aucune tournée aujourd'hui (simulé).");
});

test("buildReport Travaux publics à 15 h : incident, secteurs, tournées avec la moyenne des semaines passées", () => {
  const t0 = at("15:00");
  const aq = aqueducReport(getModel(), t0, null, getCampaignLengths());
  const tp = buildReport(input("travaux-publics", { t0, resume: resume(), aqueduc: aq, mode: "hic" }));
  assert.equal(tp.scene, "Scène : HTML-in-Canvas");
  assert.equal(tp.figures.length, 5);
  assert.equal(tp.figures[0].value, `${int(aq.impact.lowPressureAddresses)} adresses en basse pression, ${int(aq.impact.withoutWaterAddresses)} sans eau`);
  assert.equal(tp.figures[0].nature, "simulé");
  assert.equal(tp.figure.kind, "aqueduc");
  assert.equal(tp.figure.caption, "Réseau d'aqueduc et ses 10 secteurs (état simulé), à 15 h 00");
  assert.equal(tp.figure.incidentActive, true);
  assert.equal(tp.figure.labels.length, 10);
  const cv = tp.figure.labels.find((l) => l.key === "secteur:centre-ville")!;
  assert.equal(cv.lines.at(-1), `${int(aq.impact.lowPressureAddresses + aq.impact.withoutWaterAddresses)} adresses touchées (simulé)`);
  const sectors = tp.tables.find((t) => t.slug === "secteurs-aqueduc")!;
  assert.equal(sectors.rows.length, 10);
  // ratio de nuit à deux décimales (colonne « dec2 ») : 12 lignes, aucun tiret
  const csv = csvText("Rapport", sectors).split("\r\n");
  assert.equal(csv.filter(Boolean).length, 12);
  assert.match(csv[2], /^Centre-ville;\d+;\d+\.\d;\d\.\d\d$/u);
  assert.deepEqual(
    sectors.columns.map((c) => c.label),
    ["Secteur", "Adresses desservies (simulé)", "Débit (simulé, L/s)", "Débit de nuit / attendu (simulé)"],
  );
  const zones = tp.tables.find((t) => t.slug === "zones-stationnement")!;
  assert.deepEqual(
    zones.columns.map((c) => c.label),
    ["Zone", "Interdiction (simulé)", "Décidée par", "Avancement (simulé, %)"],
  );
  assert.deepEqual(
    zones.rows.map((r) => r.slice(0, 3)),
    [
      ["Zone A", "programmée ce soir", "direction (simulé)"],
      ["Zone B", "programmée ce soir", "direction (simulé)"],
      ["Zone C", "programmée ce soir", "direction (simulé)"],
    ],
  );
  const tours = tp.tables.find((t) => t.slug === "tournees-collecte")!;
  assert.deepEqual(
    tours.columns.map((c) => c.label),
    ["Tournée", "Équipe", "Fin prévue (simulé)", "Fin projetée (simulé)", "Retard (simulé, min)", "Bacs oubliés (simulé)", "Fin prévue moyenne, semaines passées (simulé)"],
  );
  assert.ok(tours.rows.length > 0);
  for (const row of tours.rows) {
    assert.equal(typeof row[6], "number");
    assert.ok((row[6] as number) > at("07:00") && (row[6] as number) < at("23:59"));
  }
  assert.match(tp.figures[4].value, /^(\d+ tournées? en retard|aucune tournée en retard) ; \d+ bacs? oubliés? ouverts?, \d+ retours? planifiés?$/u);
  // DG et TP : l'entrée de la direction à 10:00
  assert.deepEqual(
    tp.journal.map((e) => e.by),
    ["direction (simulé)"],
  );
});

test("R21 : le rapport compte les décisions du visiteur prises plus tard que t0 dans sa journée, dans son champ", () => {
  const actions: EnvAction[] = [{ at: at("14:20"), kind: "isolate" }];
  const tp = buildReport(input("travaux-publics", { t0: at("12:00"), actions }));
  assert.equal(tp.laterDecisions, 1);
  assert.ok(!tp.journal.some((e) => e.by === "vous, pendant la visite"));
  assert.equal(buildReport(input("direction-generale", { t0: at("12:00"), actions })).laterDecisions, 1);
  assert.equal(buildReport(input("amenagement", { t0: at("12:00"), actions })).laterDecisions, 0);
  assert.equal(buildReport(input("travaux-publics", { t0: at("14:30"), actions })).laterDecisions, 0);
  assert.equal(buildReport(input("travaux-publics", { t0: at("12:00") })).laterDecisions, 0);
});

test("travauxPublics : un rinçage planifié puis annulé n'est plus « planifié » (Review Focus 2)", () => {
  const p = (start: string, end: string): FlushPlan => ({
    sectorId: "centre-ville",
    sectorName: "Centre-ville",
    tranche: 0,
    tranches: 3,
    start: at(start),
    end: at(end),
    addresses: 120,
    noticeEnd: at(end) + 7_200_000,
    steps: [],
  });
  const actions: EnvAction[] = [
    { at: at("10:00"), kind: "rincage", plan: p("16:00", "19:00") },
    { at: at("11:30"), kind: "rincage-annule" },
  ];
  const t0 = at("14:05");
  const aq = aqueducReport(getModel(), t0, null, getCampaignLengths());
  const tp = buildReport(input("travaux-publics", { t0, actions, aqueduc: aq }));
  const flush = tp.figures[1];
  assert.equal(flush.value, "Aucun rinçage planifié (celui de Centre-ville a été annulé à 11 h 30)");
  for (const l of tp.figure.labels) for (const line of l.lines) assert.ok(!line.includes("rinçage planifié"), line);
  // un second plan après l'annulation se montre normalement
  const again: EnvAction[] = [...actions, { at: at("12:00"), kind: "rincage", plan: p("20:00", "22:00") }];
  const tp2 = buildReport(input("travaux-publics", { t0, actions: again, aqueduc: aq }));
  assert.match(tp2.figures[1].value, /^0 étape, \d+,\d km rincés sur \d+,\d km du secteur, 0 m³$/u);
  assert.equal(tp2.figures[1].nature, "estimé");
  assert.ok(tp2.figure.labels.find((l) => l.key === "secteur:centre-ville")!.lines.some((x) => x.includes("rinçage planifié")));
});

test("R24 : bris et rinçage planifié dans le même secteur : 4 lignes, chacune entière, boîte de 68 px", () => {
  const t0 = at("15:00");
  const plan: FlushPlan = {
    sectorId: "centre-ville",
    sectorName: "Centre-ville",
    tranche: 0,
    tranches: 3,
    start: at("18:45"),
    end: at("21:00"),
    addresses: 120,
    noticeEnd: at("23:00"),
    steps: [],
  };
  const actions: EnvAction[] = [
    { at: at("14:50"), kind: "rincage", plan },
    { at: at("14:55"), kind: "isolate" },
  ];
  const aq = aqueducReport(getModel(), t0, at("14:55"), getCampaignLengths());
  const touched = aq.impact.lowPressureAddresses + aq.impact.withoutWaterAddresses;
  assert.equal(touched, 6);
  const tp = buildReport(input("travaux-publics", { t0, actions, aqueduc: aq }));
  const cv = tp.figure.labels.find((l) => l.key === "secteur:centre-ville")!;
  assert.equal(cv.lines.length, 4);
  assert.equal(cv.lines[0], "Centre-ville");
  assert.deepEqual(cv.lines.slice(2), ["6 adresses touchées (simulé)", "rinçage planifié"]);
  for (const line of cv.lines) assert.ok(!line.includes(" · ") && !line.endsWith("…"), line);
  assert.equal(labelHeight(cv.lines.length), 68);
  // les autres secteurs gardent 2 lignes ; aucune boîte n'a plus de 4 lignes
  assert.ok(tp.figure.labels.filter((l) => l !== cv).every((l) => l.lines.length === 2));
  assert.equal(aq.incident?.sectorId, "centre-ville");
});

test("« 0 adresse », « 1 adresse » : le singulier en français (chiffre clé du bris)", () => {
  // 16:00, bris non isolé : le secteur est coupé, 0 adresse en basse pression
  const t0 = at("16:00");
  const aq = aqueducReport(getModel(), t0, null, getCampaignLengths());
  assert.equal(aq.impact.lowPressureAddresses, 0);
  const tp = buildReport(input("travaux-publics", { t0, aqueduc: aq }));
  assert.equal(tp.figures[0].value, `0 adresse en basse pression, ${int(aq.impact.withoutWaterAddresses)} sans eau`);
  assert.doesNotMatch(JSON.stringify(tp), /\b[01] adresses\b/u);
  // 15:00, avant l'isolement : plusieurs adresses en basse pression, 0 sans eau
  const aq15 = aqueducReport(getModel(), at("15:00"), null, getCampaignLengths());
  const tp15 = buildReport(input("travaux-publics", { t0: at("15:00"), aqueduc: aq15 }));
  assert.equal(tp15.figures[0].value, `${int(aq15.impact.lowPressureAddresses)} adresses en basse pression, 0 sans eau`);
});

test("Direction générale : 7 chiffres clés, natures des environnements, légende des alertes sans lieu", () => {
  const t0 = at("15:00");
  const dg = buildReport(input("direction-generale", { t0, resume: resume(), mode: "classic" }));
  assert.equal(dg.scene, "Scène : classique");
  assert.equal(dg.figures.length, 7);
  assert.equal(dg.figures[0].label, "Alertes ouvertes");
  assert.match(dg.figures[0].value, /^\d+ critiques? · \d+ à surveiller · \d+ info$/u);
  assert.equal(dg.figures[1].label, "Décisions prises pendant la visite");
  assert.equal(dg.figures[1].value, "0");
  assert.deepEqual(
    dg.figures.slice(2).map((f) => [f.label, f.nature, f.href]),
    [
      ["Aqueduc", "simulé", "/carte/rapports/travaux-publics"],
      ["Déneigement", "simulé", "/carte/rapports/travaux-publics"],
      ["Collecte", "simulé", "/carte/rapports/travaux-publics"],
      ["Zonage", "réel", "/carte/rapports/amenagement"],
      ["Évaluation foncière", "réel", "/carte/rapports/evaluation-finances"],
    ],
  );
  assert.deepEqual(dg.tables, []);
  assert.equal(dg.figure.kind, "ville");
  // la légende compte les alertes placées (une interdiction en vigueur a une étiquette par zone)
  const placedAlerts = new Set(dg.figure.labels.map((l) => l.key.split(":")[0])).size;
  assert.ok(placedAlerts >= 1);
  assert.equal(dg.figure.caption, `${placedAlerts} ${placedAlerts > 1 ? "alertes ouvertes situées" : "alerte ouverte située"} sur le territoire, à 15 h 00`);
  // aucune alerte située (08:00) : la légende le dit, sans prétendre à des inscriptions
  const early = buildReport(input("direction-generale", { t0: at("08:00") }));
  assert.deepEqual(early.figure.labels, []);
  assert.equal(early.figure.caption, "Aucune alerte ouverte située sur le territoire, à 8 h 00");
  assert.ok(dg.figure.labels.some((l) => l.key.startsWith("aqueduc-bris")));
  assert.match(dg.figure.legend[0], /^Sans lieu sur la carte : .*(Tournée|bacs)/u);
  assert.equal(dg.alerts.length, allAlerts(t0, [], SIM, resume()).length);
  assert.deepEqual(dg.open, ["aqueduc", "deneigement", "collecte", "zonage", "evaluation"]);
  const mine = buildReport(input("direction-generale", { t0, actions: [{ at: at("14:30"), kind: "isolate" }] }));
  assert.equal(mine.figures[1].value, "1");
  assert.equal(mine.figure.incidentActive, false);
});

test("Aménagement : chiffres réels et indice, tableaux des quartiers et des groupes, 12 étiquettes", () => {
  const au = buildReport(input("amenagement", { t0: at("15:00") }));
  assert.deepEqual(au.notes, ["Le Zonage se consulte ; aucune opération."]);
  assert.deepEqual(
    au.figures.map((f) => f.nature),
    ["réel", "réel", "indice"],
  );
  const q = au.tables.find((t) => t.slug === "quartiers")!;
  assert.equal(q.rows.length, 30);
  assert.equal(q.rows.at(-1)![0], "Hors quartier");
  assert.deepEqual(
    q.columns.map((c) => c.label),
    ["Quartier", "Zones (réel)", "Superficie (réel, ha)", "Unités (réel)", "Logements (réel)", "Valeur (réel, $)"],
  );
  const g = au.tables.find((t) => t.slug === "groupes-usage")!;
  assert.equal(g.rows.length, 25);
  assert.deepEqual(
    g.columns.map((c) => c.label),
    ["Groupe", "Zones (réel)", "Superficie (réel, ha)"],
  );
  assert.equal(au.figure.kind, "zonage");
  assert.equal(au.figure.labels.length, 12);
  assert.equal(au.figure.caption, "Zones par groupe d'usage ; les 12 quartiers qui comptent le plus de zones");
  assert.ok(au.limits.some((l) => l.startsWith("Indice, à vérifier")));
  assert.ok(au.limits.includes("Les quartiers regroupent les zones par leur point d'étiquette : leurs totaux diffèrent un peu de ceux de l'Évaluation."));
});

test("Évaluation et finances : nature des taux, secteur tracé, règle des 5 unités dans le tableau", () => {
  const ef = buildReport(input("evaluation-finances"));
  assert.deepEqual(
    ef.figures.map((f) => f.nature),
    ["réel", "réel", "taux de démo"],
  );
  const q = ef.tables.find((t) => t.slug === "quartiers")!;
  assert.equal(q.rows.length, 30);
  assert.equal(q.columns.at(-1)!.label, "Revenu estimé (taux de démo, $)");
  assert.equal(ef.figure.caption, "Unités d'évaluation par valeur totale ; les 12 quartiers les plus valorisés");
  assert.equal(ef.figure.labels.length, 12);
  assert.equal(ef.figure.sector, false);

  const typed = buildReport(input("evaluation-finances", { rates: { residuel: 1, nonResidentiel: 3 } }));
  assert.equal(typed.figures[2].nature, "taux saisis");
  assert.equal(typed.tables[0].columns.at(-1)!.label, "Revenu estimé (taux saisis, $)");
  // la limite dit les taux employés : ceux de la démo, ou ceux que le visiteur a saisis
  assert.equal(ef.limits[0], "Le revenu est estimé aux taux de démo, sans catégories ni exemptions.");
  assert.equal(typed.limits[0], "Le revenu est estimé aux taux saisis, sans catégories ni exemptions.");
  assert.ok(!typed.limits.some((l) => l.includes("taux de démo")), JSON.stringify(typed.limits));

  const sector = { units: 120, value: 1_200_000_000, revenue: 18_000_000, share: 0.051 };
  const withSector = buildReport(input("evaluation-finances", { sector }));
  assert.equal(withSector.figures.length, 4);
  assert.equal(withSector.figures[3].label, "Secteur tracé");
  assert.equal(withSector.figures[3].value, "1,2 G$ (réel), revenu 18 M$ (taux de démo), 5,1 % de la ville (réel)".replace(/ ([GM]\$)/gu, "\u00a0$1"));
  assert.equal(withSector.figure.sector, true);
  assert.equal(withSector.figure.caption, "Unités d'évaluation par valeur totale ; les 12 quartiers les plus valorisés, secteur tracé");
  const tiny = buildReport(input("evaluation-finances", { sector: { units: 3, value: 900_000, revenue: 7_000, share: 0.00004 } }));
  assert.equal(tiny.figures[3].value, "moins de 5 unités : non détaillé");

  // fixture : le petit quartier dit « moins de 5 » et « — » ailleurs
  const fx = buildReport(input("evaluation-finances", { seed: { zonePoints: ZP, amenagement: null, evaluation: evaluationSeed(FIXTURE_UNITS) } }));
  const small = fx.tables[0].rows.find((r) => r[0] === "Petit")!;
  assert.deepEqual(small, ["Petit", "moins de 5", null, null, null, null]);
  assert.ok(!JSON.stringify(fx).includes(String(SMALL_VALUE)));
});
