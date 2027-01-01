import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import type { FlushPlan } from "../src/lib/aqueduc/rincagePlan";
import { csvHead, csvName, csvText, type CsvTable } from "../src/lib/rapports/csv";
import { DIRECTION_IDS, DIRECTIONS, directionOfEnv, indexBlurb, isDirectionId, reportHref, withMode } from "../src/lib/rapports/directions";
import { cellText, dateLong, fileStamp, NON_OFFICIAL_LINE, periodOf, reportTitle, UPDATE_AFTER_MS, updateOffer } from "../src/lib/rapports/format";
import { BY_DIRECTION, BY_VISITOR, journal, laterDecisions, laterDecisionsNote } from "../src/lib/rapports/journal";
import { atHour, type EnvAction } from "../src/lib/territoire/day";
import { ENV_IDS } from "../src/lib/territoire/envs";

const D = SCENARIO_DAY;
const at = (h: string) => atHour(D, h);
const T0 = at("14:05");
const ALL = ENV_IDS;
const MIN = 60_000;

const plan = (start: string, end: string, sectorName = "Centre-ville"): FlushPlan => ({
  sectorId: "centre-ville",
  sectorName,
  tranche: 1,
  tranches: 3,
  start: at(start),
  end: at(end),
  addresses: 0,
  noticeEnd: at(end) + 2 * 3_600_000,
  steps: [],
});

// ---------------------------------------------------------------- format

test("format : date longue, titre, période, horodatage de fichier", () => {
  assert.equal(dateLong(T0), "mardi 24 novembre 2026");
  assert.equal(reportTitle(T0), "Bilan de la journée simulée du mardi 24 novembre 2026, à 14 h 05");
  const p = periodOf(T0);
  assert.equal(p.start, D);
  assert.equal(p.end, T0);
  assert.equal(p.label, "Journée simulée du mardi 24 novembre 2026, de 0 h 00 à 14 h 05");
  assert.equal(fileStamp(T0), "2026-11-24-1405");
  assert.equal(fileStamp(at("08:03")), "2026-11-24-0803");
  assert.equal(NON_OFFICIAL_LINE, "Démo non officielle — données ouvertes et simulations");
});

test("updateOffer : rien avant 15 min d'écart, dans les deux sens ensuite", () => {
  assert.equal(UPDATE_AFTER_MS, 15 * MIN);
  assert.equal(updateOffer(T0, T0), null);
  assert.equal(updateOffer(T0, T0 + 15 * MIN - 1000), null);
  assert.equal(updateOffer(T0, T0 + 15 * MIN), "Mettre à jour (il est maintenant 14 h 20)");
  assert.equal(updateOffer(T0, T0 - 15 * MIN), "Mettre à jour (il est maintenant 13 h 50)");
  assert.equal(updateOffer(T0, atHour(D - 3_600_000, "23:00")), "Mettre à jour (il est maintenant 23 h 00)");
});

// ---------------------------------------------------------------- journal

test("journal vide : seulement la décision de la direction à 10:00, et rien avant", () => {
  const j = journal(T0, [], ALL);
  assert.equal(j.length, 1);
  assert.equal(j[0].by, "direction (simulé)");
  assert.equal(j[0].at, at("10:00"));
  assert.equal(j[0].hour, "10 h 00");
  assert.equal(j[0].operation, "Interdiction de stationner la nuit décrétée");
  assert.equal(j[0].object, "zones A, B et C");
  assert.equal(j[0].env, "deneigement");
  assert.equal(j[0].struck, false);
  assert.equal(journal(at("10:00"), [], ALL).length, 1);
  assert.deepEqual(journal(at("09:59"), [], ALL), []);
});

test("« vous, pendant la visite » et « direction (simulé) » : une seule constante chacun (journal, modèle, vue, « À propos » la lisent)", () => {
  assert.equal(BY_VISITOR, "vous, pendant la visite");
  assert.equal(BY_DIRECTION, "direction (simulé)");
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
  const holders = files("src").filter((f) => readFileSync(f, "utf8").includes("vous, pendant la visite"));
  assert.deepEqual(holders, [join("src", "lib", "rapports", "journal.ts")]);
});

