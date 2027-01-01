import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { originTrialMeta } from "../src/lib/origin-trial";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { aqueducAlerts, deneigementAlerts } from "../src/lib/territoire/alerts";
import {
  ADDRESSES_ATTRIBUTION,
  ATTRIBUTIONS,
  COLLECTE_CONSTANTS,
  COLLECTE_SIMULATED,
  DEMO_CONSTANTS,
  FLUSH_VALVES_NOTE,
  NON_OFFICIAL,
  REALITY,
  REF_ATTRIBUTIONS,
  RINCAGE_CREDIT,
  ROADS_ATTRIBUTION,
  ROLE_ATTRIBUTION,
  SOURCES,
  VISIT_CREDITS,
  ZONAGE_ATTRIBUTION,
} from "../src/lib/territoire/about";
import { COMPATIBLE_TABLE, REF_CONSTANTS, REF_LIMITS } from "../src/lib/territoire/aboutRef";
import { DATA_BUDGETS_GZIP } from "../src/lib/territoire/budgets";
import { flushCampaign, RINCAGE } from "../src/lib/aqueduc/rincage";
import { getModel, getRincage } from "../src/server/aqueduc";
import { DEMO_RATES } from "../src/lib/evaluation/aggregate";
import { COMPATIBLE } from "../src/lib/zonage/usage";
import { CIRCLE, EVALUATION_CAMERA } from "../src/client/territoire/modules/evaluation/state";
import { CLASSES } from "../src/client/territoire/modules/evaluation/layers";
import { ZONAGE_CAMERA } from "../src/client/territoire/modules/zonage/state";
import { moneyShort } from "../src/lib/evaluation/aggregate";
import { atHour, DAY_TIMES, type EnvAction } from "../src/lib/territoire/day";
import { ENV_IDS, ENVS } from "../src/lib/territoire/envs";
import { alertFocus, aqueducStatus, deneigementStatus, envHref, evaluationStatus, homeEnvs, homeSnapshot, hourLabel, overviewStamp, zonageStatus } from "../src/lib/territoire/home";
import { REF_TOTALS } from "../src/lib/territoire/refTotals";
import { METEO_ATTRIBUTION, parseCityPage } from "../src/lib/territoire/meteo";
import type { SnowSource } from "../src/lib/territoire/neige";

const env = (o: Record<string, string> = {}) => ({ NODE_ENV: "test", ...o }) as NodeJS.ProcessEnv;
const at = (h: string) => atHour(SCENARIO_DAY, h);
const sim: SnowSource = { kind: "simulation", cm: 12 };

test("originTrialMeta : null sans jeton ou avec jeton vide", () => {
  assert.equal(originTrialMeta(env()), null);
  assert.equal(originTrialMeta(env({ HIC_ORIGIN_TRIAL_TOKEN: "  " })), null);
});

test("originTrialMeta : renvoie la méta avec le jeton", () => {
  assert.deepEqual(originTrialMeta(env({ HIC_ORIGIN_TRIAL_TOKEN: "abc" })), { httpEquiv: "origin-trial", content: "abc" });
});

test("accueil : les 5 environnements de ENVS, dans l'ordre, tous avec un lien vers leur vue 3D ; aucun « À venir »", () => {
  const list = homeEnvs(at("12:00"), [], sim, null);
  assert.deepEqual(list.map((e) => e.id), Object.keys(ENVS));
  assert.deepEqual(list.map((e) => e.id), ["aqueduc", "deneigement", "collecte", "zonage", "evaluation"]);
  assert.deepEqual(list.map((e) => e.href), ["/carte/aqueduc", "/carte/deneigement", "/carte/collecte", "/carte/zonage", "/carte/evaluation"]);
  for (const e of list) assert.notEqual(e.status.text, "À venir", e.id);
  assert.deepEqual(list[3].status, zonageStatus());
  assert.deepEqual(list[4].status, evaluationStatus());
  // résumé de la collecte pas encore chargé : un état neutre, sans erreur
  assert.equal(list[2].status.tone, "off");
  assert.match(list[2].status.text, /simulé/);
});

test("navigation : ENV_IDS, les cinq environnements actifs dans l'ordre de ENVS", () => {
  assert.deepEqual(ENV_IDS, ["aqueduc", "deneigement", "collecte", "zonage", "evaluation"]);
  assert.deepEqual(ENV_IDS, Object.keys(ENVS));
});

