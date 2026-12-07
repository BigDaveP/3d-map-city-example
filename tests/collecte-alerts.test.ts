import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { collecteAlerts, crewOf, toursOn } from "../src/lib/collecte/alerts";
import { COSTS } from "../src/lib/collecte/costs";
import { daySetOf, weekSlot, type ResumeData } from "../src/lib/collecte/run";
import { allAlerts } from "../src/lib/territoire/alerts";
import { atHour, dayEvents, isLot1Event, type EnvAction } from "../src/lib/territoire/day";
import { ENVS, LOT1_ENVS } from "../src/lib/territoire/envs";
import { collecteStatus, homeSnapshot } from "../src/lib/territoire/home";
import type { SnowSource } from "../src/lib/territoire/neige";

/**
 * Résumé de démonstration (tests/fixtures/collecte-resume.json), pour le mardi de référence (jeu 1,
 * semaine ISO 48 : case 0, parité paire) :
 * - mar-ord-3 : fin aléas compris 14 h 20, plan nominal 13 h 56 (24 min de retard ; neige B : 14 h 44
 *   contre 14 h 20) ; deux bacs oubliés, rue des Forges à 9 h 00 (neige B : 9 h 12, retour 3 min) et rue
 *   Hart à 10 h 00 (neige B : 10 h 15, retour 2 min) ;
 *   vidages de 11 h 30 à 12 h 06 (camion plein) et de 13 h 45 à 14 h 16 (fin de tournée) ;
 * - mar-ord-4 : 18 min de retard ; un bac oublié rue Bonaventure, passage 10 h 40, retour 4 min ;
 * - mar-rec-p-1 : recyclage de la semaine paire, à l'heure ;
 * - lun-ord-1 (lundi) et mar-rec-i-1 (semaine impaire), très en retard : ils ne doivent jamais compter.
 */
const resume = JSON.parse(readFileSync(new URL("./fixtures/collecte-resume.json", import.meta.url), "utf8")) as ResumeData;
const at = (h: string) => atHour(SCENARIO_DAY, h);
const sim: SnowSource = { kind: "simulation", cm: 12 };
const retour = (h: string, bin: string): EnvAction => ({ at: at(h), kind: "retour", tour: bin.split(":")[0], bin });
const BIN3 = "mar-ord-3:1200:L";
const BIN4 = "mar-ord-4:2200:R";

test("journée de référence : jeu du mardi, semaine paire, case 0 de la rotation", () => {
  assert.deepEqual(daySetOf(at("10:00")), { day: 1, parity: 0 });
  assert.equal(weekSlot(at("10:00")), 0);
  assert.deepEqual(toursOn(at("10:00"), [], resume, null).map((x) => x.id), ["mar-ord-3", "mar-ord-4", "mar-rec-p-1"]);
});

test("Équipe N : le numéro de la tournée, sans nom de personne", () => {
  assert.equal(crewOf("lun-ord-3"), "Équipe 3");
  assert.equal(crewOf("mar-rec-p-10"), "Équipe 10");
});

test("avant 7 h : aucune alerte de la collecte, même après une nuit de neige", () => {
  assert.deepEqual(collecteAlerts(at("06:59"), [], resume, ["A", "B"]), []);
  assert.deepEqual(collecteAlerts(at("03:00"), [], resume, null), []);
});

test("sans résumé (pas encore chargé) : aucune alerte de la collecte, sans erreur", () => {
  assert.deepEqual(collecteAlerts(at("10:00"), [], null, ["A"]), []);
  assert.ok(allAlerts(at("10:00"), [], sim, null).every((a) => a.env !== "collecte"));
});