test("interdiction du visiteur avant 10:00 : une entrée du visiteur, aucune de la direction", () => {
  const j = journal(T0, [{ at: at("09:00"), kind: "ban", zones: ["B", "A"] }], ALL);
  assert.equal(j.length, 1);
  assert.equal(j[0].by, "vous, pendant la visite");
  assert.equal(j[0].hour, "9 h 00");
  assert.equal(j[0].operation, "Interdiction de stationner la nuit décrétée");
  assert.equal(j[0].object, "zones A et B");
});

test("une interdiction du visiteur n'apparaît qu'une fois, après celle de la direction", () => {
  const j = journal(T0, [{ at: at("11:00"), kind: "ban", zones: ["C"] }], ALL);
  assert.deepEqual(
    j.map((e) => [e.hour, e.by, e.object]),
    [
      ["10 h 00", "direction (simulé)", "zones A, B et C"],
      ["11 h 00", "vous, pendant la visite", "zone C"],
    ],
  );
});

test("F1 : une interdiction du visiteur prise à 02:00 reste au journal à 14:00", () => {
  const j = journal(T0, [{ at: at("02:00"), kind: "ban", zones: ["A"] }], ALL);
  const mine = j.filter((e) => e.by === "vous, pendant la visite");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].at, at("02:00"));
  assert.equal(mine[0].object, "zone A");
  // la décision de 02:00 appartient à la nuit précédente : la direction décide quand même à 10:00
  assert.deepEqual(
    j.map((e) => e.hour),
    ["2 h 00", "10 h 00"],
  );
  // et dès 02:00
  assert.equal(journal(at("02:00"), [{ at: at("02:00"), kind: "ban", zones: ["A"] }], ALL).length, 1);
});

test("F2 : une interdiction sans zone n'a jamais de case vide", () => {
  const [e] = journal(T0, [{ at: at("09:00"), kind: "ban", zones: [] }], ALL);
  assert.equal(e.operation, "Aucune interdiction de stationner cette nuit");
  assert.equal(e.object, "zones A, B et C");
  for (const x of journal(T0, [{ at: at("09:00"), kind: "ban", zones: [] }], ALL)) {
    assert.ok(x.operation.length > 0 && x.object.length > 0);
  }
  const [a] = journal(T0, [{ at: at("09:00"), kind: "ban", zones: ["C", "A", "B"] }], ALL);
  assert.equal(a.operation, "Interdiction de stationner la nuit décrétée");
  assert.equal(a.object, "zones A, B et C");
});

test("actions après t0 écartées : revenir en arrière les retire", () => {
  const actions: EnvAction[] = [
    { at: at("11:00"), kind: "isolate" },
    { at: at("15:00"), kind: "assign", resource: "N-01", zone: "B" },
  ];
  assert.deepEqual(
    journal(T0, actions, ["aqueduc", "deneigement"]).map((e) => e.operation),
    ["Interdiction de stationner la nuit décrétée", "Tronçon isolé (vannes fermées)"],
  );
  assert.deepEqual(journal(at("10:30"), actions, ["aqueduc"]), []);
});

test("actions de la veille écartées : une interdiction de 23:30 la veille n'apparaît pas à 08:00", () => {
  const eve = atHour(D - 3_600_000, "23:30");
  assert.deepEqual(journal(at("08:00"), [{ at: eve, kind: "ban", zones: ["A"] }], ALL), []);
});

test("libellés des opérations : affectation, retrait, isolement, retour, rinçage", () => {
  const actions: EnvAction[] = [
    { at: at("10:30"), kind: "assign", resource: "N-01", zone: "A" },
    { at: at("10:40"), kind: "assign", resource: "N-02", zone: null },
    { at: at("11:00"), kind: "isolate" },
    { at: at("11:10"), kind: "retour", tour: "lun-3", bin: "lun-3:12:g" },
    { at: at("11:20"), kind: "rincage", plan: plan("14:00", "17:30", "Sainte-Marthe") },
  ];
  const j = journal(T0, actions, ["aqueduc", "deneigement", "collecte"]).filter((e) => e.by === "vous, pendant la visite");
  assert.deepEqual(
    j.map((e) => [e.operation, e.object, e.env]),
    [
      ["Ressource affectée", "N-01 → zone A", "deneigement"],
      ["Ressource retirée de sa zone", "N-02", "deneigement"],
      ["Tronçon isolé (vannes fermées)", "conduite 13C1949", "aqueduc"],
      ["Retour planifié", "bac oublié, tournée lun-3", "collecte"],
      ["Rinçage planifié", "Sainte-Marthe, journée 2 sur 3, de 14 h 00 à 17 h 30", "aqueduc"],
    ],
  );
});