test("état du zonage et de l'évaluation : les totaux des données de référence, sans charger les données", () => {
  const nf = (n: number) => n.toLocaleString("fr-CA");
  const z = zonageStatus();
  assert.equal(z.tone, "ok");
  assert.match(z.text, /^\d[\d\s]* zones · 25 groupes d'usage/);
  assert.equal(z.text, `${nf(REF_TOTALS.zones)} zones · ${REF_TOTALS.groups} groupes d'usage (en vigueur)`);
  const e = evaluationStatus();
  assert.equal(e.tone, "ok");
  assert.match(e.text, /G\$ · [\d\s]+ unités/);
  assert.equal(e.text, `Valeur foncière totale 23,6\u00a0G$ · ${nf(REF_TOTALS.units)} unités (rôle 2026)`);
});

test("accueil : ?mode de l'accueil transmis aux liens des environnements et des alertes", () => {
  assert.deepEqual(homeEnvs(at("12:00"), [], sim, null, "classic").map((e) => e.href), ENV_IDS.map((id) => `/carte/${id}?mode=classic`));
  assert.equal(envHref("deneigement", "hic"), "/carte/deneigement?mode=hic");
  const snap = homeSnapshot(at("14:05"), [], null, null, "hic");
  assert.ok(snap.alerts.length > 0);
  for (const a of snap.alerts) assert.equal(a.href, `/carte/${a.env}?mode=hic`);
});

test("heures et date en français, à l'heure de Trois-Rivières", () => {
  assert.equal(hourLabel(at("14:05")), "14 h 05");
  assert.equal(hourLabel(at("07:30")), "7 h 30");
  assert.equal(overviewStamp(at("14:05")), "mardi 24 nov., 14 h 05");
  assert.equal(overviewStamp(at("23:59")), "mardi 24 nov., 23 h 59");
});

test("état de l'aqueduc : rien avant 14 h, bris non isolé, isolé par le visiteur ou l'équipe, réparé", () => {
  assert.equal(aqueducStatus(at("12:00"), []).tone, "ok");
  assert.match(aqueducStatus(at("12:00"), []).text, /Aucun bris/);
  assert.deepEqual(aqueducStatus(at("14:05"), []), { tone: "critique", text: "1 bris non isolé · Centre-ville (simulé)" });
  const iso: EnvAction = { at: at("14:10"), kind: "isolate" };
  assert.equal(aqueducStatus(at("14:20"), [iso]).tone, "attention");
  // reculer avant l'isolation la fait disparaître
  assert.equal(aqueducStatus(at("14:05"), [iso]).tone, "critique");
  // sans le visiteur, l'équipe isole à l'intervention (15:08)
  assert.equal(aqueducStatus(at("15:10"), []).tone, "attention");
  assert.deepEqual(aqueducStatus(at("19:00"), []), { tone: "ok", text: "Bris réparé, eau rétablie à 18 h 43 (simulé)" });
});

test("état du déneigement : nuit en vigueur, prévision, décision, interdiction programmée puis en vigueur", () => {
  assert.match(deneigementStatus(at("03:00"), [], sim).text, /^Interdiction en vigueur · 3 zones · déneigement à \d+ % \(simulé\)$/);
  assert.equal(deneigementStatus(at("06:30"), [], sim).text, "Aucune interdiction · prévision à 7 h 30 (simulé)");
  assert.deepEqual(deneigementStatus(at("08:00"), [], sim), { tone: "attention", text: "Neige prévue · décision conseillée avant 15 h 00 (simulé)" });
  assert.equal(deneigementStatus(at("10:30"), [], sim).text, "Interdiction ce soir dès 23 h · 3 zones (direction, simulé)");
  const ban: EnvAction = { at: at("08:30"), kind: "ban", zones: ["A", "B"] };
  assert.equal(deneigementStatus(at("09:00"), [ban], sim).text, "Interdiction ce soir dès 23 h · 2 zones (votre décision)");
  assert.equal(deneigementStatus(at("23:30"), [ban], sim).tone, "info");
  assert.match(deneigementStatus(at("23:30"), [ban], sim).text, /^Interdiction en vigueur · 2 zones/);
  // décision du visiteur sans aucune zone
  assert.equal(deneigementStatus(at("16:00"), [{ at: at("09:00"), kind: "ban", zones: [] }], sim).text, "Aucune interdiction ce soir (simulé)");
});

test("instantané de l'accueil à 14:05 sans action : bris critique en tête, résumé, trois prochains événements", () => {
  const snap = homeSnapshot(at("14:05"), [], null, null);
  assert.equal(snap.stamp, "mardi 24 nov., 14 h 05");
  assert.equal(snap.alerts[0].id, "aqueduc-bris");
  assert.equal(snap.alerts[0].severity, "critique");
  assert.equal(snap.alerts[0].time, "14 h 01");
  assert.deepEqual(snap.summary, { critique: 1, attention: 0, info: 0 });
  // la décision par défaut de 10 h est en vigueur : plus d'« Heure conseillée pour décider »
  assert.deepEqual(snap.next.map((e) => [e.time, e.label, e.tomorrow]), [
    ["19 h 00", "Début de la neige", false],
    ["23 h 00", "Interdiction en vigueur", false],
    ["6 h 00", "Levée automatique de l'interdiction", true],
  ]);
  assert.deepEqual(snap.snow, sim);
  // le soir, les événements de demain sont marqués
  const late = homeSnapshot(at("23:30"), [], null, null).next;
  assert.ok(late.every((e) => e.tomorrow));
  assert.equal(late[0].time, "6 h 00");
});

test("« À venir » : l'heure conseillée n'apparaît que tant que rien n'est décidé ; le début de la collecte à 7 h", () => {
  // 11:00 : la décision par défaut est en vigueur, l'heure conseillée n'est plus annoncée
  assert.ok(!homeSnapshot(at("11:00"), [], null, null).next.some((e) => e.label === "Heure conseillée pour décider l'interdiction"));
  // 09:00, rien de décidé : elle est annoncée
  const noDecision = homeSnapshot(at("09:00"), [], null, null).next.map((e) => e.label);
  assert.deepEqual(noDecision, ["Décision par défaut de l'interdiction", "Bris de conduite au centre-ville", "Heure conseillée pour décider l'interdiction"]);
  // décidé par le visiteur à 08:30 : masquée
  const decided = homeSnapshot(at("09:00"), [{ at: at("08:30"), kind: "ban", zones: ["A"] }], null, null).next.map((e) => e.label);
  assert.ok(!decided.includes("Heure conseillée pour décider l'interdiction"), decided.join(" | "));
  // 06:30 : la collecte de 7 h (environnement actif) est annoncée, avant la prévision de 7 h 30
  const morning = homeSnapshot(at("06:30"), [], null, null).next;
  assert.deepEqual(morning.slice(0, 2).map((e) => [e.time, e.label, e.env]), [
    ["7 h 00", "Début de la collecte", "collecte"],
    ["7 h 30", "Prévision de neige pour ce soir", "deneigement"],
  ]);
});

test("ouvrir une alerte : le focus n'est posé que pour l'environnement de l'alerte", () => {
  const bris = aqueducAlerts(at("14:05"), [])[0];
  assert.deepEqual(alertFocus(bris), { env: "aqueduc", kind: "incident", id: "13C1949" });
  const neige = deneigementAlerts(at("08:00"), [], sim)[0];
  assert.equal(alertFocus(neige), null);
  assert.equal(alertFocus({ ...bris, env: "deneigement" }), null);
});

/** Rendu statique d'un composant dans un processus sans la condition react-server (react-dom/server y est refusé). */
function renderWeather(forecastJson: string, now = Date.parse("2026-11-25T17:30:00Z")): string {
  const code = `
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import { WeatherSummary } from "./src/client/territoire/home/Weather.tsx";
    process.stdout.write(renderToStaticMarkup(createElement(WeatherSummary, { forecast: ${forecastJson}, now: ${now} })));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { encoding: "utf8" });
}

test("météo de l'accueil : prévision nulle → « Météo indisponible », neige simulée, attribution", () => {
  const html = renderWeather("null");
  assert.match(html, /Météo indisponible/);
  assert.match(html, /Simulation/);
  assert.ok(html.includes(METEO_ATTRIBUTION.replace(/'/g, "&#x27;")), html);
});

test("météo de l'accueil : conditions actuelles, ce soir et neige des prochaines 36 h", () => {
  const f = parseCityPage(JSON.parse(readFileSync("tests/fixtures/eccc-citypage-qc-130.json", "utf8")));
  const html = renderWeather(JSON.stringify(f));
  assert.doesNotMatch(html, /Météo indisponible/);
  assert.match(html, /Ensoleillé/);
  assert.match(html, /Ce soir et cette nuit/);
  assert.match(html, /prochaines 36 h/);
  // avertissement d'ECCC en casse de phrase
  assert.match(html, /Bulletin météorologique spécial/);
});

test("météo de l'accueil : « Données réelles » seulement avec une prévision ; « pas assez de neige » sous le seuil", () => {
  assert.doesNotMatch(renderWeather("null"), /Données réelles/);
  const f = parseCityPage(JSON.parse(readFileSync("tests/fixtures/eccc-citypage-qc-130.json", "utf8")));
  const html = renderWeather(JSON.stringify(f));
  assert.match(html, /Données réelles/);
  assert.match(html, /La prévision réelle n&#x27;annonce pas assez de neige \(seuil 5 cm\)/);
});

test("météo de l'accueil : une prévision périmée (ECCC muet) le dit", () => {
  const f = parseCityPage(JSON.parse(readFileSync("tests/fixtures/eccc-citypage-qc-130.json", "utf8")));
  assert.doesNotMatch(renderWeather(JSON.stringify(f)), /Dernière prévision reçue/);
  const html = renderWeather(JSON.stringify({ ...f, stale: true }));
  assert.match(html, /Prévision publiée à/);
  assert.match(html, /Dernière prévision reçue : Environnement Canada ne répond pas/);
});

test("météo de l'accueil : icône de 48 px des conditions actuelles, icônes de 16 px des prochaines heures", () => {
  const f = parseCityPage(JSON.parse(readFileSync("tests/fixtures/eccc-citypage-qc-130.json", "utf8")));
  // 12 h 30 à Trois-Rivières : soleil (code 00), puis la nuit tombe (lune, code 30, coucher à 16 h 09)
  const html = renderWeather(JSON.stringify(f));
  assert.match(html, /<svg class="tr-wx-i" data-condition="soleil" width="48" height="48"/);
  const hours = [...html.matchAll(/<li><span class="tr-weather-h">([^<]+)<\/span><svg class="tr-wx-i" data-condition="([a-z-]+)" width="16"[^>]*aria-label="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]} ${m[3]}`);
  assert.deepEqual(hours, ["13 h soleil Ensoleillé", "15 h soleil Ensoleillé", "17 h lune Dégagé", "19 h lune Dégagé", "21 h lune Dégagé", "23 h lune Dégagé"]);
  // le soir : lune pour les conditions actuelles, même si la fiche dit encore « Ensoleillé » (00)
  const evening = renderWeather(JSON.stringify(f), Date.parse("2026-11-25T22:30:00Z"));
  assert.match(evening, /data-condition="lune" width="48"/);
});