test("tournée en retard : à 10:00, une alerte attention, titre exact, focus sur la tournée, id stable", () => {
  const late = collecteAlerts(at("10:00"), [], resume, null).filter((a) => a.id.startsWith("collecte-retard"));
  assert.equal(late.length, 1);
  const [a] = late;
  assert.equal(a.title, "Tournée mar-ord-3 en retard de 24 min");
  assert.equal(a.severity, "attention");
  assert.equal(a.env, "collecte");
  assert.equal(a.id, "collecte-retard-mar-ord-3");
  assert.deepEqual(a.focus, { env: "collecte", kind: "tour", id: "mar-ord-3" });
  assert.match(a.detail, /Simulation/);
  // connu dès le départ (aléas de la semaine projetés), jusqu'à la fin projetée de la tournée
  assert.equal(a.at, at("07:00"));
  assert.ok(collecteAlerts(at("14:19"), [], resume, null).some((x) => x.id === a.id));
  assert.ok(!collecteAlerts(at("14:21"), [], resume, null).some((x) => x.id === a.id));
  // même id à une autre heure
  assert.equal(collecteAlerts(at("12:00"), [], resume, null).find((x) => x.id.startsWith("collecte-retard"))?.id, a.id);
});

test("retard mesuré contre le plan nominal avec la neige connue à 7 h (C6) : la neige seule ne met pas en retard", () => {
  // neige B : fin 14 h 44 contre un plan de 14 h 20, toujours 24 min ; mar-rec-p-1 ralenti par A reste à l'heure
  const snowy = collecteAlerts(at("10:00"), [], resume, ["A", "B"]).filter((a) => a.id.startsWith("collecte-retard"));
  assert.deepEqual(snowy.map((a) => a.title), ["Tournée mar-ord-3 en retard de 24 min"]);
  assert.ok(collecteAlerts(at("14:30"), [], resume, ["B"]).some((a) => a.id === "collecte-retard-mar-ord-3"));
});

test("retour du visiteur : il allonge la fin projetée ; une tournée à 18 min passe en retard, à l'heure de la décision", () => {
  const acts = [retour("10:50", BIN4)];
  const before = collecteAlerts(at("10:45"), acts, resume, null);
  assert.ok(!before.some((a) => a.id === "collecte-retard-mar-ord-4"));
  const after = collecteAlerts(at("11:00"), acts, resume, null).find((a) => a.id === "collecte-retard-mar-ord-4");
  assert.equal(after?.title, "Tournée mar-ord-4 en retard de 22 min");
  assert.equal(after?.at, at("10:50"));
  // la tournée déjà en retard le reste, de 3 min de plus
  const three = collecteAlerts(at("10:00"), [retour("09:30", BIN3)], resume, null).find((a) => a.id === "collecte-retard-mar-ord-3");
  assert.equal(three?.title, "Tournée mar-ord-3 en retard de 27 min");
  const tour = toursOn(at("10:00"), [retour("09:30", BIN3)], resume, null).find((x) => x.id === "mar-ord-3")!;
  assert.equal(tour.end, at("14:23"));
});

test("bacs oubliés (C7) : une alerte par tournée, du premier passage à minuit ; le compte baisse avec les retours, revient si l'horloge recule", () => {
  const bins = (t: number, acts: EnvAction[] = [], slow: ("A" | "B" | "C")[] | null = null) => collecteAlerts(t, acts, resume, slow).filter((a) => a.id.startsWith("collecte-bacs"));
  assert.deepEqual(bins(at("08:59")), []);
  // 09:00 : premier bac oublié de mar-ord-3 (rue des Forges)
  const [a] = bins(at("09:30"));
  assert.equal(a.title, "1 bac oublié signalé · Équipe 3 (simulé)");
  assert.equal(a.severity, "attention");
  assert.equal(a.id, "collecte-bacs-mar-ord-3");
  assert.deepEqual(a.focus, { env: "collecte", kind: "tour", id: "mar-ord-3" });
  assert.equal(a.at, at("09:00"));
  assert.match(a.detail, /mar-ord-3/);
  assert.match(a.detail, /Rue des Forges/);
  assert.match(a.detail, /Simulation/);
  // 10:00 : le second (rue Hart) s'ajoute à la même alerte, même id, même heure ; mar-ord-4 n'a pas encore le sien
  const two = bins(at("10:30"));
  assert.deepEqual(two.map((x) => [x.id, x.title, x.at]), [["collecte-bacs-mar-ord-3", "2 bacs oubliés signalés · Équipe 3 (simulé)", at("09:00")]]);
  assert.match(two[0].detail, /Rue des Forges, Rue Hart/);
  // 10:40 : mar-ord-4 a sa propre alerte
  assert.deepEqual(bins(at("10:41")).map((x) => x.title), ["2 bacs oubliés signalés · Équipe 3 (simulé)", "1 bac oublié signalé · Équipe 4 (simulé)"]);
  // retours planifiés : le compte baisse, puis l'alerte disparaît à 0
  const acts = [retour("10:35", BIN3), retour("10:45", "mar-ord-3:1300:R")];
  const one = bins(at("10:40"), acts).find((x) => x.id === "collecte-bacs-mar-ord-3");
  assert.equal(one?.title, "1 bac oublié signalé · Équipe 3 (simulé)");
  assert.doesNotMatch(one!.detail, /Forges/);
  assert.match(one!.detail, /Rue Hart/);
  assert.ok(!bins(at("10:50"), acts).some((x) => x.id === "collecte-bacs-mar-ord-3"));
  // horloge reculée avant les retours : le compte revient
  assert.equal(bins(at("10:32"), acts).find((x) => x.id === "collecte-bacs-mar-ord-3")?.title, "2 bacs oubliés signalés · Équipe 3 (simulé)");
  // sans retour, l'alerte reste jusqu'à minuit
  assert.equal(bins(at("23:59")).length, 2);
  // neige de la nuit dans la zone B : le camion passe plus tard (9 h 12)
  assert.deepEqual(bins(at("09:05"), [], ["B"]), []);
  assert.equal(bins(at("09:15"), [], ["B"])[0]?.at, at("09:12"));
  // un retour d'hier ne compte pas aujourd'hui
  assert.equal(bins(at("09:30"), [{ ...acts[0], at: acts[0].at - 24 * 3_600_000 }])[0]?.title, "1 bac oublié signalé · Équipe 3 (simulé)");
});