test("rinçage planifié, annulé, puis replanifié : seul le premier est barré", () => {
  const actions: EnvAction[] = [
    { at: at("11:00"), kind: "rincage", plan: plan("14:00", "17:30") },
    { at: at("11:30"), kind: "rincage-annule" },
    { at: at("12:00"), kind: "rincage", plan: plan("19:00", "22:00") },
  ];
  const j = journal(T0, actions, ["aqueduc"]);
  assert.equal(j.length, 3);
  assert.deepEqual(
    j.map((e) => [e.operation, e.object, e.struck]),
    [
      ["Rinçage planifié", "Centre-ville, journée 2 sur 3, de 14 h 00 à 17 h 30", true],
      ["Rinçage annulé", "Centre-ville", false],
      ["Rinçage planifié", "Centre-ville, journée 2 sur 3, de 19 h 00 à 22 h 00", false],
    ],
  );
  // avant l'annulation, rien n'est barré
  assert.deepEqual(
    journal(at("11:15"), actions, ["aqueduc"]).map((e) => e.struck),
    [false],
  );
});

test("annulation sans rinçage à annuler : aucune entrée (comme activeFlush, elle n'a rien changé)", () => {
  assert.deepEqual(journal(T0, [{ at: at("11:00"), kind: "rincage-annule" }], ["aqueduc"]), []);
  const twice: EnvAction[] = [
    { at: at("11:00"), kind: "rincage", plan: plan("14:00", "17:30") },
    { at: at("11:30"), kind: "rincage-annule" },
    { at: at("11:45"), kind: "rincage-annule" },
  ];
  assert.deepEqual(
    journal(T0, twice, ["aqueduc"]).map((e) => [e.hour, e.operation, e.struck]),
    [
      ["11 h 00", "Rinçage planifié", true],
      ["11 h 30", "Rinçage annulé", false],
    ],
  );
});

test("portée : Zonage n'a aucune décision, Collecte garde seulement ses retours", () => {
  const actions: EnvAction[] = [
    { at: at("09:00"), kind: "ban", zones: ["A"] },
    { at: at("11:00"), kind: "isolate" },
    { at: at("11:10"), kind: "retour", tour: "lun-3", bin: "lun-3:12:g" },
  ];
  assert.deepEqual(journal(T0, actions, ["zonage"]), []);
  assert.deepEqual(
    journal(T0, actions, ["collecte"]).map((e) => e.operation),
    ["Retour planifié"],
  );
  assert.deepEqual(
    journal(T0, actions, ALL).map((e) => e.hour),
    ["9 h 00", "11 h 00", "11 h 10"],
  );
});