/** Résumé sans JavaScript d'un environnement de référence (Zonage, Évaluation), rendu avec ses vraies données. */
function renderRefSummary(view: "Zonage" | "Evaluation"): string {
  const [dir, file] = view === "Zonage" ? ["zonage", "zones.json"] : ["evaluation", "unites.json"];
  const code = `
    import { readFileSync } from "node:fs";
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import { ${view}SummaryView } from "./src/app/carte/[env]/${view}SummaryView.tsx";
    const data = JSON.parse(readFileSync("data/${dir}/${file}", "utf8"));
    process.stdout.write(renderToStaticMarkup(createElement(${view}SummaryView, { data })));
  `;
  const html = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { encoding: "utf8", maxBuffer: 1 << 26 });
  return html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
}

test("résumé sans JavaScript du Zonage : zones et groupes, tableau des groupes avec leurs zones, attribution", () => {
  const html = renderRefSummary("Zonage");
  const nf = (n: number) => n.toLocaleString("fr-CA");
  assert.ok(html.includes(`${nf(REF_TOTALS.zones)} zones`), html.slice(0, 600));
  assert.ok(html.includes(`${REF_TOTALS.groups} groupes d'usage`));
  const rows = [...html.matchAll(/<tr><th scope="row">([^<]*)<\/th><td>[^<]*<\/td><td class="aq-num">([\d\s]+)<\/td><\/tr>/g)];
  assert.equal(rows.length, REF_TOTALS.groups);
  assert.equal(rows.reduce((n, m) => n + Number(m[2].replace(/\s/g, "")), 0), REF_TOTALS.zones);
  assert.ok(rows.some((m) => m[1] === "RES"));
  assert.ok(html.includes(ZONAGE_ATTRIBUTION));
  assert.doesNotMatch(html, /À venir|NaN|undefined/);
});