test("tournée en retard (C7) : alerte datée du moment où elle devient en retard", () => {
  // en retard dès le départ : 7 h ; passée en retard par un retour : l'heure de la décision
  assert.equal(collecteAlerts(at("10:00"), [], resume, null).find((a) => a.id === "collecte-retard-mar-ord-3")?.at, at("07:00"));
  const late4 = collecteAlerts(at("11:30"), [retour("11:10", BIN4)], resume, null).find((a) => a.id === "collecte-retard-mar-ord-4");
  assert.equal(late4?.at, at("11:10"));
  // trié par gravité puis le plus récent : le retard tout juste survenu passe devant le signalement de 10 h 40
  const sorted = allAlerts(at("11:30"), [retour("11:10", BIN4)], sim, resume).filter((a) => a.env === "collecte" && a.severity === "attention");
  assert.equal(sorted[0].id, "collecte-retard-mar-ord-4");
});

test("neige de la nuit : alerte info de 7 h à 11 h, zones nommées", () => {
  const snow = (t: number, slow: ("A" | "B" | "C")[] | null) => collecteAlerts(t, [], resume, slow).find((a) => a.id === "collecte-neige");
  const a = snow(at("08:00"), ["A", "B"]);
  assert.equal(a?.title, "Neige de la nuit : collecte ralentie dans les zones A, B");
  assert.equal(a?.severity, "info");
  assert.equal(a?.at, at("07:00"));
  assert.equal(a?.focus?.env, "collecte");
  assert.equal(a?.focus?.kind, "tour");
  assert.equal(snow(at("11:30"), ["A", "B"]), undefined);
  assert.equal(snow(at("08:00"), null), undefined);
  assert.equal(snow(at("08:00"), ["A"])?.title, "Neige de la nuit : collecte ralentie dans la zone A");
  assert.deepEqual(snow(at("08:00"), ["A"])?.focus, { env: "collecte", kind: "tour", id: "mar-rec-p-1" });
  // aucune tournée du jour dans la zone C : rien à ralentir, pas d'alerte
  assert.equal(snow(at("08:00"), ["C"]), undefined);
});

test("allAlerts : la nuit de neige (interdiction de la veille en vigueur) ralentit la collecte du matin", () => {
  const morning = allAlerts(at("08:00"), [], sim, resume);
  assert.ok(morning.some((a) => a.id === "collecte-neige" && a.title === "Neige de la nuit : collecte ralentie dans les zones A, B, C"), morning.map((a) => a.title).join(" | "));
  assert.ok(!allAlerts(at("11:30"), [], sim, resume).some((a) => a.id === "collecte-neige"));
});