test("R21 : décisions du visiteur plus tard dans la journée simulée que t0, comptées à part", () => {
  const t0 = at("10:05");
  // aucune plus tard : pas de phrase
  assert.equal(laterDecisions(t0, [{ at: at("09:00"), kind: "ban", zones: ["A"] }], ALL), 0);
  assert.equal(laterDecisionsNote(0, t0), null);
  // une : l'isolation du scénario guidé, jouée en avance sur l'horloge
  const one: EnvAction[] = [{ at: at("14:20"), kind: "isolate" }];
  assert.equal(laterDecisions(t0, one, ALL), 1);
  assert.equal(
    laterDecisionsNote(1, t0),
    "1 décision prise plus tard dans la journée simulée n'est pas comptée à 10 h 05 : avancez l'heure dans la frise puis « Mettre à jour ».",
  );
  // deux, et la décision par défaut de la direction (10:00, avant t0 ou après) n'en est pas une
  const two: EnvAction[] = [...one, { at: at("15:00"), kind: "ban", zones: ["B"] }];
  assert.equal(laterDecisions(t0, two, ALL), 2);
  assert.equal(laterDecisions(at("09:00"), two, ALL), 2);
  assert.equal(
    laterDecisionsNote(2, t0),
    "2 décisions prises plus tard dans la journée simulée ne sont pas comptées à 10 h 05 : avancez l'heure dans la frise puis « Mettre à jour ».",
  );
  // une décision d'un autre jour n'est pas comptée (le lendemain, ni la veille)
  const nextDay = atHour(D + 36 * 3_600_000, "09:00");
  const eve = atHour(D - 3_600_000, "23:30");
  assert.equal(laterDecisions(t0, [{ at: nextDay, kind: "isolate" }, { at: eve, kind: "ban", zones: ["A"] }], ALL), 0);
  // hors du champ du rapport : rien à compter
  assert.equal(laterDecisions(t0, two, ["zonage", "evaluation"]), 0);
  assert.equal(laterDecisions(t0, two, ["aqueduc"]), 1);
  // déjà au journal à t0 : pas « plus tard »
  assert.equal(laterDecisions(at("14:20"), one, ALL), 0);
  // une annulation sans rinçage à annuler ne change rien et n'est pas comptée
  assert.equal(laterDecisions(t0, [{ at: at("11:00"), kind: "rincage-annule" }], ALL), 0);
});

// ---------------------------------------------------------------- CSV

test("csvText : BOM, ligne #, en-tête, CRLF, nombres bruts, guillemets, tiret, heures", () => {
  const t: CsvTable = {
    slug: "essai",
    columns: [
      { label: "Nom", kind: "text" },
      { label: "Valeur ($)", kind: "money" },
      { label: "Part (%)", kind: "dec1" },
      { label: "Unités", kind: "int" },
      { label: "Heure", kind: "hour" },
    ],
    rows: [
      ["a;b", 1234567.5, 1234567.5, 1200, T0],
      ['dit "oui"', null, null, null, null],
      ["ligne\nsuivante", 12, 14.25, 3, at("08:03")],
    ],
  };
  const s = csvText("Rapport Travaux publics — essai", t);
  assert.ok(s.startsWith("\uFEFF#"));
  assert.ok(s.startsWith("\uFEFF# Rapport Travaux publics — essai\r\n"));
  assert.ok(s.endsWith("\r\n"));
  const lines = s.slice(1).split("\r\n");
  assert.equal(lines.pop(), "");
  assert.deepEqual(lines, [
    "# Rapport Travaux publics — essai",
    "Nom;Valeur ($);Part (%);Unités;Heure",
    '"a;b";1234567.5;1234567.5;1200;14:05',
    '"dit ""oui""";—;—;—;—',
    '"ligne\nsuivante";12;14.3;3;08:03',
  ]);
});

test("csvText : aucun NaN ni undefined ne passe", () => {
  const s = csvText("x", { slug: "x", columns: [{ label: "n", kind: "int" }, { label: "d", kind: "dec1" }], rows: [[Number.NaN, Number.POSITIVE_INFINITY]] });
  assert.ok(!/NaN|Infinity|undefined/.test(s));
  assert.ok(s.includes("—;—\r\n"));
});

test("csvName : rapport-<direction>-<aaaa-mm-jj>-<hhmm>-<tableau>.csv", () => {
  assert.equal(csvName("travaux-publics", T0, "secteurs-aqueduc"), "rapport-travaux-publics-2026-11-24-1405-secteurs-aqueduc.csv");
});

test("csvHead : rapport, période, démo non officielle (première ligne sans « # », que csvText ajoute)", () => {
  const head = csvHead("Travaux publics", periodOf(T0).label);
  assert.equal(head, "Rapport Travaux publics — Journée simulée du mardi 24 novembre 2026, de 0 h 00 à 14 h 05 — Démo non officielle — données ouvertes et simulations");
  assert.ok(csvText(head, { slug: "x", columns: [{ label: "n", kind: "int" }], rows: [] }).startsWith(`\uFEFF# ${head}\r\n`));
});