test("résumé sans JavaScript de l'Évaluation : valeur totale, unités, répartition par utilisation, attribution, rôle caviardé", () => {
  const html = renderRefSummary("Evaluation");
  const nf = (n: number) => n.toLocaleString("fr-CA");
  assert.ok(html.includes(moneyShort(REF_TOTALS.valueTotal)));
  assert.ok(html.includes(`${nf(REF_TOTALS.units)} unités`));
  assert.match(html, /<th scope="row">1 · Résidentiel<\/th>/);
  assert.match(html, /<th scope="row">5 · Commercial<\/th>/);
  assert.ok(html.includes(ROLE_ATTRIBUTION));
  assert.match(html, /Rôle caviardé/);
  assert.doesNotMatch(html, /À venir|NaN|undefined/);
});

test("À propos : attributions du zonage et du rôle (P4), le rôle publié sur Données Québec comme le dit data/evaluation/SOURCE.md", () => {
  assert.equal(ZONAGE_ATTRIBUTION, "Zonage : Ville de Trois-Rivières, Données Québec, CC-BY 4.0");
  assert.equal(ROLE_ATTRIBUTION, "Rôle d'évaluation foncière 2026 : ministère des Affaires municipales et de l'Habitation, Données Québec, CC-BY 4.0");
  assert.ok(readFileSync("data/evaluation/SOURCE.md", "utf8").includes(`attribution : « ${ROLE_ATTRIBUTION} »`));
  assert.ok(readFileSync("data/zonage/SOURCE.md", "utf8").includes(`attribution : « ${ZONAGE_ATTRIBUTION} »`));
  // affichées dans la démo (Zonage, Évaluation, rinçage) : listées dans « À propos »
  assert.deepEqual([...REF_ATTRIBUTIONS], [ZONAGE_ATTRIBUTION, ROLE_ATTRIBUTION, RINCAGE_CREDIT]);
});