test("camion plein : alerte info pendant un vidage en cours de tournée, pas pour le vidage de fin", () => {
  const full = (t: number) => collecteAlerts(t, [], resume, null).filter((a) => a.id.startsWith("collecte-plein"));
  assert.deepEqual(full(at("11:25")), []);
  const [a] = full(at("11:50"));
  assert.equal(a.title, "Camion plein : Équipe 3 en route vers le site de dépôt");
  assert.equal(a.severity, "info");
  assert.equal(a.at, at("11:30"));
  assert.deepEqual(a.focus, { env: "collecte", kind: "truck", id: "mar-ord-3" });
  assert.match(a.detail, /mar-ord-3/);
  assert.deepEqual(full(at("12:10")), []);
  // vidage de fin de tournée (13 h 45) : pas « plein »
  assert.deepEqual(full(at("13:50")), []);
});

test("toutes les alertes de la collecte ont un focus de la collecte et un id unique", () => {
  for (const h of ["07:30", "09:30", "11:50", "13:00"]) {
    const list = collecteAlerts(at(h), [], resume, ["A", "B"]);
    assert.equal(new Set(list.map((a) => a.id)).size, list.length);
    for (const a of list) {
      assert.equal(a.env, "collecte");
      assert.equal(a.focus?.env, "collecte", a.id);
      assert.ok(["truck", "tour", "report"].includes(a.focus!.kind), a.id);
    }
  }
});

test("état de la collecte : camions en tournée et en retard (simulé)", () => {
  assert.deepEqual(collecteStatus(at("10:00"), [], resume), { tone: "attention", text: "3 camions en tournée · 1 en retard (simulé)" });
  assert.deepEqual(collecteStatus(at("06:00"), [], resume), { tone: "ok", text: "3 tournées prévues dès 7 h 00 (simulé)" });
  // 14:30 (neige de la nuit A, B, C) : mar-ord-3 roule encore (fin 14 h 44), en retard
  assert.deepEqual(collecteStatus(at("14:30"), [], resume), { tone: "attention", text: "1 camion en tournée · 1 en retard (simulé)" });
  // le soir : terminées, avec les bacs oubliés sans retour
  assert.deepEqual(collecteStatus(at("20:00"), [], resume), { tone: "attention", text: "Tournées terminées · 3 bacs oubliés sans retour (simulé)" });
  assert.deepEqual(collecteStatus(at("20:00"), [retour("11:00", BIN3), retour("11:05", BIN4)], resume), { tone: "attention", text: "Tournées terminées · 1 bac oublié sans retour (simulé)" });
  assert.deepEqual(collecteStatus(at("20:00"), [retour("11:00", BIN3), retour("11:05", BIN4), retour("11:10", "mar-ord-3:1300:R")], resume), { tone: "ok", text: "Tournées du jour terminées (simulé)" });
  assert.equal(collecteStatus(at("10:00"), [], null).tone, "off");
});

test("accueil : la Collecte est active, avec son lien et son état ; ses alertes sont dans l'instantané", () => {
  const snap = homeSnapshot(at("10:00"), [], null, resume);
  const c = snap.envs.find((e) => e.id === "collecte")!;
  assert.equal(c.href, "/carte/collecte");
  assert.deepEqual(c.status, { tone: "attention", text: "3 camions en tournée · 1 en retard (simulé)" });
  assert.ok(snap.alerts.some((a) => a.id === "collecte-retard-mar-ord-3" && a.href === "/carte/collecte"));
  assert.ok(snap.summary.attention >= 1);
});

test("environnement actif : Collecte au lot 1, repère de 7 h sur la frise et dans « À venir »", () => {
  assert.equal(ENVS.collecte.lot, 1);
  assert.deepEqual(LOT1_ENVS, ["aqueduc", "deneigement", "collecte"]);
  assert.ok(dayEvents(SCENARIO_DAY, isLot1Event).some((e) => e.env === "collecte" && e.time === "07:00"));
  assert.equal(homeSnapshot(at("06:30"), [], null, resume).next[0].label, "Début de la collecte");
});

test("constante : le retard se déclenche au-delà de 20 min", () => {
  assert.equal(COSTS.lateAlertMinutes, 20);
});