// ---------------------------------------------------------------- directions

test("directions : identifiants, titres, portées, phrases de l'index", () => {
  assert.deepEqual(DIRECTION_IDS, ["direction-generale", "travaux-publics", "amenagement", "evaluation-finances"]);
  assert.equal(isDirectionId("rapports"), false);
  assert.equal(isDirectionId(null), false);
  assert.equal(isDirectionId("toString"), false);
  assert.equal(isDirectionId("amenagement"), true);
  assert.equal(directionOfEnv("collecte"), "travaux-publics");
  assert.equal(directionOfEnv("aqueduc"), "travaux-publics");
  assert.equal(directionOfEnv("zonage"), "amenagement");
  assert.equal(directionOfEnv("evaluation"), "evaluation-finances");
  assert.deepEqual(
    DIRECTION_IDS.map((d) => DIRECTIONS[d].title),
    ["Direction générale", "Travaux publics", "Aménagement et urbanisme", "Évaluation et finances"],
  );
  assert.deepEqual([...DIRECTIONS["direction-generale"].envs], ENV_IDS);
  const union = DIRECTION_IDS.filter((d) => d !== "direction-generale").flatMap((d) => DIRECTIONS[d].envs);
  assert.deepEqual([...union].sort(), [...ENV_IDS].sort());
  assert.equal(new Set(union).size, union.length);
  assert.equal(DIRECTIONS["travaux-publics"].blurb, "Aqueduc, Déneigement et Collecte : incident, rinçage, stationnement de nuit et tournées.");
  assert.equal(DIRECTIONS["direction-generale"].blurb, "Synthèse d'une page de la ville entière : alertes, décisions et état des cinq environnements.");
  assert.equal(DIRECTIONS.amenagement.blurb, "Le Zonage par quartier et par groupe d'usage, avec ce qui est construit au rôle.");
  assert.equal(DIRECTIONS["evaluation-finances"].blurb, "La valeur foncière par quartier et le revenu estimé aux taux de démo.");
  // m5 : la carte de l'index suit les taux du panneau, comme le rapport (« taux saisis »)
  assert.equal(indexBlurb("evaluation-finances", "taux saisis"), "La valeur foncière par quartier et le revenu estimé aux taux saisis.");
  assert.equal(indexBlurb("evaluation-finances", "taux de démo"), DIRECTIONS["evaluation-finances"].blurb);
  for (const d of DIRECTION_IDS.filter((x) => x !== "evaluation-finances")) assert.equal(indexBlurb(d, "taux saisis"), DIRECTIONS[d].blurb, d);
});

test("cellText : cases à la française à l'écran, « — » pour l'absent, texte tel quel", () => {
  const t = atHour(SCENARIO_DAY, "14:05");
  assert.equal(cellText(10382, "int"), "10\u00a0382");
  assert.equal(cellText(1132, "dec1"), "1\u00a0132,0");
  assert.equal(cellText(1.0849, "dec2"), "1,08");
  assert.equal(cellText(0.9, "dec2"), "0,90");
  assert.equal(cellText(1234.56, "money"), "1\u00a0235");
  assert.equal(cellText(t, "hour"), "14 h 05");
  assert.equal(cellText("moins de 5", "int"), "moins de 5");
  assert.equal(cellText("Zone A", "text"), "Zone A");
  for (const v of [null, undefined, NaN, Infinity]) assert.equal(cellText(v, "dec2"), "—");
});

test("reportHref et withMode : ?mode gardé, liens nus sans lui", () => {
  assert.equal(reportHref("index"), "/carte/rapports");
  assert.equal(reportHref("index", "classic"), "/carte/rapports?mode=classic");
  assert.equal(reportHref("travaux-publics", "hic"), "/carte/rapports/travaux-publics?mode=hic");
  assert.equal(reportHref("amenagement"), "/carte/rapports/amenagement");
  assert.equal(withMode("/", null), "/");
  assert.equal(withMode("/carte/rapports/amenagement", "classic"), "/carte/rapports/amenagement?mode=classic");
});
