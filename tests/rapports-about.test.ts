/** « À propos », section « Rapports » (lot 3, spec 5.8) : contenu, constantes recopiées fidèlement, limites. */
import assert from "node:assert/strict";
import test from "node:test";
import { LABEL_COLORS } from "../src/client/territoire/rapports/drawLabels";
import { FIGURE_CSS, FIGURE_RATIO, FIGURE_REASONS, FIGURE_TIMEOUT_MS, MODE_SUFFIX } from "../src/client/territoire/rapports/figure";
import type { Nature } from "../src/lib/rapports/format";
import {
  FIGURE_FAILURES,
  FIGURE_SIZE,
  FIGURE_SUFFIXES,
  FIGURE_TIMEOUT_S,
  LABEL_BOX_COLORS,
  NATURE_WORDS,
  REPORT_CONSTANTS,
  REPORT_LIMITS,
  REPORT_POINTS,
} from "../src/lib/territoire/aboutRapports";

test("les valeurs de la figure, recopiées du module client, sont les mêmes", () => {
  assert.equal(FIGURE_TIMEOUT_S * 1000, FIGURE_TIMEOUT_MS);
  assert.deepEqual([...FIGURE_SIZE.css], FIGURE_CSS);
  assert.equal(FIGURE_SIZE.ratio, FIGURE_RATIO);
  assert.deepEqual([...FIGURE_FAILURES].sort(), Object.values(FIGURE_REASONS).sort());
  assert.deepEqual(FIGURE_SUFFIXES, MODE_SUFFIX);
  assert.equal(LABEL_BOX_COLORS.border, LABEL_COLORS.border);
  assert.equal(LABEL_BOX_COLORS.stripe, LABEL_COLORS.stripe);
});

test("les six mots de la nature, tous dits dans la section", () => {
  // chaque mot est une Nature, et chaque Nature est un de ces mots
  const all: Record<Nature, true> = { réel: true, estimé: true, simulé: true, "taux de démo": true, "taux saisis": true, indice: true };
  assert.deepEqual([...NATURE_WORDS].sort(), Object.keys(all).sort());
  const nature = REPORT_POINTS.find((p) => p.startsWith("Nature de chaque chiffre"))!;
  for (const w of NATURE_WORDS) assert.ok(nature.includes(`« ${w} »`), w);
});