test("À propos (lot 2b) : sources du zonage, du rôle, des vannes, des poteaux et des quartiers, chacune avec sa page Données Québec et CC-BY 4.0", () => {
  for (const [name, href] of [
    ["Zonage", "https://www.donneesquebec.ca/recherche/dataset/zonage-v3r"],
    ["Rôle d'évaluation foncière", "https://www.donneesquebec.ca/recherche/dataset/roles-d-evaluation-fonciere-du-quebec"],
    ["Vannes de réseau", "https://www.donneesquebec.ca/recherche/dataset/vanne-reseau-v3r"],
    ["Poteaux d'incendie", "https://www.donneesquebec.ca/recherche/dataset/poteaux-incendie-v3r"],
    ["Quartiers", "https://www.donneesquebec.ca/recherche/dataset/quartier-nom-populaire-v3r"],
  ]) {
    const s = SOURCES.find((x) => x.dataset.startsWith(name));
    assert.ok(s, name);
    assert.equal(s.href, href, name);
    assert.equal(s.licence, "CC-BY 4.0", name);
  }
  assert.equal(SOURCES.find((x) => x.dataset.startsWith("Rôle"))!.publisher, "Ministère des Affaires municipales et de l'Habitation");
  // le RQA sert aussi au compte des adresses touchées par un rinçage
  assert.match(SOURCES.find((x) => x.dataset.includes("Référentiel québécois des adresses"))!.use, /rinçage/);
});