test("période, figures prises dans la scène, règle des 5 unités, pas de conservation", () => {
  const text = REPORT_POINTS.join(" ");
  for (const w of [
    "de minuit de la journée simulée à l'heure simulée à l'ouverture du rapport, figée ensuite",
    "de 15 min ou plus, en avant ou en arrière",
    "« Mettre à jour (il est maintenant 14 h 35) »",
    "800 × 450 px au rapport de pixels 2 (image de 1600 × 900)",
    "« — inscriptions rendues dans la scène »",
    "« — inscriptions redessinées sur l'image »",
    "« Figure indisponible : <raison> »",
    "Règle des 5 unités",
    "« moins de 5 »",
    "Recharger la page efface vos décisions",
  ])
    assert.ok(text.includes(w), w);
  // m4 : ce qui part au serveur, exactement (les chiffres de l'aqueduc : /api/rapports/aqueduc?t=&isolated=)
  assert.ok(!text.includes("envoyé."), "plus de « rien n'est … envoyé »");
  const sent = REPORT_POINTS.find((p) => p.startsWith("Pas de conservation"))!;
  assert.match(sent, /rien n'est enregistré/);
  assert.match(sent, /Une seule chose part au serveur de la démo.*Travaux publics.*l'heure simulée du rapport.*isolé le tronçon du bris.*aucune donnée personnelle.*ne les garde pas/);
});

test("m6 : chaque rapport a ses tableaux, sauf la Direction générale", () => {
  const first = REPORT_POINTS[0];
  assert.match(first, /ses tableaux \(bouton « CSV »\), sauf la Direction générale, qui n'en a pas/);
});

test("R23 : la synthèse d'une page de la Direction générale est sa première page ; la figure commence la page 2", () => {
  const dg = REPORT_POINTS.find((p) => p.includes("synthèse d'une page"))!;
  assert.ok(dg.includes("est sa première page imprimée : en-tête, chiffres clés, décisions et alertes"), dg);
  assert.ok(dg.includes("la figure commence volontairement la page 2"), dg);
  assert.ok(dg.includes("Sans JavaScript, la Direction générale n'a pas de figure prise et s'imprime sur une seule page"), dg);
});

test("constantes épinglées du plan : chacune a sa ligne, avec les lieux des alertes et la disposition des étiquettes", () => {
  const find = (re: RegExp) => {
    const c = REPORT_CONSTANTS.find((x) => re.test(x.label));
    assert.ok(c && c.value && c.origin, String(re));
    return c.value;
  };
  assert.match(find(/^Pages$/), /\/carte\/rapports\/direction-generale.*travaux-publics.*amenagement.*evaluation-finances.*404/);
  assert.match(find(/Mettre à jour/), /15 min/);
  assert.match(find(/Qui a décidé/), /vous, pendant la visite.*direction \(simulé\)/);
  assert.match(find(/Image de la figure/), /1600 × 900.*800 × 450.*24 px/);
  assert.match(find(/Délai/), /^10 s/);
  assert.match(find(/Échéance/), /4 s.*9 s/);
  for (const r of FIGURE_FAILURES) assert.ok(find(/Raisons/).includes(r), r);
  assert.match(find(/^Étiquettes de la figure$/), /12 au plus.*184 px.*12 \+ 14 px par ligne \(2 à 4 lignes.*#c9d2de.*#1f3a5f/);
  assert.doesNotMatch(find(/^Étiquettes de la figure$/), /2 ou 3 lignes/);
  // R24 : les adresses touchées et « rinçage planifié », chacun sur sa ligne
  assert.match(find(/^Étiquettes des autres figures$/), /chacun sur sa ligne.*adresses touchées.*rinçage planifié/);
  assert.match(find(/Disposition/), /au-dessus.*au-dessous.*à droite.*à gauche.*24, 48 … 168 px.*8 px.*4 px.*trait de rappel/);
  // une étiquette sans place libre n'est pas posée : comptée et nommée dans la légende, jamais cachée sous une autre
  assert.match(find(/Disposition/), /n'est pas posée.*« 1 inscription non placée : … »/);
  assert.doesNotMatch(find(/Disposition/), /chevauchement/);
  assert.match(find(/Lieux des alertes/), /Centre-ville.*rinçage planifié.*point d'étiquette.*Sans lieu sur la carte/);
  assert.match(find(/^CSV$/), /point-virgule.*BOM.*CRLF.*point décimal.*rapport-<direction>-<aaaa-mm-jj>-<hhmm>-<tableau>\.csv/);
  assert.match(find(/Impression/), /lettre.*14 mm.*18 mm.*Démo non officielle — données ouvertes et simulations · <période>/);
});

test("limites : la règle des 5 unités n'est pas exercée par les vraies données, et le dit", () => {
  assert.ok(REPORT_LIMITS[0].startsWith("Règle des 5 unités : aucun quartier réel n'a moins de 5 unités"));
});

test("limites (R24) : plus de troisième ligne coupée au secteur du bris ; les lignes encore coupées sont dites", () => {
  const labels = REPORT_LIMITS.filter((l) => l.startsWith("Étiquettes"));
  assert.equal(labels.length, 1);
  assert.doesNotMatch(labels[0], /troisième ligne|la fin est coupée|au plus 3 lignes/);
  assert.match(labels[0], /finit par « … »/);
  assert.match(labels[0], /Notre-Dame-des-Sept-Allégresses.*Direction générale/);
  // R25 : seuls des titres restent coupés ; la ligne des adresses touchées tient
  assert.doesNotMatch(labels[0], /dépasse|Vieilles-Forges/);
  assert.match(labels[0], /184 px.*titre.*autres lignes.*tiennent toutes, « 31 adresses touchées \(simulé\) » compris/);
});

test("limites : les plus petits quartiers réels, dits dans la limite, sont ceux des graines du serveur", async () => {
  const { reportSeed } = await import("../src/server/rapports");
  const min = (rows: { units: number | null; small: boolean }[]) => ({ small: rows.filter((r) => r.small).length, units: Math.min(...rows.map((r) => r.units ?? Infinity)) });
  const au = min(reportSeed("amenagement").amenagement!.quartiers);
  const ef = min(reportSeed("evaluation-finances").evaluation!.quartiers);
  assert.deepEqual([au.small, ef.small], [0, 0]);
  assert.ok(REPORT_LIMITS[0].includes(`(${au.units} au moins pour l'Aménagement, ${ef.units} pour l'Évaluation et finances)`), `${au.units} / ${ef.units}`);
});