test("À propos (lot 2b) : réel et simulé du Zonage et de l'Évaluation avec les vrais comptes, plus de « à venir »", () => {
  const nf = (n: number) => n.toLocaleString("fr-CA");
  assert.ok(REALITY.zonage.real.includes(`${nf(REF_TOTALS.zones)} zones`), REALITY.zonage.real);
  assert.ok(REALITY.evaluation.real.includes(`${nf(REF_TOTALS.units)} unités`), REALITY.evaluation.real);
  assert.match(REALITY.evaluation.real, /caviardé/);
  assert.match(REALITY.zonage.simulated, /indice d'usage/i);
  assert.match(REALITY.evaluation.simulated, /taux de démo/);
  assert.match(REALITY.aqueduc.real, /vannes et les poteaux d'incendie/);
  for (const r of Object.values(REALITY)) assert.doesNotMatch(`${r.real} ${r.simulated}`, /à venir|1 666/i);
});

test("crédit du rinçage : vannes et poteaux d'incendie sous CC-BY 4.0, comme le disent les attributions de data/aqueduc/SOURCE.md", () => {
  const src = readFileSync("data/aqueduc/SOURCE.md", "utf8");
  const tail = "Ville de Trois-Rivières, Données Québec, CC-BY 4.0";
  assert.equal(RINCAGE_CREDIT, `Vannes et poteaux d'incendie : ${tail}`);
  assert.ok(src.includes(`attribution : « Vannes : ${tail} »`));
  assert.ok(src.includes(`attribution : « Poteaux d'incendie : ${tail} »`));
  // dans « À propos » et dans le bandeau de la vidéo
  assert.ok(REF_ATTRIBUTIONS.includes(RINCAGE_CREDIT as never));
  assert.ok(VISIT_CREDITS.some((l) => l.includes(RINCAGE_CREDIT)));
});

test("À propos (lot 2b) : chaque ligne de la table « Pinned constants » du plan a sa constante, budgets gzip compris", () => {
  const plan = readFileSync("docs/superpowers/plans/2026-12-31-zonage-evaluation-rincage-lot2b.md", "utf8");
  const table = plan.split("### Pinned constants")[1].split("\n### ")[0];
  const rows = table
    .split("\n")
    .filter((l) => l.startsWith("| ") && !l.startsWith("| Constant"))
    .map((l) => l.split("|")[1].trim());
  // ligne du plan → constante(s) de « À propos » (environnement, libellé)
  const where: Record<string, [string, RegExp][]> = {
    "Data budgets (gzip)": [["zonage", /Budget des données/], ["evaluation", /Budget des données/], ["rincage", /Budget des données/]],
    "Zone simplification": [["zonage", /Simplification/]],
    "HTML zone labels": [["zonage", /Codes au sol/]],
    "Zone label heading": [["zonage", /Orientation des codes/]],
    "MapLibre zone codes": [["zonage", /Étiquettes MapLibre/]],
    "CUBF families (first digit)": [["zonage", /Familles CUBF/]],
    "Neutral families in the usage index": [["zonage", /neutres/]],
    "Évaluation colours": [["evaluation", /Couleurs/]],
    "Keyboard sector circle": [["evaluation", /Cercle au clavier/]],
    "Demo tax rates ($ per 100 $ of value)": [["evaluation", /Taux/]],
    "Residential vs non-residential": [["evaluation", /non résidentiel/]],
    "Flushing target velocity": [["rincage", /Vitesse cible/]],
    "Pipe volumes per step": [["rincage", /Volumes de conduite/]],
    "Hydrant maximum flow": [["rincage", /Débit maximal/]],
    "Step timing": [["rincage", /Préparation et durée/]],
    "Day tranche": [["rincage", /Journée de travail/]],
    "Pressure-drop rule": [["rincage", /Baisse de pression/]],
    "Valve search past a branch": [["rincage", /Recherche d'une vanne/]],
    "Address snap (touched addresses)": [["rincage", /Adresses touchées/]],
    "Coloured-water notice": [["rincage", /Avis d'eau colorée/]],
    "Default start time": [["rincage", /Heure de départ proposée/]],
    "Start time range": [["rincage", /Heures de départ permises/]],
    Season: [["rincage", /Saison/]],
    "Break window (conflict)": [["rincage", /Chevauchement/]],
  };
  assert.equal(rows.length, 24, rows.join(" | "));
  for (const row of rows) {
    assert.ok(where[row], `ligne du plan sans constante dans « À propos » : ${row}`);
    for (const [env, re] of where[row]) assert.ok(REF_CONSTANTS.some((c) => c.env === env && re.test(c.label) && c.value && c.status), `${row} : ${env} ${re}`);
  }
  // les budgets, avec leurs valeurs et leurs fichiers
  const budget = (env: string) => REF_CONSTANTS.find((c) => c.env === env && /Budget des données/.test(c.label))!.value;
  assert.equal(DATA_BUDGETS_GZIP.zonage, 1_500_000);
  assert.equal(DATA_BUDGETS_GZIP.evaluation, 3_000_000);
  assert.equal(DATA_BUDGETS_GZIP.rincage, 500_000);
  assert.match(budget("zonage"), /^1,5 Mo au plus pour zones\.json et construit\.json$/);
  assert.match(budget("evaluation"), /^3 Mo au plus pour unites\.json et recherche\.json$/);
  assert.match(budget("rincage"), /^0,5 Mo au plus pour rincage\.json et la réponse de \/api\/aqueduc\/rincage$/);
});

test("À propos (lot 2b) : la phrase des vannes réelles et simulées, mot pour mot (spec 5.3)", () => {
  assert.equal(
    FLUSH_VALVES_NOTE,
    "Le scénario de bris garde ses vannes simulées ; les vannes et poteaux réels de la Ville servent seulement au rinçage, et le contrôle de chevauchement compare des conduites.",
  );
});

test("À propos (lot 2b) : chaque constante épinglée du plan, avec sa valeur et son statut", () => {
  const find = (env: string, re: RegExp) => {
    const c = REF_CONSTANTS.find((x) => x.env === env && re.test(x.label));
    assert.ok(c, `${env} ${re}`);
    assert.ok(c.status, `${env} ${re} : statut`);
    return c;
  };
  // zonage : simplification, codes au sol, étiquettes MapLibre, familles neutres, seuil de l'indice, caméra
  assert.match(find("zonage", /Simplification/).value, /1,5 m/);
  const labels = find("zonage", /Codes au sol/).value;
  for (const w of ["12", "0,8", "40 px", "140 px", "500 ms"]) assert.ok(labels.includes(w), w);
  assert.match(find("zonage", /Orientation des codes/).value, /45°/);
  assert.match(find("zonage", /Étiquettes MapLibre/).value, /zoom 13.*zoom 14/);
  assert.match(find("zonage", /neutres/).value, /4 et 9/);
  assert.match(find("zonage", /Indice d'usage/).value, /5 unités/);
  assert.ok(find("zonage", /Caméra d'arrivée/).value.includes(`zoom ${ZONAGE_CAMERA.zoom}`) && find("zonage", /Caméra d'arrivée/).value.includes(`${ZONAGE_CAMERA.pitch}°`));
  // évaluation : couleurs, cercle, taux de démo, résiduel, caméra
  const colors = find("evaluation", /Couleurs/).value;
  assert.ok(colors.includes(`${CLASSES} classes`) && colors.includes("1,5 px") && colors.includes("7 px") && colors.includes("gris"), colors);
  const circle = find("evaluation", /Cercle au clavier/).value;
  for (const n of [CIRCLE.radiusM, CIRCLE.min, CIRCLE.max, CIRCLE.step]) assert.ok(circle.includes(`${n.toLocaleString("fr-CA")} m`), `${circle} : ${n}`);
  const rates = find("evaluation", /Taux/);
  assert.ok(rates.value.includes(DEMO_RATES.residuel.toFixed(2).replace(".", ",")) && rates.value.includes(DEMO_RATES.nonResidentiel.toFixed(2).replace(".", ",")), rates.value);
  assert.equal(rates.status, "taux de démo");
  assert.match(find("evaluation", /non résidentiel/).value, /famille CUBF 1/);
  assert.ok(find("evaluation", /Caméra d'arrivée/).value.includes(`zoom ${String(EVALUATION_CAMERA.zoom).replace(".", ",")}`));
  // rinçage : chaque valeur de RINCAGE, « valeur de démo »
  const r = REF_CONSTANTS.filter((x) => x.env === "rincage");
  const all = r.map((x) => `${x.label} ${x.value}`).join(" | ");
  for (const v of [
    `${String(RINCAGE.targetVelocity).replace(".", ",")} m/s`,
    `${RINCAGE.volumes} volumes`,
    `${RINCAGE.hydrantMaxLs} L/s`,
    `${RINCAGE.setupMin} min`,
    `${RINCAGE.travelMin} min`,
    `${RINCAGE.trancheHours} h`,
    `${String(RINCAGE.feedVelocityMax).replace(".", ",")} m/s`,
    `${RINCAGE.valveSearchM} m`,
    `${RINCAGE.noticeAfterH} h après la fin`,
  ])
    assert.ok(all.includes(v), v);
  assert.ok(r.filter((x) => /Vitesse cible|Volumes|Débit maximal|Préparation|Baisse de pression/.test(x.label)).every((x) => x.status === "valeur de démo"));
  // et les constantes du rinçage hors de RINCAGE (P18)
  assert.match(find("rincage", /Adresses touchées/).value, /40 m/);
  assert.match(find("rincage", /Heure de départ proposée/).value, /8 h.*23 h/);
  assert.match(find("rincage", /Chevauchement/).value, /14 h 00 à 18 h 43.*18 h 45/);
  const season = find("rincage", /Saison/);
  assert.match(season.value, /mai à octobre/);
  assert.equal(season.status, "artifice de démo");
});

test("À propos (lot 2b) : les valeurs recopiées des modules de la carte sont celles du code", () => {
  const src = (f: string) => readFileSync(f, "utf8");
  const scene = src("src/client/territoire/modules/zonage/Scene.tsx");
  for (const [k, v] of [["LABEL_MAX", 12], ["LABEL_MARGIN", 40], ["LABEL_MIN_BOX", 140], ["LABEL_EVERY_MS", 500]] as const) assert.match(scene, new RegExp(`export const ${k} = ${v};`), k);
  assert.match(scene, /Math\.round\(bearing \/ 45\) \* 45/);
  assert.match(src("src/lib/zonage/labels.ts"), /max = 12, bonus = 0\.8\)/);
  const zl = src("src/client/territoire/modules/zonage/layers.ts");
  assert.ok(zl.includes("minzoom: 13") && zl.includes("minzoom: 14"));
  assert.match(src("src/client/territoire/modules/evaluation/layers.ts"), /\["interpolate", \["linear"\], \["zoom"\], 11, 1\.5, 17, 7\]/);
  assert.deepEqual(CIRCLE, { radiusM: 500, min: 100, max: 3000, step: 100 });
  assert.equal(CLASSES, 7);
  assert.deepEqual([ZONAGE_CAMERA.zoom, ZONAGE_CAMERA.pitch, EVALUATION_CAMERA.zoom, EVALUATION_CAMERA.pitch], [16, 50, 10.6, 0]);
});

test("À propos (lot 2b) : table CUBF × groupe d'usage, une ligne par groupe, marquée approximative", () => {
  assert.equal(COMPATIBLE_TABLE.length, Object.keys(COMPATIBLE).length);
  const res = COMPATIBLE_TABLE.find((x) => x.group === "RES")!;
  assert.match(res.families, /1 Résidentiel/);
  assert.match(COMPATIBLE_TABLE.find((x) => x.group === "ZTP")!.families, /Aucune/);
});

test("À propos (lot 2b) : limites connues (couverture du rinçage, vannes à plus de 150 m, étiquettes, code sous un toit plat, bâtiment à 0, indice)", () => {
  const all = REF_LIMITS.join(" ");
  for (const w of ["sans poteau d'incendie en aval", "150 m", "se chevaucher", "PIR-3057", "reçoit le pointeur", "Aucun bâtiment au rôle", "à vérifier", "moins de 5 unités"]) assert.ok(all.includes(w), w);
  // couverture du Centre-ville : celle de la campagne calculée sur les données (km arrondis comme le
  // résumé du plan), pour qu'une régénération des données ne la laisse pas fausse
  const c = flushCampaign(getModel(), getRincage(), "centre-ville");
  const km = (m: number) => String(Math.round(m / 1000));
  assert.ok(c.lengthM >= 10_000 && c.lengthM - c.unflushedM >= 10_000, `${c.lengthM} m`);
  assert.ok(all.includes(`Centre-ville rince ainsi ${km(c.lengthM - c.unflushedM)} km sur ${km(c.lengthM)} km`), `${km(c.lengthM - c.unflushedM)} km sur ${km(c.lengthM)} km`);
});

test("À propos : phrase « non officielle » mot pour mot, quatre attributions, sources avec licence et lien", () => {
  assert.equal(NON_OFFICIAL, "Démo non officielle. Ni la Ville de Trois-Rivières ni aucune autre municipalité n'a produit, vérifié ou approuvé cette démo.");
  assert.deepEqual([...ATTRIBUTIONS], [
    "Conduites : Ville de Trois-Rivières, Données Québec, CC-BY 4.0",
    "Zones de stationnement de nuit : Ville de Trois-Rivières, Données Québec, CC-BY 4.0",
    "Météo : Environnement et Changement climatique Canada (Licence du gouvernement ouvert – Canada)",
    "Fond de carte : OpenFreeMap / OpenMapTiles / OpenStreetMap",
  ]);
  assert.equal(SOURCES.length, 11);
  for (const s of SOURCES) assert.ok(s.publisher && s.licence && s.href.startsWith("https://") && s.licenceHref.startsWith("https://"), s.dataset);
  assert.deepEqual(Object.keys(REALITY), Object.keys(ENVS));
  for (const t of [DAY_TIMES.defaultDecisionAt, DAY_TIMES.decisionDeadline, DAY_TIMES.banStart]) assert.ok(DEMO_CONSTANTS.some((c) => c.value === t), t);
});

test("À propos : sources, simulations et constantes de la Collecte", () => {
  assert.equal(ROADS_ATTRIBUTION, "Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0");
  assert.equal(ADDRESSES_ATTRIBUTION, "Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0");
  assert.ok(SOURCES.some((s) => s.dataset.includes("AQréseau") && s.licence === "CC-BY 4.0"));
  assert.ok(SOURCES.some((s) => s.dataset.includes("Référentiel québécois des adresses") && s.licence === "CC-BY 4.0"));
  assert.match(REALITY.collecte.real, /AQréseau/);
  assert.match(REALITY.collecte.simulated, /la collecte a lieu chaque jour dans la démo/);
  for (const t of COLLECTE_SIMULATED) assert.match(t, /^Simulation : /);
  const all = COLLECTE_SIMULATED.join(" ");
  for (const w of ["Simulation : la collecte a lieu chaque jour dans la démo", "bacs oubliés", "8 semaines", "estimés à partir des adresses", "camions"]) assert.ok(all.includes(w), w);
  const value = (re: RegExp) => COLLECTE_CONSTANTS.find((c) => re.test(c.label))?.value;
  assert.equal(value(/^Vitesse de roulage/), "25, 35 et 45 km/h");
  assert.equal(value(/^Vitesse d'un arrêt/), "15 km/h");
  assert.equal(value(/^Arrêt par bac/), "9 s et 14 s");
  assert.equal(value(/^Vidage/), "12 min sur place");
  assert.equal(value(/^Camions par jour/), "10 et 5");
  assert.equal(value(/^Alerte de retard/), "+20 min");
  assert.equal(value(/^Rotation/), "8 semaines");
  assert.ok(DEMO_CONSTANTS.some((c) => c.value === DAY_TIMES.collecteStart));
});

test("vidéo de la visite : les crédits contiennent les attributions (dont AQréseau, RQA, zonage, rôle, vannes et poteaux) et les mentions de simulation", () => {
  const all = VISIT_CREDITS.join(" · ");
  for (const a of [...ATTRIBUTIONS, ROADS_ATTRIBUTION, ADDRESSES_ATTRIBUTION, ...REF_ATTRIBUTIONS]) assert.ok(all.includes(a), a);
  assert.match(all, /Capteurs, mesures et incidents : simulation/);
  assert.match(all, /Feux, ressources et avancement : simulation/);
  assert.match(all, /Camions, tournées et bacs : simulation/);
});
