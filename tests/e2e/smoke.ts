/**
 * Vérification rapide de bout en bout (Chromium de Playwright, serveur sur BASE_URL).
 *   BASE_URL=http://localhost:3300 npx tsx tests/e2e/smoke.ts
 *   SHOT=chemin.png pour enregistrer une capture de la page d'accueil (mode classique, 1440 × 860) ;
 *   SHOT_HIC=chemin.png pour la même vue en mode HTML-in-Canvas ;
 *   SHOT_SCENARIO_HIC / SHOT_SCENARIO_CLASSIC=chemin.png : étape 2 du scénario (isolation, coupe) ;
 *   SHOT_UNDERGROUND=chemin.png : vue souterraine (HTML-in-Canvas) sur le tronçon 13C1949 ;
 *   SHOT_NOAPI / SHOT_BAR_1440 / SHOT_BAR_1024=chemin.png : bandeau sans l'API, barre à 1440 et 1024 px ;
 *   SHOT_SWITCHER=chemin.png : sélecteur d'environnement ouvert (HTML-in-Canvas) ;
 *   SHOT_HOME / SHOT_BELL / SHOT_ABOUT=chemin.png : accueil à 14:05, cloche ouverte, « À propos » ;
 *   SHOT_DN_1030 / SHOT_DN_2330 / SHOT_DN_2330_LOW / SHOT_DN_CARD=chemin.png : Déneigement
 *   (HTML-in-Canvas) à 10:30, à 23:30 avec les zones A et B en vigueur (feux allumés en phase haute,
 *   puis basse du clignotement), puis la fiche de la zone A ;
 *   SHOT_DN_METEO_OFF / SHOT_DN_SNOW=chemin.png : Déneigement (classique) à 23:30, météo en panne,
 *   puis jour de neige réel avec avertissement ;
 *   SHOT_CL_OPT / SHOT_CL_OPTROUTE / SHOT_CL_GHOST=chemin.png : Collecte à 10:00, comparaison après
 *   l'optimiseur, parcours optimisé tracé, relecture avec le fantôme de la semaine dernière ;
 *   SHOT_CL_BINS / SHOT_CL_SLOW / SHOT_CL_SNOW=chemin.png : Collecte à 10:30, bacs oubliés avec
 *   « Planifier un retour », carte des lenteurs, puis la note de neige à 08:00 ;
 *   SHOT_ZN_HIC / SHOT_ZN_COMPARE / SHOT_ZN_CLASSIC=chemin.png : Zonage, codes au sol après la
 *   rotation, comparaison (HTML-in-Canvas), comparaison (classique) ;
 *   SHOT_ZN_CARD_HIC / SHOT_ZN_CARD_CLASSIC=chemin.png : fiche de la zone d'une adresse, au retour
 *   de l'Aqueduc ;
 *   SHOT_EV_CITY_HIC / SHOT_EV_CARD_HIC / SHOT_EV_SECTOR_HIC (et _CLASSIC)=chemin.png : Évaluation,
 *   unités au zoom de la ville, fiche d'une unité d'un point à plusieurs unités, secteur dessiné.
 *   SHOT_RC_PANEL_HIC / SHOT_RC_MAP_HIC / SHOT_RC_RUN_HIC (et _CLASSIC)=chemin.png : rinçage de
 *   secteur, panneau du plan (conflit avec le bris), tranche sur la carte, plan planifié en cours ;
 *   SHOT_RR_RUN_HIC / SHOT_RR_RUN_CLASSIC=chemin.png : rinçage en cours (fiche de l'équipe,
 *   étiquettes des vannes et du poteau, avis d'eau colorée) ;
 *   RAPPORTS_PDF=dossier : garde les PDF de `rapportsPrint` (et les images de leurs pages) dans ce dossier ;
 *   ONLY=zonage,routes : ne lance que ces fonctions (noms séparés par des virgules).
 * Chaque page de l'application a son horloge épinglée à 12:00 de la journée de référence
 * (`pin`) : les vérifications ne dépendent pas de l'heure du lancement.
 * Sortie : une ligne OK/ÉCHEC par point de contrôle ; code de sortie 1 si un échec.
 * Les tuiles viennent d'OpenFreeMap : chargements courts, une seule vue par page.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { SCENARIO_DAY } from "../../src/lib/aqueduc/scenario";
import { moneyShort } from "../../src/lib/evaluation/aggregate";
import { DIRECTION_IDS } from "../../src/lib/rapports/directions";
import { NON_OFFICIAL_LINE } from "../../src/lib/rapports/format";
import { CITY_BOUNDS, LABEL_W } from "../../src/lib/rapports/labels";
import { NON_OFFICIAL } from "../../src/lib/territoire/about";
import { atHour, dayStartOf, hourLabel } from "../../src/lib/territoire/day";
import { parseCityPage } from "../../src/lib/territoire/meteo";
import { BASEMAP_HOST, basemapOnly } from "./console";
import { boxOverlaps, cutLines, cutText } from "./labels";
import { figurePages, footerClear, pdfPages, pdfTexts, POPPLER } from "./pdf";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
/** Vue 3D de l'aqueduc (la scène persistante de `/carte`). */
const AQ = "/carte/aqueduc";
/** Heure épinglée : 12:00 de la journée de référence, avant le bris de 14:00. */
const NOON = atHour(SCENARIO_DAY, "12:00");
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "OK    " : "ÉCHEC "} ${name}${detail ? ` — ${detail}` : ""}`);
}

/** Erreurs de la page : exceptions et messages console de niveau erreur. */
function collectErrors(p: Page) {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(`exception : ${e.message}`));
  // le cas « sans fichier vidéo » du visiteur sans l'API simule un 404 (page.route) : erreur console attendue
  // la panne de la météo (Déneigement, ruling P2) simule un 500 sur /api/territoire/meteo : erreur console attendue
  // le fond de carte externe (tiles.openfreemap.org) seul : une ligne NOTE, non comptée (console.ts).
  // L'erreur compte d'abord ; l'objet passé à la console (AJAXError et son `url`) n'est lu qu'ensuite,
  // pour ne jamais perdre une erreur de l'application
  const noted = new Set<string>();
  const note = (text: string, argUrl: string | null) => {
    const line = `${text.split("\n")[0].slice(0, 160)}${argUrl ? ` (${argUrl})` : ""}`;
    if (noted.has(line)) return;
    noted.add(line);
    console.log(`NOTE   erreur console du fond de carte externe (${BASEMAP_HOST}), non comptée : ${line}`);
  };
  p.on("console", (m) => {
    if (m.type() !== "error") return;
    const at = m.location().url;
    if (at.endsWith("/territoire/visite-hic.webm") || at.endsWith("/api/territoire/meteo")) return;
    const text = m.text();
    if (basemapOnly(text, at)) return note(text, null);
    const entry = `console : ${text}`;
    errors.push(entry);
    void Promise.all(m.args().map((a) => a.evaluate((v: any) => (typeof v?.url === "string" ? v.url : null)).catch(() => null))).then((urls) => {
      const argUrl = urls.find((u): u is string => !!u) ?? null;
      if (!argUrl || !basemapOnly(text, at, argUrl)) return;
      const i = errors.indexOf(entry);
      if (i >= 0) errors.splice(i, 1);
      note(text, argUrl);
    });
  });
  return errors;
}

/**
 * Épingle l'horloge commune à `at` (×1) par `window.__territoire.store`, puis attend une lecture du
 * flux à cette heure : les vérifications ne dépendent plus de l'heure réelle.
 */
async function pin(p: Page, at = NOON) {
  await p.waitForFunction(() => (window as any).__territoire?.store, null, { timeout: 45_000 });
  await p.evaluate((t) => (window as any).__territoire.store.setState({ clock: { t0: t, speed: 1, startedAt: Date.now() } }), at);
  await p
    .waitForFunction((t) => {
      const lt = (window as any).__aqueduc?.store.getState().live.t ?? 0;
      return lt >= t && lt < t + 3_600_000;
    }, at, { timeout: 15_000 })
    .catch(() => {});
}

/** Heure locale « HH:MM » (America/Toronto) de l'instant t. */
const localTime = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);

/** Rectangles qui se recouvrent (px CSS). */
const overlaps = (a: { left: number; right: number; top: number; bottom: number }, b: { left: number; right: number; top: number; bottom: number }) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** R19-3 : l'attribution est entière, lisible, non recouverte par la fiche, le récit ni la frise. */
async function attributionClear(p: Page, label: string) {
  const r = await p.evaluate(() => {
    const a = document.querySelector<HTMLElement>(".maplibregl-ctrl-attrib");
    if (!a) return null;
    const box = a.getBoundingClientRect();
    const others = [...document.querySelectorAll<HTMLElement>(".aq-inspector, .aq-story, .aq-timeline, .aq-layers, .aq-noapi, .tr-switcher")].map((e) => ({ cls: e.className.split(" ")[0], r: e.getBoundingClientRect() }));
    // sur chaque lien de l'attribution, l'élément du dessus doit être l'attribution elle-même
    const covered = [...a.querySelectorAll("a")].filter((l) => {
      const q = l.getBoundingClientRect();
      const top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
      return !top || !a.contains(top);
    }).length;
    return { text: a.textContent ?? "", box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom }, others: others.map((o) => ({ cls: o.cls, r: { left: o.r.left, right: o.r.right, top: o.r.top, bottom: o.r.bottom } })), covered, vw: innerWidth, vh: innerHeight };
  });
  if (!r) return check(`${label} : attribution présente`, false);
  const hit = r.others.filter((o) => overlaps(o.r, r.box)).map((o) => o.cls);
  check(`${label} : attribution complète (CC-BY 4.0, OpenFreeMap)`, /CC-BY 4\.0/.test(r.text) && /OpenFreeMap/.test(r.text), r.text.slice(0, 80));
  check(`${label} : attribution dans la fenêtre et non recouverte`, r.box.left >= 0 && r.box.right <= r.vw && r.box.bottom <= r.vh && hit.length === 0 && r.covered === 0, `recouvre ${hit.join(", ") || "rien"}, ${r.covered} lien(s) masqué(s)`);
}

/** R19-4 : tout ce que la barre contient tient dans la fenêtre, la recherche garde une largeur utile. */
async function barFits(p: Page, label: string, minSearch: number) {
  const r = await p.evaluate(() => {
    const bar = document.querySelector<HTMLElement>(".aq-app .aq-bar")!;
    const kids = [...bar.children].filter((e) => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).position === "fixed").map((e) => ({ cls: (e as HTMLElement).className.toString().split(" ")[0], r: e.getBoundingClientRect() }));
    const search = document.querySelector<HTMLElement>(".aq-search input");
    return { vw: innerWidth, sw: document.documentElement.scrollWidth, barScroll: bar.scrollWidth, barClient: bar.clientWidth, out: kids.filter((k) => k.r.right > innerWidth + 0.5 || k.r.left < -0.5).map((k) => k.cls), search: search && search.offsetParent ? search.getBoundingClientRect().width : 0, h: bar.getBoundingClientRect().height };
  });
  check(`${label} : barre sans débordement`, r.out.length === 0 && r.barScroll <= r.barClient && r.sw === r.vw, `hors fenêtre : ${r.out.join(", ") || "rien"}, scrollWidth ${r.sw}/${r.vw}, barre ${r.barScroll}/${r.barClient}`);
  check(`${label} : recherche utilisable (≥ ${minSearch} px)`, r.search >= minSearch, `${Math.round(r.search)} px, barre ${Math.round(r.h)} px de haut`);
}

async function ssrWithoutJs(b: Browser) {
  console.log(`\n== ${AQ} sans JavaScript`);
  const ctx = await b.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const res = await p.goto(`${BASE}${AQ}`);
  check("statut 200", res?.status() === 200, String(res?.status()));
  const text = await p.locator("body").innerText();
  check("« Ville de Trois-Rivières » (attribution)", text.includes("Ville de Trois-Rivières"));
  check("« Simulation »", text.includes("Simulation"));
  check("titre de la page", (await p.title()).includes("Aqueduc"), await p.title());
  check("titre et résumé : « Réseau d'eau potable de Trois-Rivières »", (await p.locator("h1").innerText()).includes("Réseau d'eau potable"));
  check("secteurs listés avec statut", (await p.locator(".aq-table tbody tr").count()) === 10);
  check(
    "liens ordinaires : Déneigement, Collecte, Zonage, Évaluation et « À propos »",
    (await Promise.all(["/carte/deneigement", "/carte/collecte", "/carte/zonage", "/carte/evaluation", "/a-propos"].map((h) => p.locator(`nav a[href="${h}"]`).count()))).every((n) => n === 1),
  );
  const dn = await p.goto(`${BASE}/carte/deneigement`);
  const dnText = await p.locator("body").innerText();
  check("/carte/deneigement sans JavaScript : 200, titre et résumé", dn?.status() === 200 && (await p.locator("h1").innerText()).includes("Déneigement") && /Zones de stationnement de nuit/.test(dnText), String(dn?.status()));
  const cl = await p.goto(`${BASE}/carte/collecte`);
  const clText = await p.locator("body").innerText();
  const clRows = await p.locator(".aq-table tbody tr").count();
  check(
    "/carte/collecte sans JavaScript : 200, titre, 15 tournées du jour, « Simulation », attributions AQréseau et RQA",
    cl?.status() === 200 &&
      (await p.locator("h1").innerText()).includes("Collecte") &&
      clRows === 15 &&
      clText.includes("Simulation") &&
      clText.includes("Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0") &&
      clText.includes("Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0") &&
      (await p.locator('nav a[href="/carte/collecte"]').count()) === 1,
    `${cl?.status()} ${clRows} tournées`,
  );
  // bacs oubliés du résumé : les comptes de l'alerte du jour de l'accueil (rendus par le serveur à la
  // même heure ; un second essai si une minute a basculé entre les deux pages)
  const forgottenSame = async () => {
    const row = ((await p.locator("[data-testid=cl-forgotten]").innerText().catch(() => "")) || "").trim();
    const home = await (await fetch(`${BASE}/`)).text();
    const title = /\d+ (?:bac oublié signalé|bacs oubliés signalés) dans \d+ tournées? \(simulé\)/.exec(home)?.[0] ?? "Aucun";
    return { row, title, ok: row === title };
  };
  let fg = await forgottenSame();
  if (!fg.ok) {
    await p.reload();
    fg = await forgottenSame();
  }
  check("/carte/collecte sans JavaScript : bacs oubliés signalés = comptes de l'alerte du jour de l'accueil (bacs et tournées, pas le nombre d'alertes)", fg.ok, `résumé « ${fg.row} », accueil « ${fg.title} »`);

  // Zonage et Évaluation : résumés lisibles sans JavaScript, avec leurs attributions
  const zn = await p.goto(`${BASE}/carte/zonage`);
  const znText = await p.locator("body").innerText();
  const znRows = await p.locator(".aq-table tbody tr").count();
  check(
    "/carte/zonage sans JavaScript : 200, titre, 1 665 zones et 25 groupes d'usage (tableau), « la grille … fait foi », attribution du zonage",
    zn?.status() === 200 &&
      (await p.locator("h1").innerText()).includes("Zonage") &&
      /1\s665\s+zones/.test(znText) &&
      znRows === 25 &&
      znText.includes("fait foi") &&
      znText.includes("Zonage : Ville de Trois-Rivières, Données Québec, CC-BY 4.0"),
    `${zn?.status()} ${znRows} groupes`,
  );
  const ev = await p.goto(`${BASE}/carte/evaluation`);
  const evText = await p.locator("body").innerText();
  check(
    "/carte/evaluation sans JavaScript : 200, titre, 52 147 unités et valeur totale, « Rôle caviardé », répartition CUBF, attribution du rôle (MAMH)",
    ev?.status() === 200 &&
      (await p.locator("h1").innerText()).includes("Évaluation foncière") &&
      /52\s147\s+unités/.test(evText) &&
      /Valeur foncière totale\s+[\d,\s]+\s?G\$/.test(evText) &&
      evText.includes("Rôle caviardé") &&
      evText.includes("Résidentiel") &&
      evText.includes("Rôle d'évaluation foncière 2026 : ministère des Affaires municipales et de l'Habitation, Données Québec, CC-BY 4.0") &&
      !/NaN|undefined/.test(evText),
    `${ev?.status()} ${evText.slice(0, 160).replace(/\n/g, " | ")}`,
  );
  await ctx.close();
}

/**
 * Rapports sans JavaScript (`ONLY=rapportsSsr`) : l'index et ses quatre cartes, puis chaque rapport
 * rendu par le serveur, sans décision du visiteur : titre, mentions, journal vide (ou la seule
 * décision de la direction), note de la figure, natures, tableaux, sources ; ni bouton CSV ni barre
 * d'actions. `?mode=classic` est gardé dans les liens de l'index.
 */
async function rapportsSsr(b: Browser) {
  console.log("\n== /carte/rapports sans JavaScript");
  const ctx = await b.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const idx = await p.goto(`${BASE}/carte/rapports`);
  const cards = await p.locator("main a[href^='/carte/rapports/']").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  check(
    "index : 200, « Rapports », quatre liens vers les rapports, dans l'ordre",
    idx?.status() === 200 && (await p.locator("h1").innerText()) === "Rapports" && JSON.stringify(cards) === JSON.stringify(DIRECTION_IDS.map((d) => `/carte/rapports/${d}`)),
    `${idx?.status()} ${JSON.stringify(cards)}`,
  );
  check("index : barre du serveur avec « Rapports » (page courante)", (await p.locator('nav a[href="/carte/rapports"][aria-current="page"]').count()) === 1);
  check("index : titre de l'onglet « Rapports · Territoire · Trois-Rivières »", (await p.title()) === "Rapports · Territoire · Trois-Rivières", await p.title());

  for (const d of DIRECTION_IDS) {
    const res = await p.goto(`${BASE}/carte/rapports/${d}`);
    if (res?.status() !== 200) {
      check(`${d} : 200`, false, String(res?.status()));
      continue;
    }
    const text = await p.locator("main").innerText();
    const h1 = (await p.locator("main h1").innerText()).trim();
    const entries = await p.locator(".rp-journal li").allInnerTexts();
    const onlyDirection = entries.length > 0 && entries.every((e) => e.includes("direction (simulé)"));
    const empty = text.includes("Aucune décision aujourd'hui.");
    const keys = await p.locator(".rp-key").count();
    const keyNatures = await p.locator(".rp-key .rp-nature").count();
    check(
      `${d} : 200, titre « Bilan de la journée simulée du … », onglet « <Titre> · Rapports · … »`,
      /^Bilan de la journée simulée du \p{L}+ \d+ \p{L}+ \d{4}, à \d+ h \d{2}$/u.test(h1) && (await p.title()).endsWith(" · Rapports · Territoire · Trois-Rivières"),
      `« ${h1} » « ${await p.title()} »`,
    );
    check(
      `${d} : mentions (non officielle, scène non chargée, décisions après le chargement, onglet)`,
      text.includes(NON_OFFICIAL_LINE) &&
        text.includes("Scène : non chargée (rendu serveur)") &&
        text.includes("Les décisions prises pendant la visite apparaissent une fois la page chargée.") &&
        text.includes("Les décisions ne sont gardées que dans cet onglet : recharger la page les efface."),
    );
    check(
      `${d} : journal sans décision du visiteur (${d === "amenagement" || d === "evaluation-finances" ? "« Aucune décision aujourd'hui. »" : "vide, ou la seule décision de la direction"})`,
      d === "amenagement" || d === "evaluation-finances" ? empty && entries.length === 0 : (empty && entries.length === 0) || (!empty && onlyDirection),
      JSON.stringify(entries),
    );
    check(
      `${d} : figure « La figure se prépare une fois la page chargée. », chaque chiffre clé avec sa nature, sources avec la phrase non officielle`,
      (await p.locator(".rp-figure").innerText()).includes("La figure se prépare une fois la page chargée.") &&
        keys > 0 &&
        keyNatures === keys &&
        (await p.locator(".rp-sources").innerText()).includes(NON_OFFICIAL),
      `${keys} chiffres, ${keyNatures} natures`,
    );
    check(
      `${d} : ni bouton CSV, ni barre d'actions, ni NaN, ni undefined ; lien « Rapports » dans la barre`,
      (await p.locator("main button").count()) === 0 && (await p.locator(".rp-actions").count()) === 0 && !/\bCSV\b/.test(text) && !/NaN|undefined/.test(text) && (await p.locator('nav a[href="/carte/rapports"]').count()) === 1,
    );
    const rows = (slug: string) => p.locator(`[data-table="${slug}"] tbody tr`);
    if (d === "travaux-publics") {
      const tables = await p.locator(".rp-table-wrap table").count();
      const sectors = await rows("secteurs-aqueduc").count();
      check("travaux-publics : trois tableaux, 10 secteurs de l'aqueduc", tables === 3 && sectors === 10, `${tables} tableaux, ${sectors} secteurs`);
    }
    if (d === "amenagement") {
      const q = await rows("quartiers").allInnerTexts();
      const g = await rows("groupes-usage").count();
      check("amenagement : 30 quartiers finissant par « Hors quartier », 25 groupes d'usage", q.length === 30 && q.at(-1)!.startsWith("Hors quartier") && g === 25, `${q.length} quartiers (« ${q.at(-1)?.slice(0, 20)} »), ${g} groupes`);
    }
    if (d === "evaluation-finances") {
      const q = await rows("quartiers").count();
      check("evaluation-finances : 30 quartiers, « Revenu estimé (taux de démo, $) »", q === 30 && text.includes("Revenu estimé (taux de démo, $)"), `${q} quartiers`);
    }
  }

  await p.goto(`${BASE}/carte/rapports?mode=classic`);
  const classic = await p.locator("main a[href^='/carte/rapports/']").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  check("?mode=classic : les quatre cartes de l'index le gardent", classic.length === 4 && classic.every((h) => h?.endsWith("?mode=classic")), JSON.stringify(classic));
  await p.goto(`${BASE}/carte/rapports/direction-generale?mode=classic`);
  const dgLinks = await p.locator("main a[href^='/carte/rapports/']").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  check("?mode=classic : les renvois de la Direction générale et la barre le gardent", dgLinks.length === 5 && dgLinks.every((h) => h?.endsWith("?mode=classic")) && (await p.locator('nav a[href="/carte/rapports?mode=classic"]').count()) === 1, JSON.stringify(dgLinks));
  await ctx.close();
}

/** Titre d'un rapport vivant : « Bilan de la journée simulée du mardi 24 novembre 2026, à 8 h 00 » (forme du rendu serveur). */
const REPORT_TITLE = /^Bilan de la journée simulée du \p{L}+ \d+ \p{L}+ \d{4}, à \d+ h \d{2}$/u;

/** Couches des modules (Zonage, Évaluation, Aqueduc, Déneigement) ou du rapport encore sur la carte. */
const moduleLayers = (p: Page, prefixes: string[]) =>
  p.evaluate((pre) => ((window as any).__territoire.map.getStyle().layers as { id: string }[]).map((l) => l.id).filter((id) => pre.some((x) => id.startsWith(x))), prefixes);

/**
 * Arrivée directe sur un rapport (`ONLY=rapportsDirect`, Review Focus 1), horloge du navigateur fixée
 * à 08:00 de la journée de référence (le rapport prend son heure à l'ouverture) : la carte démarre au
 * cadrage de la ville entière, à plat, sans module ; le rapport vivant recouvre la scène, sans
 * décision (« Aucune décision aujourd'hui. » et la phrase de l'onglet), avec sa barre d'actions.
 * Puis sans WebGL 2 (F12, R15) : pas d'alerte `.aq-fatal`, le rapport vivant reste seul affiché.
 */
async function rapportsDirect(b: Browser) {
  const at = atHour(SCENARIO_DAY, "08:00");
  console.log("\n== /carte/rapports/direction-generale en arrivée directe, 08:00");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await ctx.clock.setFixedTime(at);
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/carte/rapports/direction-generale?mode=classic`);
  const loaded = await p
    .waitForFunction(() => (window as any).__territoire?.map?.loaded() && document.querySelector(".rp-screen h1"), null, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  check("carte chargée et rapport vivant affiché", loaded);
  if (!loaded) return void (await ctx.close());
  const r = await p.evaluate((bounds) => {
    const w = window as any;
    const map = w.__territoire.map;
    const c = map.getCenter();
    return {
      canvas: !!document.querySelector(".aq-map canvas"),
      env: w.__territoire.env,
      layers: (map.getStyle().layers as { id: string }[]).map((l) => l.id).filter((id) => /^(zn|ev|aq|dn)-/.test(id)),
      pitch: map.getPitch(),
      inside: c.lng >= bounds[0][0] && c.lng <= bounds[1][0] && c.lat >= bounds[0][1] && c.lat <= bounds[1][1],
      center: [c.lng, c.lat],
      ssr: !!document.querySelector(".aq-ssr")?.checkVisibility(),
      screens: document.querySelectorAll(".rp-screen").length,
      switcher: document.querySelectorAll(".tr-switcher").length,
      timeline: !!document.querySelector(".aq-timeline")?.checkVisibility(),
      state: w.__rapports?.state() ?? null,
    };
  }, CITY_BOUNDS);
  check("canvas .aq-map, __territoire.env null, aucune couche zn-, ev-, aq-, dn-", r.canvas && r.env === null && r.layers.length === 0, JSON.stringify({ env: r.env, layers: r.layers }));
  check("caméra à plat (pitch 0), centre dans CITY_BOUNDS", r.pitch === 0 && r.inside, `pitch ${r.pitch}, centre ${r.center.map((x) => x.toFixed(3)).join(", ")}`);
  check("rapport vivant seul : résumé du serveur masqué, un seul .rp-screen, frise, pas de sélecteur", !r.ssr && r.screens === 1 && r.timeline && r.switcher === 0, JSON.stringify({ ssr: r.ssr, screens: r.screens, timeline: r.timeline, switcher: r.switcher }));
  const h1 = (await p.locator(".rp-screen h1").innerText()).trim();
  check("titre vivant de la forme du rendu serveur, à 8 h 00", REPORT_TITLE.test(h1) && h1.endsWith(", à 8 h 00"), h1);
  check("__rapports.state() : direction-generale, t0 = 08:00, titre", r.state?.direction === "direction-generale" && r.state?.t0 === at && r.state?.title === h1, JSON.stringify(r.state));
  const text = await p.locator(".rp-screen").innerText();
  check(
    "« Aucune décision aujourd'hui. » et la phrase de l'onglet ; ni NaN ni undefined",
    text.includes("Aucune décision aujourd'hui.") && text.includes("Les décisions ne sont gardées que dans cet onglet : recharger la page les efface.") && !/NaN|undefined/.test(text),
  );
  const print = await p.locator(".rp-screen .rp-actions button", { hasText: "Imprimer / PDF" }).count();
  const open = await p.locator(".rp-screen .rp-actions a").evaluateAll((els) => els.map((e) => `${e.textContent} ${e.getAttribute("href")}`));
  check(
    "barre d'actions : « Imprimer / PDF » et cinq « Ouvrir … » (?mode gardé)",
    print === 1 && open.length === 5 && open.every((o) => /^Ouvrir .+ \/carte\/[a-z]+\?mode=classic$/.test(o)),
    JSON.stringify(open),
  );
  check("barre : « Rapports » page courante, fil « Rapports · Direction générale »", (await p.locator('.aq-app .aq-bar a[aria-current="page"]', { hasText: /^Rapports$/ }).count()) === 1 && (await p.locator(".aq-app .tr-crumb").innerText()).includes("Rapports · Direction générale"));
  // aucune alerte située à 08:00 : la légende le dit, sans suffixe du mode (aucune inscription sur l'image)
  const f0 = await figureSettled(p);
  const cap0 = (await p.locator(".rp-screen .rp-figure figcaption p").first().innerText()).trim();
  check(
    "08:00, aucune alerte située : figure sans inscription, légende « Aucune alerte ouverte située sur le territoire, à 8 h 00 » sans suffixe du mode",
    f0.status === "ready" && (f0.labels?.length ?? -1) === 0 && f0.caption === cap0 && cap0 === "Aucune alerte ouverte située sur le territoire, à 8 h 00",
    `${f0.status}${f0.reason ? ` (${f0.reason})` : ""} : ${cap0}`,
  );
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();

  console.log("\n== /carte/rapports/direction-generale sans WebGL 2 (la carte ne démarre pas)");
  const nctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await nctx.addInitScript(`{
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === "webgl2" ? null : get.call(this, type, ...rest); };
  }`);
  const q = await nctx.newPage();
  await q.goto(`${BASE}/carte/rapports/direction-generale?mode=classic`);
  await q.waitForSelector(".rp-screen h1", { timeout: 45_000 }).catch(() => {});
  await q.waitForTimeout(1500);
  const n = await q.evaluate(() => ({
    fatal: document.querySelectorAll(".aq-fatal").length,
    flag: document.documentElement.dataset.aq ?? "",
    ssr: !!document.querySelector(".aq-ssr")?.checkVisibility(),
    screens: document.querySelectorAll(".rp-screen").length,
    bar: !!document.querySelector(".aq-app .aq-bar")?.checkVisibility(),
    timeline: !!document.querySelector(".aq-timeline")?.checkVisibility(),
    title: document.querySelector(".rp-screen h1")?.textContent ?? "",
  }));
  check(
    "sans WebGL 2 : pas de .aq-fatal, data-aq « app » gardé, résumé du serveur masqué, un seul rapport (vivant), barre et frise",
    n.fatal === 0 && n.flag === "app" && !n.ssr && n.screens === 1 && REPORT_TITLE.test(n.title) && n.bar && n.timeline,
    JSON.stringify(n),
  );
  await nctx.close();
}

/**
 * Tabulations depuis le haut de la page : combien s'arrêtent sur un élément, lesquelles dans la carte
 * (`.aq-map`), et si la carte est inerte.
 */
async function tabTour(p: Page, n: number) {
  await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const inMap: string[] = [];
  let stops = 0;
  for (let i = 0; i < n; i++) {
    await p.keyboard.press("Tab");
    const at = await p.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return null;
      return { map: !!a.closest(".aq-map"), what: `${a.tagName.toLowerCase()}.${String(a.getAttribute("class") ?? "").split(" ")[0]}` };
    });
    if (!at) continue;
    stops++;
    if (at.map) inMap.push(at.what);
  }
  return { inMap, stops, inert: await p.evaluate(() => !!document.querySelector<HTMLElement>(".aq-map")?.inert) };
}

/** Ferme les deux vannes de la coupe à l'étape d'isolation : dans la scène (HTML-in-Canvas) ou dans la fiche (classique). */
async function closeBreakValves(p: Page, mode: "hic" | "classic") {
  if (mode === "classic") {
    const valves = p.locator("[data-testid=inspector] .aq-cut-card button");
    await valves.first().waitFor({ timeout: 8_000 }).catch(() => {});
    await valves.nth(0).click();
    await valves.nth(1).click();
  } else {
    await p.waitForFunction(() => {
      const q = (window as any).__hicMap?.layer?.panels.get("cut:13C1949");
      return q && q.tex && q.proj && q.visible !== null;
    }, null, { timeout: 15_000 }).catch(() => {});
    for (const i of [0, 1]) {
      const pt = await p.evaluate((i) => {
        const w = window as any;
        const q = w.__hicMap.layer.panels.get("cut:13C1949");
        const el = q.el.querySelectorAll("button.aq-valve")[i] as HTMLElement;
        const box = w.__aqueduc.map.getCanvas().getBoundingClientRect();
        const [x, y] = q.proj.project(el.offsetLeft, el.offsetTop + el.offsetHeight / 2);
        return { x: box.left + x, y: box.top + y };
      }, i);
      await p.mouse.move(pt.x, pt.y);
      await p.waitForTimeout(800);
      await p.mouse.click(pt.x, pt.y);
      await p.waitForTimeout(400);
    }
  }
  return p
    .waitForFunction(() => (window as any).__aqueduc.store.getState().scenario.valvesClosed, null, { timeout: 12_000 })
    .then(() => true)
    .catch(() => false);
}

/** Texte des entrées du journal du rapport vivant. */
const liveJournal = (p: Page) => p.locator(".rp-screen .rp-journal li").allInnerTexts();

/**
 * Rapport vivant (`ONLY=rapportsLive`), dans un mode, horloge à 15:00 : l'isolation du bris décidée
 * dans l'Aqueduc, puis « Rapports » dans la barre (sans rechargement), le rapport des Travaux
 * publics (journal du visiteur et de la direction), son CSV des secteurs, « Mettre à jour » après
 * 20 min puis après un retour à 09:00 (l'isolation disparaît), et « Ouvrir Aqueduc ». En classique,
 * enfin, le bilan d'un secteur tracé dans l'Évaluation passe au rapport Évaluation et finances.
 */
async function rapportsLive(b: Browser, mode: "hic" | "classic") {
  console.log(`\n== rapport vivant par-dessus la scène (${mode}) : barre, journal, CSV, « Mettre à jour », « Ouvrir Aqueduc »`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=${mode}`);
  await p.waitForFunction((m) => (window as any).__aqueduc && (m === "classic" || (window as any).__hicMap?.layer), mode, { timeout: 45_000 });
  await pin(p, atHour(SCENARIO_DAY, "15:00"));
  await toIsolation(p);
  check("vannes fermées : isolation décidée par le visiteur", await closeBreakValves(p, mode));
  const mapId = await p.evaluate(() => {
    const w = window as any;
    w.__marker = true;
    return w.__territoire.map.__id as number;
  });

  // « Rapports » dans la barre : navigation côté client, la scène et sa carte restent
  await p.locator(".aq-app .aq-bar").getByRole("link", { name: "Rapports", exact: true }).click({ timeout: 10_000 }).catch(() => {});
  const atIndex = await p.waitForURL(`**/carte/rapports?mode=${mode}`, { timeout: 10_000 }).then(() => true).catch(() => false);
  await p.locator(".rp-screen .rp-card").first().waitFor({ timeout: 10_000 }).catch(() => {});
  const idx = await p.evaluate(() => {
    const w = window as any;
    return {
      marker: w.__marker === true,
      id: w.__territoire?.map?.__id,
      env: w.__territoire?.env,
      cards: [...document.querySelectorAll(".rp-screen .rp-card a")].map((a) => a.getAttribute("href")),
      current: [...document.querySelectorAll('.aq-app .aq-bar a[aria-current="page"]')].map((a) => a.textContent),
      crumb: document.querySelector(".aq-app .tr-crumb")?.textContent ?? "",
      switcher: document.querySelectorAll(".tr-switcher").length,
      timeline: !!document.querySelector(".aq-timeline")?.checkVisibility(),
    };
  });
  check(
    `→ /carte/rapports?mode=${mode} sans rechargement, même carte, aucun environnement`,
    atIndex && idx.marker && idx.id === mapId && idx.env === null,
    `${p.url()} ${JSON.stringify({ marker: idx.marker, id: idx.id, env: idx.env })}`,
  );
  check(
    "index vivant : quatre cartes (?mode gardé), « Rapports » page courante, fil « Rapports », frise sans sélecteur",
    idx.cards.length === 4 && idx.cards.every((h) => h?.endsWith(`?mode=${mode}`)) && JSON.stringify(idx.current) === '["Rapports"]' && idx.crumb.includes("Rapports") && idx.timeline && idx.switcher === 0,
    JSON.stringify(idx),
  );
  check("aucune couche aq- après le départ de l'Aqueduc", (await moduleLayers(p, ["aq-"])).length === 0);

  // Travaux publics : l'isolation du visiteur et la décision de 10:00 de la direction
  await p.locator(".rp-screen .rp-card a", { hasText: "Travaux publics" }).click({ timeout: 10_000 }).catch(() => {});
  await p.waitForURL(`**/carte/rapports/travaux-publics?mode=${mode}`, { timeout: 10_000 }).catch(() => {});
  await p.locator(".rp-screen .rp-journal li", { hasText: "Tronçon isolé (vannes fermées)" }).waitFor({ timeout: 10_000 }).catch(() => {});
  const entries = await liveJournal(p);
  check(
    "journal : « Tronçon isolé (vannes fermées) » par « vous, pendant la visite », et la décision de 10 h 00 de la direction",
    entries.some((e) => e.includes("Tronçon isolé (vannes fermées)") && e.includes("vous, pendant la visite")) && entries.some((e) => e.startsWith("10 h 00") && e.includes("direction (simulé)")),
    JSON.stringify(entries),
  );
  check("fil « Rapports · Travaux publics »", (await p.locator(".aq-app .tr-crumb").innerText()).includes("Rapports · Travaux publics"));
  // I3 : la carte cachée sous le rapport est inerte ; Tab ne s'y arrête jamais
  const onReport = await tabTour(p, 80);
  check(
    "rapport ouvert : carte cachée inerte, aucune des 80 tabulations ne s'arrête dans .aq-map",
    onReport.inert && onReport.stops >= 10 && onReport.inMap.length === 0,
    JSON.stringify({ inert: onReport.inert, stops: onReport.stops, inMap: onReport.inMap.slice(0, 5) }),
  );

  // CSV des secteurs de l'aqueduc, une fois les données de la route arrivées
  const sectorRows = p.locator('.rp-screen [data-table="secteurs-aqueduc"] tbody tr');
  await p.waitForFunction(() => document.querySelectorAll('.rp-screen [data-table="secteurs-aqueduc"] tbody tr').length === 10, null, { timeout: 15_000 }).catch(() => {});
  check("tableau des secteurs : 10 rangées (route /api/rapports/aqueduc)", (await sectorRows.count()) === 10, String(await sectorRows.count()));
  const [dl] = await Promise.all([
    p.waitForEvent("download", { timeout: 10_000 }).catch(() => null),
    p.locator('.rp-screen [data-table="secteurs-aqueduc"] button', { hasText: "CSV" }).click({ timeout: 10_000 }).catch(() => {}),
  ]);
  const name = dl?.suggestedFilename() ?? "";
  const csv = dl ? await readFile((await dl.path())!, "utf8") : "";
  const lines = csv.split("\r\n").filter((l) => l.length > 0);
  check(
    "CSV : rapport-travaux-publics-…-secteurs-aqueduc.csv, BOM, « # Rapport Travaux publics — … », 12 lignes terminées par CRLF (F13)",
    /^rapport-travaux-publics-\d{4}-\d{2}-\d{2}-\d{4}-secteurs-aqueduc\.csv$/.test(name) && csv.startsWith("\uFEFF# Rapport Travaux publics — Journée simulée du ") && lines.length === 12 && csv.endsWith("\r\n") && !/[^\r]\n/.test(csv),
    `${name}, ${lines.length} lignes, « ${lines[0]?.slice(0, 60)} »`,
  );

  // « Mettre à jour » : à 15:20 (20 min plus tard), l'heure du titre change
  const s0 = await p.evaluate(() => ((window as any).__rapports?.state() ?? { t0: 0, title: "" }) as { t0: number; title: string });
  const update = p.locator(".rp-screen .rp-actions button", { hasText: /^Mettre à jour \(il est maintenant \d+ h \d{2}\)$/ });
  check("pas de « Mettre à jour » à l'ouverture", (await update.count()) === 0);
  const later = atHour(SCENARIO_DAY, "15:20");
  await setClock(p, later);
  const offered = await update.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  check("15:20 : « Mettre à jour (il est maintenant …) »", offered && (await update.innerText()).includes(`il est maintenant ${hourLabel(later)}`), offered ? await update.innerText() : "absent");
  await update.click({ timeout: 5_000 }).catch(() => {});
  await p.waitForFunction((t) => (window as any).__rapports?.state().title !== t, s0.title, { timeout: 5_000 }).catch(() => {});
  const s1 = await p.evaluate(() => ((window as any).__rapports?.state() ?? { t0: 0, title: "" }) as { t0: number; title: string });
  const h1 = (await p.locator(".rp-screen h1").innerText()).trim();
  check("mis à jour : heure du titre changée, offre retirée", h1 === s1.title && s1.title.endsWith(`à ${hourLabel(later)}`) && (await update.count()) === 0, `« ${s0.title} » → « ${h1} »`);

  // retour à 09:00 (Review Focus 3) : l'offre revient, la mise à jour retire l'isolation de 14 h
  await setClock(p, atHour(SCENARIO_DAY, "09:00"));
  const back = await update.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  await update.click({ timeout: 5_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__rapports?.state().title?.endsWith("à 9 h 00"), null, { timeout: 5_000 }).catch(() => {});
  const rewound = await liveJournal(p);
  const rtext = await p.locator(".rp-screen").innerText();
  check(
    "retour à 09:00 : offre, puis titre à 9 h 00 sans l'isolation (« Aucune décision aujourd'hui. »)",
    back && (await p.locator(".rp-screen h1").innerText()).trim().endsWith("à 9 h 00") && !rewound.some((e) => e.includes("Tronçon isolé")) && rtext.includes("Aucune décision aujourd'hui."),
    JSON.stringify(rewound),
  );

  // « Ouvrir Aqueduc » : le module remonte, le rapport s'en va sans laisser de couche rp-
  await p.locator(".rp-screen .rp-actions a", { hasText: /^Ouvrir Aqueduc$/ }).click({ timeout: 10_000 }).catch(() => {});
  const moved = await p.waitForURL(`**/carte/aqueduc?mode=${mode}`, { timeout: 10_000 }).then(() => true).catch(() => false);
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__territoire.env === "aqueduc" && (window as any).__territoire.map.getLayer("aq-pipes"), null, { timeout: 20_000 }).catch(() => {});
  const back2 = await p.evaluate(() => ({ marker: (window as any).__marker === true, screens: document.querySelectorAll(".rp-screen").length, pipes: !!(window as any).__territoire.map.getLayer("aq-pipes") }));
  check(
    `« Ouvrir Aqueduc » → /carte/aqueduc?mode=${mode}, module monté, sans rechargement, aucun rapport ni couche rp-`,
    moved && back2.marker && back2.pipes && back2.screens === 0 && (await moduleLayers(p, ["rp-"])).length === 0,
    JSON.stringify(back2),
  );
  // I3 : le rapport quitté, la carte n'est plus inerte et Tab y revient
  const offReport = await tabTour(p, 80);
  check("rapport quitté : la carte n'est plus inerte, Tab s'y arrête de nouveau", !offReport.inert && offReport.inMap.length > 0, JSON.stringify({ inert: offReport.inert, stops: offReport.stops, inMap: offReport.inMap.slice(0, 3) }));

  // secteur tracé dans l'Évaluation (une fois, en classique) : son bilan passe au rapport Évaluation et finances (F9)
  if (mode === "classic") {
    await p.goto(`${BASE}/carte/evaluation?mode=classic`);
    await p.waitForFunction(() => (window as any).__territoire?.evaluation, null, { timeout: 60_000 });
    await drawSector(p, mode);
    // taux saisis dans le panneau (m5) : la carte de l'index les suit, comme le rapport
    await p.locator('input[data-rate="residuel"]').fill("1.5");
    await p.waitForTimeout(200);
    const sector = await p.evaluate(() => (window as any).__territoire.evaluation.sector() as { units: number; total: number; revenue: number } | null);
    await p.locator(".aq-app .aq-bar").getByRole("link", { name: "Rapports", exact: true }).click({ timeout: 10_000 }).catch(() => {});
    const card = p.locator('.rp-screen .rp-card[data-direction="evaluation-finances"] p');
    await card.waitFor({ timeout: 10_000 }).catch(() => {});
    const blurb = (await card.count()) ? (await card.innerText()).trim() : "";
    check("index après des taux saisis : la carte Évaluation et finances dit « aux taux saisis »", blurb === "La valeur foncière par quartier et le revenu estimé aux taux saisis.", blurb);
    await p.locator(".rp-screen .rp-card a", { hasText: "Évaluation et finances" }).click({ timeout: 10_000 }).catch(() => {});
    const key = p.locator(".rp-screen .rp-key", { hasText: "Secteur tracé" });
    await key.waitFor({ timeout: 15_000 }).catch(() => {});
    const value = (await key.count()) ? await key.innerText() : "";
    const caption = await p.locator(".rp-screen .rp-figure figcaption").innerText().catch(() => "");
    check(
      "Évaluation et finances : « Secteur tracé » avec la valeur et le revenu du secteur dessiné, légende « , secteur tracé »",
      !!sector && sector.units >= 5 && value.includes(moneyShort(sector.total)) && value.includes(`revenu ${moneyShort(sector.revenue)}`) && caption.includes(", secteur tracé"),
      `${JSON.stringify(sector)} « ${value.replace(/\n/g, " ")} »`,
    );
    await reportNatures(p, "Évaluation et finances, secteur tracé");
  }
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** État de la figure du rapport vivant (`__rapports.figure()`). */
type FigureProbe = {
  status: string;
  reason?: string;
  url?: string;
  caption?: string;
  missing?: number;
  /** titres des étiquettes sans place libre, retirées de l'image (R14) */
  unplaced?: string[];
  labels?: { key: string; box: [number, number, number, number]; lines: string[] }[];
  hic?: { key: string; at: [number, number] | null; captures: number }[];
  width?: number;
  height?: number;
};
const figureOf = (p: Page) => p.evaluate(() => ((window as any).__rapports?.figure() ?? { status: "absent" }) as FigureProbe);

/** Attend que la figure quitte « preparing » (image affichée, ou échec) ; rend son état. */
async function figureSettled(p: Page, timeout = 12_000): Promise<FigureProbe> {
  await p
    .waitForFunction(
      () => {
        const f = (window as any).__rapports?.figure();
        return f && (f.status === "failed" || (f.status === "ready" && f.width > 0));
      },
      null,
      { timeout, polling: 100 },
    )
    .catch(() => {});
  return figureOf(p);
}

const DIRECTION_TITLES: Record<string, string> = {
  "direction-generale": "Direction générale",
  "travaux-publics": "Travaux publics",
  amenagement: "Aménagement et urbanisme",
  "evaluation-finances": "Évaluation et finances",
};

/** Ouvre un rapport sans rechargement : « Rapports » dans la barre, puis sa carte dans l'index (`mode` : le ?mode de l'URL, null sans). */
async function openReportLive(p: Page, direction: string, mode: "hic" | "classic" | null) {
  await openReportIndex(p);
  // une caméra reconnaissable (vue inclinée, tournée, avec marges), qu'une figure doit rendre telle quelle
  await p.evaluate(() => {
    const w = window as any;
    const map = w.__territoire.map;
    map.jumpTo({ center: [-72.57, 46.36], zoom: 12.4, pitch: 30, bearing: -15, padding: { top: 10, right: 20, bottom: 30, left: 40 } });
    const c = map.getCenter();
    w.__cam0 = { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), padding: map.getPadding() };
  });
  await p.locator(".rp-screen .rp-card a", { hasText: DIRECTION_TITLES[direction] }).click({ timeout: 10_000 }).catch(() => {});
  await p.waitForURL(`**/carte/rapports/${direction}${mode ? `?mode=${mode}` : ""}`, { timeout: 10_000 }).catch(() => {});
  await p.waitForFunction((d) => (window as any).__rapports?.state().direction === d && document.querySelector(".rp-screen h1"), direction, { timeout: 10_000 }).catch(() => {});
}

/** L'index des rapports, par « Rapports » dans la barre (sans rechargement). */
async function openReportIndex(p: Page) {
  await p.locator(".aq-app .aq-bar").getByRole("link", { name: "Rapports", exact: true }).click({ timeout: 10_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__rapports?.state().direction === "index" && document.querySelector(".rp-screen .rp-card"), null, { timeout: 10_000 }).catch(() => {});
}

/** Couleur RGB d'un « #rrggbb ». */
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const near = (px: number[], hex: string, tol: number) => rgb(hex).every((v, i) => Math.abs(px[i] - v) <= tol);

/** Pixels de l'image de la figure (PNG lu dans la page) aux points [x, y] (px de l'image). */
const imagePixels = (p: Page, url: string, pts: [number, number][]) =>
  p.evaluate(
    async ({ url, pts }) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      return pts.map(([x, y]) => [...g.getImageData(Math.round(x), Math.round(y), 1, 1).data]);
    },
    { url, pts },
  );

/** Ce que le nettoyage d'une figure doit rendre : ni couche de module ou du rapport, ni surface `rp:`, rapport de pixels et conteneur d'origine. */
async function figureCleaned(p: Page, label: string) {
  await p.waitForFunction(() => !document.querySelector('[data-panel^="rp:"]'), null, { timeout: 3_000 }).catch(() => {});
  const layers = await moduleLayers(p, ["rp-", "zn-", "ev-", "aq-"]);
  const r = await p.evaluate(() => {
    const w = window as any;
    const map = w.__territoire.map;
    const m = document.querySelector(".aq-map")!.getBoundingClientRect();
    const s = document.querySelector(".aq-stage")!.getBoundingClientRect();
    return {
      ratio: map.getPixelRatio(),
      // pas de rapport de pixels imposé : la carte suit devicePixelRatio (zoom du navigateur, autre écran)
      override: map._overridePixelRatio ?? null,
      dpr: devicePixelRatio,
      map: [Math.round(m.width), Math.round(m.height)],
      stage: [Math.round(s.width), Math.round(s.height)],
      canvas: [map.getCanvas().width, map.getCanvas().height],
      panels: document.querySelectorAll('[data-panel^="rp:"]').length,
      hicLayer: !!map.getLayer("hic-panels") || (map.getStyle().layers as { id: string; type: string }[]).some((l) => l.type === "custom"),
      // caméra d'avant la figure (posée par openReportLive), rendue à l'identique
      camera: (() => {
        const c0 = w.__cam0;
        if (!c0) return "non relevée";
        const c = map.getCenter();
        const now = { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), padding: map.getPadding() };
        // (pas de fonction nommée ici : l'outil de la vérification y glisserait un assistant absent de la page)
        const pairs: [number, number][] = [
          [now.center[0], c0.center[0]],
          [now.center[1], c0.center[1]],
          [now.zoom, c0.zoom],
          [now.pitch, c0.pitch],
          [now.bearing, c0.bearing],
          ...(["top", "right", "bottom", "left"] as const).map((k): [number, number] => [now.padding[k], c0.padding[k]]),
        ];
        const ok = pairs.every(([a, b]) => Math.abs(a - b) < 1e-6);
        return ok ? "rendue" : JSON.stringify({ before: c0, now });
      })(),
    };
  });
  check(
    `${label} : nettoyée (ni couche rp-, zn-, ev-, aq-, ni surface rp:, rapport de pixels non imposé, taille de .aq-map et caméra rendues)`,
    (r.camera === "rendue" || r.camera === "non relevée") &&
    layers.length === 0 && r.ratio === r.dpr && r.override === null && r.map[0] === r.stage[0] && r.map[1] === r.stage[1] && r.canvas[0] === r.stage[0] * r.dpr && r.panels === 0 && !r.hicLayer,
    JSON.stringify({ layers, ...r }),
  );
}

/**
 * Après une figure, la carte suit encore le rapport de pixels de l'appareil : l'écran passe à 2
 * (et la fenêtre change de taille, comme un zoom du navigateur), le canvas suit ; puis retour à 1.
 */
async function dprFollows(p: Page, label: string) {
  const cdp = await p.context().newCDPSession(p);
  const canvas = () =>
    p.evaluate(() => {
      const c = (window as any).__territoire.map.getCanvas() as HTMLCanvasElement;
      return { w: c.width, cw: c.clientWidth, dpr: devicePixelRatio };
    });
  const follows = (dpr: number) =>
    p
      .waitForFunction((d) => {
        const c = (window as any).__territoire.map.getCanvas() as HTMLCanvasElement;
        return devicePixelRatio === d && c.width === c.clientWidth * d;
      }, dpr, { timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 860, deviceScaleFactor: 2, mobile: false });
  const two = await follows(2);
  const at2 = await canvas();
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 860, deviceScaleFactor: 1, mobile: false });
  const one = await follows(1);
  const at1 = await canvas();
  await cdp.detach();
  check(`${label} : la carte suit ensuite le rapport de pixels de l'écran (2, puis 1)`, two && one, JSON.stringify({ at2, at1 }));
}

/**
 * Zonage monté après une figure (sans rechargement) : le hit testing de la scène vivante marche. En
 * HTML-in-Canvas, un clic sur un code au sol (surface `zn:`) sélectionne sa zone ; dans les deux
 * modes, un clic sur une zone de la carte la sélectionne.
 */
async function liveHitTest(p: Page, mode: "hic" | "classic") {
  const mounted = await p
    .waitForFunction(() => (window as any).__territoire?.zonage && (window as any).__territoire.map.getLayer("zn-fill") && !document.querySelector(".rp-screen"), null, { timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  check(`après une figure, « Ouvrir Zonage » : module monté sans rechargement (${mode})`, mounted);
  if (!mounted) return;
  if (mode === "hic") {
    await p
      .waitForFunction(() => {
        const w = window as any;
        const L = w.__hicMap?.layer;
        const labels: string[] = w.__territoire.zonage.labels();
        return w.__territoire.store.getState().api === "active" && L && labels.length > 0 && labels.every((c) => L.panels.get(`zn:${c}`)?.tex);
      }, null, { timeout: 25_000 })
      .catch(() => {});
    await p.waitForTimeout(800);
    const tried: string[] = [];
    let hit: string | null = null;
    const labels: string[] = await p.evaluate(() => (window as any).__territoire.zonage.labels());
    for (const code of labels) {
      const at = () =>
        p.evaluate((k) => {
          const w = window as any;
          const q = w.__territoire.hic.placementOf(k);
          const r = w.__territoire.map.getCanvas().getBoundingClientRect();
          return q ? { x: r.left + q.x, y: r.top + q.y } : null;
        }, `zn:${code}`);
      const p0 = await at();
      // au centre de la vue : ni sous le panneau (gauche) ni sous la fiche (droite)
      if (!p0 || p0.x < 420 || p0.x > 1020 || p0.y < 140 || p0.y > 680) continue;
      tried.push(code);
      await p.mouse.move(p0.x, p0.y);
      await p.waitForTimeout(800);
      const p1 = (await at()) ?? p0;
      await p.mouse.click(p1.x, p1.y);
      await p.waitForTimeout(400);
      if ((await p.evaluate(() => (window as any).__territoire.zonage.selected())) === code) {
        hit = code;
        break;
      }
      if (tried.length >= 3) break;
    }
    check("après une figure : un clic sur un code au sol (surface zn:) sélectionne sa zone (hit testing HTML-in-Canvas)", hit !== null, `essayés : ${tried.join(", ")}`);
    await p.keyboard.press("Escape");
  } else {
    await p.waitForFunction(() => (window as any).__territoire.map.queryRenderedFeatures({ layers: ["zn-fill"] }).length > 0, null, { timeout: 15_000 }).catch(() => {});
    await p.waitForTimeout(1500);
  }
  const zone = await p.evaluate(() => {
    const w = window as any;
    const z = w.__territoire.zonage;
    const map = w.__territoire.map;
    const r = map.getContainer().getBoundingClientRect();
    const labels = new Set<string>(z.labels());
    for (const f of map.queryRenderedFeatures({ layers: ["zn-fill"] })) {
      const c = f.properties.code as string;
      if (labels.has(c)) continue;
      const [x, y] = z.point(c);
      if (x > 420 && x < 1020 && y > 140 && y < 680 && map.queryRenderedFeatures([x - r.left, y - r.top], { layers: ["zn-fill"] })[0]?.properties.code === c) return { c, x, y };
    }
    return null;
  });
  if (zone) {
    await p.mouse.click(zone.x, zone.y);
    await p.waitForTimeout(400);
  }
  const sel = await p.evaluate(() => (window as any).__territoire.zonage.selected());
  check("après une figure : un clic sur une zone de la carte la sélectionne (hit testing de la carte)", !!zone && sel === zone.c, `${JSON.stringify(zone)} → ${sel}`);
}

/**
 * Projection Web Mercator de la figure (800 × 450 px CSS au rapport 2, `cameraForBounds(CITY_BOUNDS,
 * 24)`, à plat) : [lng, lat] → px de l'image, pour retrouver un tracé de la carte dans l'image.
 */
function figureProject([lng, lat]: [number, number]): [number, number] {
  const mx = (x: number) => (180 + x) / 360;
  const my = (y: number) => (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 360))) / 360;
  const [[w, s], [e, n]] = CITY_BOUNDS;
  const zoomScale = Math.min((800 - 48) / ((mx(e) - mx(w)) * 512), (450 - 48) / ((my(s) - my(n)) * 512));
  const cx = (mx(w) + mx(e)) / 2;
  const cy = (my(n) + my(s)) / 2;
  return [2 * ((mx(lng) - cx) * 512 * zoomScale + 400), 2 * ((my(lat) - cy) * 512 * zoomScale + 225)];
}

/**
 * Vérifie une figure prête : 1600 × 900, légende du mode, bande et intérieur de chaque boîte aux
 * positions projetées (dans les deux modes : les deux modes posent aux mêmes endroits) ; en
 * HTML-in-Canvas, le placement et une capture par surface (relevés avant le nettoyage, F14) ; puis le
 * nettoyage. Rend l'état.
 */
async function figureReady(p: Page, label: string, mode: "hic" | "classic", timeout = 12_000): Promise<FigureProbe> {
  const t = Date.now();
  const f = await figureSettled(p, timeout);
  const suffix = mode === "hic" ? "— inscriptions rendues dans la scène" : "— inscriptions redessinées sur l'image";
  check(`${label} : figure prête en moins de ${timeout / 1000} s, 1600 × 900`, f.status === "ready" && f.width === 1600 && f.height === 900, `${f.status}${f.reason ? ` (${f.reason})` : ""}, ${f.width} × ${f.height}, ${Date.now() - t} ms (SwiftShader, sans GPU)`);
  if (f.status !== "ready") return f;
  const caption = (await p.locator(".rp-screen .rp-figure figcaption p").first().innerText()).trim();
  check(`${label} : légende avec « ${suffix} », texte de l'image (alt)`, caption === f.caption && caption.includes(` ${suffix}`) && (await p.locator(".rp-screen .rp-figure-slot img").getAttribute("alt")) === caption, caption);
  // m7 : le crédit du fond de carte, sous l'image (le contrôle d'attribution de la carte n'est pas dans l'image)
  const credit = await p.locator(".rp-screen .rp-figure figcaption .rp-credit").allInnerTexts();
  check(`${label} : crédit du fond de carte sous l'image (© OpenStreetMap)`, credit.length === 1 && credit[0].trim() === "Fond de carte : OpenFreeMap, © OpenMapTiles, © OpenStreetMap et ses contributeurs", JSON.stringify(credit));
  // une étiquette sans place libre n'est jamais cachée sous une autre : retirée, comptée et nommée (R14)
  const unplaced = f.unplaced ?? [];
  const n = unplaced.length;
  check(
    `${label} : étiquettes non placées comptées et nommées dans la légende (${n})`,
    n === 0 ? !caption.includes("non placée") : caption.includes(`${n} ${n > 1 ? "inscriptions non placées" : "inscription non placée"} : ${unplaced.join(", ")}`),
    caption,
  );
  const labels = f.labels ?? [];
  const pts = labels.flatMap((l): [number, number][] => {
    const [x, y, w, h] = l.box;
    return [
      [2 * (x + 2), 2 * (y + h / 2)],
      [2 * (x + w - 5), 2 * (y + h - 5)],
    ];
  });
  const px = await imagePixels(p, f.url!, pts);
  const bad = labels.filter((_, i) => !near(px[2 * i], "#1f3a5f", 30) || !near(px[2 * i + 1], "#ffffff", 20)).map((l, i) => `${l.key} ${JSON.stringify(px[2 * i])} ${JSON.stringify(px[2 * i + 1])}`);
  check(`${label} : ${labels.length} boîte(s) dans l'image, bande #1f3a5f et intérieur blanc aux positions projetées`, labels.length > 0 && bad.length === 0, bad.join(" | ") || `${labels.length} boîtes`);
  // R25 : aucune ligne après le titre (état, chiffres, nature) ne finit par « … », mesurée comme la
  // figure l'écrit ; un titre trop long le peut (limite dite dans « À propos ») : ligne NOTE
  const cut = await cutLines(p, labels);
  const inner = cut.filter((c) => c.line > 0);
  check(`${label} : aucune ligne après un titre coupée (boîtes de ${LABEL_W} px)`, inner.length === 0, inner.map(cutText).join(" ; ") || `${labels.reduce((n, l) => n + l.lines.length - 1, 0)} lignes entières`);
  const titles = cut.filter((c) => c.line === 0);
  if (titles.length) console.log(`NOTE   ${label} : titre(s) trop long(s) pour la boîte, finis par « … » (limite dite dans « À propos ») : ${titles.map(cutText).join(" ; ")}`);
  if (mode === "hic") {
    const hic = f.hic ?? [];
    const off = labels.filter((l) => {
      const r = hic.find((h) => h.key === l.key);
      const [x, y, w, h] = l.box;
      return !r?.at || Math.hypot(r.at[0] - (x + w / 2), r.at[1] - (y + h / 2)) > 2 || r.captures !== 1;
    });
    check(`${label} : chaque surface rp: placée à 2 px du centre de sa boîte, une seule capture (budget)`, hic.length === labels.length && off.length === 0, JSON.stringify(off.map((l) => ({ key: l.key, box: l.box, hic: hic.find((h) => h.key === l.key) }))));
  }
  await figureCleaned(p, label);
  return f;
}

/**
 * Figure des rapports (`ONLY=rapportsFigure`), dans un mode, horloge du navigateur à 15:00 (bris en
 * cours) : les quatre rapports, l'un après l'autre sans rechargement, chacun avec sa figure prise dans
 * la scène (voir `figureReady`) ; la légende de la Direction générale (« Sans lieu sur la carte : »
 * et les alertes de la Collecte) ; 12 étiquettes pour l'Aménagement et l'Évaluation ; un secteur tracé
 * dans l'Évaluation, dessiné dans la figure. Puis les échecs (Review Focus 4, F15) : délai dépassé,
 * contexte perdu puis rendu ; et en classique, données de l'environnement en panne et navigateur sans
 * WebGL 2. Après chaque échec, le reste du rapport est là et la figure suivante se prend. Les
 * étiquettes par quartier ne nomment jamais « Hors quartier » ni un quartier de moins de 5 unités.
 */
async function rapportsFigure(b: Browser, mode: "hic" | "classic") {
  const at = atHour(SCENARIO_DAY, "15:00");
  console.log(`\n== figure des rapports (${mode}), 15:00 : les quatre directions`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await ctx.clock.setFixedTime(at);
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/carte/rapports/direction-generale?mode=${mode}`);
  const loaded = await p
    .waitForFunction(() => (window as any).__territoire?.map?.loaded() && (window as any).__rapports, null, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  check("carte chargée, rapport de la Direction générale affiché", loaded);
  if (!loaded) return void (await ctx.close());

  // Direction générale : la légende des alertes sans lieu ; ensuite, la carte suit le rapport de pixels
  await figureReady(p, "Direction générale", mode);
  await dprFollows(p, "après la figure de la Direction générale");
  const legend = await p.locator(".rp-screen .rp-figure .rp-legend").allInnerTexts();
  const collecte = await p.locator(".rp-screen .rp-alerts li", { has: p.locator(".rp-alert-m", { hasText: "Collecte" }) }).locator(".rp-alert-t").allInnerTexts();
  check(
    "Direction générale : légende « Sans lieu sur la carte : » avec les alertes de la Collecte",
    legend[0]?.startsWith("Sans lieu sur la carte : ") && collecte.length > 0 && collecte.every((t) => legend[0].includes(t)),
    `${JSON.stringify(legend)} ; Collecte : ${JSON.stringify(collecte)}`,
  );

  // Travaux publics, prise retenue (pilotage `hold`) une fois tout posé : « Figure en préparation… »
  // et « Imprimer / PDF » actif, sans course ; puis l'index pendant l'attente : la prise s'arrête et
  // rend la carte ; le même rapport rouvert se prend avec des surfaces neuves (une capture chacune)
  await p.evaluate(() => (window as any).__rapports.hold(true));
  await openReportLive(p, "travaux-publics", mode);
  const held = await p
    .waitForFunction(
      (hic) => {
        const w = window as any;
        return w.__rapports.figure().status === "preparing" && w.__territoire.map.getLayer("rp-points") && w.__territoire.map.getLayer("aq-pipes") && (!hic || document.querySelectorAll('[data-panel^="rp:"]').length === 10);
      },
      mode === "hic",
      { timeout: 12_000 },
    )
    .then(() => true)
    .catch(() => false);
  const during = await p.evaluate(() => ({
    status: (window as any).__rapports.figure().status,
    slot: document.querySelector(".rp-screen .rp-figure-slot")?.textContent ?? "",
    print: [...document.querySelectorAll<HTMLButtonElement>(".rp-screen .rp-actions button")].filter((x) => x.textContent === "Imprimer / PDF" && !x.disabled).length,
    surfaces: document.querySelectorAll('[data-panel^="rp:"]').length,
  }));
  check(
    "figure retenue en préparation (couches et inscriptions posées) : « Figure en préparation… », « Imprimer / PDF » actif",
    held && during.status === "preparing" && during.slot === "Figure en préparation…" && during.print === 1,
    JSON.stringify(during),
  );
  await openReportIndex(p);
  const left = await p.evaluate(() => ({ direction: (window as any).__rapports.state().direction, status: (window as any).__rapports.figure().status }));
  check("index ouvert pendant la préparation : la prise est abandonnée", left.direction === "index" && left.status === "idle", JSON.stringify(left));
  await figureCleaned(p, "prise abandonnée pour l'index");
  await p.evaluate(() => (window as any).__rapports.hold(false));
  await openReportLive(p, "travaux-publics", mode);
  const tp = await figureReady(p, "Travaux publics, rouvert (surfaces neuves)", mode);
  check("Travaux publics : 10 étiquettes de secteur", (tp.labels?.length ?? 0) === 10, String(tp.labels?.length));
  await openReportLive(p, "amenagement", mode);
  const au = await figureReady(p, "Aménagement et urbanisme", mode);
  check("Aménagement et urbanisme : 12 étiquettes", (au.labels?.length ?? 0) === 12, String(au.labels?.length));
  await quartierLabels(p, au, "Aménagement et urbanisme");
  // après une figure, sans rechargement : « Ouvrir Zonage », et le hit testing de la scène vivante
  await p.locator(".rp-screen .rp-actions a", { hasText: /^Ouvrir Zonage$/ }).click({ timeout: 10_000 }).catch(() => {});
  await liveHitTest(p, mode);
  await openReportLive(p, "evaluation-finances", mode);
  const ef = await figureReady(p, "Évaluation et finances", mode);
  check("Évaluation et finances : 12 étiquettes", (ef.labels?.length ?? 0) === 12, String(ef.labels?.length));
  await quartierLabels(p, ef, "Évaluation et finances");

  // un secteur tracé dans l'Évaluation (Task 4) : dessiné dans la figure
  await p.goto(`${BASE}/carte/evaluation?mode=${mode}`);
  await p.waitForFunction(() => (window as any).__territoire?.evaluation, null, { timeout: 60_000 });
  const { box } = await drawSector(p, mode);
  const ring = await p.evaluate((box) => {
    const map = (window as any).__territoire.map;
    const r = map.getContainer().getBoundingClientRect();
    return ([[-160, -120], [160, -120], [160, 120], [-160, 120]] as const).map(([dx, dy]) => {
      const q = map.unproject([box.cx + dx - r.left, box.cy + dy - r.top]);
      return [q.lng, q.lat] as [number, number];
    });
  }, box);
  await openReportLive(p, "evaluation-finances", mode);
  const sector = await figureReady(p, "Évaluation et finances, secteur tracé", mode);
  check("légende « …, secteur tracé — … »", !!sector.caption?.includes(", secteur tracé "), sector.caption);
  if (sector.status === "ready") {
    // pixels le long du contour (pointillé #0a5cc2) et, pour comparer, le long du même contour décalé de 40 px
    const along = (shift: number) =>
      ring.flatMap((a, i) => {
        const b2 = ring[(i + 1) % ring.length];
        const [x0, y0] = figureProject(a);
        const [x1, y1] = figureProject(b2);
        return Array.from({ length: 50 }, (_, k): [number, number] => [x0 + ((x1 - x0) * k) / 50 + shift, y0 + ((y1 - y0) * k) / 50 + shift]);
      });
    const hits = async (shift: number) => {
      const pts = along(shift).flatMap(([x, y]) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy): [number, number] => [x + dx, y + dy])));
      const px = await imagePixels(p, sector.url!, pts);
      let n = 0;
      for (let i = 0; i < px.length; i += 9) if (px.slice(i, i + 9).some((c) => near(c, "#0a5cc2", 25))) n++;
      return n / (px.length / 9);
    };
    const on = await hits(0);
    const offLine = await hits(40);
    check("le contour du secteur (ev-sector) est dans l'image", on >= 0.2 && offLine <= 0.05, `${Math.round(on * 100)} % des points du contour, ${Math.round(offLine * 100)} % à 40 px`);
  }

  // R24 : bris isolé et rinçage planifié dans le même secteur (Centre-ville) : 4 lignes, aucune
  // coupée. HTML-in-Canvas : les surfaces posées (prise retenue) ne débordent pas (ellipse CSS) ;
  // les deux modes : chaque ligne mesurée comme la figure l'écrit tient dans sa boîte (`cutLines`).
  // Seul un titre trop long peut finir par « … » (limite dite dans « À propos ») : ligne NOTE
  console.log(`\n== figure des Travaux publics (${mode}) : bris isolé et rinçage planifié au Centre-ville (R24)`);
  await p.goto(`${BASE}${AQ}?mode=${mode}`);
  await p.waitForFunction((m) => (window as any).__territoire?.rincage && (m === "classic" || (window as any).__hicMap?.layer), mode, { timeout: 45_000 });
  await pin(p, at);
  await p.getByRole("button", { name: "Lancer le scénario de bris" }).click();
  await p.locator("[data-testid=story]").waitFor({ timeout: 5_000 }).catch(() => {});
  await p.getByRole("button", { name: "Étape suivante", exact: true }).click();
  await p.waitForTimeout(1800);
  await p.evaluate(() => new Promise((r) => ((window as any).__aqueduc.map.loaded() && !(window as any).__aqueduc.map.isMoving() ? r(null) : (window as any).__aqueduc.map.once("idle", r))));
  await closeBreakValves(p, mode);
  const closed = await p.waitForFunction(() => (window as any).__aqueduc.store.getState().scenario.valvesClosed, null, { timeout: 12_000 }).then(() => true, () => false);
  await p.getByRole("button", { name: "Explorer librement" }).click({ timeout: 5_000 }).catch(() => {});
  const planned = await planFlush(p, atHour(SCENARIO_DAY, "14:50"));
  check("bris isolé (vannes fermées) et rinçage du Centre-ville planifié à 14:50", closed && planned?.plan.sectorName === "Centre-ville", `vannes fermées : ${closed} ; ${planned ? `${planned.plan.sectorName} à ${localTime(planned.at)}` : "aucun plan"}`);
  await pin(p, at);
  await openReportIndex(p);
  await p.evaluate(() => (window as any).__rapports.hold(true));
  await openReportLive(p, "travaux-publics", mode);
  if (mode === "hic") {
    const posedR24 = await p
      .waitForFunction(() => (window as any).__rapports.figure().status === "preparing" && document.querySelectorAll('[data-panel^="rp:"]').length === 10, null, { timeout: 12_000 })
      .then(() => true)
      .catch(() => false);
    const dom = await p.evaluate(() => {
      const panels = [...document.querySelectorAll<HTMLElement>('[data-panel^="rp:"]')];
      const cv = panels.find((e) => e.dataset.panel === "rp:secteur:centre-ville");
      return {
        // lignes après le titre qui débordent (le titre : limite, compté à part)
        cut: panels.flatMap((e) => [...e.children].slice(1).filter((c) => c.scrollWidth > c.clientWidth).map((c) => `${e.dataset.panel} : ${c.textContent}`)),
        titles: panels.flatMap((e) => [...e.children].slice(0, 1).filter((c) => c.scrollWidth > c.clientWidth).map((c) => `${e.dataset.panel} : ${c.textContent}`)),
        cv: cv ? { lines: [...cv.children].map((c) => c.textContent ?? ""), h: cv.offsetHeight, overflow: cv.scrollHeight > cv.clientHeight } : null,
      };
    });
    check(
      "surfaces posées : Centre-ville en 4 lignes dans 68 px, aucune ligne après le titre coupée (scrollWidth ≤ clientWidth)",
      posedR24 && dom.cut.length === 0 && dom.cv?.lines.length === 4 && dom.cv.h === 68 && !dom.cv.overflow && !dom.titles.some((t) => t.startsWith("rp:secteur:centre-ville ")),
      `${JSON.stringify(dom.cv)} ; coupées : ${JSON.stringify(dom.cut)}`,
    );
    if (dom.titles.length) console.log(`NOTE   titre(s) trop long(s) pour la surface, finis par « … » (limite dite dans « À propos ») : ${dom.titles.join(" ; ")}`);
  }
  await p.evaluate(() => (window as any).__rapports.hold(false));
  const r24 = await figureReady(p, "Travaux publics, bris isolé et rinçage planifié", mode);
  const cvLabel = r24.labels?.find((l) => l.key === "secteur:centre-ville");
  check(
    "étiquette du Centre-ville : 4 lignes, « 6 adresses touchées (simulé) » puis « rinçage planifié », boîte de 68 px",
    cvLabel?.lines.length === 4 && cvLabel.lines[2] === "6 adresses touchées (simulé)" && cvLabel.lines[3] === "rinçage planifié" && cvLabel.box[3] === 68,
    JSON.stringify(cvLabel),
  );
  const cut = await cutLines(p, r24.labels ?? []);
  const over = boxOverlaps(r24.labels ?? []);
  check(
    `10 étiquettes : aucune ligne du Centre-ville ne finit par « … » (chacune mesurée dans sa boîte de ${LABEL_W} px)`,
    (r24.labels?.length ?? 0) === 10 && !cut.some((c) => c.key === "secteur:centre-ville"),
    `${r24.labels?.length ?? 0} étiquettes, ${r24.missing ?? 0} absente(s), chevauchements : ${over.length ? over.join(", ") : "aucun"} ; coupées : ${JSON.stringify(cut.map(cutText))}`,
  );

  // échecs (Review Focus 4) : délai dépassé, puis la figure suivante (F15)
  console.log(`\n== figure des rapports (${mode}) : échecs`);
  await p.evaluate(() => (window as any).__rapports.setTimeoutMs(1));
  await openReportLive(p, "amenagement", mode);
  const late = await figureSettled(p);
  const slot = (await p.locator(".rp-screen .rp-figure-slot").innerText()).trim();
  const rest = await p.evaluate(() => ({
    h1: document.querySelector(".rp-screen h1")?.textContent ?? "",
    keys: document.querySelectorAll(".rp-screen .rp-key").length,
    tables: document.querySelectorAll(".rp-screen .rp-table").length,
    print: !!document.querySelector<HTMLButtonElement>(".rp-screen .rp-actions button:not([disabled])"),
    sources: document.querySelectorAll(".rp-screen .rp-sources li").length,
  }));
  check(
    "délai dépassé : « Figure indisponible : délai de 10 s dépassé », le reste du rapport présent",
    late.status === "failed" && slot === "Figure indisponible : délai de 10 s dépassé" && REPORT_TITLE.test(rest.h1) && rest.keys > 0 && rest.tables > 0 && rest.print && rest.sources > 0,
    `${slot} ${JSON.stringify(rest)}`,
  );
  await figureCleaned(p, "délai dépassé");
  await p.evaluate(() => (window as any).__rapports.setTimeoutMs(10_000));
  await openReportLive(p, "direction-generale", mode);
  await figureReady(p, "après le délai dépassé, Direction générale (F15)", mode);

  // contexte WebGL perdu pendant la préparation, une fois posées les couches du module et du rapport
  // (leur retrait attend le retour du contexte), puis rendu : la figure suivante se prend (F15)
  await openReportLive(p, "travaux-publics", mode);
  const posed = await p
    .waitForFunction(
      () => {
        const w = window as any;
        const map = w.__territoire.map;
        if (w.__rapports.figure().status !== "preparing" || !map.getLayer("rp-points") || !map.getLayer("aq-pipes")) return false;
        w.__lose = map.painter.context.gl.getExtension("WEBGL_lose_context");
        w.__lose.loseContext();
        return true;
      },
      null,
      { timeout: 12_000, polling: "raf" },
    )
    .then(() => true)
    .catch(() => false);
  const lost = await figureSettled(p);
  check(
    "contexte perdu pendant la préparation (couches aq- et rp- posées) : « Figure indisponible : contexte WebGL perdu »",
    posed && lost.status === "failed" && (await p.locator(".rp-screen .rp-figure-slot").innerText()).trim() === "Figure indisponible : contexte WebGL perdu" && REPORT_TITLE.test(await p.locator(".rp-screen h1").innerText()),
    `couches posées ${posed}, ${lost.status} ${lost.reason ?? ""}`,
  );
  await p.evaluate(() => (window as any).__lose.restoreContext());
  await p.waitForFunction(() => (window as any).__territoire.map.style?.loaded(), null, { timeout: 20_000 }).catch(() => {});
  await p.waitForFunction(() => !((window as any).__territoire.map.getStyle().layers as { id: string }[]).some((l) => /^(rp|aq)-/.test(l.id)), null, { timeout: 10_000 }).catch(() => {});
  await figureCleaned(p, "contexte perdu puis rendu");
  await openReportLive(p, "direction-generale", mode);
  await figureReady(p, "après le contexte rendu, Direction générale (F15)", mode);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
  if (mode !== "classic") return;

  // données de l'environnement en panne (réseau de l'aqueduc en 500), puis la figure suivante (F15)
  const dctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await dctx.clock.setFixedTime(at);
  const q = await dctx.newPage();
  const logged: string[] = [];
  q.on("console", (m) => m.type() === "error" && logged.push(m.text()));
  await q.route("**/api/aqueduc/network", (r) => r.fulfill({ status: 500, body: "panne simulée" }));
  await q.goto(`${BASE}/carte/rapports/travaux-publics?mode=classic`);
  await q.waitForFunction(() => (window as any).__territoire?.map?.loaded() && (window as any).__rapports, null, { timeout: 45_000 }).catch(() => {});
  const down = await figureSettled(q, 30_000);
  check(
    "réseau de l'aqueduc en panne : « Figure indisponible : données de l'environnement indisponibles » (Travaux publics)",
    down.status === "failed" && (await q.locator(".rp-screen .rp-figure-slot").innerText()).trim() === "Figure indisponible : données de l'environnement indisponibles" && (await q.locator('.rp-screen [data-table="secteurs-aqueduc"]').count()) === 1,
    `${down.status} ${down.reason ?? ""}`,
  );
  check("données en panne : la cause est écrite dans la console (le visiteur lit la raison)", logged.some((t) => t.startsWith("Figure du rapport : ")), logged.join(" | "));
  await figureCleaned(q, "données en panne");
  await openReportLive(q, "direction-generale", "classic");
  await figureReady(q, "après la panne des données, Direction générale (F15)", "classic");
  await dctx.close();

  // sans WebGL 2 : la Direction générale reste entière, la figure dit pourquoi elle manque
  const nctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await nctx.addInitScript(`{
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === "webgl2" ? null : get.call(this, type, ...rest); };
  }`);
  const n = await nctx.newPage();
  await n.goto(`${BASE}/carte/rapports/direction-generale?mode=classic`);
  await n.waitForFunction(() => (window as any).__rapports, null, { timeout: 45_000 }).catch(() => {});
  const none = await figureSettled(n);
  const whole = await n.evaluate(() => ({
    ssr: !!document.querySelector(".aq-ssr")?.checkVisibility(),
    screens: document.querySelectorAll(".rp-screen").length,
    keys: document.querySelectorAll(".rp-screen .rp-key").length,
    sources: document.querySelectorAll(".rp-screen .rp-sources li").length,
    slot: document.querySelector(".rp-screen .rp-figure-slot")?.textContent ?? "",
    caption: document.querySelector(".rp-screen .rp-figure figcaption p")?.textContent ?? "",
  }));
  check(
    "sans WebGL 2 : « Figure indisponible : WebGL 2 indisponible dans ce navigateur », le rapport entier, un seul (F12)",
    none.status === "failed" && whole.slot === "Figure indisponible : WebGL 2 indisponible dans ce navigateur" && !whole.ssr && whole.screens === 1 && whole.keys === 7 && whole.sources > 0 && /^(Aucune alerte ouverte située|\d+ alertes? ouvertes? situées?) sur le territoire, à /.test(whole.caption),
    JSON.stringify(whole),
  );
  await nctx.close();
}

/**
 * Décisions jouées en avance sur l'horloge (`ONLY=rapportsLater`, R21), en classique : l'horloge à
 * 12:00, le scénario guidé isole le bris à son heure (après 14:00), puis « Explorer librement » rend
 * l'horloge à 12:00. Le rapport des Travaux publics ne compte pas l'isolation et le dit ; l'heure
 * avancée à 15:00 puis « Mettre à jour » la font entrer au journal, et la phrase s'en va. Aménagement
 * et urbanisme (hors de son champ) ne la mentionne pas.
 */
async function rapportsLater(b: Browser) {
  console.log("\n== décisions prises plus tard dans la journée simulée (scénario guidé en avance, R21)");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=classic`);
  await p.waitForFunction(() => (window as any).__aqueduc, null, { timeout: 45_000 });
  await pin(p);
  const { resumeAt } = await toIsolation(p);
  check("scénario : vannes fermées depuis la fiche", await closeBreakValves(p, "classic"));
  await leaveScenario(p, resumeAt);
  const isolatedAt = await p.evaluate(() => {
    const acts = (window as any).__territoire.store.getState().actions as { at: number; kind: string }[];
    return acts.find((a) => a.kind === "isolate")?.at ?? null;
  });
  check("isolation gardée, plus tard que l'horloge rendue", isolatedAt !== null && isolatedAt > resumeAt, `isolation ${isolatedAt ? localTime(isolatedAt) : "absente"}, horloge ${localTime(resumeAt)}`);

  await openReportLive(p, "travaux-publics", "classic");
  const later = p.locator(".rp-screen .rp-later");
  await later.waitFor({ timeout: 5_000 }).catch(() => {});
  const sentence = (await later.count()) ? (await later.innerText()).trim() : "";
  const t0 = await p.evaluate(() => (window as any).__rapports.state().t0 as number);
  check(
    "Travaux publics à l'heure rendue : « 1 décision prise plus tard dans la journée simulée n'est pas comptée à <heure> : … « Mettre à jour ». », l'isolation absente du journal",
    sentence === `1 décision prise plus tard dans la journée simulée n'est pas comptée à ${hourLabel(t0)} : avancez l'heure dans la frise puis « Mettre à jour ».` && !(await liveJournal(p)).some((e) => e.includes("Tronçon isolé")),
    sentence || "phrase absente",
  );
  check("« Imprimer / PDF » toujours là (un conseil, pas un blocage)", (await p.locator(".rp-screen .rp-actions button", { hasText: "Imprimer / PDF" }).count()) === 1);

  // l'heure avancée après l'isolation, puis « Mettre à jour » : l'isolation entre au journal, la phrase s'en va
  await setClock(p, atHour(SCENARIO_DAY, "15:00"));
  const update = p.locator(".rp-screen .rp-actions button", { hasText: /^Mettre à jour/ });
  await update.click({ timeout: 5_000 }).catch(() => {});
  await p.locator(".rp-screen .rp-journal li", { hasText: "Tronçon isolé (vannes fermées)" }).waitFor({ timeout: 5_000 }).catch(() => {});
  check(
    "15:00, « Mettre à jour » : « Tronçon isolé (vannes fermées) » au journal, plus de phrase",
    (await liveJournal(p)).some((e) => e.includes("Tronçon isolé (vannes fermées)") && e.includes("vous, pendant la visite")) && (await later.count()) === 0,
    JSON.stringify(await liveJournal(p)),
  );
  // hors du champ du rapport : rien à signaler, même à l'heure rendue
  await setClock(p, resumeAt);
  await openReportLive(p, "amenagement", "classic");
  check("Aménagement et urbanisme (hors du champ) : pas de phrase", (await p.locator(".rp-screen .rp-later").count()) === 0 && (await p.locator(".rp-screen .rp-journal, .rp-screen .rp-empty").count()) > 0);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Limite d'erreur du rapport vivant (`ONLY=rapportsBoundary`, I1), en classique, 15:00 : une décision
 * du visiteur (isolement à 14:30), puis le rapport des Travaux publics. Son calcul forcé en échec
 * (`__territoire.reportFault(true)`, comme un `buildReport` qui lève une erreur) : « Rapport
 * indisponible » à la place du rapport, sans page d'erreur ni rechargement ; la carte (la même), la
 * barre, la frise et la décision restent, la figure en cours est retirée. Puis « Recharger le
 * rapport » : le rapport revient, la décision au journal, sa figure prise. Seules erreurs console
 * admises : celles de l'échec forcé.
 */
async function rapportsBoundary(b: Browser) {
  console.log("\n== limite d'erreur du rapport vivant (calcul en échec) : la scène et les décisions restent");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=classic`);
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__territoire?.map?.loaded(), null, { timeout: 45_000 });
  await pin(p, atHour(SCENARIO_DAY, "15:00"));
  const before = await p.evaluate((at) => {
    const w = window as any;
    w.__marker = true;
    w.__territoire.store.setState((s: { actions: unknown[] }) => ({ actions: [...s.actions, { at, kind: "isolate" }] }));
    return { id: w.__territoire.map.__id as number, actions: JSON.stringify(w.__territoire.store.getState().actions), container: w.__territoire.map.getContainer().style.cssText as string };
  }, atHour(SCENARIO_DAY, "14:30"));
  await openReportLive(p, "travaux-publics", "classic");
  await p.locator(".rp-screen .rp-journal li", { hasText: "Tronçon isolé (vannes fermées)" }).waitFor({ timeout: 10_000 }).catch(() => {});
  // la figure en préparation au moment de l'échec : elle doit rendre la carte
  await p.evaluate(() => (window as any).__rapports.hold(true));
  await p.waitForFunction(() => (window as any).__rapports.figure().status === "preparing" && (window as any).__territoire.map.getLayer("rp-points"), null, { timeout: 12_000 }).catch(() => {});
  await p.evaluate(() => (window as any).__territoire.reportFault(true));
  const shown = await p
    .locator(".rp-screen .rp-unavailable h1", { hasText: "Rapport indisponible" })
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  const after = await p.evaluate(() => {
    const w = window as any;
    return {
      marker: w.__marker === true,
      id: w.__territoire?.map?.__id,
      actions: JSON.stringify(w.__territoire?.store.getState().actions),
      url: location.pathname + location.search,
      bar: !!document.querySelector(".aq-app .aq-bar")?.checkVisibility(),
      timeline: !!document.querySelector(".aq-timeline")?.checkVisibility(),
      map: !!document.querySelector(".aq-map canvas"),
      alert: document.querySelector(".rp-screen [role=alert]")?.textContent ?? "",
      reports: document.querySelectorAll(".rp-screen .rp-report:not(.rp-unavailable)").length,
      rapports: !!w.__rapports,
      // sans limite d'erreur, la page d'erreur de Next remplace la scène : plus de carte
      rpLayers: ((w.__territoire?.map?.getStyle().layers ?? [{ id: "rp-?" }]) as { id: string }[]).filter((l) => l.id.startsWith("rp-")).length,
      container: (w.__territoire?.map?.getContainer().style.cssText ?? "carte absente") as string,
    };
  });
  check(
    "calcul du rapport en échec : « Rapport indisponible », « Recharger le rapport », sans page d'erreur ni rechargement",
    shown && after.marker && after.url === "/carte/rapports/travaux-publics?mode=classic" && after.reports === 0 && after.alert.includes("Vos décisions restent gardées dans cet onglet") && (await p.locator(".rp-screen button", { hasText: "Recharger le rapport" }).count()) === 1,
    JSON.stringify({ shown, ...after }),
  );
  check(
    "la scène survit : même carte, barre, frise, décision du visiteur gardée ; figure en cours retirée (aucune couche rp-, conteneur rendu)",
    after.id === before.id && after.bar && after.timeline && after.map && after.actions === before.actions && !after.rapports && after.rpLayers === 0 && after.container === before.container,
    JSON.stringify(after),
  );
  await p.evaluate(() => {
    (window as any).__rapports?.hold(false);
    (window as any).__territoire?.reportFault(false);
  });
  await p.locator(".rp-screen button", { hasText: "Recharger le rapport" }).click({ timeout: 5_000 }).catch(() => {});
  await p.locator(".rp-screen .rp-journal li", { hasText: "Tronçon isolé (vannes fermées)" }).waitFor({ timeout: 10_000 }).catch(() => {});
  await p.evaluate(() => (window as any).__rapports?.hold(false));
  const back = await figureSettled(p, 15_000);
  const again = await p.evaluate(() => ({ marker: (window as any).__marker === true, h1: document.querySelector(".rp-screen h1")?.textContent ?? "", unavailable: document.querySelectorAll(".rp-unavailable").length }));
  check(
    "« Recharger le rapport » : le rapport revient sans rechargement, la décision au journal, sa figure prise",
    again.marker && REPORT_TITLE.test(again.h1) && again.unavailable === 0 && (await liveJournal(p)).some((e) => e.includes("Tronçon isolé (vannes fermées)")) && back.status === "ready",
    JSON.stringify({ ...again, figure: back.status, reason: back.reason }),
  );
  const other = errors.filter((e) => !e.includes("pilotage des vérifications") && !e.includes("Rapport : le rapport vivant n'a pas pu s'afficher"));
  check("erreurs console : seulement l'échec forcé (et sa cause écrite par la limite)", other.length === 0 && errors.length > 0, other.join(" | ") || `${errors.length} attendue(s)`);
  await ctx.close();
}

/** Les six natures d'un chiffre (spec 2) : chaque chiffre clé en porte une, chaque colonne de chiffres la dit. */
const NATURES = ["réel", "estimé", "simulé", "taux de démo", "taux saisis", "indice"];
/** Colonnes d'étiquettes, sans chiffre : pas de nature (« Décidée par » est un texte, F18). */
const LABEL_COLUMNS = ["Quartier", "Secteur", "Zone", "Tournée", "Équipe", "Groupe", "Décidée par"];
/** En-tête de colonne terminé par sa nature : « (simulé) », ou avec l'unité, « (réel, ha) ». */
const NATURE_HEADER = new RegExp(`\\((${NATURES.join("|")})(, [^()]+)?\\)$`);

/** Tableaux de chaque rapport (`model.ts`) : aucun pour la Direction générale. */
const REPORT_TABLES: Record<string, number> = { "direction-generale": 0, "travaux-publics": 3, amenagement: 2, "evaluation-finances": 1 };

/**
 * Natures du rapport vivant affiché : chaque `.rp-key` a une seule `.rp-nature`, l'un des six mots ;
 * chaque en-tête de tableau finit par sa nature, sauf les colonnes d'étiquettes ; le rapport a tous
 * ses tableaux (un rapport qui en perdrait passerait sinon sans en-tête à lire).
 */
async function reportNatures(p: Page, label: string) {
  const r = await p.evaluate(() => ({
    direction: (window as any).__rapports?.state().direction as string,
    keys: [...document.querySelectorAll(".rp-screen .rp-key")].map((k) => ({ label: k.querySelector("dt")?.textContent ?? "", natures: [...k.querySelectorAll(".rp-nature")].map((n) => n.textContent ?? "") })),
    heads: [...document.querySelectorAll(".rp-screen .rp-table thead th")].map((th) => th.textContent ?? ""),
    tables: document.querySelectorAll(".rp-screen .rp-table").length,
  }));
  const keys = r.keys.filter((k) => k.natures.length !== 1 || !NATURES.includes(k.natures[0]));
  const heads = r.heads.filter((h) => !LABEL_COLUMNS.includes(h) && !NATURE_HEADER.test(h));
  check(
    `${label} : chaque chiffre clé dit sa nature (un mot parmi ${NATURES.map((n) => `« ${n} »`).join(", ")})`,
    r.keys.length > 0 && keys.length === 0,
    keys.length ? JSON.stringify(keys) : `${r.keys.length} chiffres : ${[...new Set(r.keys.map((k) => k.natures[0]))].join(", ")}`,
  );
  check(
    `${label} : chaque colonne de chiffres de ses tableaux finit par sa nature, « (nature) » ou « (nature, unité) », sauf les étiquettes (${LABEL_COLUMNS.join(", ")})`,
    r.tables === REPORT_TABLES[r.direction] && r.heads.length >= 3 * r.tables && heads.length === 0,
    heads.length ? JSON.stringify(heads) : `${r.heads.length} en-têtes, ${r.tables} tableau(x) sur ${REPORT_TABLES[r.direction]} attendu(s) (${r.direction})`,
  );
}

/**
 * Rangées du tableau des quartiers du rapport vivant : nom, cellule « Unités (réel) » et les cellules
 * qui la suivent (toutes tirées des unités, « — » pour un quartier de moins de 5 unités).
 */
const quartierRows = (p: Page) =>
  p.evaluate(() => {
    // sélecteurs posés sur le document : le cadre d'impression (table .rp-page) a son propre tbody
    const q = '.rp-screen [data-table="quartiers"]';
    const heads = [...document.querySelectorAll(`${q} thead th`)].map((x) => x.textContent ?? "");
    const u = heads.indexOf("Unités (réel)");
    const rows = [...document.querySelectorAll(`${q} tbody tr`)].map((tr) => {
      const cells = [...tr.children].map((c) => c.textContent ?? "");
      return { name: cells[0] ?? "", units: cells[u] ?? "", after: cells.slice(u + 1) };
    });
    return { heads, rows };
  });

/** « moins de 5 » : quartier de moins de 5 unités (règle des 5 unités, spec 5.6). */
const SMALL_UNITS = "moins de 5";

/**
 * Règle des 5 unités dans le rapport : si des quartiers de moins de 5 unités existent, « moins de 5 »
 * et « — » dans leurs autres cellules ; sinon, rien à voir ici — la ligne NOTE le dit, la règle est
 * couverte par tests/rapports-model.test.ts et n'est pas comptée comme vérifiée de bout en bout.
 */
function smallRowsNote(label: string, rows: Awaited<ReturnType<typeof quartierRows>>["rows"]) {
  const small = rows.filter((r) => r.units === SMALL_UNITS);
  if (!small.length) {
    console.log(`NOTE   ${label} : aucun quartier de moins de 5 unités dans les données — la règle des 5 unités n'est pas exercée ici ; elle est couverte par tests/rapports-model.test.ts`);
    return;
  }
  const bad = small.filter((r) => !r.after.every((c) => c === "—"));
  check(`${label} : quartiers de moins de 5 unités : « moins de 5 », « — » dans leurs autres cellules tirées des unités`, bad.length === 0, `${small.length} quartier(s), hors règle : ${JSON.stringify(bad)}`);
}

/**
 * Confidentialité des quartiers (spec 5.6) : une rangée par quartier (29 et « Hors quartier » en
 * dernier), jamais une unité ; ni propriétaire, ni matricule, ni adresse, ni indice d'usage en
 * colonne ; aucun nombre d'unités sous 5 affiché. Les quartiers de moins de 5 unités : `smallRowsNote`.
 */
async function quartierPrivacy(p: Page, label: string) {
  const { heads, rows } = await quartierRows(p);
  const all = await p.locator(".rp-screen .rp-table thead th").allInnerTexts();
  const under5 = rows.filter((r) => r.units !== SMALL_UNITS && !(Number(r.units.replace(/\s/g, "")) >= 5));
  check(
    `${label} : 30 rangées de quartier (« Hors quartier » en dernier), aucune unité listée ; ni propriétaire, matricule, adresse ni indice en colonne ; aucun nombre d'unités sous 5 affiché`,
    heads.includes("Unités (réel)") && rows.length === 30 && rows.at(-1)!.name.startsWith("Hors quartier") && under5.length === 0 && !all.some((h) => /propriétaire|matricule|adresse|indice/i.test(h)),
    `${rows.length} rangées, sous 5 : ${JSON.stringify(under5)}`,
  );
  smallRowsNote(label, rows);
}

/**
 * Étiquettes d'une figure par quartier : chacune nomme un quartier du tableau, jamais « Hors
 * quartier » (ni, s'il y en a, un quartier de moins de 5 unités : `smallRowsNote` dit quand il n'y en a pas).
 */
async function quartierLabels(p: Page, f: FigureProbe, label: string) {
  const { rows } = await quartierRows(p);
  const labels = f.labels ?? [];
  const bad = labels.filter((l) => {
    const row = rows.find((r) => r.name === l.lines[0]);
    return !row || row.name.startsWith("Hors quartier") || row.units === SMALL_UNITS;
  });
  const small = rows.filter((r) => r.units === SMALL_UNITS).length;
  check(
    `${label} : chaque étiquette nomme un quartier du tableau, jamais « Hors quartier »${small ? " ni un quartier de moins de 5 unités" : ""}`,
    labels.length > 0 && bad.length === 0,
    bad.map((l) => l.lines[0]).join(", ") || `${labels.length} étiquettes${small ? "" : " (aucun quartier de moins de 5 unités dans les données)"}`,
  );
}

/**
 * Natures et confidentialité (`ONLY=rapportsNature`), en classique, horloge du navigateur à 15:00
 * (bris en cours) : les quatre rapports vivants l'un après l'autre, sans rechargement ; les natures
 * de chaque chiffre clé et de chaque colonne, puis les quartiers de l'Aménagement et de l'Évaluation.
 */
async function rapportsNature(b: Browser) {
  console.log("\n== natures des chiffres et confidentialité des quartiers, quatre rapports vivants (classique), 15:00");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await ctx.clock.setFixedTime(atHour(SCENARIO_DAY, "15:00"));
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/carte/rapports/direction-generale?mode=classic`);
  const loaded = await p
    .waitForFunction(() => (window as any).__territoire?.map && (window as any).__rapports && document.querySelector(".rp-screen .rp-key"), null, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  check("rapport de la Direction générale affiché", loaded);
  if (!loaded) return void (await ctx.close());
  const AQ_ROUTE = (u: URL) => u.pathname === "/api/rapports/aqueduc";
  let before = 0;
  for (const d of DIRECTION_IDS) {
    if (d === "travaux-publics") {
      // m8 : réponse de l'aqueduc retardée de 1,5 s ; la figure l'attend, sans prise jetée
      await figureSettled(p);
      before = await p.evaluate(() => (window as any).__rapports.figure().captures as number);
      await p.route(AQ_ROUTE, async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
    }
    if (d !== "direction-generale") await openReportLive(p, d, "classic");
    // Travaux publics : les chiffres des secteurs arrivent de la route de l'aqueduc
    if (d === "travaux-publics") {
      await p.waitForFunction(() => document.querySelectorAll('.rp-screen [data-table="secteurs-aqueduc"] tbody tr').length === 10, null, { timeout: 15_000 }).catch(() => {});
      const f = await figureSettled(p, 15_000);
      const taken = (await p.evaluate(() => (window as any).__rapports.figure().captures as number)) - before;
      check(
        "Travaux publics, chiffres de l'aqueduc retardés de 1,5 s : une seule prise de la figure, faite avec eux (nom et état de chaque secteur)",
        f.status === "ready" && taken === 1 && (f.labels?.length ?? 0) === 10 && f.labels!.every((l) => l.lines.length >= 2),
        `${f.status}${f.reason ? ` (${f.reason})` : ""}, ${taken} prise(s), lignes ${JSON.stringify(f.labels?.map((l) => l.lines.length))}`,
      );
      await p.unroute(AQ_ROUTE);
    }
    await reportNatures(p, DIRECTION_TITLES[d]);
    if (d === "amenagement" || d === "evaluation-finances") await quartierPrivacy(p, DIRECTION_TITLES[d]);
  }
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** Chiffre clé du rapport vivant dont le titre commence par `prefix` : titre, valeur, nature. */
const keyFigure = (p: Page, prefix: string) =>
  p.evaluate((pre) => {
    const k = [...document.querySelectorAll(".rp-screen .rp-key")].find((e) => (e.querySelector("dt")?.textContent ?? "").startsWith(pre));
    return k ? { label: k.querySelector("dt")?.textContent ?? "", value: k.querySelector(".rp-value")?.textContent ?? "", nature: k.querySelector(".rp-nature")?.textContent ?? "" } : null;
  }, prefix);

/** Lignes des étiquettes de la figure qui disent « rinçage planifié », par clé. */
const flushLabels = (f: FigureProbe) => (f.labels ?? []).filter((l) => l.lines.some((x) => x.split(" · ").includes("rinçage planifié"))).map((l) => l.key);

/**
 * Rinçage planifié puis annulé (`ONLY=rapportsRincage`, Review Focus 2, R17), dans un mode :
 * planifié à 11:00 dans l'Aqueduc (Centre-ville), annulé à 11:30. Au rapport des Travaux publics :
 * le plan barré et « Rinçage annulé — Centre-ville » au journal, le chiffre clé « Aucun rinçage
 * planifié (celui de Centre-ville a été annulé à 11 h 30) », aucune étiquette « rinçage planifié ».
 * Replanifié à 12:00 (« Ouvrir Aqueduc », sans rechargement) : étapes, km rincés et m³ (estimé),
 * l'étiquette du Centre-ville dit « rinçage planifié ». L'heure ramenée à 11:45 puis « Mettre à
 * jour » : le second plan sort du rapport, la figure est reprise sans « rinçage planifié ».
 */
async function rapportsRincage(b: Browser, mode: "hic" | "classic") {
  console.log(`\n== rinçage planifié à 11:00, annulé à 11:30, replanifié à 12:00 : rapport des Travaux publics (${mode})`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=${mode}`);
  await p.waitForFunction((m) => (window as any).__territoire?.rincage && (m === "classic" || (window as any).__hicMap?.layer), mode, { timeout: 45_000 });
  const first = await planFlush(p, atHour(SCENARIO_DAY, "11:00"));
  await setClock(p, atHour(SCENARIO_DAY, "11:30"));
  await p.getByRole("button", { name: "Annuler le rinçage" }).click({ timeout: 5_000 }).catch(() => {});
  await p.waitForTimeout(300);
  const acts = await p.evaluate(() => ((window as any).__territoire.store.getState().actions as { at: number; kind: string }[]).map((a) => ({ at: a.at, kind: a.kind })));
  const cancelAt = acts.find((a) => a.kind === "rincage-annule")?.at ?? 0;
  check(
    "Aqueduc : rinçage du Centre-ville planifié à 11:00, annulé à 11:30",
    first?.plan.sectorName === "Centre-ville" && localTime(first.at) === "11:00" && acts.map((a) => a.kind).join(" ") === "rincage rincage-annule" && localTime(acts[0].at) === "11:00" && localTime(cancelAt) === "11:30",
    JSON.stringify(acts.map((a) => `${a.kind}@${localTime(a.at)}`)),
  );

  await openReportLive(p, "travaux-publics", mode);
  await p.locator(".rp-screen .rp-journal li", { hasText: "Rinçage annulé" }).waitFor({ timeout: 10_000 }).catch(() => {});
  const cancelled = `Aucun rinçage planifié (celui de Centre-ville a été annulé à ${hourLabel(cancelAt)})`;
  const journalOf = async () => ({ entries: await liveJournal(p), struck: await p.locator(".rp-screen .rp-journal li del").allInnerTexts() });
  const j1 = await journalOf();
  check(
    "journal : le plan de 11 h 00 barré (del), puis « Rinçage annulé — Centre-ville » à 11 h 30, par le visiteur",
    j1.struck.length === 1 && j1.struck[0].startsWith("11 h 00 Rinçage planifié — Centre-ville, journée ") && j1.entries.some((e) => e === `${hourLabel(cancelAt)} Rinçage annulé — Centre-ville · vous, pendant la visite`),
    JSON.stringify(j1),
  );
  const k1 = await keyFigure(p, "Rinçage");
  check(`chiffre clé « Rinçage » : « ${cancelled} » (simulé)`, k1?.label === "Rinçage" && k1.value === cancelled && k1.nature === "simulé", JSON.stringify(k1));
  const f1 = await figureReady(p, "Travaux publics, rinçage annulé", mode);
  check(
    "figure : 10 étiquettes de secteur, celle du Centre-ville comprise, aucune ne dit « rinçage planifié » (R17)",
    (f1.labels?.length ?? 0) === 10 && !!f1.labels?.some((l) => l.key === "secteur:centre-ville") && flushLabels(f1).length === 0,
    JSON.stringify(f1.labels?.find((l) => l.key === "secteur:centre-ville")?.lines),
  );

  // replanifié à 12:00, dans l'Aqueduc rouvert par la barre d'actions du rapport
  await p.locator(".rp-screen .rp-actions a", { hasText: /^Ouvrir Aqueduc$/ }).click({ timeout: 10_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__territoire?.rincage && (window as any).__aqueduc && !document.querySelector(".rp-screen"), null, { timeout: 30_000 }).catch(() => {});
  const second = await planFlush(p, atHour(SCENARIO_DAY, "12:00"));
  check(
    "Aqueduc rouvert : une nouvelle action rincage, Centre-ville, posée à 12:00",
    second?.plan.sectorName === "Centre-ville" && localTime(second.at) === "12:00",
    second ? `${second.plan.sectorName}, posée à ${localTime(second.at)}, départ ${localTime(second.plan.start)}` : "aucune nouvelle action rincage",
  );
  await openReportLive(p, "travaux-publics", mode);
  await p.waitForFunction(() => [...document.querySelectorAll(".rp-screen .rp-key dt")].some((e) => e.textContent === "Rinçage planifié · Centre-ville"), null, { timeout: 15_000 }).catch(() => {});
  const j2 = await journalOf();
  check(
    "journal : le premier plan barré, son annulation, puis le plan de 12 h 00, non barré",
    j2.struck.length === 1 && j2.entries.some((e) => e.startsWith(`${hourLabel(cancelAt)} Rinçage annulé — Centre-ville`)) && j2.entries.some((e) => e.startsWith("12 h 00 Rinçage planifié — Centre-ville, journée ")) && !j2.struck[0].startsWith("12 h 00"),
    JSON.stringify(j2),
  );
  const k2 = await keyFigure(p, "Rinçage");
  check(
    "chiffre clé « Rinçage planifié · Centre-ville » : étapes, « km rincés sur … km du secteur », m³ (estimé)",
    k2?.label === "Rinçage planifié · Centre-ville" && /^\d+ étapes?, [\d,]+ km rincés sur [\d,]+ km du secteur, [\d\s]+ m³$/.test(k2.value) && k2.nature === "estimé",
    JSON.stringify(k2),
  );
  await reportNatures(p, "Travaux publics, rinçage planifié");
  const f2 = await figureReady(p, "Travaux publics, rinçage replanifié", mode);
  check("figure : l'étiquette du Centre-ville, et elle seule, dit « rinçage planifié »", JSON.stringify(flushLabels(f2)) === '["secteur:centre-ville"]', JSON.stringify(f2.labels?.find((l) => l.key === "secteur:centre-ville")?.lines));

  // l'heure ramenée à 11:45, « Mettre à jour » : le plan de 12:00 sort du rapport et de sa figure (Review Focus 3)
  await setClock(p, atHour(SCENARIO_DAY, "11:45"));
  const update = p.locator(".rp-screen .rp-actions button", { hasText: /^Mettre à jour/ });
  await update.click({ timeout: 5_000 }).catch(() => {});
  await p
    .waitForFunction(() => {
      const f = (window as any).__rapports?.figure();
      return (window as any).__rapports?.state().title?.endsWith("à 11 h 45") && f?.status === "ready" && f.caption?.includes("à 11 h 45");
    }, null, { timeout: 15_000 })
    .catch(() => {});
  const j3 = await journalOf();
  const k3 = await keyFigure(p, "Rinçage");
  const later = await p.locator(".rp-screen .rp-later").innerText().catch(() => "");
  check(
    "11:45, « Mettre à jour » : plus de plan de 12 h 00 au journal (« 1 décision prise plus tard… »), chiffre clé de l'annulation",
    !j3.entries.some((e) => e.startsWith("12 h 00")) && j3.struck.length === 1 && later.startsWith("1 décision prise plus tard dans la journée simulée") && k3?.value === cancelled,
    JSON.stringify({ j3, k3, later }),
  );
  const f3 = await figureReady(p, "Travaux publics à 11 h 45, figure reprise", mode);
  check("figure reprise à 11 h 45 : aucune étiquette « rinçage planifié »", f3.status === "ready" && !!f3.caption?.includes("à 11 h 45") && flushLabels(f3).length === 0, f3.caption);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Pied de page d'un PDF de rapport, page par page (poppler) : la ligne « Démo non officielle —
 * données ouvertes et simulations · <période> » sur chaque page (`pdftotext`), et sur l'image de
 * chaque page rien d'autre qu'elle dans sa bande (F19, `footerClear`).
 */
function footerChecks(label: string, file: string, pages: number, period: string, dir: string) {
  const flat = pdfTexts(file, pages).map((t) => t.replace(/\s+/g, " "));
  const missing = flat.map((t, i) => (t.includes(`${NON_OFFICIAL_LINE} · ${period}`) ? 0 : i + 1)).filter(Boolean);
  check(`${label} : chaque page porte le pied « Démo non officielle — données ouvertes et simulations · <période> »`, missing.length === 0, missing.length ? `pages sans pied : ${missing.join(", ")}` : `${pages} pages`);
  const clear = footerClear(file, mkdtempSync(join(dir, "pages-")), pages);
  check(`${label} : sur l'image de chaque page, le pied seul dans sa bande, aucun texte ni trait dessous (F19)`, clear.every((x) => x === ""), clear.map((x, i) => (x ? `p. ${i + 1} : ${x}` : "")).filter(Boolean).join(" | ") || `${pages} pages saines`);
  return flat;
}

/**
 * Impression des rapports (`ONLY=rapportsPrint`), dans un mode, horloge du navigateur à 15:00 :
 * Travaux publics vivant. Pendant la préparation de la figure, le PDF imprime « Figure en
 * préparation… ». Figure prête, en média d'impression : barre, frise, carte, barre d'actions et
 * boutons masqués ; l'image de la figure visible ; rangées insécables. Le PDF (`page.pdf`,
 * `preferCSSPageSize`) : lettre (612 × 792 pt) à chaque page, au moins deux pages ; avec poppler, le
 * pied « Démo non officielle — données ouvertes et simulations · <période> » sur chaque page, et sur
 * l'image de chaque page rien d'autre que lui dans sa bande (F19). Puis (une fois) la Direction
 * générale sans JavaScript : une page, avec son pied.
 */
async function rapportsPrint(b: Browser, mode: "hic" | "classic") {
  const keep = process.env.RAPPORTS_PDF;
  if (keep) mkdirSync(keep, { recursive: true });
  const dir = keep ?? mkdtempSync(join(tmpdir(), "rapports-pdf-"));
  try {
    await printChecks(b, mode, dir);
  } finally {
    // le dossier des PDF s'en va toujours, retour anticipé ou exception compris (sauf RAPPORTS_PDF)
    if (!keep) rmSync(dir, { recursive: true, force: true });
  }
}

async function printChecks(b: Browser, mode: "hic" | "classic", dir: string) {
  const at = atHour(SCENARIO_DAY, "15:00");
  console.log(`\n== impression des rapports (${mode}), 15:00 : Travaux publics, Évaluation et finances ; en classique, la Direction générale vivante à 00:30 et sans JavaScript`);
  check("poppler présent (pdftotext, pdftoppm, pdfimages) : requis pour les pages du PDF", POPPLER);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await ctx.clock.setFixedTime(at);
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/carte/rapports/direction-generale?mode=${mode}`);
  const loaded = await p
    .waitForFunction(() => (window as any).__territoire?.map?.loaded() && (window as any).__rapports, null, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  check("carte chargée, rapport affiché", loaded);
  if (!loaded) return void (await ctx.close());
  await figureSettled(p);

  // figure retenue en préparation : l'impression ne l'attend pas et imprime la phrase d'attente
  await p.evaluate(() => (window as any).__rapports.hold(true));
  await openReportLive(p, "travaux-publics", mode);
  await p.waitForFunction(() => (window as any).__rapports.figure().status === "preparing" && (window as any).__territoire.map.getLayer("rp-points"), null, { timeout: 12_000 }).catch(() => {});
  const early = await p.pdf({ preferCSSPageSize: true });
  const earlyFile = join(dir, `preparation-${mode}.pdf`);
  writeFileSync(earlyFile, early);
  const earlyText = POPPLER ? pdfTexts(earlyFile, pdfPages(early).pages).join("\n") : "";
  check(
    "pendant la préparation : « Imprimer / PDF » actif, le PDF imprime « Figure en préparation… »",
    (await p.locator(".rp-screen .rp-actions button:not([disabled])", { hasText: "Imprimer / PDF" }).count()) === 1 && early.subarray(0, 4).toString() === "%PDF" && earlyText.includes("Figure en préparation…"),
  );
  await p.evaluate(() => (window as any).__rapports.hold(false));
  const f = await figureSettled(p);
  check("figure des Travaux publics prête", f.status === "ready" && f.width === 1600, `${f.status} ${f.reason ?? ""}`);
  await p.waitForFunction(() => document.querySelectorAll('.rp-screen [data-table="secteurs-aqueduc"] tbody tr').length === 10, null, { timeout: 15_000 }).catch(() => {});

  await p.emulateMedia({ media: "print" });
  const pr = await p.evaluate(() => {
    // pas de fonction nommée ici : tsx l'envelopperait d'un `__name` absent de la page
    const [bar, timeline, map, actions] = [".aq-app .aq-bar", ".aq-timeline", ".aq-map", ".rp-actions"].map((sel) => [...document.querySelectorAll<HTMLElement>(sel)].map((e) => getComputedStyle(e).display));
    const img = document.querySelector<HTMLImageElement>(".rp-screen .rp-figure-slot img");
    const r = img?.getBoundingClientRect();
    const foot = document.querySelector<HTMLElement>(".rp-screen .rp-print-footer");
    return {
      bar,
      timeline,
      map,
      actions,
      buttons: [...document.querySelectorAll<HTMLElement>(".rp-screen button")].filter((e) => e.checkVisibility()).length,
      img: !!img?.checkVisibility() && (r?.width ?? 0) > 300 && (r?.height ?? 0) > 150,
      tr: getComputedStyle(document.querySelector(".rp-screen .rp-table tbody tr")!).breakInside,
      thead: getComputedStyle(document.querySelector(".rp-screen .rp-table thead")!).display,
      footer: foot ? `${getComputedStyle(foot).display} ${getComputedStyle(foot).position}` : "",
      footText: foot?.textContent ?? "",
      screen: getComputedStyle(document.querySelector(".rp-screen")!).position,
    };
  });
  check(
    "média d'impression : .aq-bar, .aq-timeline, .aq-map et la barre d'actions en display none, aucun bouton visible",
    [...pr.bar, ...pr.timeline, ...pr.map, ...pr.actions].every((d) => d === "none") && pr.bar.length > 0 && pr.timeline.length === 1 && pr.map.length === 1 && pr.buttons === 0,
    JSON.stringify(pr),
  );
  check(
    "média d'impression : image de la figure visible, rangée insécable (break-inside avoid), en-têtes répétés, pied fixe, rapport dans le flux",
    pr.img && pr.tr === "avoid" && pr.thead === "table-header-group" && pr.footer === "block fixed" && pr.screen === "static",
    JSON.stringify({ img: pr.img, tr: pr.tr, thead: pr.thead, footer: pr.footer, screen: pr.screen }),
  );
  const period = (await p.locator(".rp-screen .rp-period").innerText()).trim();
  check("pied de page : « Démo non officielle — données ouvertes et simulations · <période> »", pr.footText === `${NON_OFFICIAL_LINE} · ${period}`, pr.footText);
  const pdf = await p.pdf({ preferCSSPageSize: true });
  await p.emulateMedia({ media: null });
  const file = join(dir, `travaux-publics-${mode}.pdf`);
  writeFileSync(file, pdf);
  const { pages, boxes } = pdfPages(pdf);
  check(
    `PDF : %PDF, au moins deux pages, chaque /MediaBox [0 0 612 792] (lettre)`,
    pdf.subarray(0, 4).toString() === "%PDF" && pages >= 2 && boxes.length >= pages && boxes.every((x) => x === "0 0 612 792"),
    `${pages} pages, ${JSON.stringify([...new Set(boxes)])}`,
  );
  if (POPPLER) {
    const all = footerChecks("Travaux publics", file, pages, period, dir).join(" ");
    const titles = await p.locator(".rp-screen .rp-tablesec h3").allInnerTexts();
    const images = figurePages(file).length;
    check(
      "PDF : la figure en image 1600 × 900, les trois tableaux, ni « Imprimer / PDF » ni « CSV »",
      images === 1 && titles.length === 3 && titles.every((t) => all.includes(t.trim())) && !all.includes("Imprimer / PDF") && !/\bCSV\b/.test(all),
      `${images} image(s) 1600 × 900, tableaux ${JSON.stringify(titles)}`,
    );
    // m7 : l'image n'a pas le contrôle d'attribution de la carte ; son crédit est imprimé dans sa légende
    check("PDF : crédit du fond de carte sous la figure (OpenFreeMap, © OpenMapTiles, © OpenStreetMap)", /Fond de carte : OpenFreeMap, © OpenMapTiles, © OpenStreetMap/.test(all.replace(/\s+/g, " ")));
  }

  // Évaluation et finances, au corps d'impression ordinaire (m3) : le pied à l'abri sur chaque page
  await openReportLive(p, "evaluation-finances", mode);
  const ef = await figureSettled(p);
  check("figure d'Évaluation et finances prête", ef.status === "ready" && ef.width === 1600, `${ef.status} ${ef.reason ?? ""}`);
  const efPdf = await p.pdf({ preferCSSPageSize: true });
  const efFile = join(dir, `evaluation-finances-${mode}.pdf`);
  writeFileSync(efFile, efPdf);
  const efPages = pdfPages(efPdf);
  check("Évaluation et finances : PDF lettre", efPages.pages >= 1 && efPages.boxes.every((x) => x === "0 0 612 792"), `${efPages.pages} pages`);
  if (POPPLER) footerChecks("Évaluation et finances", efFile, efPages.pages, (await p.locator(".rp-screen .rp-period").innerText()).trim(), dir);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();

  if (mode !== "classic") return;

  // Direction générale vivante (R23) : la synthèse d'une page est la première page (en-tête, chiffres
  // clés, décisions, alertes) ; la figure commence la page 2, même quand elle tiendrait sur la
  // première (00:30 : une alerte, aucune décision). Puis « Ouvrir Aqueduc » : la page d'un
  // environnement s'imprime de nouveau au format du navigateur (page nommée, m2).
  console.log("\n== impression de la Direction générale vivante, 00:30 ; puis un environnement");
  const gctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await gctx.clock.setFixedTime(atHour(SCENARIO_DAY, "00:30"));
  const g = await gctx.newPage();
  const gErrors = collectErrors(g);
  await g.goto(`${BASE}/carte/rapports/direction-generale?mode=classic`);
  await g.waitForFunction(() => (window as any).__territoire?.map?.loaded() && (window as any).__rapports, null, { timeout: 45_000 }).catch(() => {});
  const gf = await figureSettled(g);
  check("figure de la Direction générale prête", gf.status === "ready" && gf.width === 1600, `${gf.status} ${gf.reason ?? ""}`);
  const gPdf = await g.pdf({ preferCSSPageSize: true });
  const gFile = join(dir, "direction-generale-vivante.pdf");
  writeFileSync(gFile, gPdf);
  const gp = pdfPages(gPdf);
  if (POPPLER) {
    const [p1 = "", p2 = ""] = pdfTexts(gFile, gp.pages).map((t) => t.replace(/\s+/g, " "));
    const want = await g.evaluate(() => {
      // sections : chiffres clés, décisions, alertes, figure… (pas de fonction nommée : `__name` de tsx)
      const secs = [...document.querySelectorAll(".rp-screen .rp-sec")];
      const [keys, decisions, alerts] = (
        [
          [0, ".rp-key dt"],
          [1, ".rp-journal li, .rp-empty"],
          [2, ".rp-alert-t, .rp-empty"],
        ] as const
      ).map(([i, sel]) => [...(secs[i]?.querySelectorAll(sel) ?? [])].map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
      return {
        title: document.querySelector(".rp-screen h1")?.textContent ?? "",
        keys,
        heads: secs.map((x) => x.querySelector("h2")?.textContent ?? ""),
        decisions,
        alerts,
        caption: document.querySelector(".rp-screen .rp-figure figcaption p")?.textContent ?? "",
      };
    });
    const [keysH, decisionsH, alertsH, figureH] = want.heads;
    const onP1 = [want.title, keysH, ...want.keys, decisionsH, ...want.decisions, alertsH, ...want.alerts].filter((x) => !p1.includes(x.replace(/\s+/g, " ").trim()));
    const figs = figurePages(gFile);
    check(
      "Direction générale vivante : page 1 = en-tête, chiffres clés, décisions et alertes ; la figure (image et légende) commence la page 2 (R23)",
      gp.pages >= 2 && onP1.length === 0 && want.keys.length === 7 && want.decisions.length > 0 && want.alerts.length > 0 && figureH === "Figure" && !p1.includes(want.caption) && p2.trimStart().startsWith("Figure") && p2.includes(want.caption) && JSON.stringify(figs) === "[2]",
      `${gp.pages} pages, absents de la page 1 : ${JSON.stringify(onP1)}, image en page ${JSON.stringify(figs)}, page 2 : « ${p2.trim().slice(0, 40)} »`,
    );
    footerChecks("Direction générale vivante", gFile, gp.pages, (await g.locator(".rp-screen .rp-period").innerText()).trim(), dir);
  }
  // un environnement après le rapport : la feuille du rapport reste chargée, sa page nommée ne s'applique pas
  await g.locator(".rp-screen .rp-actions a", { hasText: /^Ouvrir Aqueduc$/ }).click({ timeout: 10_000 }).catch(() => {});
  await g.waitForFunction(() => (window as any).__territoire?.env === "aqueduc" && !document.querySelector(".rp-report"), null, { timeout: 20_000 }).catch(() => {});
  const rules = await g.evaluate(() =>
    [...document.styleSheets].flatMap((sh) => {
      try {
        return [...sh.cssRules].filter((r) => r instanceof CSSPageRule).map((r) => (r as CSSPageRule).selectorText || "(sans nom)");
      } catch {
        return [];
      }
    }),
  );
  const envPdf = pdfPages(await g.pdf({ preferCSSPageSize: true, format: "A4" }));
  check(
    "après le rapport, /carte/aqueduc s'imprime au format demandé au navigateur (A4 ici), pas en lettre du rapport (m2)",
    g.url().includes("/carte/aqueduc") && envPdf.boxes.length > 0 && envPdf.boxes.every((x) => x !== "0 0 612 792" && Number(x.split(" ")[2]) < 600),
    `${g.url()} ; ${JSON.stringify([...new Set(envPdf.boxes)])} ; règles @page chargées : ${JSON.stringify(rules)}`,
  );
  check("aucune erreur console", gErrors.length === 0, gErrors.join(" | "));
  await gctx.close();
  console.log("\n== impression de la Direction générale sans JavaScript");
  const nctx = await b.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } });
  const q = await nctx.newPage();
  await q.goto(`${BASE}/carte/rapports/direction-generale`);
  const dg = await q.pdf({ preferCSSPageSize: true });
  const dgFile = join(dir, "direction-generale-ssr.pdf");
  writeFileSync(dgFile, dg);
  const d = pdfPages(dg);
  check("sans JavaScript : Direction générale en une page lettre", dg.subarray(0, 4).toString() === "%PDF" && d.pages === 1 && d.boxes.every((x) => x === "0 0 612 792"), `${d.pages} page(s), ${JSON.stringify([...new Set(d.boxes)])}`);
  if (POPPLER) {
    const dgPeriod = (await q.locator(".rp-period").innerText()).trim();
    const t = pdfTexts(dgFile, d.pages)[0].replace(/\s+/g, " ");
    const clear = footerClear(dgFile, mkdtempSync(join(dir, "ssr-")), d.pages);
    check(
      "sans JavaScript : pied de page et période, barre du serveur absente, pied seul dans sa bande",
      t.includes(`${NON_OFFICIAL_LINE} · ${dgPeriod}`) && !t.includes("Vue d'ensemble") && clear.every((x) => x === ""),
      clear.join(" | "),
    );
  }
  await nctx.close();
}

/**
 * Routes : `/` est l'accueil (?mode transmis aux liens des cinq vues 3D), un environnement inconnu
 * répond 404, les cinq environnements répondent 200 (rendus à la demande : la mise en page racine est
 * dynamique) ; les données de référence (zonage, rôle, rinçage) se gardent un jour en cache.
 */
async function routes() {
  console.log("\n== routes");
  const root = await fetch(`${BASE}/?mode=hic`, { redirect: "manual" });
  const html = await root.text();
  const envs = ["aqueduc", "deneigement", "collecte", "zonage", "evaluation"];
  check(
    "/ → 200 (accueil), ?mode=hic transmis aux liens des cinq vues 3D",
    root.status === 200 && envs.every((e) => html.includes(`href="/carte/${e}?mode=hic"`)),
    `${root.status} ${envs.filter((e) => !html.includes(`href="/carte/${e}?mode=hic"`)).join(" ")}`,
  );
  const unknown = await fetch(`${BASE}/carte/inconnu`, { redirect: "manual" });
  check("/carte/inconnu → 404", unknown.status === 404, String(unknown.status));
  for (const env of ["collecte", "zonage", "evaluation"]) {
    const res = await fetch(`${BASE}/carte/${env}`, { redirect: "manual" });
    check(`/carte/${env} (environnement actif) → 200, sans redirection`, res.status === 200 && !res.headers.get("location"), `${res.status} ${res.headers.get("location") ?? ""}`);
  }
  for (const api of ["/api/zonage/zones", "/api/zonage/construit", "/api/evaluation/unites", "/api/evaluation/recherche", "/api/aqueduc/rincage"]) {
    const res = await fetch(`${BASE}${api}`);
    const cache = res.headers.get("cache-control") ?? "";
    const json = await res.json().then(() => true).catch(() => false);
    check(`${api} → 200, JSON, cache-control « max-age=86400 »`, res.status === 200 && json && /(^|[\s,])max-age=86400(,|$)/.test(cache), `${res.status} « ${cache} »`);
  }
  for (const path of ["/carte/rapports", ...DIRECTION_IDS.map((d) => `/carte/rapports/${d}`)]) {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    check(`${path} → 200`, res.status === 200, String(res.status));
  }
  for (const path of ["/carte/rapports/inconnu", "/carte/rapports/aqueduc"]) {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    check(`${path} → 404`, res.status === 404, String(res.status));
  }
  const aq = await fetch(`${BASE}/api/rapports/aqueduc?t=${Date.now()}`);
  const aqBody = (await aq.json().catch(() => null)) as { sectors?: unknown[] } | null;
  check("/api/rapports/aqueduc?t=<maintenant> → 200, 10 secteurs", aq.status === 200 && aqBody?.sectors?.length === 10, `${aq.status} ${aqBody?.sectors?.length}`);
  const aqBad = await fetch(`${BASE}/api/rapports/aqueduc?t=abc`);
  check("/api/rapports/aqueduc?t=abc → 400", aqBad.status === 400, String(aqBad.status));
  const resume = await fetch(`${BASE}/api/collecte/resume`);
  const body = (await resume.json().catch(() => null)) as { daySets?: unknown[] } | null;
  check("/api/collecte/resume → 200, résumé des 15 jeux de secteurs", resume.status === 200 && body?.daySets?.length === 15, `${resume.status} ${body?.daySets?.length}`);
}

/**
 * 390 px, avec ou sans JavaScript : la vue de l'aqueduc sans défilement horizontal ; puis le rapport
 * des Travaux publics, qui défile jusqu'à ses limites sans déborder, ses tableaux défilant dans leur
 * `.rp-table-wrap`.
 */
async function narrow(b: Browser, js: boolean) {
  console.log(`\n== 390 px ${js ? "avec" : "sans"} JavaScript`);
  const ctx = await b.newContext({ javaScriptEnabled: js, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}`);
  if (js) {
    await p.waitForFunction(() => (window as any).__aqueduc, null, { timeout: 30_000 });
    await pin(p);
    await p.waitForTimeout(800);
  }
  const w = await p.evaluate(() => document.documentElement.scrollWidth);
  check("aucun défilement horizontal (scrollWidth = 390)", w === 390, `scrollWidth ${w}`);
  if (js) {
    // fiche ouverte sur un téléphone : l'attribution (dépliée au départ) reste lisible
    await p.evaluate(() => (window as any).__aqueduc.store.setState({ selection: { kind: "segment", id: "13C1949" } }));
    await p.waitForTimeout(600);
    await attributionClear(p, "390 px, fiche ouverte");
  }

  // le rapport des Travaux publics à 390 px : vivant (par « Rapports » dans la barre, sans rechargement)
  // ou rendu par le serveur ; il défile, la page ne déborde pas, les tableaux défilent dans leur cadre
  if (js) {
    await p.evaluate(() => (window as any).__aqueduc.store.setState({ selection: null }));
    const bar = p.locator(".aq-app .aq-bar").getByRole("link", { name: "Rapports", exact: true });
    if (await bar.isVisible()) await openReportLive(p, "travaux-publics", null);
    else await p.goto(`${BASE}/carte/rapports/travaux-publics`);
    await p.waitForFunction(() => document.querySelectorAll('.rp-screen [data-table="secteurs-aqueduc"] tbody tr').length === 10, null, { timeout: 20_000 }).catch(() => {});
  } else await p.goto(`${BASE}/carte/rapports/travaux-publics`);
  const root = js ? ".rp-screen " : "";
  const r = await p.evaluate((root) => {
    const last = document.querySelector<HTMLElement>(`${root}.rp-limits`);
    if (!last) return null;
    const below = last.getBoundingClientRect().top >= innerHeight;
    last.scrollIntoView({ block: "end" });
    const q = last.getBoundingClientRect();
    const wraps = [...document.querySelectorAll<HTMLElement>(`${root}.rp-table-wrap`)].map((w) => {
      const overflow = getComputedStyle(w).overflowX;
      w.scrollLeft = 60;
      const moved = w.scrollLeft;
      w.scrollLeft = 0;
      const b = w.getBoundingClientRect();
      return { overflow, wide: w.scrollWidth > w.clientWidth + 1, moved, left: Math.round(b.left), right: Math.round(b.right) };
    });
    // le rapport vivant défile dans son propre cadre (.rp-screen, overflow: auto) : un débordement y
    // resterait caché à documentElement ; il doit tenir dans sa largeur, lui aussi
    const screen = document.querySelector<HTMLElement>(".rp-screen");
    const tables = [...document.querySelectorAll<HTMLElement>(`${root}.rp-table`)];
    return {
      below,
      reached: q.top >= 0 && q.top < innerHeight,
      sw: document.documentElement.scrollWidth,
      vw: innerWidth,
      screen: screen ? { sw: screen.scrollWidth, cw: screen.clientWidth } : null,
      unwrapped: tables.filter((t) => t.parentElement?.className !== "rp-table-wrap").length,
      wraps,
    };
  }, root);
  check(
    `rapport des Travaux publics à 390 px (${js ? "vivant" : "serveur"}) : il défile jusqu'aux limites, sans défilement horizontal de la page (scrollWidth = 390)${js ? " ni de son cadre .rp-screen (scrollWidth ≤ clientWidth)" : ""}`,
    !!r && r.below && r.reached && r.sw === 390 && (!js || (!!r.screen && r.screen.sw <= r.screen.cw)),
    JSON.stringify(r && { below: r.below, reached: r.reached, sw: r.sw, screen: r.screen }),
  );
  check(
    `rapport à 390 px (${js ? "vivant" : "serveur"}) : chaque tableau dans la fenêtre, dans son propre .rp-table-wrap qui défile (overflow-x auto) ; les tableaux larges y défilent`,
    !!r && r.unwrapped === 0 && r.wraps.length === 3 && r.wraps.every((w) => w.overflow === "auto" && w.left >= 0 && w.right <= 390 && (!w.wide || w.moved > 0)) && r.wraps.some((w) => w.wide),
    JSON.stringify(r?.wraps),
  );
  if (js) check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** M3 : si la carte ne peut pas démarrer (ici, réseau en 500), le résumé du serveur reste visible. */
async function startupError(b: Browser) {
  console.log(`\n== ${AQ} carte indisponible : le résumé du serveur reste lisible`);
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await ctx.route("**/api/aqueduc/network", (r) => r.fulfill({ status: 500, body: "" }));
  const p = await ctx.newPage();
  await p.goto(`${BASE}${AQ}?mode=classic`);
  const alert = p.locator(".aq-fatal[role=alert]");
  await alert.waitFor({ timeout: 45_000 }).catch(() => {});
  const text = (await alert.count()) ? await alert.innerText() : "";
  check("alerte « Le réseau n'a pas pu être chargé »", /Le réseau n'a pas pu être chargé/.test(text), text);
  const r = await p.evaluate(() => ({
    ssr: !!document.querySelector(".aq-ssr")?.checkVisibility(),
    bar: !!document.querySelector(".aq-ssr-bar")?.checkVisibility(),
    app: document.querySelectorAll(".aq-app").length,
    flag: document.documentElement.dataset.aq ?? "",
  }));
  check("résumé et barre du serveur visibles, pas d'application qui les recouvre", r.ssr && r.bar && r.app === 0 && r.flag === "", JSON.stringify(r));
  await ctx.close();
}

/** I2 : `/` sans ?mode s'ouvre en HTML-in-Canvas quand l'API est présente */
async function defaultMode(b: Browser) {
  console.log(`\n== ${AQ} sans ?mode, API présente`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}`);
  await p.waitForFunction(() => (window as any).__aqueduc, null, { timeout: 45_000 });
  await pin(p);
  await p.waitForFunction(() => (window as any).__hicMap?.layer, null, { timeout: 15_000 }).catch(() => {});
  const st = await p.evaluate(() => {
    const s = (window as any).__aqueduc.territoire.getState();
    return { mode: s.mode, api: s.api, fallback: s.fallback, hic: !!(window as any).__hicMap?.layer, url: location.search };
  });
  check(`${AQ} sans ?mode : mode HTML-in-Canvas, API détectée`, st.mode === "hic" && st.api !== "absente" && st.hic && st.fallback === "", JSON.stringify(st));
  check("bouton « HTML-in-Canvas » enfoncé", (await p.getByRole("button", { name: "HTML-in-Canvas", exact: true }).getAttribute("aria-pressed")) === "true");
  check("URL inchangée (pas de ?mode ajouté)", st.url === "", st.url);
  check("aucune erreur console (/ sans ?mode)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** État de la scène persistante : identité de la carte et du canvas, couches et surfaces de l'aqueduc. */
async function sceneState(p: Page) {
  return p.evaluate(() => {
    const w = window as any;
    const map = w.__territoire.map;
    const canvas = map.getCanvas() as HTMLCanvasElement;
    const style = map.getStyle();
    return {
      env: w.__territoire.env as string | null,
      sameMap: map === w.__mapRef,
      id: map.__id as number,
      sameCanvas: canvas === w.__canvasRef,
      canvases: document.querySelectorAll(".aq-map canvas").length,
      aqLayers: style.layers.filter((l: { id: string }) => l.id.startsWith("aq-")).map((l: { id: string }) => l.id) as string[],
      aqSources: Object.keys(style.sources).filter((k) => k.startsWith("aq-")),
      pipes: !!map.getLayer("aq-pipes"),
      hicLayer: !!map.getLayer("hic-panels"),
      surfaces: canvas.querySelectorAll("[data-panel]").length,
      layoutsubtree: canvas.hasAttribute("layoutsubtree"),
      markers: document.querySelectorAll(".maplibregl-marker").length,
      aqueducApi: !!w.__aqueduc,
      noReload: w.__noReload === true,
      streams: w.__openStreams ? w.__openStreams.size : -1,
      hicGlobal: !!w.__hicMap,
      attribution: document.querySelector(".maplibregl-ctrl-attrib")?.textContent ?? "",
      panelKeys: [...canvas.querySelectorAll<HTMLElement>("[data-panel]")].map((e) => e.dataset.panel ?? "").sort(),
      dnLayers: style.layers.filter((l: { id: string }) => l.id.startsWith("dn-")).map((l: { id: string }) => l.id) as string[],
      dnSources: Object.keys(style.sources).filter((k) => k.startsWith("dn-")),
      snowApi: !!w.__territoire.snow,
    };
  });
}

/**
 * Scène persistante : passer de l'aqueduc au déneigement par le sélecteur (clic) change l'URL sans
 * recharger la page, garde la même carte et le même canvas, et démonte l'aqueduc sans fuite ; le
 * retour remonte ses couches et ses surfaces. Les cinq environnements sont actifs : Zonage →
 * Évaluation → Aqueduc au sélecteur ne laisse aucune couche zn-* ou ev-*, ni surface d'un autre.
 * Puis rapport → Zonage → rapport → Évaluation (« Ouvrir … » après chaque figure) : ni couche rp-
 * ni surface rp:, et les surfaces du module reviennent.
 */
async function envSwitch(b: Browser) {
  console.log(`\n== ${AQ}?mode=hic → Déneigement → Aqueduc → Zonage → Évaluation → Aqueduc (sélecteur, scène persistante)`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  // flux SSE ouverts (window.__openStreams) : le démontage de l'aqueduc doit les fermer
  await ctx.addInitScript(`{
    const ES = window.EventSource;
    const open = new Set();
    window.__openStreams = open;
    window.EventSource = class extends ES {
      constructor(u, o) { super(u, o); open.add(this); }
      close() { open.delete(this); super.close(); }
    };
  }`);
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=hic`);
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__hicMap?.layer, null, { timeout: 45_000 });
  await pin(p);
  const active = await p
    .waitForFunction(() => (window as any).__territoire.store.getState().api === "active", null, { timeout: 25_000 })
    .then(() => true)
    .catch(() => false);
  const st0 = await p.evaluate(() => {
    const w = window as any;
    w.__mapRef = w.__territoire.map;
    w.__canvasRef = w.__territoire.map.getCanvas();
    w.__noReload = true;
    const s = w.__territoire.store.getState();
    return { mode: s.mode, api: s.api, env: w.__territoire.env };
  });
  check("/carte/aqueduc?mode=hic : mode HTML-in-Canvas, API active, environnement « aqueduc »", active && st0.mode === "hic" && st0.api === "active" && st0.env === "aqueduc", JSON.stringify(st0));
  const before = await sceneState(p);
  check("aqueduc monté : couches aq-pipes et surfaces dans le canvas", before.pipes && before.hicLayer && before.surfaces > 0 && before.aqueducApi, `${before.aqLayers.length} couches, ${before.surfaces} surfaces`);

  // sélecteur : fenêtre des 5 environnements, tous actifs ; clavier
  const opener = p.locator(".tr-switcher-btn");
  await opener.click();
  const dlg = p.getByRole("dialog", { name: "Changer d'environnement" });
  await dlg.waitFor({ timeout: 5_000 }).catch(() => {});
  const items = await dlg.locator(".tr-env").evaluateAll((els) => els.map((e) => ({ t: e.querySelector("b")?.textContent ?? "", off: e.getAttribute("aria-disabled") === "true", soon: e.textContent?.includes("À venir") ?? false, cur: e.getAttribute("aria-current") })));
  check(
    "sélecteur : 5 environnements dans l'ordre, Aqueduc courant, tous actifs (aucun « À venir »)",
    items.map((i) => i.t).join("|") === "Aqueduc|Déneigement|Collecte|Zonage|Évaluation foncière" && items[0].cur === "page" && items.every((i) => !i.off && !i.soon),
    JSON.stringify(items),
  );
  if (process.env.SHOT_SWITCHER) {
    await p.waitForTimeout(2500);
    await p.screenshot({ path: process.env.SHOT_SWITCHER });
    console.log(`capture : ${process.env.SHOT_SWITCHER}`);
  }
  check("focus sur l'environnement courant à l'ouverture", await p.evaluate(() => document.activeElement?.getAttribute("aria-current") === "page"));
  await p.keyboard.press("ArrowDown");
  check("flèche bas : focus sur Déneigement", (await p.evaluate(() => document.activeElement?.querySelector("b")?.textContent)) === "Déneigement");
  await p.keyboard.press("Escape");
  check("Échap : fenêtre refermée, focus rendu au bouton", (await dlg.count()) === 0 && (await p.evaluate(() => !!document.activeElement?.classList.contains("tr-switcher-btn"))));
  // vers le déneigement, au clic
  await opener.click();
  await dlg.getByRole("button", { name: /Déneigement/ }).click();
  const moved = await p.waitForURL("**/carte/deneigement**", { timeout: 10_000 }).then(() => true).catch(() => false);
  await p.waitForFunction(() => (window as any).__territoire.env === "deneigement", null, { timeout: 10_000 }).catch(() => {});
  const panel = p.locator(".tr-envpanel h2", { hasText: "Déneigement" });
  await panel.waitFor({ timeout: 10_000 }).catch(() => {});
  const after = await sceneState(p);
  check("URL /carte/deneigement, sans rechargement de la page", moved && after.noReload && new URL(p.url()).pathname === "/carte/deneigement", p.url());
  check("même carte (même objet, même __id) et même canvas", after.sameMap && after.id === before.id && after.sameCanvas && after.canvases === 1, `__id ${before.id} → ${after.id}, ${after.canvases} canvas`);
  check("couches de l'aqueduc retirées (aq-pipes absente, aucune couche ni source aq-*)", !after.pipes && after.aqLayers.length === 0 && after.aqSources.length === 0, `${after.aqLayers.join(" ")} ${after.aqSources.join(" ")}`);
  check("surfaces de l'aqueduc démontées, API de l'aqueduc retirée ; seuls les marquages des zones A, B, C dans le canvas", after.panelKeys.join(" ") === "zone:A zone:B zone:C" && after.markers === 0 && !after.aqueducApi, JSON.stringify({ keys: after.panelKeys, markers: after.markers, api: after.aqueducApi }));
  check("déneigement monté : couches dn-zone-fill, dn-zone-line, dn-lights, pilotage __territoire.snow", ["dn-zone-fill", "dn-zone-line", "dn-lights"].every((id) => after.dnLayers.includes(id)) && after.dnSources.length === 2 && after.snowApi, `${after.dnLayers.join(" ")} · ${after.dnSources.join(" ")}`);
  check("flux des capteurs fermé (aucun EventSource ouvert)", before.streams === 1 && after.streams === 0, `${before.streams} → ${after.streams}`);
  check("panneau « Déneigement », barre à jour", (await panel.count()) === 1 && (await p.locator(".tr-crumb").innerText()).includes("Déneigement"));
  check("attribution du déneigement (zones), plus celle des conduites", /Zones de stationnement de nuit/.test(after.attribution) && !/Conduites/.test(after.attribution) && /OpenFreeMap/.test(after.attribution), after.attribution.slice(0, 120));
  const cam = await p.evaluate(() => (window as any).__territoire.map.getZoom());
  check("caméra au cadrage du déneigement (vue large)", cam < 13, `zoom ${cam.toFixed(2)}`);

  // retour à l'aqueduc
  await opener.click();
  await dlg.getByRole("button", { name: /Aqueduc/ }).click();
  await p.waitForURL(`**${AQ}**`, { timeout: 10_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__territoire.map.getLayer("aq-pipes"), null, { timeout: 20_000 }).catch(() => {});
  const back = await p
    .waitForFunction(() => {
      const L = (window as any).__hicMap?.layer;
      return L && [...L.panels.keys()].some((k: string) => k.startsWith("sector:"));
    }, null, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  const again = await sceneState(p);
  check("retour à l'aqueduc : mêmes carte et canvas, couches, surfaces et flux revenus", again.sameMap && again.sameCanvas && again.pipes && again.hicLayer && back && again.aqueducApi && again.noReload && again.streams === 1, JSON.stringify({ pipes: again.pipes, hic: again.hicLayer, surfaces: again.surfaces, streams: again.streams }));
  check("déneigement démonté sans fuite : aucune couche ni source dn-*, aucun marquage zone:*, __territoire.snow retiré", again.dnLayers.length === 0 && again.dnSources.length === 0 && !again.panelKeys.some((k) => k.startsWith("zone:")) && !again.snowApi, JSON.stringify({ layers: again.dnLayers, sources: again.dnSources, keys: again.panelKeys.filter((k) => k.startsWith("zone:")), snow: again.snowApi }));

  // recherche depuis un autre environnement : le résultat y ramène et ouvre sa fiche (focus)
  await opener.click();
  await dlg.getByRole("button", { name: /Déneigement/ }).click();
  await p.waitForURL("**/carte/deneigement**", { timeout: 10_000 }).catch(() => {});
  await p.locator(".tr-envpanel h2", { hasText: "Déneigement" }).waitFor({ timeout: 10_000 }).catch(() => {});
  await p.locator(".aq-search input").fill("P-01");
  const option = await p.locator(".tr-search-list [role=option]").first().innerText().catch(() => "");
  check("recherche « P-01 » depuis le déneigement : capteur de l'aqueduc proposé", /P-01/.test(option) && /Aqueduc/.test(option), option.replace(/\n/g, " "));
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.waitForURL(`**${AQ}**`, { timeout: 10_000 }).catch(() => {});
  const found = await p.locator("[data-testid=inspector]").innerText({ timeout: 15_000 }).catch(() => "");
  const sel = await p.evaluate(() => ({ sel: (window as any).__aqueduc?.store.getState().selection, focus: (window as any).__territoire.store.getState().focus, same: (window as any).__territoire.map === (window as any).__mapRef }));
  check("→ /carte/aqueduc, même carte, fiche du capteur P-01 ouverte, focus consommé", new URL(p.url()).pathname === AQ && sel.same && found.includes("P-01") && sel.sel?.id === "P-01" && sel.focus === null, `${p.url()} ${JSON.stringify(sel)}`);

  // Zonage → Évaluation → Aqueduc au sélecteur : chaque clic mène à sa vue (URL, module monté, sans
  // rechargement) ; au retour, rien du Zonage ni de l'Évaluation ne reste
  const viaSwitcher = async (name: RegExp, path: string, ready: string) => {
    await opener.click();
    await dlg.getByRole("button", { name }).click();
    const url = await p.waitForURL(`**${path}**`, { timeout: 10_000 }).then(() => true).catch(() => false);
    const mounted = await p.waitForFunction(ready, null, { timeout: 45_000 }).then(() => true).catch(() => false);
    const st = await sceneState(p);
    return { url: url && new URL(p.url()).pathname === path, mounted, st };
  };
  const zn = await viaSwitcher(/Zonage/, "/carte/zonage", "!!(window.__territoire.zonage && window.__territoire.map.getLayer('zn-fill'))");
  check(
    "clic sur « Zonage » : URL /carte/zonage, Zonage monté (zn-fill, pilotage), même carte, sans rechargement, aqueduc démonté",
    zn.url && zn.mounted && zn.st.sameMap && zn.st.sameCanvas && zn.st.noReload && zn.st.env === "zonage" && zn.st.aqLayers.length === 0 && !zn.st.aqueducApi,
    JSON.stringify({ url: p.url(), mounted: zn.mounted, env: zn.st.env, aq: zn.st.aqLayers.length }),
  );
  // au Zonage, une adresse cherchée : sa zone sélectionnée, l'épingle et les codes au sol zn:* sont là
  // avant de partir (sinon « rien ne reste » ne prouverait rien)
  const place = await addressPlace(564, "rue des Forges");
  await p.locator(".aq-search input").fill("564 des Forges");
  const znHit = p.locator('[role="option"]', { has: p.locator(".tr-hit-l", { hasText: /^564 rue des Forges$/ }) }).first();
  await znHit.waitFor({ timeout: 15_000 }).catch(() => {});
  await znHit.click().catch(() => {});
  const znShown = await p
    .waitForFunction(
      (zone) => {
        const L = (window as any).__hicMap?.layer;
        const keys: string[] = L ? [...L.panels.keys()] : [];
        return (window as any).__territoire.zonage?.selected() === zone && !!document.querySelector(".zn-pin") && keys.some((k) => k.startsWith("zn:") && L.panels.get(k)?.tex);
      },
      place?.zone ?? "",
      { timeout: 20_000 },
    )
    .then(() => true)
    .catch(() => false);
  const znKeys = (await sceneState(p)).panelKeys.filter((k) => k.startsWith("zn:"));
  check(
    `Zonage, « 564 des Forges » : zone ${place?.zone} sélectionnée, épingle .zn-pin, codes au sol zn:* capturés (avant de partir)`,
    !!place && znShown && znKeys.length > 0,
    JSON.stringify({ place, znShown, zn: znKeys.length }),
  );
  const ev = await viaSwitcher(/Évaluation/, "/carte/evaluation", "!!(window.__territoire.evaluation && window.__territoire.map.getLayer('ev-units'))");
  const evLeft = await p.evaluate(() => ({ layers: (window as any).__territoire.map.getStyle().layers.filter((l: { id: string }) => l.id.startsWith("zn-")).length, pins: document.querySelectorAll(".zn-pin, .zn-flat").length }));
  check(
    "clic sur « Évaluation foncière » : URL /carte/evaluation, Évaluation montée (ev-units, pilotage), même carte, sans rechargement, aucune couche zn-*, ni code au sol ni épingle du Zonage",
    ev.url && ev.mounted && ev.st.sameMap && ev.st.noReload && ev.st.env === "evaluation" && evLeft.layers === 0 && evLeft.pins === 0 && !ev.st.panelKeys.some((k) => k.startsWith("zn:")),
    JSON.stringify({ url: p.url(), mounted: ev.mounted, env: ev.st.env, zn: evLeft }),
  );
  // l'unité du lieu gardé sélectionnée : sa valeur posée dans la scène (ev-value:*) avant de partir
  const evShown = await p
    .waitForFunction((mat) => (window as any).__territoire.evaluation?.selected() === mat && !!(window as any).__hicMap?.layer?.panels.get(`ev-value:${mat}`)?.tex, place?.mat ?? "", { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  check(`Évaluation : unité ${place?.mat} du lieu gardé sélectionnée, valeur ev-value:* capturée (avant de partir)`, evShown, JSON.stringify((await sceneState(p)).panelKeys.filter((k) => k.startsWith("ev-"))));
  const aq = await viaSwitcher(/Aqueduc/, AQ, "!!(window.__aqueduc && window.__territoire.map.getLayer('aq-pipes'))");
  const sectorsBack = await p
    .waitForFunction(() => [...((window as any).__hicMap?.layer?.panels.keys() ?? [])].some((k: string) => k.startsWith("sector:")), null, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  const rest = await p.evaluate(() => {
    const w = window as any;
    const style = w.__territoire.map.getStyle();
    const L = w.__hicMap?.layer;
    // surfaces de l'aqueduc (SURFACE_SIZE de scene/marks.ts) : toute autre clé vient d'un autre environnement
    const own = ["sector", "incident", "sensor", "cut", "crew", "valve", "hydrant"];
    const keys = [...(L ? L.panels.keys() : []), ...[...document.querySelectorAll<HTMLElement>("[data-panel]")].map((e) => e.dataset.panel ?? "")] as string[];
    return {
      layers: style.layers.map((l: { id: string }) => l.id).filter((id: string) => /^(zn|ev|dn|cl)-/.test(id)),
      sources: Object.keys(style.sources).filter((k) => /^(zn|ev|dn|cl)-/.test(k)),
      foreign: [...new Set(keys.filter((k) => !own.includes(k.slice(0, k.indexOf(":")))))],
      sectors: keys.filter((k) => k.startsWith("sector:")).length,
      markers: document.querySelectorAll(".zn-pin, .zn-flat, .ev-pin").length,
      apis: ["zonage", "evaluation", "snow"].filter((k) => !!w.__territoire[k]),
    };
  });
  check(
    "retour à l'Aqueduc (après Zonage → Évaluation) : aucune couche ni source zn-* ou ev-*, aucune surface ni marqueur d'un autre environnement, pilotages retirés ; l'aqueduc revenu (surfaces sector:* présentes)",
    aq.url && aq.mounted && aq.st.pipes && aq.st.sameMap && aq.st.noReload && sectorsBack && rest.sectors > 0 && rest.layers.length === 0 && rest.sources.length === 0 && rest.foreign.length === 0 && rest.markers === 0 && rest.apis.length === 0,
    JSON.stringify({ ...rest, sectorsBack }),
  );

  // rapport → Zonage → rapport → Évaluation, par « Ouvrir … » de la barre d'actions : après chaque
  // figure, ni couche rp- ni surface de figure (rp:) ; les surfaces du module reviennent (codes au
  // sol zn:* du Zonage, valeur ev-value:* de l'unité du lieu gardé)
  const leftovers = () =>
    p.evaluate(() => {
      const w = window as any;
      const L = w.__hicMap?.layer;
      const keys = [...(L ? L.panels.keys() : []), ...[...document.querySelectorAll<HTMLElement>("[data-panel]")].map((e) => e.dataset.panel ?? "")] as string[];
      return {
        rp: (w.__territoire.map.getStyle().layers as { id: string }[]).map((l) => l.id).filter((id) => /^(rp|aq|zn|ev)-/.test(id)),
        surfaces: [...new Set(keys.filter((k) => k.startsWith("rp:")))],
        screens: document.querySelectorAll(".rp-screen").length,
        keys: [...new Set(keys)],
      };
    });
  const viaReport = async (direction: string, open: RegExp, ready: (arg: string) => unknown, arg: string) => {
    await openReportLive(p, direction, "hic");
    const f = await figureSettled(p);
    await p.locator(".rp-screen .rp-actions a", { hasText: open }).click({ timeout: 10_000 }).catch(() => {});
    const mounted = await p.waitForFunction(ready, arg, { timeout: 45_000 }).then(() => true).catch(() => false);
    return { f, mounted, left: await leftovers() };
  };
  const toZn = await viaReport(
    "amenagement",
    /^Ouvrir Zonage$/,
    (zone) => {
      const w = window as any;
      const L = w.__hicMap?.layer;
      const keys: string[] = L ? [...L.panels.keys()] : [];
      return !document.querySelector(".rp-screen") && w.__territoire.zonage?.selected() === zone && !!document.querySelector(".zn-pin") && keys.some((k) => k.startsWith("zn:") && L.panels.get(k)?.tex);
    },
    place?.zone ?? "",
  );
  check(
    "rapport de l'Aménagement (figure prise) → « Ouvrir Zonage » : aucune couche rp-, aq-, ev-, aucune surface rp: ; la zone du lieu gardé sélectionnée (épingle), des codes au sol zn:* capturés",
    toZn.f.status === "ready" && toZn.mounted && toZn.left.screens === 0 && toZn.left.rp.every((id) => id.startsWith("zn-")) && toZn.left.surfaces.length === 0 && toZn.left.keys.some((k) => k.startsWith("zn:")),
    JSON.stringify({ figure: toZn.f.status, mounted: toZn.mounted, layers: toZn.left.rp.filter((id) => !id.startsWith("zn-")), surfaces: toZn.left.surfaces, zn: toZn.left.keys.filter((k) => k.startsWith("zn:")).length }),
  );
  const toEv = await viaReport(
    "evaluation-finances",
    /^Ouvrir Évaluation foncière$/,
    (mat) => {
      const w = window as any;
      return !document.querySelector(".rp-screen") && w.__territoire.evaluation?.selected() === mat && w.__territoire.map.getLayer("ev-units") && !!w.__hicMap?.layer?.panels.get(`ev-value:${mat}`)?.tex;
    },
    place?.mat ?? "",
  );
  check(
    "rapport de l'Évaluation et finances (figure prise) → « Ouvrir Évaluation foncière » : aucune couche rp-, zn-, aq-, aucune surface rp: ni zn: ; la valeur ev-value:* de l'unité du lieu gardé capturée",
    toEv.f.status === "ready" && toEv.mounted && toEv.left.screens === 0 && toEv.left.rp.every((id) => id.startsWith("ev-")) && toEv.left.surfaces.length === 0 && !toEv.left.keys.some((k) => k.startsWith("zn:")) && toEv.left.keys.includes(`ev-value:${place?.mat}`),
    JSON.stringify({ figure: toEv.f.status, mounted: toEv.mounted, layers: toEv.left.rp.filter((id) => !id.startsWith("ev-")), surfaces: toEv.left.surfaces, keys: toEv.left.keys }),
  );
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** Étiquettes de capteurs affichées (DOM ou surfaces) : identifiant, type et statut courant. */
async function shownTags(p: Page) {
  return p.evaluate(() => {
    const { store, net } = (window as any).__aqueduc;
    const st = store.getState();
    return [...document.querySelectorAll<HTMLElement>("[data-sensor]")].map((e) => {
      const s = net.sensorById.get(e.dataset.sensor);
      return { id: s.id as string, kind: s.kind as string, st: (st.live.readings[s.idx]?.[1] ?? 0) as number, values: e.querySelectorAll(".aq-num").length };
    });
  });
}
/**
 * Étiquettes une fois stabilisées : juste après `pin`, le choix des étiquettes peut encore refléter
 * l'heure réelle d'avant (après 14 h, un capteur de qualité en attention), le temps d'un rendu. On
 * attend au plus 3 s qu'elles soient pertinentes, puis on rend le dernier état (le contrôle échoue).
 */
async function settledTags(p: Page, kinds: string[]) {
  let tags = await shownTags(p);
  for (let i = 0; i < 12 && !relevant(tags, kinds); i++) {
    await p.waitForTimeout(250);
    tags = await shownTags(p);
  }
  return tags;
}
/** Règle R13 : au plus 8 étiquettes, une valeur chacune, toutes pertinentes pour la couche (ou en attention / alerte). */
function relevant(tags: Awaited<ReturnType<typeof shownTags>>, kinds: string[]) {
  return tags.length <= 8 && tags.every((t) => t.values === 1 && (kinds.includes(t.kind) || t.st > 0));
}

/** Point de l'écran sur la conduite `id`, non couvert par une étiquette DOM. */
async function pointOnPipe(p: Page, id: string) {
  return p.evaluate(async (id) => {
    const { map, net } = (window as any).__aqueduc;
    const f = net.data.segments.features[net.segById.get(id)];
    const c: [number, number][] = f.geometry.coordinates;
    map.jumpTo({ center: c[Math.floor(c.length / 2)], zoom: 18.2, pitch: 45 });
    await new Promise((r) => map.once("idle", r));
    const canvas = map.getCanvas() as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    for (let k = 1; k < c.length; k++)
      for (const u of [0.5, 0.3, 0.7, 0.15, 0.85]) {
        const pt = map.project([c[k - 1][0] + (c[k][0] - c[k - 1][0]) * u, c[k - 1][1] + (c[k][1] - c[k - 1][1]) * u]);
        const hit = map.queryRenderedFeatures([pt.x, pt.y], { layers: ["aq-pipes", "aq-sensors"] })[0];
        const el = document.elementFromPoint(box.left + pt.x, box.top + pt.y);
        if (hit?.layer.id === "aq-pipes" && hit.properties.id === id && el === canvas) return { x: box.left + pt.x, y: box.top + pt.y };
      }
    return null;
  }, id);
}

async function classic(b: Browser) {
  console.log(`\n== ${AQ} avec JavaScript, mode classique`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=classic`);
  await p.waitForFunction(() => (window as any).__aqueduc, null, { timeout: 45_000 });
  await pin(p);
  check("vue SSR masquée une fois l'application montée", !(await p.locator(".aq-ssr").isVisible()));
  const st = await p.evaluate(() => (window as any).__aqueduc.territoire.getState().mode);
  check("mode classique", st === "classic", st);
  await p.waitForFunction(() => (window as any).__aqueduc.store.getState().live.t > 0, null, { timeout: 15_000 });
  const live = await p.evaluate(() => {
    const { store, net } = (window as any).__aqueduc;
    const s = store.getState();
    return { readings: s.live.readings.length, pressure: s.live.pressure.length, demo: net.data.demoSegments.length, sensors: net.data.sensors.length };
  });
  check("flux SSE : lectures de tous les capteurs", live.readings === live.sensors, JSON.stringify(live));
  check("flux SSE : pression alignée sur demoSegments", live.pressure === live.demo && live.demo > 0);
  const tags = await settledTags(p, ["pression", "debit", "reservoir"]);
  check("étiquettes DOM : couche Pression, 8 au plus, une valeur chacune", tags.length > 0 && relevant(tags, ["pression", "debit", "reservoir"]), tags.map((t) => t.id).join(" "));
  await p.evaluate(() => (window as any).__aqueduc.store.setState({ layer: "age" }));
  // les statuts des étiquettes suivent le flux avec un léger retard : lancé après 14 h (heure réelle),
  // l'heure épinglée de midi remplace un réseau en bris, dont les alertes mettent ~1 s à retomber
  let ageTags = await shownTags(p);
  for (let i = 0; i < 12 && !ageTags.every((t) => t.st > 0); i++) {
    await p.waitForTimeout(250);
    ageTags = await shownTags(p);
  }
  check("couche Âge : seulement les capteurs en attention ou en alerte", ageTags.every((t) => t.st > 0), ageTags.map((t) => `${t.id}:${t.st}`).join(" ") || "aucune");
  await p.evaluate(() => (window as any).__aqueduc.store.setState({ layer: "pression" }));
  const sector = await p.locator(".aq-flat .aq-mark-sector", { hasText: "CENTRE-VILLE" }).innerText().catch(() => "");
  check("étiquette plate du secteur Centre-ville (un seul chiffre)", /adresses desservies/.test(sector) && (sector.match(/\d[\d\s]*/g) ?? []).length === 1, sector.replace(/\n/g, " "));
  check("pas de fiche sans sélection", (await p.locator("[data-testid=inspector]").count()) === 0);
  await p.waitForFunction(() => document.querySelector(".aq-tl-past")?.getAttribute("d")?.startsWith("M"), null, { timeout: 15_000 });
  check("frise : courbe de 24 h tracée", true);

  if (process.env.SHOT) {
    await p.evaluate(async () => {
      const { map } = (window as any).__aqueduc;
      await new Promise((r) => (map.loaded() ? r(null) : map.once("idle", r)));
    });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: process.env.SHOT });
    console.log(`capture : ${process.env.SHOT}`);
  }

  const pt = await pointOnPipe(p, "13C1949");
  check("13C1949 visible et cliquable", !!pt);
  if (pt) {
    await p.mouse.click(pt.x, pt.y);
    const insp = p.locator("[data-testid=inspector]");
    await insp.waitFor({ timeout: 5_000 }).catch(() => {});
    const text = (await insp.count()) ? await insp.innerText() : "";
    for (const s of ["13C1949", "300 mm", "Fonte grise", "1920"]) check(`fiche : « ${s} »`, text.includes(s));
    await attributionClear(p, "fiche ouverte (classique)");
    await p.keyboard.press("Escape");
    check("Échap ferme la fiche", (await insp.count()) === 0);
  }
  // recherche par identifiant de capteur : la fiche du capteur s'ouvre
  await p.locator(".aq-search input").fill("P-01");
  await p.keyboard.press("Enter");
  const found = await p.locator("[data-testid=inspector]").innerText({ timeout: 5_000 }).catch(() => "");
  check("recherche « P-01 » → fiche du capteur", found.includes("P-01") && found.includes("Seuil"), found.slice(0, 60).replace(/\n/g, " "));
  await p.keyboard.press("Escape");
  if (process.env.SHOT_SELECTED && pt) {
    await p.mouse.click(pt.x, pt.y);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: process.env.SHOT_SELECTED });
    console.log(`capture : ${process.env.SHOT_SELECTED}`);
  }
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** Page d'accueil en mode HTML-in-Canvas : secteurs et capteurs dans la scène, clics avec occlusion. */
async function homeHic(b: Browser) {
  console.log(`\n== ${AQ}?mode=hic (HTML-in-Canvas : secteurs et capteurs dans la scène)`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=hic`);
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__hicMap?.layer, null, { timeout: 45_000 });
  await pin(p);
  // toutes les surfaces montées capturées au moins une fois (8 au plus par paint)
  const captured = await p
    .waitForFunction(() => {
      const w = window as any;
      const s = w.__hicMap.stats();
      const panels = [...w.__hicMap.layer.panels.values()];
      return panels.length > 0 && panels.every((q: any) => q.tex) && s.verified >= 3;
    }, null, { timeout: 25_000 })
    .then(() => true)
    .catch(() => false);
  const r = await p.evaluate(() => {
    const w = window as any;
    const st = w.__aqueduc.territoire.getState();
    const stats = w.__hicMap.stats();
    const keys: string[] = [...w.__hicMap.layer.panels.keys()];
    const values = [...document.querySelectorAll('.maplibregl-canvas > [data-panel^="sensor:"]')].map((e) => e.querySelectorAll(".aq-num").length);
    return { mode: st.mode, fallback: st.fallback || stats.fallback || "", api: st.api, uploads: stats.uploads, verified: stats.verified, keys, values, markers: document.querySelectorAll(".maplibregl-marker").length };
  });
  const tags = await settledTags(p, ["pression", "debit", "reservoir"]);
  const sensors = (await p.evaluate(() => [...(window as any).__hicMap.layer.panels.keys()])).filter((k: string) => k.startsWith("sensor:")).length;
  check("surfaces montées : marquage du Centre-ville et étiquettes de capteurs", r.keys.includes("sector:centre-ville") && sensors > 0 && sensors === tags.length, `${r.keys.length} surfaces, ${sensors} étiquettes : ${tags.map((t) => t.id).join(" ")}`);
  check("étiquettes pertinentes (couche Pression, 8 au plus)", relevant(tags, ["pression", "debit", "reservoir"]));
  check("toutes les surfaces capturées, vérifiées par readPixels", captured && r.uploads >= r.keys.length && r.verified >= 3, `uploads ${r.uploads}, verified ${r.verified}`);
  check("pas de repli en mode classique", r.mode === "hic" && !r.fallback, r.fallback || r.mode);
  check("API marquée active après vérification", r.api === "active", r.api);
  check("une seule valeur par étiquette de capteur", r.values.length === sensors && r.values.every((n) => n === 1));
  check("aucun marqueur DOM du mode classique", r.markers === 0, String(r.markers));
  await p.waitForTimeout(1500);

  if (process.env.SHOT_HIC) {
    // après les premières captures : la puce de performance ne montre plus le coût du démarrage
    await p.waitForTimeout(4000);
    await p.screenshot({ path: process.env.SHOT_HIC });
    console.log(`capture : ${process.env.SHOT_HIC}`);
  }

  // clic sur une étiquette de capteur visible, qu'aucune autre surface ne recouvre
  const tag = await p.evaluate(() => {
    const L = (window as any).__hicMap.layer;
    const canvas = (window as any).__aqueduc.map.getCanvas() as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    const panels = [...L.panels.values()] as any[];
    for (const q of panels) {
      if (!q.key.startsWith("sensor:") || q.visible !== true || !q.proj) continue;
      const [x, y] = q.proj.project(q.w / 2, q.h / 2);
      if (x < 260 || x > box.width - 280 || y < 40 || y > box.height - 150) continue;
      const covered = panels.some((o) => {
        if (o === q || !o.proj) return false;
        const uv = o.proj.unproject(x, y);
        return uv && uv[0] >= 0 && uv[1] >= 0 && uv[0] <= o.w && uv[1] <= o.h;
      });
      if (!covered) return { key: q.key as string, x: box.left + x, y: box.top + y };
    }
    return null;
  });
  check("une étiquette de capteur visible et dégagée", !!tag);
  if (tag) {
    await p.mouse.move(tag.x, tag.y);
    await p.waitForTimeout(800);
    await p.mouse.click(tag.x, tag.y);
    const id = tag.key.slice("sensor:".length);
    const text = await p.locator("[data-testid=inspector]").innerText({ timeout: 5_000 }).catch(() => "");
    check(`clic sur l'étiquette ${id} → fiche du capteur`, text.includes(id) && text.includes("Seuil"), text.slice(0, 60).replace(/\n/g, " "));
    await p.keyboard.press("Escape");
  }

  // Points du marquage du Centre-ville sur un glyphe opaque : texels lus dans la texture capturée
  // (le shader écarte les texels transparents, qui seraient « masqués » quoi qu'il arrive).
  // « masqué » : un bâtiment au point et à ±6 px ; « dégagé » : aucun bâtiment à ±10 px.
  const glyphs = await p.evaluate(() => {
    const { map } = (window as any).__aqueduc;
    const L = (window as any).__hicMap.layer;
    const q = L.panels.get("sector:centre-ville");
    const canvas = map.getCanvas() as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    if (!q?.proj || !q.tex) return null;
    const gl = map.painter.context.gl as WebGL2RenderingContext;
    const scale = canvas.width / canvas.clientWidth;
    const tw = Math.ceil(q.w * scale);
    const th = Math.ceil(q.h * scale);
    const prev = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, q.tex, 0);
    const px = new Uint8Array(tw * th * 4);
    gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
    gl.deleteFramebuffer(fb);
    let hidden: { x: number; y: number } | null = null;
    let open: { x: number; y: number } | null = null;
    let opaque = 0;
    for (let v = 3; v < q.h - 3; v += 2)
      for (let u = 3; u < q.w - 3; u += 2) {
        // glyphe plein : texels opaques sur un carré de 5 × 5
        let full = true;
        for (let dv = -2; dv <= 2 && full; dv++)
          for (let du = -2; du <= 2 && full; du++) full = px[(Math.round((v + dv) * scale) * tw + Math.round((u + du) * scale)) * 4 + 3] >= 200;
        if (!full) continue;
        opaque++;
        const [x, y] = q.proj.project(u, v);
        if (x < 260 || x > box.width - 20 || y < 40 || y > box.height - 150) continue;
        const others = [...L.panels.values()].some((o: any) => {
          if (o === q || !o.proj) return false;
          const uv = o.proj.unproject(x, y);
          return uv && uv[0] >= -6 && uv[1] >= -6 && uv[0] <= o.w + 6 && uv[1] <= o.h + 6;
        });
        if (others) continue;
        const hits = [[0, 0], [-6, 0], [6, 0], [0, -6], [0, 6], [-10, -10], [10, 10], [-10, 10], [10, -10]].map((d) => map.queryRenderedFeatures([x + d[0], y + d[1]], { layers: ["building-3d"] }).length > 0);
        if (!hidden && hits.slice(0, 5).every(Boolean)) hidden = { x: box.left + x, y: box.top + y };
        if (!open && !hits.some(Boolean)) open = { x: box.left + x, y: box.top + y };
      }
    return { hidden, open, opaque };
  });
  check("texels opaques lus dans la texture du marquage", (glyphs?.opaque ?? 0) > 100, String(glyphs?.opaque));
  const clickAt = async (pt: { x: number; y: number }) => {
    const before = await p.evaluate(() => ({ ...(window as any).__occlusion }));
    await p.mouse.move(pt.x, pt.y);
    // requête d'occlusion : une à deux images (lente sans GPU)
    await p.waitForTimeout(800);
    await p.mouse.click(pt.x, pt.y);
    await p.waitForTimeout(300);
    return p.evaluate((b) => {
      const w = window as any;
      return { pass: w.__occlusion.passThrough - b.passThrough, occ: w.__occlusion, sel: w.__aqueduc.store.getState().selection };
    }, before);
  };
  // témoin : un glyphe dégagé reçoit le clic et sélectionne le secteur
  check("un glyphe dégagé du marquage du Centre-ville", !!glyphs?.open);
  if (glyphs?.open) {
    const r = await clickAt(glyphs.open);
    check("clic sur le glyphe dégagé → secteur Centre-ville sélectionné", r.pass === 0 && r.sel?.kind === "sector" && r.sel.id === "centre-ville", `${JSON.stringify(r.occ)} · sélection ${JSON.stringify(r.sel)}`);
    await p.keyboard.press("Escape");
  }
  // un glyphe masqué par un bâtiment (quelle que soit sa hauteur) : le clic traverse vers la carte
  check("un bâtiment masque un glyphe du marquage du Centre-ville", !!glyphs?.hidden);
  if (glyphs?.hidden) {
    const r = await clickAt(glyphs.hidden);
    check("clic sur le glyphe masqué : passThrough ≥ 1, transmis à la carte", r.pass >= 1 && r.sel?.kind !== "sector", `${JSON.stringify(r.occ)} · sélection ${JSON.stringify(r.sel)}`);
  }
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** Vue souterraine (HTML-in-Canvas) : tubes 3D sous la rue, fond estompé, puis retour à la vue normale. */
async function undergroundHic(b: Browser) {
  console.log(`\n== ${AQ}?mode=hic, vue souterraine (tubes 3D)`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=hic`);
  await p.waitForFunction(() => (window as any).__aqueduc?.tubes && (window as any).__hicMap?.layer, null, { timeout: 45_000 });
  await pin(p);
  // caméra sur le tronçon du scénario
  await p.evaluate(async () => {
    const { map, net } = (window as any).__aqueduc;
    const c = net.data.segments.features[net.segById.get("13C1949")].geometry.coordinates;
    map.jumpTo({ center: c[Math.floor(c.length / 2)], zoom: 17.2, pitch: 62, bearing: -25 });
    await new Promise((r) => map.once("idle", r));
  });
  const state = () =>
    p.evaluate(() => {
      const { map, tubes, store } = (window as any).__aqueduc;
      return {
        layer: !!map.getLayer("aq-tubes"),
        instances: tubes.stats.instances as number,
        buildings: map.getPaintProperty("building-3d", "fill-extrusion-opacity"),
        pipes: map.getPaintProperty("aq-pipes", "line-opacity") ?? 1,
        casing: map.getLayoutProperty("aq-pipes-casing", "visibility") ?? "visible",
        note: document.querySelector(".aq-under-note")?.textContent ?? "",
        on: store.getState().underground as boolean,
      };
    });
  const drawn = (min: number) =>
    p
      .waitForFunction((min) => (window as any).__aqueduc.tubes.stats.instances > min, min, { timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
  const before = await state();
  check("vue normale : pas de couche de tubes, conduites en lignes au sol", !before.layer && before.instances === 0 && before.pipes === 1 && before.casing === "visible", JSON.stringify(before));
  await p.getByRole("button", { name: "Vue souterraine" }).click();
  const ok = await drawn(0);
  const on = await state();
  check("bouton « Vue souterraine » : couche aq-tubes présente, instances > 0", ok && on.on && on.layer && on.instances > 0, `${on.instances} instances`);
  check("mention « Diamètres exagérés ×12 » visible, dans le panneau des couches", on.note.includes("Diamètres exagérés ×12") && (await p.locator(".aq-layers .aq-under-note").isVisible()), on.note);
  check("bâtiments à 0,35, conduites au sol masquées", on.buildings === 0.35 && on.pipes === 0 && on.casing === "none", JSON.stringify(on));
  const order = await p.evaluate(() => {
    const ids: string[] = (window as any).__aqueduc.map.style._order;
    return { tubes: ids.indexOf("aq-tubes"), pipes: ids.indexOf("aq-pipes"), buildings: ids.indexOf("building-3d"), panels: ids.indexOf("hic-panels") };
  });
  check("ordre des couches : lignes < tubes < bâtiments < surfaces HTML", order.pipes < order.tubes && order.tubes < order.buildings && order.buildings < order.panels, JSON.stringify(order));
  const floating = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>(".aq-panel")].filter((e) => e.offsetParent !== null).map((e) => e.className));
  const extra = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>(".aq-stage > *")].filter((e) => e.offsetParent !== null && !e.matches(".aq-map, .aq-panel, .tr-switcher")).map((e) => e.className));
  check("rien d'autre ne flotte : panneau, sélecteur et frise seulement", floating.length === 2 && floating.some((c) => c.includes("aq-layers")) && floating.some((c) => c.includes("aq-timeline")) && extra.length === 0, [...floating, ...extra].join(" | "));
  if (process.env.SHOT_UNDERGROUND) {
    await p.waitForTimeout(4000);
    await p.screenshot({ path: process.env.SHOT_UNDERGROUND });
    console.log(`capture : ${process.env.SHOT_UNDERGROUND}`);
  }
  await p.getByLabel("Tout le réseau").check();
  const all = await drawn(on.instances);
  const full = await state();
  check("« Tout le réseau » : plus d'instances que maîtresses + zone suivie", all && full.instances > on.instances, `${on.instances} → ${full.instances}`);
  await p.getByRole("button", { name: "Vue souterraine" }).click();
  await p.waitForTimeout(500);
  const off = await state();
  check("retour à la vue normale : tubes retirés, opacités et conduites rendues", !off.on && !off.layer && off.instances === 0 && off.buildings === 0.78 && off.pipes === 1 && off.casing === "visible" && off.note === "", JSON.stringify(off));
  const fallback = await p.evaluate(() => (window as any).__aqueduc.territoire.getState().fallback);
  check("pas de repli en mode classique", !fallback, fallback);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** Lance le scénario par la barre et passe à l'étape d'isolation ; renvoie l'heure simulée quittée. */
async function toIsolation(p: Page) {
  const before = await p.evaluate(() => {
    const { clock } = (window as any).__aqueduc.territoire.getState();
    return { t0: clock.t0, startedAt: clock.startedAt, speed: clock.speed };
  });
  await p.getByRole("button", { name: "Lancer le scénario de bris" }).click();
  const story = p.locator("[data-testid=story]");
  await story.waitFor({ timeout: 5_000 }).catch(() => {});
  const text = (await story.count()) ? await story.innerText() : "";
  check("récit à gauche, étapes et mention « simulé »", /Détection/.test(text) && /Rapport/.test(text) && /simul/i.test(text), text.slice(0, 80).replace(/\n/g, " "));
  check("couches et recherche masquées pendant le scénario", (await p.locator(".aq-layers").count()) === 0 && !(await p.locator(".aq-search").isVisible()));
  await p.getByRole("button", { name: "Étape suivante", exact: true }).click();
  // caméra de l'étape (1,5 s), puis tuiles et captures
  await p.waitForTimeout(1800);
  await p.evaluate(() => new Promise((r) => {
    const m = (window as any).__aqueduc.map;
    return m.loaded() && !m.isMoving() ? r(null) : m.once("idle", r);
  }));
  const st = await p.evaluate(() => (window as any).__aqueduc.store.getState());
  check("étape 2 : isolation, incident sans vannes fermées", st.scenario.step === "isolation" && st.incident && st.incident.closedValves.length === 0, JSON.stringify(st.scenario));
  return { left: before, resumeAt: st.scenario.resumeAt as number };
}

/** Retour au réseau vivant : récit et coupe démontés, horloge à l'heure quittée. */
async function leaveScenario(p: Page, resumeAt: number) {
  await p.getByRole("button", { name: "Explorer librement" }).click();
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => {
    const w = window as any;
    const st = w.__aqueduc.store.getState();
    return { active: st.scenario.active, t0: w.__aqueduc.territoire.getState().clock.t0, incident: st.incident, cut: w.__hicMap?.layer ? [...w.__hicMap.layer.panels.keys()].some((k: string) => k.startsWith("cut:")) : false };
  });
  // l'incident découle de l'horloge commune : celui de l'heure quittée (bris de 14:00 de la journée)
  const afterBreak = localTime(resumeAt) >= "14:00";
  check("« Explorer librement » : scénario vidé, incident de l'heure quittée", !r.active && (r.incident !== null) === afterBreak, `${localTime(resumeAt)}, incident ${r.incident ? "présent" : "absent"}`);
  check("horloge revenue à l'heure quittée", r.t0 === resumeAt, `${r.t0} / ${resumeAt}`);
  check("récit et coupe démontés, couches revenues", (await p.locator("[data-testid=story]").count()) === 0 && !r.cut && (await p.locator(".aq-layers").count()) === 1);
}

/** Scénario en mode HTML-in-Canvas : coupe sous la rue, vannes cliquées dans la scène, export vidéo. */
async function scenarioHic(b: Browser) {
  console.log(`\n== ${AQ}?mode=hic, scénario de bris (coupe sous la rue, vannes, vidéo)`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=hic`);
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__hicMap?.layer, null, { timeout: 45_000 });
  await pin(p);
  const { resumeAt } = await toIsolation(p);
  const cutOk = await p
    .waitForFunction(() => {
      const q = (window as any).__hicMap.layer.panels.get("cut:13C1949");
      return q && q.tex && q.proj && q.visible !== null;
    }, null, { timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  const r = await p.evaluate(() => {
    const w = window as any;
    const keys: string[] = [...w.__hicMap.layer.panels.keys()];
    const cut = document.querySelector('.maplibregl-canvas > [data-panel="cut:13C1949"]');
    const panels = [...document.querySelectorAll<HTMLElement>(".aq-panel")].filter((e) => e.offsetParent !== null).map((e) => e.className);
    return { keys, valves: cut ? [...cut.querySelectorAll("button.aq-valve")].map((e) => e.textContent) : [], panels, fallback: w.__aqueduc.territoire.getState().fallback };
  });
  check("coupe cut:13C1949 montée dans la scène, capturée", cutOk && r.keys.includes("cut:13C1949"), r.keys.join(" "));
  check("le marquage de l'incident laisse la place à la coupe", !r.keys.includes("incident:13C1949"));
  check("deux vannes, vrais boutons « V-xx · à fermer »", r.valves.length === 2 && r.valves.every((t) => /^V-\d+ · à fermer$/.test(t ?? "")), r.valves.join(" | "));
  check("rien d'autre ne flotte : récit et frise seulement (et le sélecteur)", r.panels.length === 2 && r.panels.some((c) => c.includes("aq-story")) && r.panels.some((c) => c.includes("aq-timeline")), r.panels.join(" | "));
  check("pas de repli en mode classique", !r.fallback, r.fallback);
  await attributionClear(p, "récit (HTML-in-Canvas)");
  if (process.env.SHOT_SCENARIO_HIC) {
    await p.waitForTimeout(3000);
    await p.screenshot({ path: process.env.SHOT_SCENARIO_HIC });
    console.log(`capture : ${process.env.SHOT_SCENARIO_HIC}`);
  }

  // clic sur chaque vanne là où elle est dessinée dans la scène (hit testing avec occlusion)
  const valveAt = (i: number) =>
    p.evaluate((i) => {
      const w = window as any;
      const q = w.__hicMap.layer.panels.get("cut:13C1949");
      const el = q.el.querySelectorAll("button.aq-valve")[i] as HTMLElement;
      const box = w.__aqueduc.map.getCanvas().getBoundingClientRect();
      const [x, y] = q.proj.project(el.offsetLeft, el.offsetTop + el.offsetHeight / 2);
      return { x: box.left + x, y: box.top + y };
    }, i);
  for (const i of [0, 1]) {
    const pt = await valveAt(i);
    await p.mouse.move(pt.x, pt.y);
    await p.waitForTimeout(800);
    await p.mouse.click(pt.x, pt.y);
    await p.waitForTimeout(400);
  }
  const closed = await p
    .waitForFunction(() => (window as any).__aqueduc.store.getState().scenario.valvesClosed, null, { timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  const st = await p.evaluate(() => (window as any).__aqueduc.store.getState());
  check("clic sur les deux vannes dans la coupe → closeValvesAction, vannes fermées", closed && st.incident?.closedValves.length === 2, JSON.stringify(st.scenario));
  const insp = p.locator("[data-testid=inspector]");
  const dry = await p
    .waitForFunction(() => /Vannes fermées/.test(document.querySelector("[data-testid=inspector]")?.textContent ?? "") && /adresses sans eau/.test(document.querySelector("[data-testid=inspector]")?.textContent ?? ""), null, { timeout: 12_000 })
    .then(() => true)
    .catch(() => false);
  const itext = (await insp.count()) ? await insp.innerText() : "";
  check("fiche « Vannes fermées », secteurs touchés recalculés (adresses sans eau)", dry, itext.replace(/\n/g, " ").slice(0, 160));
  const fig = await p.locator(".aq-story-fig").innerText().catch(() => "");
  check("récit : « Y adresses sans eau » après l'isolation", /\d+ adresses? sans eau/.test(fig), fig);
  const cutText = await p.locator('.maplibregl-canvas > [data-panel="cut:13C1949"]').innerText().catch(() => "");
  check("coupe : vannes fermées, tronçon à 0 bar", /fermée/.test(cutText) && !/à fermer/.test(cutText));

  // rapport : export vidéo de la séquence (10 s)
  for (let i = 0; i < 3; i++) await p.getByRole("button", { name: "Étape suivante", exact: true }).click();
  const report = await p.locator(".aq-story-fig").innerText().catch(() => "");
  check("rapport : chronologie et adresses touchées", /basse pression/.test(report) && /sans eau pendant/.test(report), report);
  const t = Date.now();
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 40_000 }), p.getByRole("button", { name: "Exporter la vidéo" }).click()]);
  const file = await dl.path();
  const size = file ? (await stat(file)).size : 0;
  check("export vidéo : scenario-bris.webm téléchargé", dl.suggestedFilename() === "scenario-bris.webm" && size > 20_000, `${dl.suggestedFilename()}, ${size} octets, ${Date.now() - t} ms`);
  const done = await p
    .waitForFunction(() => /Vidéo enregistrée/.test(document.querySelector(".aq-story-export .aq-note")?.textContent ?? ""), null, { timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  check("message de fin d'enregistrement", done, await p.locator(".aq-story-export .aq-note").innerText());
  await leaveScenario(p, resumeAt);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** Scénario en mode classique : la coupe est une illustration 2D dans la fiche, avec les mêmes vannes. */
async function scenarioClassic(b: Browser) {
  console.log(`\n== ${AQ}?mode=classic, scénario de bris (coupe dans la fiche)`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=classic`);
  await p.waitForFunction(() => (window as any).__aqueduc, null, { timeout: 45_000 });
  await pin(p);
  const { resumeAt } = await toIsolation(p);
  const insp = p.locator("[data-testid=inspector]");
  await insp.waitFor({ timeout: 5_000 }).catch(() => {});
  const text = (await insp.count()) ? await insp.innerText() : "";
  const valves = p.locator("[data-testid=inspector] .aq-cut-card button");
  check("fiche de l'incident ouverte d'office, coupe 2D et « Vannes à fermer »", /Vannes à fermer/.test(text) && (await p.locator(".aq-cut-card svg").count()) === 1, text.replace(/\n/g, " ").slice(0, 120));
  check("deux vannes, vrais boutons « V-xx · à fermer »", (await valves.count()) === 2 && (await valves.allInnerTexts()).every((t) => /^V-\d+ · à fermer$/.test(t)));
  await attributionClear(p, "fiche de l'incident (classique)");
  if (process.env.SHOT_SCENARIO_CLASSIC) {
    await p.waitForTimeout(2500);
    await p.screenshot({ path: process.env.SHOT_SCENARIO_CLASSIC });
    console.log(`capture : ${process.env.SHOT_SCENARIO_CLASSIC}`);
  }
  await valves.nth(0).click();
  await valves.nth(1).click();
  const dry = await p
    .waitForFunction(() => /Vannes fermées/.test(document.querySelector("[data-testid=inspector]")?.textContent ?? "") && /adresses sans eau/.test(document.querySelector("[data-testid=inspector]")?.textContent ?? ""), null, { timeout: 12_000 })
    .then(() => true)
    .catch(() => false);
  check("vannes fermées depuis la fiche → « Vannes fermées », adresses sans eau", dry, ((await insp.count()) ? await insp.innerText() : "").replace(/\n/g, " ").slice(0, 160));
  await leaveScenario(p, resumeAt);
  check("fiche de l'incident refermée", (await insp.count()) === 0);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** R19-4 : la barre d'application à plusieurs largeurs ; le bouton du scénario, dans le panneau, reste visible. */
async function appBar(b: Browser) {
  console.log("\n== barre d'application, plusieurs largeurs");
  for (const [w, minSearch] of [[1440, 240], [1280, 200], [1024, 140], [768, 140], [390, 200]] as const) {
    const ctx = await b.newContext({ viewport: { width: w, height: 860 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await p.goto(`${BASE}${AQ}?mode=classic`);
    await p.waitForFunction(() => (window as any).__aqueduc, null, { timeout: 45_000 });
    await p.waitForTimeout(600);
    await barFits(p, `${w} px`, minSearch);
    const launch = await p.locator(".aq-layers .aq-launch").isVisible();
    check(`${w} px : bouton du scénario visible (panneau de l'aqueduc)`, launch);
    const perf = await p.locator(".aq-perf").count();
    check(`${w} px : pas d'indicateur de performance sans ?perf=1`, perf === 0, String(perf));
    if (w === 1440 && process.env.SHOT_BAR_1440) await p.screenshot({ path: process.env.SHOT_BAR_1440, clip: { x: 0, y: 0, width: w, height: 120 } });
    if (w === 1024 && process.env.SHOT_BAR_1024) await p.screenshot({ path: process.env.SHOT_BAR_1024, clip: { x: 0, y: 0, width: w, height: 120 } });
    await ctx.close();
  }
}

/**
 * Visiteur sans l'API (Chromium lancé sans CanvasDrawElement) : mode classique, bandeau, vidéo
 * seulement si le fichier répond 200 (publié : public/territoire/visite-hic.webm ; absence simulée par un 404),
 * explication « Comment l'activer », fermeture retenue pour la session ; un rapport y prend sa
 * figure, inscriptions redessinées sur l'image.
 */
async function withoutApi() {
  console.log(`\n== ${AQ} sans l'API HTML-in-Canvas`);
  const nb = await chromium.launch({ args: ["--disable-blink-features=CanvasDrawElement"] });
  try {
    const open = async (video: boolean, path = AQ, width = 1440) => {
      const ctx = await nb.newContext({ viewport: { width, height: 860 }, deviceScaleFactor: 1 });
      // le fichier est publié (tâche 12) : son absence est simulée par un 404, sa présence par un vrai 200
      if (!video) await ctx.route("**/territoire/visite-hic.webm", (r) => r.fulfill({ status: 404, body: "" }));
      const p = await ctx.newPage();
      const errors = collectErrors(p);
      await p.goto(`${BASE}${path}`);
      await p.waitForFunction(() => (window as any).__aqueduc, null, { timeout: 45_000 });
      await pin(p);
      return { ctx, p, errors };
    };
    const banner = (p: Page) => p.locator("[data-testid=noapi]");

    // 1) sans fichier vidéo : bandeau, pas de bouton vidéo
    let { ctx, p, errors } = await open(false);
    const st = await p.evaluate(() => {
      const s = (window as any).__aqueduc.territoire.getState();
      return { mode: s.mode, api: s.api, hic: (window as any).__hicMap?.layer ?? null };
    });
    check("sans l'API : mode classique, API absente", st.mode === "classic" && st.api === "absente" && st.hic === null, `${st.mode} / ${st.api}`);
    await banner(p).waitFor({ timeout: 5_000 }).catch(() => {});
    const text = (await banner(p).count()) ? await banner(p).innerText() : "";
    check("bandeau « Votre navigateur n'active pas HTML-in-Canvas : vous voyez la version classique. »", text.includes("Votre navigateur n'active pas HTML-in-Canvas : vous voyez la version classique."), text.slice(0, 90));
    await p.waitForTimeout(800);
    check("sans fichier vidéo : pas de bouton vidéo (Review Focus 1)", (await p.getByRole("button", { name: "Voir la version HTML-in-Canvas en vidéo" }).count()) === 0);
    // « Comment l'activer » : le drapeau, puis relancer Chrome, et le jeton d'essai
    await p.getByRole("button", { name: "Comment l'activer" }).click();
    const how = await p.locator("#aq-noapi-how").innerText().catch(() => "");
    check("« Comment l'activer » : chrome://flags/#canvas-draw-element, relancer Chrome, jeton d'essai", how.includes("chrome://flags/#canvas-draw-element") && /relancez Chrome/.test(how) && /jeton d'essai/.test(how), how);
    // le bandeau ne recouvre ni les commandes ni l'attribution, et la carte reste complète
    const geo = await p.evaluate(() => {
      const b = document.querySelector("[data-testid=noapi]")!.getBoundingClientRect();
      const st = document.querySelector(".aq-stage")!.getBoundingClientRect();
      const bar = document.querySelector(".aq-app .aq-bar")!.getBoundingClientRect();
      const hit = [".maplibregl-ctrl-attrib", ".aq-layers", ".aq-timeline"].filter((q) => {
        const e = document.querySelector(q)?.getBoundingClientRect();
        return e && e.top < b.bottom && e.bottom > b.top;
      });
      return { bannerH: b.height, below: b.top >= bar.bottom - 0.5 && b.bottom <= st.top + 0.5, hit, sw: document.documentElement.scrollWidth, vw: innerWidth };
    });
    check("bandeau compact, sous la barre, sans recouvrir les commandes de la carte", geo.below && geo.hit.length === 0 && geo.bannerH <= 80, `${Math.round(geo.bannerH)} px, recouvre ${geo.hit.join(", ") || "rien"}`);
    await attributionClear(p, "bandeau ouvert");
    if (process.env.SHOT_NOAPI) {
      await p.waitForTimeout(2500);
      await p.screenshot({ path: process.env.SHOT_NOAPI });
      console.log(`capture : ${process.env.SHOT_NOAPI}`);
    }
    // fermeture mémorisée pour la session (même onglet : rechargement)
    await p.getByRole("button", { name: "Fermer le bandeau" }).click();
    check("bandeau fermé", (await banner(p).count()) === 0);
    await p.reload();
    await p.waitForFunction(() => (window as any).__aqueduc, null, { timeout: 45_000 });
    await p.waitForTimeout(800);
    check("fermeture retenue pour la session (après rechargement)", (await banner(p).count()) === 0);
    check("aucune erreur console (sans l'API)", errors.length === 0, errors.join(" | "));
    await ctx.close();

    // 2) avec un fichier qui répond 200 : le bouton ouvre la vidéo
    ({ ctx, p, errors } = await open(true));
    const btn = p.getByRole("button", { name: "Voir la version HTML-in-Canvas en vidéo" });
    await btn.waitFor({ timeout: 8_000 }).catch(() => {});
    check("avec le fichier (200) : bouton vidéo présent", (await btn.count()) === 1);
    if (await btn.count()) {
      await btn.click();
      const v = p.locator("video[controls]");
      await v.waitFor({ timeout: 5_000 }).catch(() => {});
      const src = (await v.count()) ? await v.getAttribute("src") : "";
      check("le bouton ouvre un <video controls> sur visite-hic.webm", /\/territoire\/visite-hic\.webm$/.test(src ?? ""), String(src));
      const dlg = await p.evaluate(() => {
        const d = document.querySelector<HTMLDialogElement>("dialog.aq-noapi-video");
        return { open: !!d?.open, modal: !!d?.matches(":modal"), focusIn: !!d?.contains(document.activeElement), caption: d?.querySelector(".aq-noapi-credits")?.textContent ?? "" };
      });
      check("vidéo dans un <dialog> modal natif, focus à l'intérieur", dlg.open && dlg.modal && dlg.focusIn, JSON.stringify(dlg));
      check("légende de la vidéo : conduites, zones, météo, fond de carte, simulation", /Conduites : Ville de Trois-Rivières, Données Québec, CC-BY 4\.0/.test(dlg.caption) && /Zones de stationnement de nuit/.test(dlg.caption) && /Météo : Environnement et Changement climatique Canada/.test(dlg.caption) && /OpenFreeMap \/ OpenMapTiles \/ OpenStreetMap/.test(dlg.caption) && /simulation/.test(dlg.caption), dlg.caption);
      // Tab ne sort pas du dialogue (le navigateur rend la page inerte)
      for (let i = 0; i < 4; i++) await p.keyboard.press("Tab");
      check("Tab reste dans le dialogue", await p.evaluate(() => !!document.querySelector("dialog.aq-noapi-video")?.contains(document.activeElement)));
      await p.keyboard.press("Escape");
      // le dialogue se ferme aussitôt ; la vidéo est retirée au rendu React qui suit (jusqu'à ~150 ms)
      await p.locator("video[controls]").waitFor({ state: "detached", timeout: 2_000 }).catch(() => {});
      check("Échap referme la vidéo", (await p.locator("video[controls]").count()) === 0);
      check("le focus revient au bouton d'ouverture", await p.evaluate(() => document.activeElement?.textContent === "Voir la version HTML-in-Canvas en vidéo"));
    }
    await ctx.close();

    // 3) ?mode=hic sans l'API : repli expliqué
    ({ ctx, p, errors } = await open(false, `${AQ}?mode=hic`));
    const fb = await p.evaluate(() => { const s = (window as any).__aqueduc.territoire.getState(); return { mode: s.mode, fallback: s.fallback }; });
    check("?mode=hic sans l'API : repli classique expliqué", fb.mode === "classic" && /API HTML-in-Canvas absente/.test(fb.fallback), fb.fallback);
    check("bouton « HTML-in-Canvas » désactivé", await p.getByRole("button", { name: "HTML-in-Canvas", exact: true }).isDisabled());
    // un rapport sans l'API : sa figure est prise, inscriptions redessinées sur l'image (suffixe classique)
    await openReportLive(p, "travaux-publics", "hic");
    await figureReady(p, "sans l'API (?mode=hic), Travaux publics", "classic");
    check("aucune erreur console (sans l'API, rapport)", errors.length === 0, errors.join(" | "));
    await ctx.close();

    // 4) mobile : aucun défilement horizontal avec le bandeau
    ({ ctx, p, errors } = await open(false, AQ, 390));
    await banner(p).waitFor({ timeout: 5_000 }).catch(() => {});
    await p.getByRole("button", { name: "Comment l'activer" }).click();
    const sw = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, h: document.querySelector("[data-testid=noapi]")?.getBoundingClientRect().height ?? 0 }));
    check("390 px avec le bandeau : aucun défilement horizontal", sw.sw === 390, `scrollWidth ${sw.sw}, bandeau ${Math.round(sw.h)} px`);
    await ctx.close();
  } finally {
    await nb.close();
  }
}

/** Repli après vérification (API présente) : la raison est affichée dans une note refermable. */
async function fallbackNote(b: Browser) {
  console.log(`\n== ${AQ} repli HTML-in-Canvas après vérification : note visible`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${AQ}?mode=hic`);
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__hicMap?.layer, null, { timeout: 45_000 });
  await pin(p);
  check("API présente : pas de bandeau avant le repli", (await p.locator("[data-testid=noapi]").count()) === 0);
  // même écriture que `onFallback` de la scène (texture vide, aucun paint…)
  await p.evaluate(() => (window as any).__aqueduc.territoire.setState({ mode: "classic", fallback: "Mode classique activé automatiquement : texture vide (test)." }));
  const note = p.locator("[data-testid=noapi-lost]");
  await note.waitFor({ timeout: 5_000 }).catch(() => {});
  const text = (await note.count()) ? await note.innerText() : "";
  check("note de repli visible : raison et mode classique", /s'est désactivé pendant l'affichage/.test(text) && text.includes("texture vide (test)"), text.slice(0, 140));
  check("note de repli : pas de « Comment l'activer » (l'API est présente)", (await p.getByRole("button", { name: "Comment l'activer" }).count()) === 0);
  // M5 : un retour manuel à HTML-in-Canvas efface la raison ; revenir ensuite en classique ne la ressort pas
  await p.getByRole("button", { name: "HTML-in-Canvas", exact: true }).click();
  await p.waitForTimeout(500);
  const back = await p.evaluate(() => { const s = (window as any).__aqueduc.territoire.getState(); return { mode: s.mode, fallback: s.fallback }; });
  check("retour manuel à HTML-in-Canvas : raison du repli effacée", back.mode === "hic" && back.fallback === "", JSON.stringify(back));
  await p.getByRole("button", { name: "Classique", exact: true }).click();
  await p.waitForTimeout(500);
  check("puis Classique : pas de note périmée « s'est désactivé pendant l'affichage »", (await p.locator("[data-testid=noapi]").count()) === 0);
  await p.evaluate(() => (window as any).__aqueduc.territoire.setState({ mode: "classic", fallback: "Mode classique activé automatiquement : texture vide (test)." }));
  await note.waitFor({ timeout: 5_000 }).catch(() => {});
  await p.getByRole("button", { name: "Fermer le bandeau" }).click();
  check("note refermable", (await p.locator("[data-testid=noapi]").count()) === 0);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** Heure de la journée de référence (`SCENARIO_DAY`) placée sur l'horloge commune, ×1. */
async function setClock(p: Page, at: number) {
  await p.waitForFunction(() => (window as any).__territoire?.store, null, { timeout: 45_000 });
  await p.evaluate((t) => (window as any).__territoire.store.setState({ clock: { t0: t, speed: 1, startedAt: Date.now() } }), at);
}

/** Accueil sans JavaScript : avertissement, alertes (ou « Aucune alerte »), environnements, météo, pied. */
async function homeWithoutJs(b: Browser) {
  console.log("\n== / (accueil) sans JavaScript");
  const ctx = await b.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const res = await p.goto(`${BASE}/`);
  const text = await p.locator("body").innerText();
  check("statut 200, titre « Vue d'ensemble »", res?.status() === 200 && (await p.locator("h1").innerText()).startsWith("Vue d'ensemble · "), `${res?.status()} ${await p.locator("h1").innerText()}`);
  check("« Démo non officielle » et « Simulation »", text.includes("Démo non officielle") && text.includes("Simulation"));
  const alerts = await p.locator(".tr-alert").count();
  check("au moins une alerte, ou « Aucune alerte »", alerts > 0 || text.includes("Aucune alerte"), `${alerts} alerte(s)`);
  const cards = await p.locator(".tr-envcard").evaluateAll((els) => els.map((e) => ({ env: e.getAttribute("data-env"), href: e.querySelector("a")?.getAttribute("href") ?? null })));
  check(
    "5 environnements dans l'ordre, chacun un lien vers sa vue (Zonage et Évaluation compris)",
    JSON.stringify(cards) === JSON.stringify([
      { env: "aqueduc", href: "/carte/aqueduc" },
      { env: "deneigement", href: "/carte/deneigement" },
      { env: "collecte", href: "/carte/collecte" },
      { env: "zonage", href: "/carte/zonage" },
      { env: "evaluation", href: "/carte/evaluation" },
    ]),
    JSON.stringify(cards),
  );
  const credit = (await p.locator(".tr-home-envs .tr-envcards-credit").innerText().catch(() => "")) || "";
  const creditBox = await p.locator(".tr-envcards-credit").boundingBox();
  const lastCard = await p.locator(".tr-envcard").last().boundingBox();
  check(
    "vignettes : crédit visible sous les cartes (fond de carte OpenFreeMap / OpenMapTiles / OpenStreetMap ; conduites et zones, Ville de Trois-Rivières, CC-BY 4.0 ; rues de la collecte, AQréseau)",
    credit.includes("Fond de carte : OpenFreeMap / OpenMapTiles / OpenStreetMap") && credit.includes("Conduites et zones : Ville de Trois-Rivières, Données Québec, CC-BY 4.0") && credit.includes("AQréseau") && !!creditBox && creditBox.height > 0 && !!lastCard && creditBox.y >= lastCard.y + lastCard.height,
    credit,
  );
  const clStatus = await p.locator('.tr-envcard[data-env="collecte"] .tr-status').innerText().catch(() => "");
  check("carte de la Collecte : état du jour rendu par le serveur, « (simulé) »", /(tournées? prévues?|camions? en tournée|Tournées (du jour )?terminées|Aucune tournée)/.test(clStatus) && clStatus.includes("(simulé)"), clStatus);
  check("« À venir » : 3 prochains événements", (await p.locator(".tr-next-list li").count()) === 3);
  check("météo (ou « Météo indisponible ») avec son attribution", /Météo : Environnement et Changement climatique Canada/.test(text) && (/°C/.test(text) || text.includes("Météo indisponible")));
  check("pied : « Démo non officielle · données ouvertes CC-BY 4.0 · À propos »", (await p.locator(".tr-home-foot").innerText()).includes("Démo non officielle · données ouvertes CC-BY 4.0 · À propos") && (await p.locator('.tr-home-foot a[href="/a-propos"]').count()) === 1);
  await ctx.close();
}

/**
 * Accueil avec JavaScript : l'îlot suit l'horloge commune (placée à 14:05) ; cloche au clavier ;
 * « Ouvrir » sur le bris mène à /carte/aqueduc, sans rechargement, avec l'incident sélectionné.
 */
async function homeJs(b: Browser) {
  console.log("\n== / (accueil) avec JavaScript : horloge à 14:05, cloche, « Ouvrir » le bris");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/?mode=classic`);
  await setClock(p, atHour(SCENARIO_DAY, "14:05"));
  await p.evaluate(() => ((window as any).__noReload = true));
  const reports = await p.locator(".tr-home-bar a", { hasText: /^Rapports$/ }).evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  check("en-tête : lien « Rapports » vers /carte/rapports, ?mode de l'accueil gardé", JSON.stringify(reports) === JSON.stringify(["/carte/rapports?mode=classic"]), JSON.stringify(reports));
  const brisRow = p.locator(".tr-alert", { hasText: "Bris de conduite 13C1949" });
  const shown = await brisRow.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  const stamp = await p.locator(".tr-home-stamp").innerText();
  check("îlot recalculé à l'heure simulée : « mardi 24 nov., 14 h 05 », bris critique en tête", shown && stamp === "mardi 24 nov., 14 h 05" && (await p.locator(".tr-alert").first().getAttribute("data-sev")) === "critique", stamp);
  check("carte de l'aqueduc : « 1 bris non isolé »", (await p.locator('.tr-envcard[data-env="aqueduc"] .tr-status').innerText()).includes("1 bris non isolé"));
  if (process.env.SHOT_HOME) {
    await p.screenshot({ path: process.env.SHOT_HOME, fullPage: true });
    console.log(`capture : ${process.env.SHOT_HOME}`);
  }

  // la carte météo suit la prévision du store quand elle est plus récente que celle du serveur (« Réessayer » réussi)
  const saved = await p.evaluate(() => {
    const s = (window as any).__territoire.store;
    const { forecast, forecastAt } = s.getState();
    s.setState({
      forecast: {
        source: "eccc",
        issuedAt: new Date(Date.now() + 60_000).toISOString(),
        current: { tempC: -7, condition: "Neige passagère (essai du test)", iconCode: 16 },
        periods: [{ name: "Ce soir et cette nuit", summary: "Neige passagère.", snowCm: 2, rainMm: null, iconCode: 16 }],
        hourly: [],
        warnings: [],
        sun: null,
      },
      forecastAt: Date.now(),
    });
    return { forecast, forecastAt };
  });
  const followed = await p.locator(".tr-weather", { hasText: "Neige passagère (essai du test)" }).waitFor({ timeout: 3_000 }).then(() => true).catch(() => false);
  const wx = await p.locator(".tr-weather").innerText();
  check("météo de l'accueil : suit la prévision plus récente du store (îlot client), « Données réelles », plus de « Météo indisponible »", followed && wx.includes("Données réelles") && !wx.includes("Météo indisponible"), wx.slice(0, 120).replace(/\n/g, " | "));
  await p.evaluate((s) => (window as any).__territoire.store.setState(s), saved);

  // cloche : nom accessible, clavier, Échap et retour du focus
  const bell = p.locator(".tr-bell-btn");
  const label = (await bell.getAttribute("aria-label")) ?? "";
  check("cloche : nombre d'alertes et gravité dans le nom accessible", /^Alertes : \d+ actives? \(.*1 critique/.test(label) && (await bell.getAttribute("aria-expanded")) === "false", label);
  await bell.focus();
  await p.keyboard.press("Enter");
  const pop = p.getByRole("dialog", { name: "Alertes" });
  await pop.waitFor({ timeout: 5_000 }).catch(() => {});
  const first = await p.evaluate(() => document.activeElement?.classList.contains("tr-bell-item") && document.activeElement.textContent);
  check("ouverture : menu « Alertes » (dialog), aria-expanded, focus sur la première alerte", (await pop.count()) === 1 && (await bell.getAttribute("aria-expanded")) === "true" && typeof first === "string" && first.includes("Bris de conduite"), String(first));
  if (process.env.SHOT_BELL) {
    await p.screenshot({ path: process.env.SHOT_BELL });
    console.log(`capture : ${process.env.SHOT_BELL}`);
  }
  const n = await pop.locator(".tr-bell-item").count();
  await p.keyboard.press("ArrowUp");
  const last = await p.evaluate(() => [...document.querySelectorAll(".tr-bell-item")].indexOf(document.activeElement as Element));
  check("flèche haut depuis la première : dernière alerte", last === n - 1, `${last} / ${n}`);
  await p.keyboard.press("Escape");
  check("Échap : menu refermé, focus rendu à la cloche", (await pop.count()) === 0 && (await p.evaluate(() => !!document.activeElement?.classList.contains("tr-bell-btn"))));

  // « Ouvrir » le bris : même horloge (pas de rechargement), incident sélectionné, focus consommé
  await brisRow.getByRole("link", { name: /Ouvrir/ }).click();
  const moved = await p.waitForURL("**/carte/aqueduc?mode=classic", { timeout: 10_000 }).then(() => true).catch(() => false);
  await p.waitForFunction(() => (window as any).__aqueduc?.store.getState().selection, null, { timeout: 45_000 }).catch(() => {});
  const st = await p.evaluate(() => {
    const w = window as any;
    return { sel: w.__aqueduc?.store.getState().selection, incident: !!w.__aqueduc?.store.getState().incident, focus: w.__territoire?.store.getState().focus, noReload: w.__noReload === true, mode: w.__territoire?.store.getState().mode };
  });
  const insp = await p.locator("[data-testid=inspector]").innerText({ timeout: 10_000 }).catch(() => "");
  check(
    "→ /carte/aqueduc?mode=classic sans rechargement, incident 13C1949 sélectionné (fiche ouverte), focus consommé",
    moved && st.noReload && st.mode === "classic" && st.sel?.kind === "incident" && st.sel?.id === "13C1949" && st.incident && st.focus === null && insp.includes("13C1949"),
    `${p.url()} ${JSON.stringify(st)}`,
  );
  const clock = await p.evaluate(() => (window as any).__territoire.store.getState().clock.t0);
  check("horloge commune gardée (14:05)", localTime(clock) === "14:05", localTime(clock));
  check("aucune erreur console (hydratation comprise)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Cloche dans une vue 3D : une alerte d'un autre environnement y mène et met l'objet en avant ;
 * un focus du déneigement (recherche) ne reste pas après l'arrivée.
 */
async function bellInScene(b: Browser) {
  console.log("\n== cloche dans une vue 3D, focus de l'environnement visé seulement");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/carte/deneigement?mode=classic`);
  await p.locator(".tr-envpanel h2", { hasText: "Déneigement" }).waitFor({ timeout: 45_000 }).catch(() => {});
  await setClock(p, atHour(SCENARIO_DAY, "14:05"));
  await p.waitForTimeout(1200);
  await p.locator(".tr-bell-btn").click();
  const item = p.locator(".tr-bell-item", { hasText: "Bris de conduite 13C1949" });
  const listed = await item.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  check("depuis le déneigement : la cloche liste le bris de l'aqueduc", listed);
  await item.click();
  await p.waitForURL("**/carte/aqueduc?mode=classic", { timeout: 10_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__aqueduc?.store.getState().selection, null, { timeout: 20_000 }).catch(() => {});
  const st = await p.evaluate(() => ({ sel: (window as any).__aqueduc?.store.getState().selection, focus: (window as any).__territoire.store.getState().focus }));
  check("→ /carte/aqueduc, incident sélectionné, focus consommé", new URL(p.url()).pathname === AQ && st.sel?.kind === "incident" && st.sel?.id === "13C1949" && st.focus === null, JSON.stringify(st));
  // même environnement : la cloche sélectionne sans naviguer
  await p.evaluate(() => (window as any).__aqueduc.store.setState({ selection: null }));
  await p.locator(".tr-bell-btn").click();
  await p.locator(".tr-bell-item", { hasText: "Bris de conduite" }).click();
  await p.waitForTimeout(300);
  const same = await p.evaluate(() => ({ sel: (window as any).__aqueduc?.store.getState().selection, focus: (window as any).__territoire.store.getState().focus }));
  check("dans l'aqueduc : l'alerte sélectionne l'incident sans changer d'URL", new URL(p.url()).pathname === AQ && same.sel?.kind === "incident" && same.focus === null, JSON.stringify(same));
  // recherche d'une zone du déneigement : le focus est consommé à l'arrivée (rien ne traîne)
  await p.locator(".aq-search input").fill("Zone A");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.waitForURL("**/carte/deneigement**", { timeout: 10_000 }).catch(() => {});
  await p.locator(".tr-envpanel h2", { hasText: "Déneigement" }).waitFor({ timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(300);
  const f = await p.evaluate(() => (window as any).__territoire.store.getState().focus);
  const zoneCard = await p.locator("[data-testid=inspector]").innerText({ timeout: 10_000 }).catch(() => "");
  check("recherche « Zone A » : arrivée au déneigement, focus consommé, fiche « Zone A » ouverte", new URL(p.url()).pathname === "/carte/deneigement" && f === null && /Zone A\s+Zone de stationnement de nuit/.test(zoneCard), `${JSON.stringify(f)} ${zoneCard.slice(0, 60).replace(/\n/g, " ")}`);
  // une ressource, dans le même environnement : sa fiche, focus consommé
  await p.locator(".aq-search input").fill("CH-02");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  const resCard = await p.locator("[data-testid=inspector]", { hasText: "CH-02" }).innerText({ timeout: 5_000 }).catch(() => "");
  const f2 = await p.evaluate(() => (window as any).__territoire.store.getState().focus);
  check("recherche « CH-02 » dans le déneigement : fiche de la ressource (chenillette, zone assignée), focus consommé", resCard.includes("Chenillette") && resCard.includes("Zone assignée") && f2 === null, resCard.slice(0, 80).replace(/\n/g, " "));
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** « À propos » : phrase « non officielle », quatre lignes de licence, sources, lien vers le banc. */
async function aboutPage(b: Browser) {
  console.log("\n== /a-propos");
  const ctx = await b.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const res = await p.goto(`${BASE}/a-propos`);
  const text = await p.locator("body").innerText();
  check("statut 200", res?.status() === 200, String(res?.status()));
  check("phrase « non officielle » mot pour mot", text.includes("Démo non officielle. Ni la Ville de Trois-Rivières ni aucune autre municipalité n'a produit, vérifié ou approuvé cette démo."));
  const lines = [
    "Conduites : Ville de Trois-Rivières, Données Québec, CC-BY 4.0",
    "Zones de stationnement de nuit : Ville de Trois-Rivières, Données Québec, CC-BY 4.0",
    "Météo : Environnement et Changement climatique Canada (Licence du gouvernement ouvert – Canada)",
    "Fond de carte : OpenFreeMap / OpenMapTiles / OpenStreetMap",
  ];
  lines.push(
    "Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0",
    "Adresses : Référentiel québécois des adresses, ministère des Ressources naturelles et des Forêts, CC-BY 4.0",
  );
  lines.push(
    "Zonage : Ville de Trois-Rivières, Données Québec, CC-BY 4.0",
    "Rôle d'évaluation foncière 2026 : ministère des Affaires municipales et de l'Habitation, Données Québec, CC-BY 4.0",
    "Vannes et poteaux d'incendie : Ville de Trois-Rivières, Données Québec, CC-BY 4.0",
  );
  check("les neuf lignes d'attribution (dont AQréseau et RQA de la Collecte ; zonage, rôle, vannes et poteaux du lot 2b)", lines.every((l) => text.includes(l)), lines.filter((l) => !text.includes(l)).join(" | "));
  check("tableau des sources : 11 jeux, éditeur, licence et lien (9 pages Données Québec)", (await p.locator(".tr-table").first().locator("tbody tr").count()) === 11 && (await p.locator('a[href^="https://www.donneesquebec.ca/"]').count()) === 9);
  const ref = {
    zonage: await p.locator("[data-testid=zonage-constants] tbody tr").count(),
    evaluation: await p.locator("[data-testid=evaluation-constants] tbody tr").count(),
    rincage: await p.locator("[data-testid=rincage-constants] tbody tr").count(),
    cubf: await p.locator("[data-testid=cubf-table] tbody tr").count(),
    limits: await p.locator("[data-testid=ref-limits] li").count(),
  };
  check(
    "lot 2b : constantes du zonage, de l'évaluation et du rinçage (taux de démo, valeur de démo, artifice de démo), table CUBF × groupe (25 groupes, approximative), limites, phrase des vannes réelles, plus de « à venir »",
    ref.zonage >= 6 && ref.evaluation >= 4 && ref.rincage >= 10 && ref.cubf === 25 && ref.limits >= 5 && text.includes("taux de démo") && text.includes("valeur de démo") && text.includes("artifice de démo") && text.includes("approximati") &&
      text.includes("Le scénario de bris garde ses vannes simulées ; les vannes et poteaux réels de la Ville servent seulement au rinçage, et le contrôle de chevauchement compare des conduites.") &&
      !/à venir/i.test(text),
    JSON.stringify(ref),
  );
  const consts = await p.locator("[data-testid=collecte-constants] tbody tr").count();
  check(
    "collecte : simulations (« la collecte a lieu chaque jour dans la démo », 8 semaines) et constantes (+20 min, 15 km/h, 12 min)",
    text.includes("Simulation : la collecte a lieu chaque jour dans la démo") && /8 semaines/.test(text) && consts >= 10 && text.includes("+20 min") && text.includes("15 km/h") && text.includes("12 min sur place"),
    `${consts} constantes`,
  );
  const rp = {
    heading: await p.locator("h2#rapports").count(),
    points: await p.locator("[data-testid=rapports-points] li").count(),
    constants: await p.locator("[data-testid=rapports-constants] tbody tr").count(),
    limits: await p.locator("[data-testid=rapports-limits] li").count(),
  };
  check(
    "section « Rapports » : période, figures prises dans la scène, six natures, règle des 5 unités, pas de conservation, synthèse d'une page de la Direction générale (R23), constantes et limites",
    rp.heading === 1 && rp.points >= 8 && rp.constants >= 14 && rp.limits >= 5 &&
      ["figée ensuite", "« — inscriptions rendues dans la scène »", "« — inscriptions redessinées sur l'image »", "« taux saisis »", "« indice »", "Règle des 5 unités", "Une seule chose part au serveur de la démo", "la figure commence volontairement la page 2", "aucun quartier réel n'a moins de 5 unités"].every((w) => text.includes(w)),
    JSON.stringify(rp),
  );
  check("réel et simulé pour les 5 environnements ; constantes 10 h 00 et 15 h 00", (await p.locator("tr[data-env]").count()) === 5 && text.includes("10 h 00") && text.includes("15 h 00"));
  check("lien vers le banc (/bench) et retour à l'accueil", (await p.locator('main a[href="/bench"]').count()) === 1 && (await p.locator('a[href="/"]').count()) >= 1);
  if (process.env.SHOT_ABOUT) {
    await p.screenshot({ path: process.env.SHOT_ABOUT, fullPage: true });
    console.log(`capture : ${process.env.SHOT_ABOUT}`);
  }
  await ctx.close();
}

async function benchPage() {
  console.log("\n== /bench");
  const r = await fetch(`${BASE}/bench`);
  check("/bench → 200", r.status === 200, String(r.status));
  const html = await r.text();
  check("/bench : section « Réseau d'eau » (ancre #aqueduc) et lien de retour vers l'accueil (/)", html.includes('id="aqueduc"') && /<nav[^>]*>.*?<a[^>]*href="\/"/s.test(html));
  const csv = await fetch(`${BASE}/bench/aqueduc.csv`);
  check("/bench/aqueduc.csv → 200", csv.status === 200, String(csv.status));
}


/** Plans du déneigement par `window.__territoire.snow` : « A:programmee »… */
const snowPlans = (p: Page) => p.evaluate(() => ((window as any).__territoire.snow.plans() as { zone: string; ban: string; lights: string }[]).map((x) => `${x.zone}:${x.ban}`).join(" "));

/** État (feature-state) des feux d'une zone, lus par querySourceFeatures. */
const lightStates = (p: Page, zone: string) =>
  p.evaluate((z) => {
    const map = (window as any).__territoire.map;
    const ids = new Set<string>(map.querySourceFeatures("dn-lights").filter((f: any) => f.properties.zone === z).map((f: any) => String(f.id)));
    const out: Record<string, number> = {};
    for (const id of ids) {
      const st = map.getFeatureState({ source: "dn-lights", id }).lights ?? "eteint";
      out[st] = (out[st] ?? 0) + 1;
    }
    return out;
  }, zone);

/** Textes du menu de la cloche (ouvert puis refermé). */
async function bellText(p: Page) {
  await p.locator(".tr-bell-btn").click();
  const pop = p.getByRole("dialog", { name: "Alertes" });
  await pop.waitFor({ timeout: 5_000 }).catch(() => {});
  const text = await pop.innerText().catch(() => "");
  await p.keyboard.press("Escape");
  return text;
}

/**
 * Déneigement (HTML-in-Canvas ou classique), horloge épinglée : décision en deux gestes à 08:00
 * (A et B programmées, C non, alerte « décider » retirée de la cloche), interdiction en vigueur et
 * feux de A allumés (et clignotants) à 23:30, fiche de la zone A au clic sur son marquage ; à 00:30,
 * une décision change la nuit en cours tout de suite (R11) ; à 16:00 sur une page neuve, la décision
 * reste possible, avec une mise en garde (R11 : jamais bloquée). La légende (mention de simulation,
 * attribution des zones) est visible sans défiler à 1440 × 860.
 */
/**
 * Mention de simulation et attribution des zones de la légende : dans le pied fixe du panneau (hors de
 * la zone qui défile), entières dans le panneau et non recouvertes (élément du dessus en leur centre).
 */
async function legendVisible(p: Page) {
  return p.evaluate(() => {
    const panel = document.querySelector<HTMLElement>(".dn-panel");
    const items = [document.querySelector<HTMLElement>(".dn-sim-note"), document.querySelector<HTMLElement>(".dn-legend .dn-credit")];
    if (!panel || items.some((e) => !e)) return { ok: false, detail: "absent" };
    const r = panel.getBoundingClientRect();
    const ok = items.map((e) => {
      const q = e!.getBoundingClientRect();
      const top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
      return q.height > 0 && q.top >= r.top && q.bottom <= r.bottom + 0.5 && !!top && e!.contains(top) && !!e!.closest(".tr-envpanel-foot") && !e!.closest(".tr-envpanel-scroll");
    });
    return { ok: ok.every(Boolean), detail: `panneau ${Math.round(r.top)}–${Math.round(r.bottom)} · ${items.map((e) => { const q = e!.getBoundingClientRect(); return `${Math.round(q.top)}–${Math.round(q.bottom)}`; }).join(" ")}` };
  });
}

/**
 * Déneigement (`ONLY=deneigement`), dans un mode : décision de l'interdiction, feux, fiche de zone,
 * nuit de la veille (R10) et décision de nuit (R11), puis à 16:00 une décision tardive ; le rapport
 * des Travaux publics reprend les décisions de la journée dans les mots du métier (« zone B »,
 * « zones A, B et C », « Aucune interdiction de stationner cette nuit »), à partir de minuit.
 */
async function deneigement(b: Browser, mode: "hic" | "classic") {
  const DN = `/carte/deneigement?mode=${mode}`;
  console.log(`\n== ${DN} : décision de l'interdiction, feux, fiche de zone`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${DN}`);
  await p.waitForFunction(() => (window as any).__territoire?.snow, null, { timeout: 45_000 });
  await setClock(p, atHour(SCENARIO_DAY, "10:30"));
  if (mode === "hic") {
    const active = await p
      .waitForFunction(() => {
        const w = window as any;
        const L = w.__hicMap?.layer;
        return w.__territoire.store.getState().api === "active" && L && ["zone:A", "zone:B", "zone:C"].every((k) => L.panels.get(k)?.tex);
      }, null, { timeout: 25_000 })
      .then(() => true)
      .catch(() => false);
    const st = await p.evaluate(() => ({ mode: (window as any).__territoire.store.getState().mode, keys: [...(window as any).__hicMap.layer.panels.keys()].sort().join(" "), markers: document.querySelectorAll(".maplibregl-marker").length }));
    check("HTML-in-Canvas actif : trois marquages au sol zone:A, zone:B, zone:C capturés, aucun marqueur DOM", active && st.mode === "hic" && st.keys === "zone:A zone:B zone:C" && st.markers === 0, JSON.stringify(st));
  } else {
    const n = await p.locator(".dn-flat .dn-mark").count();
    check("mode classique : trois étiquettes de zones (marqueurs DOM)", n === 3, String(n));
  }
  await p.waitForTimeout(1200);
  const marks = await p.evaluate((hic) => {
    const sel = hic ? '.maplibregl-canvas > [data-panel^="zone:"]' : ".dn-flat .dn-mark";
    return [...document.querySelectorAll<HTMLElement>(sel)].map((e) => ({ name: e.querySelector(".dn-mark-name")?.textContent, state: e.querySelector(".dn-mark-state")?.textContent ?? null, figs: e.querySelectorAll(".aq-num").length, focusable: e.tabIndex >= 0 && e.tagName === "BUTTON" }));
  }, mode === "hic");
  check(
    "10:30 : marquages « Zone A/B/C », « Interdiction ce soir » (décision par défaut), un seul chiffre chacun, focusables",
    marks.length === 3 && marks.every((m) => /^Zone [ABC]$/.test(m.name ?? "") && m.state === "Interdiction ce soir" && m.figs === 1 && m.focusable),
    JSON.stringify(marks),
  );
  const panel = await p.locator(".dn-panel").innerText();
  check("panneau : météo (source, neige des prochaines 36 h, crédit), « Décidée à 10 h 00 par la direction (simulé) »", /Neige · prochaines 36 h/i.test(panel) && /(Environnement Canada|Simulation)/.test(panel) && /Météo : Environnement et Changement climatique Canada/.test(panel) && panel.includes("Décidée à 10 h 00 par la direction (simulé)"), panel.slice(0, 200).replace(/\n/g, " | "));
  check("légende : « Simulation : feux inspirés du système de la Ville de Québec » et attribution des zones", panel.includes("Simulation : feux inspirés du système de la Ville de Québec") && panel.includes("Zones de stationnement de nuit : Ville de Trois-Rivières, Données Québec, CC-BY 4.0"));
  const ticks = await p.locator(".tr-tl-ticks li").evaluateAll((els) => els.map((e) => ({ env: e.getAttribute("data-env"), label: e.querySelector("button")?.getAttribute("aria-label") ?? "", tip: e.querySelector(".tr-tip b")?.textContent ?? "" })));
  check(
    "frise : 8 repères des environnements actifs (dont le début de la collecte à 7 h 00), heures au format « 15 h 00 » dans les bulles et les noms accessibles",
    ticks.length === 8 && ticks.every((x) => /^\d{1,2} h \d{2}$/.test(x.tip) && /aller à \d{1,2} h \d{2}$/.test(x.label)) && ticks.some((x) => x.tip === "15 h 00") && ticks.some((x) => x.env === "collecte" && x.tip === "7 h 00"),
    JSON.stringify(ticks.slice(0, 3)),
  );
  const leg1030 = await legendVisible(p);
  check("10:30, 1440 × 860 : mention de simulation et attribution des zones visibles sans défiler", leg1030.ok, leg1030.detail);
  if (mode === "hic" && process.env.SHOT_DN_1030) {
    await p.waitForTimeout(1500);
    await p.screenshot({ path: process.env.SHOT_DN_1030 });
    console.log(`capture : ${process.env.SHOT_DN_1030}`);
  }

  // 08:00 : décision en deux gestes
  await setClock(p, atHour(SCENARIO_DAY, "08:00"));
  await p.waitForTimeout(400);
  const before = await bellText(p);
  check("08:00 : la cloche demande de décider l'interdiction", /décider l'interdiction/.test(before), before.slice(0, 120).replace(/\n/g, " | "));
  const box = (z: string) => p.locator(".dn-zone-opt", { hasText: `Zone ${z}` }).locator("input");
  // rien de coché : le bouton dit ce qu'il fait par un verbe, en style secondaire, et une ligne dit qu'il annule l'interdiction
  const emptyBtn = p.locator(".dn-decide-btn");
  const emptyNote = (await p.locator(".dn-caution").innerText().catch(() => "")) || "";
  const emptyLook = await emptyBtn.evaluate((e) => ({ pri: e.classList.contains("aq-pri"), bg: getComputedStyle(e).backgroundColor }));
  check(
    "08:00 : aucune zone cochée ; bouton actif « Décider : aucune interdiction », style secondaire (pas aq-pri), « annule l'interdiction de ce soir » (aria-describedby)",
    !(await box("A").isChecked()) && !(await box("B").isChecked()) && !(await box("C").isChecked()) && (await emptyBtn.innerText()) === "Décider : aucune interdiction" && (await emptyBtn.isEnabled()) && !emptyLook.pri && /annule l'interdiction de ce soir/.test(emptyNote) && (await emptyBtn.getAttribute("aria-describedby")) === (await p.locator(".dn-caution").getAttribute("id")),
    `${await emptyBtn.innerText()} · ${JSON.stringify(emptyLook)} · ${emptyNote}`,
  );
  if (process.env.SHOT_DN_0800) {
    await p.waitForTimeout(800);
    await p.screenshot({ path: process.env.SHOT_DN_0800 });
    console.log(`capture : ${process.env.SHOT_DN_0800}`);
  }
  await box("A").check();
  await box("B").check();
  const dirty = await p.locator(".dn-decided").innerText();
  check("A et B cochées, non enregistrées : « Modifications non enregistrées », bouton principal « Décider pour ce soir », aucune action encore", dirty.includes("Modifications non enregistrées") && (await emptyBtn.innerText()) === "Décider pour ce soir" && (await emptyBtn.evaluate((e) => e.classList.contains("aq-pri"))) && (await p.evaluate(() => (window as any).__territoire.store.getState().actions.length)) === 0, dirty);
  await p.getByRole("button", { name: "Décider pour ce soir" }).click();
  await p.waitForTimeout(300);
  check("A et B programmées, C sans interdiction (__territoire.snow.plans)", (await snowPlans(p)) === "A:programmee B:programmee C:aucune", await snowPlans(p));
  check("panneau : « Décidée par vous à 8 h 00 », plus de modification non enregistrée", (await p.locator(".dn-decided").innerText()).includes("Décidée par vous à 8 h 00") && !(await p.locator(".dn-decided").innerText()).includes("non enregistrées"), await p.locator(".dn-decided").innerText());
  const actions = await p.evaluate(() => (window as any).__territoire.store.getState().actions.map((a: any) => `${a.kind}:${(a.zones ?? []).join("")}`));
  check("une seule action « ban » A+B enregistrée", JSON.stringify(actions) === JSON.stringify(["ban:AB"]), JSON.stringify(actions));
  const after = await bellText(p);
  check("la cloche ne demande plus de « décider »", !/décider/i.test(after), after.slice(0, 120).replace(/\n/g, " | "));
  const prog = await lightStates(p, "A");
  check("feux de A programmés (feature-state)", (prog.programme ?? 0) > 0 && Object.keys(prog).length === 1, JSON.stringify(prog));

  // 23:30 : interdiction en vigueur, feux de A allumés et clignotants
  await setClock(p, atHour(SCENARIO_DAY, "23:30"));
  await p.waitForTimeout(1500);
  check("23:30 : A et B en vigueur, C sans interdiction", (await snowPlans(p)) === "A:en-vigueur B:en-vigueur C:aucune", await snowPlans(p));
  const lit = await lightStates(p, "A");
  const off = await lightStates(p, "C");
  check("23:30 : tous les feux de A allumés (querySourceFeatures + feature-state), ceux de C éteints", (lit.allume ?? 0) > 20 && Object.keys(lit).length === 1 && (off.eteint ?? 0) > 0 && Object.keys(off).length === 1, `A ${JSON.stringify(lit)} · C ${JSON.stringify(off)}`);
  const phases = new Set<string>();
  for (let i = 0; i < 5; i++) {
    phases.add(await p.evaluate(() => JSON.stringify((window as any).__territoire.map.getPaintProperty("dn-lights", "circle-opacity"))));
    await p.waitForTimeout(260);
  }
  check("feux allumés clignotants (circle-opacity alternée)", phases.size === 2, `${phases.size} phase(s)`);
  const leg2330 = await legendVisible(p);
  const night2330 = await p.locator(".dn-decide").innerText();
  check("23:30 : légende visible sans défiler ; « En vigueur jusqu'à 6 h », jamais « Trop tard »", leg2330.ok && night2330.includes("En vigueur jusqu'à 6 h") && !/trop tard/i.test(night2330), `${leg2330.detail} · ${night2330.replace(/\n/g, " | ")}`);
  const night = await p.evaluate((hic) => {
    const sel = hic ? '.maplibregl-canvas > [data-panel="zone:A"]' : ".dn-flat .dn-mark";
    const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.querySelector(".dn-mark-name")?.textContent === "Zone A");
    return { state: el?.querySelector(".dn-mark-state")?.textContent, fig: el?.querySelector(".dn-mark-fig")?.textContent };
  }, mode === "hic");
  check("marquage de A : « Stationnement interdit · 23 h – 6 h » et l'avancement en %", night.state === "Stationnement interdit · 23 h – 6 h" && /%\s*déneigé/.test(night.fig ?? ""), JSON.stringify(night));
  // captures dans chaque phase du clignotement : début de phase repéré, puis une image dessinée
  for (const [want, path] of [[1, process.env.SHOT_DN_2330], [0.4, process.env.SHOT_DN_2330_LOW]] as const) {
    if (mode !== "hic" || !path) continue;
    await p.waitForFunction(
      (v) => {
        const w = window as any;
        const cur = w.__territoire.map.getPaintProperty("dn-lights", "circle-opacity")[2];
        const fresh = cur === v && w.__dnPhase !== v;
        w.__dnPhase = cur;
        return fresh;
      },
      want,
      { timeout: 5_000, polling: 30 },
    ).catch(() => {});
    await p.waitForTimeout(120);
    await p.screenshot({ path });
    console.log(`capture : ${path}`);
  }

  // clic sur le marquage de A → fiche
  if (mode === "hic") {
    const pt = await p.evaluate(() => {
      const q = (window as any).__hicMap.layer.panels.get("zone:A");
      const box = (window as any).__territoire.map.getCanvas().getBoundingClientRect();
      if (!q?.proj) return null;
      const [x, y] = q.proj.project(q.w / 2, q.h * 0.3);
      return { x: box.left + x, y: box.top + y };
    });
    check("marquage de A dessiné dans la scène", !!pt);
    if (pt) {
      await p.mouse.move(pt.x, pt.y);
      await p.waitForTimeout(800);
      await p.mouse.click(pt.x, pt.y);
    }
  } else {
    await p.locator(".dn-flat .dn-mark", { hasText: "Zone A" }).click();
  }
  const card = await p.locator("[data-testid=inspector]").innerText({ timeout: 5_000 }).catch(() => "");
  check(
    "clic sur le marquage de A → fiche « Zone A » : état, décision, feux par état, ressources, avancement, attribution",
    /Zone A\s+Zone de stationnement de nuit/.test(card) && card.includes("Stationnement interdit · 23 h – 6 h") && card.includes("Décidée par vous à 8 h 00") && /Feux allumés\s+102/.test(card) && /Ressources assignées · 8/i.test(card) && card.includes("Avancement") && card.includes("Zones de stationnement de nuit : Ville de Trois-Rivières, Données Québec, CC-BY 4.0"),
    card.slice(0, 160).replace(/\n/g, " | "),
  );
  if (mode === "hic" && process.env.SHOT_DN_CARD) {
    await p.waitForTimeout(1500);
    await p.screenshot({ path: process.env.SHOT_DN_CARD });
    console.log(`capture : ${process.env.SHOT_DN_CARD}`);
  }
  // réaffectation de nuit (R5) : permise, la fiche suit
  await p.locator(".dn-res summary").click();
  await p.getByLabel(/Zone assignée à CH-01 \(/).selectOption("C");
  await p.waitForTimeout(300);
  const moved = await p.evaluate(() => (window as any).__territoire.snow.plans().find((x: any) => x.zone === "C").resources.includes("CH-01"));
  check("23:30 : réaffectation de CH-01 à la zone C appliquée (de nuit)", moved && /Ressources assignées · 7/i.test(await p.locator("[data-testid=inspector]").innerText()));
  await p.keyboard.press("Escape");
  check("Échap referme la fiche", (await p.locator("[data-testid=inspector]").count()) === 0);
  // R10 : la nuit appartient à l'opération de la veille ; la décision A+B de 08:00 tient à 00:30
  await setClock(p, atHour(atHour(SCENARIO_DAY, "12:00") + 24 * 3_600_000, "00:30"));
  await p.waitForTimeout(1500);
  const c030 = await lightStates(p, "C");
  const decided = await p.locator(".dn-decided").innerText();
  check(
    "R10, 00:30 le lendemain : A et B toujours en vigueur, C non (feux éteints), « Décidée par vous à 8 h 00 »",
    (await snowPlans(p)) === "A:en-vigueur B:en-vigueur C:aucune" && (c030.eteint ?? 0) > 0 && Object.keys(c030).length === 1 && decided.includes("Décidée par vous à 8 h 00"),
    `${await snowPlans(p)} · C ${JSON.stringify(c030)} · ${decided}`,
  );
  check("R10, 00:30 : la zone C n'a pas de case cochée", !(await box("C").isChecked()) && (await box("A").isChecked()));
  // R11 : à 00:30, une décision change la nuit en cours tout de suite (C ajoutée, feux allumés)
  await box("C").check();
  await p.getByRole("button", { name: "Appliquer à la nuit en cours" }).click();
  await p.waitForTimeout(1200);
  const c030b = await lightStates(p, "C");
  check(
    "R11, 00:30 : C ajoutée → A, B et C en vigueur tout de suite, feux de C allumés, « Décidée par vous à 0 h 30 »",
    (await snowPlans(p)) === "A:en-vigueur B:en-vigueur C:en-vigueur" && (c030b.allume ?? 0) > 0 && Object.keys(c030b).length === 1 && (await p.locator(".dn-decided").innerText()).includes("Décidée par vous à 0 h 30"),
    `${await snowPlans(p)} · C ${JSON.stringify(c030b)} · ${await p.locator(".dn-decided").innerText()}`,
  );
  // le rapport des Travaux publics à 0 h 30 : la journée simulée repart de minuit ; la décision de
  // 0 h 30 y est (zones A, B et C), celle de 8 h 00 la veille non
  await openReportLive(p, "travaux-publics", mode);
  await p.locator(".rp-screen .rp-journal li").first().waitFor({ timeout: 10_000 }).catch(() => {});
  const night0030 = await liveJournal(p);
  check(
    "rapport à 0 h 30 le lendemain : « Interdiction de stationner la nuit décrétée — zones A, B et C » par le visiteur à 0 h 30, seule ; rien de la veille",
    JSON.stringify(night0030) === JSON.stringify(["0 h 30 Interdiction de stationner la nuit décrétée — zones A, B et C · vous, pendant la visite"]) && (await p.locator(".rp-screen .rp-period").innerText()).endsWith("de 0 h 00 à 0 h 30"),
    JSON.stringify(night0030),
  );
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();

  // 16:00 sur une page neuve : décision tardive, toujours possible (R11)
  const ctx2 = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p2 = await ctx2.newPage();
  const errors2 = collectErrors(p2);
  await p2.goto(`${BASE}${DN}`);
  await p2.waitForFunction(() => (window as any).__territoire?.snow, null, { timeout: 45_000 });
  await setClock(p2, atHour(SCENARIO_DAY, "16:00"));
  await p2.waitForTimeout(1200);
  const btn = p2.getByRole("button", { name: "Décider pour ce soir" });
  const describedBy = async () => {
    const id = (await btn.getAttribute("aria-describedby")) ?? "";
    return id ? await p2.locator(`[id="${id}"]`).innerText().catch(() => "") : "";
  };
  check("16:00 : décision par défaut gardée (A, B, C programmées par la direction), cases cochées en conséquence", (await snowPlans(p2)) === "A:programmee B:programmee C:programmee" && (await p2.locator(".dn-zone-opt input:checked").count()) === 3);
  const idle = await describedBy();
  const idlePanel = await p2.locator(".dn-decide").innerText();
  check(
    "16:00, rien de changé : « Décider pour ce soir » actif, aucune mise en garde « Décision tardive » à côté de « Décidée à 10 h 00 par la direction (simulé) »",
    (await btn.isEnabled()) && idle === "" && !/tardive/i.test(idlePanel) && idlePanel.includes("Décidée à 10 h 00 par la direction (simulé)"),
    `${idle} · ${idlePanel.replace(/\n/g, " | ")}`,
  );
  if (process.env.SHOT_DN_1600) {
    await p2.waitForTimeout(800);
    await p2.screenshot({ path: process.env.SHOT_DN_1600 });
    console.log(`capture : ${process.env.SHOT_DN_1600}`);
  }
  const box2 = (z: string) => p2.locator(".dn-zone-opt", { hasText: `Zone ${z}` }).locator("input");
  await box2("A").uncheck();
  await box2("C").uncheck();
  const reason = await describedBy();
  check(
    "R11, 16:00, choix en cours : bouton actif, mise en garde « Décision tardive : les résidents auront moins de temps pour déplacer leur véhicule. » (aria-describedby)",
    (await btn.isEnabled()) && reason === "Décision tardive : les résidents auront moins de temps pour déplacer leur véhicule.",
    reason,
  );
  await btn.click();
  await p2.waitForTimeout(300);
  check("R11, 16:00 : la décision (B seule) est acceptée et programme l'interdiction du soir", (await snowPlans(p2)) === "A:aucune B:programmee C:aucune" && (await p2.locator(".dn-decided").innerText()).includes("Décidée par vous à 16 h 00"), `${await snowPlans(p2)} · ${await p2.locator(".dn-decided").innerText()}`);
  check("16:00, une fois décidée : plus de mise en garde tardive", !/tardive/i.test(await p2.locator(".dn-decide").innerText()));
  const page16 = (await p2.locator("body").innerText()) + (await bellText(p2));
  check("16:00 : aucun « Trop tard » dans la page ni dans la cloche", !/trop tard/i.test(page16));
  // puis rien de coché : « Décider : aucune interdiction » ; le rapport des Travaux publics reprend les trois décisions du jour
  await box2("B").uncheck();
  await p2.getByRole("button", { name: "Décider : aucune interdiction" }).click({ timeout: 5_000 }).catch(() => {});
  await p2.waitForTimeout(300);
  check("16:00, « Décider : aucune interdiction » : plus d'interdiction ce soir", (await snowPlans(p2)) === "A:aucune B:aucune C:aucune", await snowPlans(p2));
  await openReportLive(p2, "travaux-publics", mode);
  await p2.locator(".rp-screen .rp-journal li", { hasText: "Aucune interdiction" }).waitFor({ timeout: 10_000 }).catch(() => {});
  const day16 = await liveJournal(p2);
  check(
    "rapport des Travaux publics à 16 h 00 : la décision de 10 h 00 de la direction (zones A, B et C), puis « zone B » et « Aucune interdiction de stationner cette nuit — zones A, B et C » par le visiteur",
    JSON.stringify(day16) ===
      JSON.stringify([
        "10 h 00 Interdiction de stationner la nuit décrétée — zones A, B et C · direction (simulé)",
        "16 h 00 Interdiction de stationner la nuit décrétée — zone B · vous, pendant la visite",
        "16 h 00 Aucune interdiction de stationner cette nuit — zones A, B et C · vous, pendant la visite",
      ]),
    JSON.stringify(day16),
  );
  const ban16 = await keyFigure(p2, "Stationnement de nuit");
  check("chiffre clé « Stationnement de nuit » : « Aucune interdiction en vigueur ni programmée » (simulé)", ban16?.value === "Aucune interdiction en vigueur ni programmée" && ban16.nature === "simulé", JSON.stringify(ban16));
  check("aucune erreur console (16:00)", errors2.length === 0, errors2.join(" | "));
  await ctx2.close();
}

/**
 * Ruling P2 : `/api/territoire/meteo` répond 500 ; le panneau du déneigement affiche « Météo
 * indisponible » et garde la neige simulée, sans plantage ; l'API revenue (réponse de la fiche
 * réelle versionnée), « Réessayer » rétablit la prévision. Le rapport des Travaux publics s'affiche
 * entier pendant la panne, précipitations « simulé » (12 cm), puis « réel » (8 cm) une fois l'API revenue.
 */
/** Rapport des Travaux publics ouvert sans rechargement : son chiffre « Précipitations » et ce qui est affiché. */
async function rainReport(p: Page) {
  await openReportLive(p, "travaux-publics", "classic");
  await p.waitForFunction(() => document.querySelectorAll('.rp-screen [data-table="secteurs-aqueduc"] tbody tr').length === 10, null, { timeout: 15_000 }).catch(() => {});
  const key = await keyFigure(p, "Précipitations");
  const whole = await p.evaluate(() => ({
    keys: document.querySelectorAll(".rp-screen .rp-key").length,
    tables: document.querySelectorAll(".rp-screen .rp-table").length,
    sources: document.querySelectorAll(".rp-screen .rp-sources li").length,
    print: [...document.querySelectorAll<HTMLButtonElement>(".rp-screen .rp-actions button")].some((x) => x.textContent === "Imprimer / PDF" && !x.disabled),
  }));
  return { key, whole };
}

async function meteoDown(b: Browser) {
  console.log("\n== /api/territoire/meteo → 500 : panneau du déneigement");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  let calls = 0;
  await ctx.route("**/api/territoire/meteo", (r) => {
    calls++;
    return r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"panne simulée"}' });
  });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/carte/deneigement?mode=classic`);
  await p.waitForFunction(() => (window as any).__territoire?.snow, null, { timeout: 45_000 });
  await setClock(p, atHour(SCENARIO_DAY, "08:00"));
  const off = await p.locator(".dn-weather", { hasText: "Météo indisponible" }).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  const w = await p.locator(".dn-weather").innerText().catch(() => "");
  check("500 : « Météo indisponible », source « Simulation », 12 cm simulés, crédit météo", off && /Simulation/.test(w) && /12\s*cm/.test(w) && /Météo : Environnement et Changement climatique Canada/.test(w), w.replace(/\n/g, " | "));
  check("500 : le reste du panneau fonctionne (décision possible, plans calculés)", (await p.locator(".dn-decide-btn").isEnabled()) && (await snowPlans(p)) === "A:aucune B:aucune C:aucune");
  const legOff = await legendVisible(p);
  check("500, 08:00, 1440 × 860 : mention de simulation et attribution des zones visibles sans défiler", legOff.ok, legOff.detail);
  await setClock(p, atHour(SCENARIO_DAY, "23:30"));
  await p.waitForTimeout(800);
  const legOffNight = await legendVisible(p);
  check("500, 23:30 : légende visible sans défiler (« Météo indisponible » affichée)", legOffNight.ok && (await p.locator(".dn-weather-off").count()) === 1, legOffNight.detail);
  if (process.env.SHOT_DN_METEO_OFF) {
    await p.screenshot({ path: process.env.SHOT_DN_METEO_OFF });
    console.log(`capture : ${process.env.SHOT_DN_METEO_OFF}`);
  }
  await setClock(p, atHour(SCENARIO_DAY, "08:00"));
  await p.waitForTimeout(300);
  // le rapport des Travaux publics pendant la panne : entier, précipitations simulées (jamais bloqué)
  const rain = await rainReport(p);
  check(
    "500, rapport des Travaux publics : « Neige attendue d'ici la nuit : 12 cm » (simulé), rapport entier (chiffres, tableaux, sources), « Imprimer / PDF » actif",
    rain.key?.value === "Neige attendue d'ici la nuit : 12 cm" && rain.key.nature === "simulé" && rain.whole.keys === 5 && rain.whole.tables === 3 && rain.whole.sources > 0 && rain.whole.print,
    JSON.stringify(rain),
  );
  await p.locator(".rp-screen .rp-actions a", { hasText: /^Ouvrir Déneigement$/ }).click({ timeout: 10_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__territoire?.snow && !document.querySelector(".rp-screen") && document.querySelector(".dn-weather"), null, { timeout: 30_000 }).catch(() => {});
  // l'API revient : la fiche réelle versionnée, avec 8 cm de neige pour la nuit
  const fixture = parseCityPage(JSON.parse(await readFile(new URL("../fixtures/eccc-citypage-snow.json", import.meta.url), "utf8")))!;
  fixture.periods = fixture.periods.map((x, i) => (i === 1 ? { ...x, snowCm: 8 } : { ...x, snowCm: null }));
  await ctx.unroute("**/api/territoire/meteo");
  await ctx.route("**/api/territoire/meteo", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ forecast: fixture }) }));
  await p.getByRole("button", { name: "Réessayer" }).click();
  const back = await p.locator(".dn-src", { hasText: "Environnement Canada" }).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  const w2 = await p.locator(".dn-weather").innerText().catch(() => "");
  check("API revenue, « Réessayer » : source « Environnement Canada », 8 cm, plus de « Météo indisponible »", back && /8\s*cm/.test(w2) && !w2.includes("Météo indisponible"), w2.replace(/\n/g, " | "));
  const real = await rainReport(p);
  check("API revenue, rapport des Travaux publics : « Neige attendue d'ici la nuit : 8 cm » (réel)", real.key?.value === "Neige attendue d'ici la nuit : 8 cm" && real.key.nature === "réel", JSON.stringify(real.key));
  check("aucune exception (500 attendus en console seulement)", errors.length === 0 && calls >= 1, `${calls} appel(s) en panne · ${errors.join(" | ")}`);
  await ctx.close();
}

/**
 * Jour de neige réel : la fiche versionnée (eccc-citypage-snow) avec 8 cm ce soir et un avertissement
 * de neige ; la source est « Environnement Canada », l'avertissement s'affiche, et la légende reste
 * visible sans défiler à 1440 × 860 (le jour et la nuit).
 */
async function snowDay(b: Browser) {
  console.log("\n== jour de neige (fiche réelle + avertissement) : légende du déneigement");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const fixture = parseCityPage(JSON.parse(await readFile(new URL("../fixtures/eccc-citypage-snow.json", import.meta.url), "utf8")))!;
  fixture.periods = fixture.periods.map((x, i) => (i === 1 ? { ...x, snowCm: 8 } : { ...x, snowCm: null }));
  fixture.warnings = [{ title: "AVERTISSEMENT DE NEIGE EN VIGUEUR", type: "warning", expires: "" }];
  await ctx.route("**/api/territoire/meteo", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ forecast: fixture }) }));
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/carte/deneigement?mode=classic`);
  await p.waitForFunction(() => (window as any).__territoire?.snow, null, { timeout: 45_000 });
  await setClock(p, atHour(SCENARIO_DAY, "10:30"));
  const shown = await p.locator(".dn-weather-warn", { hasText: "AVERTISSEMENT DE NEIGE" }).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  const w = await p.locator(".dn-weather").innerText().catch(() => "");
  check("neige réelle : source « Environnement Canada », 8 cm, avertissement affiché", shown && /Environnement Canada/.test(w) && /8\s*cm/.test(w), w.replace(/\n/g, " | "));
  const legDay = await legendVisible(p);
  check("neige réelle, 10:30, 1440 × 860 : mention de simulation et attribution des zones visibles sans défiler", legDay.ok, legDay.detail);
  await setClock(p, atHour(SCENARIO_DAY, "23:30"));
  await p.waitForTimeout(800);
  const legNight = await legendVisible(p);
  check("neige réelle, 23:30 : légende visible sans défiler", legNight.ok, legNight.detail);
  if (process.env.SHOT_DN_SNOW) {
    await p.screenshot({ path: process.env.SHOT_DN_SNOW });
    console.log(`capture : ${process.env.SHOT_DN_SNOW}`);
  }
  // ressources dépliées : seul le milieu défile, la légende reste en place
  await p.locator(".dn-res summary").click();
  await p.waitForTimeout(300);
  const legOpen = await legendVisible(p);
  const scrolls = await p.evaluate(() => { const e = document.querySelector<HTMLElement>(".dn-panel .tr-envpanel-scroll"); return !!e && e.scrollHeight > e.clientHeight; });
  check("ressources dépliées : le milieu du panneau défile, la légende reste visible", legOpen.ok && scrolls, legOpen.detail);
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Collecte (environnement actif) : l'accueil à 10:00 montre l'état des tournées et les alertes de la
 * collecte, lues dans le résumé chargé par le navigateur ; depuis le déneigement, la cloche liste la
 * tournée en panne de la matinée de démo (C14), en retard, y mène sans rechargement (même carte), le
 * focus est consommé et ouvre la fiche de la tournée, à l'arrêt (« Panne — arrêt 47 min ») ; le
 * panneau et les attributions de la collecte s'affichent ; une rangée d'« Aujourd'hui » amène son camion au centre de la zone libre ;
 * le retour au déneigement la démonte.
 */
async function collecte(b: Browser) {
  console.log("\n== Collecte : accueil à 10:00, cloche → /carte/collecte, panneau, attributions, retour");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/?mode=classic`);
  await setClock(p, atHour(SCENARIO_DAY, "10:00"));
  const snow = await p.locator(".tr-alert", { hasText: "Neige de la nuit : collecte ralentie" }).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  const status = await p.locator('.tr-envcard[data-env="collecte"] .tr-status').innerText().catch(() => "");
  check("accueil à 10:00 : alerte « Neige de la nuit : collecte ralentie », carte « N camions en tournée · … (simulé) »", snow && /^\d+ camions en tournée · (\d+ en retard|aucun en retard) \(simulé\)$/.test(status), status);
  const late = await p.locator(".tr-alert", { hasText: /Tournée [a-z]+-[a-z-]+\d+ en retard de \d+ min/ }).allInnerTexts();
  // C12 : la pause est au plan nominal ; C14 : la panne de la matinée de démo (mar-ord-3, 9 h 20) est
  // la seule tournée en retard, depuis le début de la panne
  check(
    "accueil à 10:00 : une tournée en retard, mar-ord-3, en panne depuis 9 h 20 (C6, C12, C14) ; carte « 1 en retard »",
    late.length === 1 && /Tournée mar-ord-3 en retard de \d+ min/.test(late[0]) && late[0].includes("panne de 47 min à 9 h 20") && late[0].includes("depuis 9 h 20") && /· 1 en retard \(simulé\)$/.test(status),
    late.join(" | ").replace(/\n/g, " ") + ` / ${status}`,
  );
  // C8 : une seule alerte de bacs oubliés pour la journée, « N bacs oubliés signalés dans N tournées (simulé) »
  const binTitles = await p.locator(".tr-alert", { hasText: /oubliés? signalés? dans/ }).evaluateAll((els) => els.map((e) => e.querySelector(".tr-alert-t")?.textContent ?? ""));
  check(
    "accueil à 10:00 : une seule alerte de bacs oubliés pour la journée, « N bacs oubliés signalés dans N tournées (simulé) »",
    binTitles.length === 1 && /\d+ (bac oublié signalé|bacs oubliés signalés) dans \d+ tournées? \(simulé\)$/.test(binTitles[0]),
    binTitles.join(" | "),
  );

  await p.goto(`${BASE}/carte/deneigement?mode=classic`);
  await p.locator(".tr-envpanel h2", { hasText: "Déneigement" }).waitFor({ timeout: 45_000 }).catch(() => {});
  await setClock(p, atHour(SCENARIO_DAY, "10:00"));
  await p.evaluate(() => {
    const w = window as any;
    w.__mapRef = w.__territoire.map;
    w.__noReload = true;
  });
  await p.waitForFunction(() => typeof (window as any).__territoire.store.getState().resume === "object", null, { timeout: 10_000 }).catch(() => {});
  await p.locator(".tr-bell-btn").click();
  const item = p.locator(".tr-bell-item", { hasText: /Tournée mar-ord-3 en retard de \d+ min/ }).first();
  const listed = await item.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  const snowListed = await p.locator(".tr-bell-item", { hasText: /Neige de la nuit : collecte ralentie/ }).count();
  check("cloche du déneigement à 10:00 : la tournée en retard et « Neige de la nuit : collecte ralentie » (alertes de la collecte)", listed && snowListed === 1, `${listed} ${snowListed}`);
  await item.click();
  const moved = await p.waitForURL("**/carte/collecte?mode=classic", { timeout: 10_000 }).then(() => true).catch(() => false);
  const panel = p.locator(".tr-envpanel h2", { hasText: "Collecte" });
  await panel.waitFor({ timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(500);
  const st = await p.evaluate(() => {
    const w = window as any;
    return { env: w.__territoire.env, focus: w.__territoire.store.getState().focus, same: w.__territoire.map === w.__mapRef, noReload: w.__noReload === true, dn: w.__territoire.map.getStyle().layers.filter((l: { id: string }) => l.id.startsWith("dn-")).length };
  });
  check("→ /carte/collecte sans rechargement, même carte, focus consommé, déneigement démonté", moved && st.env === "collecte" && st.same && st.noReload && st.focus === null && st.dn === 0, JSON.stringify(st));
  const focused = await p.locator('[data-testid="inspector"]').innerText({ timeout: 5_000 }).catch(() => "");
  check(
    "focus de la cloche : la fiche de la tournée en retard s'ouvre, « Panne — arrêt 47 min »",
    focused.startsWith("Équipe 3 · ordures") && focused.includes("Panne — arrêt 47 min, reprise vers 10 h 07") && focused.includes("panne de 47 min à 9 h 20"),
    focused.split("\n").slice(0, 4).join(" | "),
  );
  const card = await p.locator('.cl-card[aria-label^="Équipe 3 · ordures"]').first().innerText().catch(() => "");
  check("fiche du camion en panne (marqueur classique) : « Panne — arrêt 47 min »", card.includes("Panne — arrêt 47 min"), card.replace(/\n/g, " | "));
  const text = await p.locator(".cl-panel").innerText().catch(() => "");
  check(
    "panneau « Collecte » : état des tournées (simulé), une ligne « Simulation · AQréseau et RQA » ; « simulé » visible sur la carte des lenteurs",
    /camions? en tournée/.test(text) && text.includes("(simulé)") && text.includes("Simulation · AQréseau et RQA (MRNF), CC-BY 4.0") && text.includes("Carte des lenteurs (8 semaines) · simulé"),
    text.slice(0, 160).replace(/\n/g, " | "),
  );
  // une rangée d'« Aujourd'hui » : la caméra amène le camion au centre de la zone libre, mesurée une
  // fois la fiche de la tournée ouverte
  await p.locator(".cl-today .cl-row-btn").nth(1).click();
  await p.waitForTimeout(2200);
  const centred = await p.evaluate((js) => {
    const w = window as any;
    const f = (0, eval)(js) as [number, number, number, number];
    const sel = document.querySelector('.cl-today tr[data-selected] .cl-row-btn')?.getAttribute("aria-label") ?? "";
    const tour = /tournée (\S+)$/.exec(sel)?.[1];
    const truck = (w.__territoire.collecte.trucks() as { id: string; at: [number, number] }[]).find((x) => x.id === tour);
    if (!truck) return { ok: false, detail: sel };
    const q = w.__territoire.map.project(truck.at);
    const d = Math.hypot(q.x - (f[0] + f[2]) / 2, q.y - (f[1] + f[3]) / 2);
    return { ok: d < 40, detail: `${tour} à ${Math.round(d)} px du centre de la zone libre ${f.map(Math.round).join(",")}` };
  }, FREE_AREA_JS);
  check("rangée « Aujourd'hui » : le camion au centre de la zone libre (fiche ouverte comprise)", centred.ok, centred.detail);
  const attrib = (await p.locator(".maplibregl-ctrl-attrib").textContent().catch(() => "")) ?? "";
  check("attribution de la carte : AQréseau et RQA (MRNF, CC-BY 4.0) et fond de carte", /AQréseau/.test(attrib) && /RQA/.test(attrib) && /ministère des Ressources naturelles et des Forêts, CC-BY 4\.0/.test(attrib) && /OpenFreeMap/.test(attrib), attrib.slice(0, 160));
  await attributionClear(p, "collecte");
  const ticks = await p.locator('.tr-tl-ticks li[data-env="collecte"]').count();
  check("frise : repère « Début de la collecte » à 7 h", ticks === 1, String(ticks));

  // retour au déneigement par le sélecteur : la collecte ne laisse rien
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Déneigement/ }).click();
  await p.waitForURL("**/carte/deneigement**", { timeout: 10_000 }).catch(() => {});
  await p.locator(".tr-envpanel h2", { hasText: "Déneigement" }).waitFor({ timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(300);
  const back = await p.evaluate(() => ({ cl: document.querySelectorAll(".cl-panel").length, attrib: document.querySelector(".maplibregl-ctrl-attrib")?.textContent ?? "", same: (window as any).__territoire.map === (window as any).__mapRef }));
  check("retour au déneigement : panneau et attributions de la collecte retirés, même carte", back.cl === 0 && !/AQréseau/.test(back.attrib) && back.same, JSON.stringify({ cl: back.cl, same: back.same }));
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Surface qui suit un objet en mouvement (spec 5.8, préalable aux cartes des camions) : la surface
 * de test de `/carte/collecte?hicTest=moving` (`MovingFixture`, montée seulement avec ce drapeau)
 * parcourt 200 m en 4 s, en aller-retour ; son texte change toutes les 250 ms.
 */
async function movingHic(b: Browser) {
  console.log("\n== /carte/collecte?mode=hic&hicTest=moving (surface HTML-in-Canvas qui suit un objet en mouvement)");
  const KEY = "test:moving:0";
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}/carte/collecte?mode=hic&hicTest=moving`);
  await setClock(p, NOON);
  const ready = await p
    .waitForFunction((k) => {
      const w = window as any;
      return w.__territoire?.hic?.placementOf(k) && w.__territoire.hic.captures(k) >= 1 && w.__hicMap?.stats().verified >= 1;
    }, KEY, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  check("surface mobile montée, placée et capturée (API active)", ready, JSON.stringify(await p.evaluate(() => (window as any).__hicMap?.stats() ?? null)));
  // compteur des demandes de redessin de la carte (MapLibre compris)
  await p.evaluate(() => {
    const map = (window as any).__territoire.map;
    const orig = map.triggerRepaint;
    (window as any).__repaints = 0;
    map.triggerRepaint = function (...a: unknown[]) {
      (window as any).__repaints++;
      return orig.apply(this, a);
    };
  });

  // 4 s d'échantillons (toutes les 200 ms) : placement à l'écran, captures, texte de la surface
  const sample = () =>
    p.evaluate((k) => {
      const w = window as any;
      return { q: w.__territoire.hic.placementOf(k) as { x: number; y: number } | null, captures: w.__territoire.hic.captures(k) as number, text: document.querySelector(`[data-panel="${k}"]`)?.textContent ?? "", repaints: w.__repaints as number };
    }, KEY);
  const samples = [await sample()];
  const t0 = Date.now();
  while (Date.now() - t0 < 4000) {
    await p.waitForTimeout(200);
    samples.push(await sample());
  }
  const [s0, sN] = [samples[0], samples[samples.length - 1]];
  let moves = 0;
  for (let i = 1; i < samples.length; i++) {
    const [a, c] = [samples[i - 1].q, samples[i].q];
    if (a && c && Math.hypot(c.x - a.x, c.y - a.y) > 0.25) moves++;
  }
  const span = Math.max(...samples.map((x) => (x.q && s0.q ? Math.hypot(x.q.x - s0.q.x, x.q.y - s0.q.y) : 0)));
  const run = { moves, frames: samples.length, span, captures: sN.captures - s0.captures, texts: new Set(samples.map((x) => x.text)).size, repaints: sN.repaints - s0.repaints };
  check("4 s : le placement à l'écran change sur au moins 3 images échantillonnées", run.moves >= 3, `${run.moves} changements sur ${run.frames} échantillons, ${run.span.toFixed(1)} px au plus du départ`);
  // une image par redessin : au moins 5 par seconde, même sans GPU (les captures, 3 au plus, n'y suffisent pas)
  check("4 s : la carte est redessinée tant que la surface se déplace à l'écran (dès 0,5 px)", run.repaints >= 20, `${run.repaints} triggerRepaint`);
  check("4 s : au plus 3 captures alors que le texte change toutes les 250 ms (une capture par élément toutes les 2 s)", run.texts >= 8 && run.captures <= 3, `${run.captures} captures, ${run.texts} textes vus`);

  // clic sur la surface à sa position courante (hit testing avec occlusion sur le placement courant)
  const at = async () =>
    p.evaluate((k) => {
      const w = window as any;
      const q = w.__territoire.hic.placementOf(k);
      const r = w.__territoire.map.getCanvas().getBoundingClientRect();
      return q ? { x: r.left + q.x, y: r.top + q.y } : null;
    }, KEY);
  const before = await p.evaluate(() => ({ clicks: (window as any).__hicTest?.clicks ?? 0, occ: { ...(window as any).__occlusion } }));
  // le pointeur suit la surface (comme un visiteur) : posé sur elle, puis sur sa position courante,
  // et clic sans bouger ; la surface s'est déplacée de quelques px entre-temps (au plus la moitié
  // de sa largeur : le point est encore sur elle)
  const p0 = await at();
  let drift = Infinity;
  if (p0) {
    await p.mouse.move(p0.x, p0.y);
    // requête d'occlusion : une à deux images (lentes sans GPU), renouvelée tant que la surface bouge
    await p.waitForTimeout(800);
    const p1 = await at();
    if (p1) {
      await p.mouse.move(p1.x, p1.y);
      await p.waitForTimeout(300);
      await p.mouse.down();
      const p2 = await at();
      await p.mouse.up();
      if (p2) drift = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    }
    await p.waitForTimeout(300);
  }
  const after = await p.evaluate(() => ({ clicks: (window as any).__hicTest?.clicks ?? 0, occ: { ...(window as any).__occlusion }, drift: 0 }));
  after.drift = Math.round(drift * 10) / 10;
  // reçu sur un verdict d'occlusion frais (renouvelé tant que le pointeur est sur la surface qui bouge) :
  // ni bloqué (échec fermé), ni transmis à la carte
  check(
    "clic à la position courante de la surface mobile : reçu par la surface, verdict d'occlusion frais",
    !!p0 && drift > 0 && drift < 40 && after.clicks === before.clicks + 1 && after.occ.blocked === before.occ.blocked && after.occ.passThrough === before.occ.passThrough,
    `${JSON.stringify(before)} → ${JSON.stringify(after)}`,
  );
  // pointeur immobile 1 s (plus que l'expiration du verdict, 400 ms) pendant que la surface glisse
  // dessous, puis clic sur place : le verdict a été renouvelé, le premier clic n'est pas bloqué
  let still = Infinity;
  const p3 = await at();
  if (p3) {
    await p.mouse.move(p3.x, p3.y);
    await p.waitForTimeout(1000);
    await p.mouse.down();
    const p4 = await at();
    await p.mouse.up();
    if (p4) still = Math.round(Math.hypot(p4.x - p3.x, p4.y - p3.y) * 10) / 10;
    await p.waitForTimeout(300);
  }
  const rest = await p.evaluate(() => ({ clicks: (window as any).__hicTest?.clicks ?? 0, occ: { ...(window as any).__occlusion } }));
  check(
    "pointeur immobile 1 s sur la surface qui glisse, puis clic sur place : reçu sans blocage (verdict renouvelé)",
    still > 0 && still < 40 && rest.clicks === after.clicks + 1 && rest.occ.blocked === after.occ.blocked && rest.occ.passThrough === after.occ.passThrough,
    `glissement ${still} px · ${JSON.stringify(rest)}`,
  );

  // démontage (passage en mode classique) : plus de couche ni de boucle de redessin
  await p.mouse.move(5, 5);
  await p.evaluate(() => (window as any).__territoire.store.setState({ mode: "classic" }));
  await p.waitForTimeout(1500);
  const idle = await p.evaluate(
    () =>
      new Promise<{ repaints: number; layer: boolean; hic: boolean; placement: unknown }>((resolve) => {
        const w = window as any;
        const r0 = w.__repaints;
        setTimeout(() => resolve({ repaints: w.__repaints - r0, layer: !!w.__territoire.map.getLayer("hic-panels"), hic: !!w.__hicMap, placement: w.__territoire.hic.placementOf("test:moving:0") }), 1000);
      }),
  );
  check("après démontage : aucune demande de redessin en 1 s, couche et pilotage retirés", idle.repaints === 0 && !idle.layer && !idle.hic && idle.placement === null, JSON.stringify(idle));
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Zone de la carte que l'interface ne couvre pas, mesurée sur la page indépendamment du module (px du
 * canvas) : à droite du panneau, à gauche de la fiche, au-dessus de la frise, de l'attribution et du
 * sélecteur. Script en texte : tsx ajouterait `__name` aux fonctions nommées, inconnu dans la page.
 */
const FREE_AREA_JS = `(() => {
  const c = window.__territoire.map.getContainer().getBoundingClientRect();
  const rect = (sel) => { const e = document.querySelector(sel); const r = e && e.getBoundingClientRect(); return r && r.width && r.height ? r : null; };
  let x0 = 0, y0 = 0, x1 = c.width, y1 = c.height;
  const panel = rect(".tr-envpanel"); if (panel) x0 = Math.max(x0, panel.right - c.left);
  const card = rect(".aq-inspector"); if (card) x1 = Math.min(x1, card.left - c.left);
  for (const sel of [".aq-timeline", ".maplibregl-ctrl-attrib"]) { const r = rect(sel); if (r && r.right - c.left > x0 && r.left - c.left < x1) y1 = Math.min(y1, r.top - c.top); }
  return [x0, y0, x1, y1];
})()`;

/** Fiches de camion dont la surface (centre et demi-taille, à 10 px près) sort de la zone libre. */
async function cardsOutside(p: Page) {
  const free = (await p.evaluate(FREE_AREA_JS)) as [number, number, number, number];
  const out = await p.evaluate((f) => {
    const w = window as any;
    return [...document.querySelectorAll<HTMLElement>('[data-panel^="truck:"]')]
      .map((e) => ({ k: e.dataset.panel!, q: w.__territoire.hic.placementOf(e.dataset.panel!) as { x: number; y: number } | null }))
      .filter(({ q }) => !q || q.x - 84 < f[0] - 10 || q.x + 84 > f[2] + 10 || q.y - 33 < f[1] - 10 || q.y + 33 > f[3] + 10)
      .map(({ k, q }) => `${k}@${q ? `${Math.round(q.x)},${Math.round(q.y)}` : "absente"}`);
  }, free);
  return { free: free.map(Math.round), out };
}

/** Camions de la Collecte à l'heure épinglée : états, fiches montées, points sur la carte. */
async function trucksState(p: Page) {
  return p.evaluate(async () => {
    const w = window as any;
    const trucks = (w.__territoire.collecte?.trucks() ?? []) as { id: string; state: string }[];
    const src = w.__territoire.map.getSource("cl-trucks");
    const dots = src ? ((await src.getData()) as { features: unknown[] }).features.length : -1;
    return {
      onDuty: trucks.filter((x) => x.state !== "avant" && x.state !== "fini").length,
      notBefore: trucks.filter((x) => x.state !== "avant").length,
      total: trucks.length,
      cards: [...document.querySelectorAll<HTMLElement>('[data-panel^="truck:"]')].map((e) => e.dataset.panel!),
      pins: document.querySelectorAll(".cl-pin .cl-card").length,
      dots,
    };
  });
}

/** Ouvre la Collecte au cadrage des secteurs du jour, horloge épinglée à `hour` de la journée de référence. */
async function openCollecte(p: Page, mode: "hic" | "classic", hour: string) {
  await p.goto(`${BASE}/carte/collecte?mode=${mode}`);
  await p.waitForFunction(() => (window as any).__territoire?.collecte, null, { timeout: 45_000 });
  await setClock(p, atHour(SCENARIO_DAY, hour));
  await p.evaluate(() => {
    const w = window as any;
    w.__territoire.map.jumpTo(w.__territoire.collecte.camera());
  });
}

/**
 * Collecte en direct (spec 5.3, 5.4, 5.8) : camions sur les rues à 10:00, fiches HTML-in-Canvas qui les
 * suivent (8 au plus), fiche d'une tournée ouverte d'un clic sur une fiche, choix d'une semaine qui
 * retrace le parcours ; à 20:00, aucun camion et « Revoir la tournée » ; marqueurs DOM en classique ;
 * passage à l'Aqueduc sans rien laisser.
 */
async function collecteLive(b: Browser) {
  console.log("\n== /carte/collecte?mode=hic à 10:00 (camions en direct, fiches mobiles, fiche de tournée)");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await openCollecte(p, "hic", "10:00");
  const ready = await p
    .waitForFunction(() => {
      const w = window as any;
      const keys = [...document.querySelectorAll<HTMLElement>('[data-panel^="truck:"]')].map((e) => e.dataset.panel!);
      return keys.length > 0 && keys.every((k) => w.__territoire.hic.captures(k) >= 1) && w.__territoire.store.getState().api === "active";
    }, null, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  const s10 = await trucksState(p);
  check("10:00 : au moins 8 camions partis (état ≠ « avant »), en service sur la carte", ready && s10.notBefore >= 8 && s10.onDuty >= 8 && s10.dots === s10.onDuty, JSON.stringify({ ...s10, cards: s10.cards.length }));
  check("fiches des camions : 8 au plus, dans la scène (HTML-in-Canvas), titres « Équipe N · matière »", s10.cards.length >= 1 && s10.cards.length <= 8, `${s10.cards.length} fiches`);
  const titles = await p.locator('[data-panel^="truck:"] .cl-card-t').allInnerTexts();
  check("titre de fiche : « Équipe N · ordures » ou « Équipe N · recyclage »", titles.length > 0 && titles.every((x) => /^Équipe \d+ · (ordures|recyclage)$/.test(x)), titles.slice(0, 3).join(" | "));
  const placed = await cardsOutside(p);
  check("toutes les fiches dans la zone libre : ni sous la frise, le panneau ou l'attribution, ni hors champ", placed.out.length === 0, `zone ${placed.free.join(",")} ; hors zone : ${placed.out.join(" ") || "aucune"}`);

  // 3 s d'échantillons : au moins une fiche suit son camion ; captures au plus toutes les 2 s
  const sample = () =>
    p.evaluate((keys) => {
      const w = window as any;
      return keys.map((k) => ({ k, q: w.__territoire.hic.placementOf(k) as { x: number; y: number } | null, c: w.__territoire.hic.captures(k) as number }));
    }, s10.cards);
  const a = await sample();
  await p.waitForTimeout(3000);
  const z = await sample();
  const moved = a.map((x, i) => (x.q && z[i].q ? Math.hypot(z[i].q!.x - x.q.x, z[i].q!.y - x.q.y) : 0));
  const maxCaps = Math.max(...a.map((x, i) => z[i].c - x.c));
  check("3 s : le placement d'au moins une fiche change (elle suit son camion)", moved.some((d) => d > 0.25), moved.map((d) => d.toFixed(2)).join(" "));
  check("3 s : au plus 2 captures par fiche (une capture par élément toutes les 2 s)", maxCaps <= 2, `${maxCaps} au plus`);
  const attrib = (await p.locator(".maplibregl-ctrl-attrib").textContent().catch(() => "")) ?? "";
  check("attribution de la carte : mention de simulation des camions, AQréseau et RQA", /Camions, tournées et bacs : simulation/.test(attrib) && /AQréseau/.test(attrib) && /RQA/.test(attrib), attrib.slice(0, 120));
  await attributionClear(p, "collecte en direct");

  // clic sur une fiche à sa position courante (la première qui n'est pas cachée par un bâtiment)
  let opened = "";
  // captures de la fiche cliquée avant le clic, 600 ms après, puis 600 ms après sa désélection
  // (« Fermer la fiche », moins de 2 s après la capture du clic) : focus et sélection (version)
  // passent avant la cadence de 2 s des surfaces mobiles (RULES.md, règle 5)
  let recapture: { before: number; after: number; deselected: number } | null = null;
  for (const key of s10.cards) {
    const free = (await p.evaluate(FREE_AREA_JS)) as [number, number, number, number];
    const at = await p.evaluate(
      ([k, f]) => {
        const w = window as any;
        const q = w.__territoire.hic.placementOf(k);
        const r = w.__territoire.map.getCanvas().getBoundingClientRect();
        // dans la zone libre seulement (jamais sous la frise, le panneau ni l'attribution)
        return q && q.x > f[0] && q.x < f[2] && q.y > f[1] && q.y < f[3] ? { x: r.left + q.x, y: r.top + q.y } : null;
      },
      [key, free] as const,
    );
    if (!at) continue;
    await p.mouse.move(at.x, at.y);
    await p.waitForTimeout(700);
    const at2 = await p.evaluate((k) => {
      const w = window as any;
      const q = w.__territoire.hic.placementOf(k);
      const r = w.__territoire.map.getCanvas().getBoundingClientRect();
      return q ? { x: r.left + q.x, y: r.top + q.y } : null;
    }, key);
    const before = await p.evaluate((k) => (window as any).__territoire.hic.captures(k) as number, key);
    if (at2) await p.mouse.click(at2.x, at2.y);
    await p.waitForTimeout(600);
    const after = await p.evaluate((k) => (window as any).__territoire.hic.captures(k) as number, key);
    opened = await p.locator('[data-testid="inspector"]').innerText({ timeout: 1500 }).catch(() => "");
    if (opened) {
      opened = `${key} → ${opened.split("\n")[0]}`;
      await p.getByRole("button", { name: "Fermer la fiche" }).click();
      await p.waitForTimeout(600);
      const deselected = await p.evaluate((k) => (window as any).__territoire.hic.captures(k) as number, key);
      recapture = { before, after, deselected };
      // la fiche de nouveau ouverte pour la suite
      const again = await p.evaluate((k) => {
        const w = window as any;
        const q = w.__territoire.hic.placementOf(k);
        const r = w.__territoire.map.getCanvas().getBoundingClientRect();
        return q ? { x: r.left + q.x, y: r.top + q.y } : null;
      }, key);
      if (again && !(await p.locator('[data-testid="inspector"]').count())) await p.mouse.click(again.x, again.y);
      await p.locator('[data-testid="inspector"]').waitFor({ timeout: 3000 }).catch(() => {});
      break;
    }
  }
  check("clic sur une fiche de camion : la fiche de sa tournée s'ouvre (« Équipe »)", /truck:.+ → Équipe \d+ · (ordures|recyclage)/.test(opened), opened);
  check(
    "fiche cliquée (focus, sélectionnée), puis désélectionnée (« Fermer la fiche ») : recapturée chaque fois dans les 600 ms, sans attendre les 2 s d'une surface mobile",
    !!recapture && recapture.after > recapture.before && recapture.deselected > recapture.after,
    JSON.stringify(recapture),
  );
  await p.waitForTimeout(1500);
  const besideCard = await cardsOutside(p);
  check("fiche de tournée ouverte : aucune fiche de camion dessous (zone libre réduite à gauche de la fiche)", besideCard.out.length === 0 && besideCard.free[2] < 1440 - 300, `zone ${besideCard.free.join(",")} ; hors zone : ${besideCard.out.join(" ") || "aucune"}`);
  const chart = await p.locator(".cl-bar").count();
  check("fiche de tournée : durée de cette semaine et des semaines précédentes (9 barres, ou 5 en recyclage)", chart === 9 || chart === 5, `${chart} barres`);
  const kv = await p.locator(".cl-inspector").innerText().catch(() => "");
  const kvHead = await p.locator(".cl-kv-h").innerText().catch(() => "");
  const running = /Fin prévue/.test(kv) && !/Tournée terminée/.test(kv);
  check("fiche de tournée : chiffres du jour titrés « Prévision de la journée » tant que la tournée roule, « Bilan » sinon", running ? /^Prévision de la journée/.test(kvHead) : /^Bilan/.test(kvHead), `${running ? "en cours" : "terminée ou à venir"} : ${kvHead}`);
  check("fiche de tournée : km, km à vide, vidages, bacs, retours, carburant et CO₂ (estimation)", ["Distance", "Dont à vide", "Vidages", "Bacs ramassés", "Retours", "Carburant (estimation)", "CO₂ (estimation)"].every((k) => kv.includes(k)) && /Simulation/.test(kv), kv.replace(/\n/g, " | ").slice(0, 200));
  // choisir une autre semaine retrace le parcours (contournements et retours propres à chaque semaine)
  const route0 = await p.evaluate(() => (window as any).__territoire.collecte.route());
  let changed: { week: number; features: number } | null = null;
  const bars = await p.locator(".cl-bar").count();
  for (let i = 0; i < bars - 1 && !changed; i++) {
    await p.locator(".cl-bar").nth(i).click();
    await p.waitForTimeout(150);
    const r = await p.evaluate(() => (window as any).__territoire.collecte.route());
    if (r && r.week !== 0 && r.features !== route0?.features) changed = r;
  }
  const pressed = await p.locator('.cl-bar[aria-pressed="true"]').count();
  check("choisir une semaine dans la fiche : le parcours tracé change (nombre de tracés différent)", !!route0 && route0.week === 0 && route0.features > 0 && !!changed && pressed === 1, `${JSON.stringify(route0)} → ${JSON.stringify(changed)}`);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  const closed = await p.evaluate(() => ({ insp: document.querySelectorAll('[data-testid="inspector"]').length, route: (window as any).__territoire.collecte.route() }));
  check("Échap : fiche refermée, parcours effacé", closed.insp === 0 && closed.route === null, JSON.stringify(closed));

  // 20:00 : toutes les tournées rentrées
  console.log("\n== /carte/collecte?mode=hic à 20:00 (hors des heures de collecte)");
  await setClock(p, atHour(SCENARIO_DAY, "20:00"));
  await p.waitForTimeout(1500);
  const s20 = await trucksState(p);
  check("20:00 : aucun camion sur la carte ni de fiche", s20.onDuty === 0 && s20.dots === 0 && s20.cards.length === 0 && s20.total >= 8, JSON.stringify(s20));
  const review = p.getByRole("button", { name: "Revoir la tournée" });
  const visible = await review.isVisible().catch(() => false);
  check("20:00 : « Revoir la tournée » visible dans le panneau", visible);
  if (visible) await review.click();
  await p.waitForTimeout(800);
  const rv = await p.evaluate(() => ({ route: (window as any).__territoire.collecte.route(), insp: document.querySelector('[data-testid="inspector"]')?.textContent?.slice(0, 40) ?? "" }));
  check("« Revoir la tournée » : fiche de la tournée ouverte, parcours d'aujourd'hui tracé", !!rv.route && rv.route.week === 0 && rv.route.features > 0 && rv.insp.startsWith("Équipe"), JSON.stringify(rv));
  if (process.env.SHOT_CL_2000) await p.screenshot({ path: process.env.SHOT_CL_2000 });

  // passage à l'Aqueduc depuis 10:00 (fiches mobiles montées) : rien ne reste
  console.log("\n== Collecte (10:00, fiches mobiles) → Aqueduc par le sélecteur");
  await p.keyboard.press("Escape");
  await setClock(p, atHour(SCENARIO_DAY, "10:00"));
  await p.waitForFunction(() => document.querySelectorAll('[data-panel^="truck:"]').length > 0, null, { timeout: 10_000 }).catch(() => {});
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Aqueduc/ }).click();
  await p.waitForURL("**/carte/aqueduc**", { timeout: 10_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__hicMap?.layer, null, { timeout: 30_000 }).catch(() => {});
  await p.waitForTimeout(800);
  const left = await p.evaluate(() => {
    const w = window as any;
    const map = w.__territoire.map;
    const layer = w.__hicMap?.layer;
    return {
      layers: map.getStyle().layers.filter((l: { id: string }) => l.id.startsWith("cl-")).length,
      sources: Object.keys(map.getStyle().sources).filter((id) => id.startsWith("cl-")).length,
      trucks: layer ? [...layer.panels.keys()].filter((k: string) => k.startsWith("truck:")).length : 0,
      moving: layer ? layer.moving() : false,
      hook: !!w.__territoire.collecte,
      panel: document.querySelectorAll(".cl-panel").length,
    };
  });
  check("→ Aqueduc : aucune couche ni source cl-*, aucune fiche de camion, aucune surface mobile (pas de redessin continu)", left.layers === 0 && left.sources === 0 && left.trucks === 0 && !left.moving && !left.hook && left.panel === 0, JSON.stringify(left));
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();

  // mode classique : marqueurs DOM, mêmes camions
  console.log("\n== /carte/collecte?mode=classic à 10:00 (marqueurs DOM)");
  const ctx2 = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const q = await ctx2.newPage();
  const errors2 = collectErrors(q);
  await openCollecte(q, "classic", "10:00");
  await q.waitForFunction(() => document.querySelectorAll(".cl-pin .cl-card").length > 0, null, { timeout: 15_000 }).catch(() => {});
  await q.waitForTimeout(1500);
  const c10 = await trucksState(q);
  check("classique : marqueurs DOM des camions (8 au plus), aucune surface HTML-in-Canvas", c10.pins >= 1 && c10.pins <= 8 && c10.cards.length === 0, JSON.stringify({ pins: c10.pins, cards: c10.cards.length }));
  check("classique : les mêmes camions en service qu'en HTML-in-Canvas, tous sur la carte", c10.onDuty === s10.onDuty && c10.dots === c10.onDuty, `${c10.onDuty} / ${s10.onDuty}, ${c10.dots} points`);
  const freeC = (await q.evaluate(FREE_AREA_JS)) as [number, number, number, number];
  const pinsOut = await q.evaluate((f) => {
    const c = (window as any).__territoire.map.getContainer().getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>(".cl-pin .cl-card")]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.left - c.left < f[0] - 10 || r.right - c.left > f[2] + 10 || r.top - c.top < f[1] - 10 || r.bottom - c.top > f[3] + 10).length;
  }, freeC);
  check("classique : tous les marqueurs dans la zone libre (ni sous la frise ni sous le panneau)", pinsOut === 0, `${pinsOut} hors zone ${freeC.map(Math.round).join(",")}`);
  const pinAt = () => q.evaluate(() => [...document.querySelectorAll<HTMLElement>(".cl-pin")].map((e) => e.style.transform).join("|"));
  const t0 = await pinAt();
  await q.waitForTimeout(2000);
  check("classique : les marqueurs suivent leurs camions", (await pinAt()) !== t0);
  // un marqueur dans la zone libre (pas sous le panneau, la frise ni la barre)
  const free = await q.evaluate(() => {
    const i = [...document.querySelectorAll<HTMLElement>(".cl-pin .cl-card")].findIndex((e) => {
      const r = e.getBoundingClientRect();
      return r.left > 340 && r.right < innerWidth - 20 && r.top > 70 && r.bottom < innerHeight - 160;
    });
    return i;
  });
  await q.locator(".cl-pin .cl-card").nth(Math.max(0, free)).click({ timeout: 5000 }).catch(() => {});
  const insp = await q.locator('[data-testid="inspector"]').innerText({ timeout: 3000 }).catch(() => "");
  check("classique : clic sur un marqueur → fiche de la tournée", /^Équipe \d+ · (ordures|recyclage)/.test(insp), insp.split("\n")[0]);
  check("aucune erreur console", errors2.length === 0, errors2.join(" | "));
  await ctx2.close();
}

/** Tournée la plus longue du mardi de référence (149 arcs) : la recherche dure assez pour qu'on change d'environnement pendant. */
const OPT_TOUR = "mar-ord-7";

/** État de l'optimiseur côté page : workers créés et terminés, messages reçus (même ignorés). */
const optLog = (p: Page) =>
  p.evaluate(() => structuredClone((window as any).__collecteOpt ?? { created: 0, terminated: 0, terminatedAt: [], messages: [] }) as { created: number; terminated: number; terminatedAt: number[]; messages: { type: string; id: number; at: number }[] });

/** Nombre de points d'une source GeoJSON de la carte (-1 : source absente). */
const featureCount = (p: Page, source: string) =>
  p.evaluate(async (id) => {
    const src = (window as any).__territoire.map.getSource(id);
    return src ? ((await src.getData()) as { features: unknown[] }).features.length : -1;
  }, source);

/**
 * Optimiseur en Web Worker, comparaison, relecture et course fantôme (spec 5.2, 5.6, 5.8) : un premier
 * résultat en moins de 1 s, le final en moins de 6 s, la page répond pendant la recherche (la cloche
 * s'ouvre en moins de 300 ms) ; « Annuler » termine le worker ; relecture avec le fantôme de la semaine
 * dernière (deux camions, écart en minutes, horloge commune intacte), « Revenir au direct » ; changer
 * d'environnement pendant une recherche termine le worker (aucun « done » ensuite).
 */
async function collecteOptim(b: Browser) {
  console.log(`\n== /carte/collecte?mode=hic à 10:00 (optimiseur en worker sur ${OPT_TOUR}, comparaison, relecture, course fantôme)`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await openCollecte(p, "hic", "10:00");
  await p.getByRole("button", { name: new RegExp(`tournée ${OPT_TOUR}$`) }).click();
  await p.locator('[data-testid="optimizer"]').waitFor({ timeout: 5000 });
  // le worker est créé à la sélection et lit les rues aussitôt (hors du fil principal)
  await p.waitForFunction(() => (window as any).__collecteOpt?.created >= 1, null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const clock0 = await p.evaluate(() => structuredClone((window as any).__territoire.store.getState().clock));

  // clic sur « Optimiser » ; dans la page : premier résultat, cloche ouverte pendant la recherche, résultat final
  const run = await p.evaluate(
    () =>
      new Promise<{ partial: number; done: number; bell: number; bellDuring: boolean; state: string }>((resolve) => {
        // (pas de fonction nommée ici : la page ne connaît pas l'assistant `__name` de tsx)
        const go = [...document.querySelectorAll<HTMLButtonElement>('[data-testid="optimizer"] button')].find((x) => x.textContent === "Optimiser")!;
        const t0 = performance.now();
        go.click();
        let partial = -1;
        let bell = -1;
        let bellAt = -1;
        let bellDuring = false;
        const id = setInterval(() => {
          const s = document.querySelector<HTMLElement>('[data-testid="opt-status"]');
          const now = performance.now();
          if (partial < 0 && s?.dataset.partial !== undefined) {
            partial = now - t0;
            bellDuring = s.dataset.state === "running";
            bellAt = now;
            document.querySelector<HTMLButtonElement>(".tr-bell-btn")!.click();
          }
          if (bellAt >= 0 && bell < 0 && document.querySelector(".tr-bell-pop")) {
            bell = now - bellAt;
            document.querySelector<HTMLButtonElement>(".tr-bell-btn")!.click();
          }
          if (s?.dataset.state === "done" || s?.dataset.state === "error" || now - t0 > 8000) {
            clearInterval(id);
            resolve({ partial, done: now - t0, bell, bellDuring, state: s?.dataset.state ?? "" });
          }
        }, 4);
      }),
  );
  check("optimiseur : premier résultat (partiel) en moins de 1 s", run.partial >= 0 && run.partial < 1000, `${Math.round(run.partial)} ms`);
  check("optimiseur : résultat final en moins de 6 s", run.state === "done" && run.done < 6000, `${run.state} en ${Math.round(run.done)} ms`);
  check("pendant la recherche, la page répond : la cloche s'ouvre en moins de 300 ms", run.bellDuring && run.bell >= 0 && run.bell < 300, `${Math.round(run.bell)} ms, recherche en cours : ${run.bellDuring}`);
  const cmp = await p.evaluate(() => {
    const t = document.querySelector('[data-testid="opt-compare"]');
    const rows = [...(t?.querySelectorAll("tbody tr") ?? [])].map((r) => ({ key: (r as HTMLElement).dataset.key, cells: [...r.querySelectorAll("td")].map((c) => c.textContent ?? "") }));
    return { cols: [...(t?.querySelectorAll("thead th") ?? [])].map((x) => x.textContent), rows, text: document.querySelector('[data-testid="optimizer"]')?.textContent ?? "" };
  });
  const minutes = (x: string) => {
    const m = /(\d+) h (\d+)/.exec(x);
    return m ? +m[1] * 60 + +m[2] : NaN;
  };
  const dur = cmp.rows.find((r) => r.key === "seconds")?.cells ?? [];
  check(
    "comparaison : réel (cette semaine), planifié, optimisé ; km, km à vide, durée, vidages, virages à gauche, carburant et CO₂ (estimation, facteurs donnés) ; « heuristique » et « Simulation »",
    cmp.cols.join("|").replace(/\*/g, "") === "Réel|Planifié|Optimisé" &&
      cmp.rows.map((r) => r.key).join() === "km,deadKm,seconds,dumps,leftTurns,litres,co2" &&
      /Carburant \(estimation\)/.test(cmp.text) &&
      /CO₂ \(estimation\)/.test(cmp.text) &&
      /0,55 L\/km/.test(cmp.text) &&
      /2,68 kg de CO₂ par litre/.test(cmp.text) &&
      /heuristique/i.test(cmp.text) &&
      /Simulation/.test(cmp.text),
    `${cmp.cols.join("|")} ; ${cmp.rows.map((r) => r.key).join()}`,
  );
  check("comparaison : des écarts (optimisé − planifié), pas une note ; l'optimisé ne dure pas plus que le planifié", cmp.rows.every((r) => /[−+=]/.test(r.cells[2])) && minutes(dur[2]) <= minutes(dur[1]) && !/score|note/i.test(cmp.text), dur.join(" | "));
  const traced = await p.evaluate(() => (window as any).__territoire.collecte.optimised());
  check("carte : parcours optimisé tracé pour la tournée sélectionnée (cl-opt)", traced?.tour === OPT_TOUR && traced.features > 0, JSON.stringify(traced));
  if (process.env.SHOT_CL_OPT) {
    await p.locator('[data-testid="opt-compare"]').scrollIntoViewIfNeeded();
    await p.screenshot({ path: process.env.SHOT_CL_OPT });
  }
  if (process.env.SHOT_CL_OPTROUTE) {
    // le secteur servi du parcours optimisé, de près : réel (encre) et optimisé (accent) côte à côte
    await p.evaluate(async () => {
      const map = (window as any).__territoire.map;
      const fc = (await map.getSource("cl-opt").getData()) as { features: { geometry: { coordinates: [number, number][] }; properties: { serving: boolean } }[] };
      const xs: number[] = [];
      const ys: number[] = [];
      for (const f of fc.features) if (f.properties.serving) for (const [x, y] of f.geometry.coordinates) xs.push(x), ys.push(y);
      map.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: { left: 360, right: 380, top: 70, bottom: 190 }, duration: 0 });
    });
    await p.waitForTimeout(2500);
    await p.screenshot({ path: process.env.SHOT_CL_OPTROUTE });
  }

  const optOption = await p.evaluate(() => {
    const o = document.querySelector<HTMLOptionElement>('.cl-replay-start select option[value="opt"]');
    return o ? { disabled: o.disabled, text: o.textContent ?? "" } : null;
  });
  check("fantôme « optimisé » proposé une fois la recherche terminée, roulé sous les mêmes aléas que la semaine", !!optOption && !optOption.disabled && /mêmes aléas/.test(optOption.text), JSON.stringify(optOption));

  // « Annuler » : la recherche s'arrête, le worker est terminé, aucun résultat n'arrive ensuite
  const before = await optLog(p);
  await p.getByRole("button", { name: "Relancer" }).click();
  await p.getByRole("button", { name: "Annuler" }).click();
  const cancelAt = await p.evaluate(() => Date.now());
  const st = await p.locator('[data-testid="opt-status"]').getAttribute("data-state");
  await p.waitForTimeout(2500);
  const after = await optLog(p);
  const late = after.messages.filter((x) => x.at > cancelAt);
  check(
    "« Annuler » : recherche arrêtée (état « idle »), worker terminé, aucun message après, tracé retiré",
    st === "idle" && after.terminated === before.terminated + 1 && late.length === 0 && (await p.evaluate(() => (window as any).__territoire.collecte.optimised())) === null,
    JSON.stringify({ st, terminated: [before.terminated, after.terminated], late: late.map((x) => x.type) }),
  );

  // relecture avec le fantôme de la semaine dernière
  await p.locator(".cl-tour").scrollIntoViewIfNeeded();
  await p.locator(".cl-replay-start select").selectOption("w1");
  await p.getByRole("button", { name: "Rejouer la tournée" }).click();
  await p.locator('[data-testid="replay"]').waitFor({ timeout: 5000 });
  await p.waitForTimeout(400);
  const live0 = await featureCount(p, "cl-trucks");
  const rp = await p.evaluate(() => (window as any).__territoire.collecte.replay());
  const cutAt = await p.evaluate(() => ({
    until: document.querySelector('[data-testid="replay-until"]')?.textContent ?? "",
    max: Number(document.querySelector<HTMLInputElement>(".cl-replay-range")?.max),
    frise: document.querySelector(".aq-timeline .aq-tl-sub")?.textContent ?? "",
    paused: !!document.querySelector('[data-testid="opt-paused"]'),
    searchButtons: [...document.querySelectorAll<HTMLButtonElement>('[data-testid="optimizer"] button')].map((x) => x.textContent),
  }));
  check(
    "relecture de cette semaine à 10:00 : elle s'arrête à 10 h 00 (la suite n'a pas eu lieu), dans le panneau et sur la frise",
    // curseur en minutes depuis 7 h : 180, ou 181 (l'horloge commune a avancé de quelques secondes)
    cutAt.until === "jusqu'à 10 h 00" && (cutAt.max === 180 || cutAt.max === 181) && /jusqu'à 10 h 00/.test(cutAt.frise),
    JSON.stringify({ until: cutAt.until, max: cutAt.max, frise: cutAt.frise }),
  );
  check("pendant la relecture, les commandes de recherche de l'optimiseur sont retirées", cutAt.paused && cutAt.searchButtons.length === 0, JSON.stringify({ paused: cutAt.paused, buttons: cutAt.searchButtons }));
  check("relecture : deux camions (rejoué et fantôme de la semaine dernière), camions en direct cachés", rp.active && rp.dots === 2 && rp.ghost?.week === 1 && (await featureCount(p, "cl-replay")) === 2 && live0 === 0, JSON.stringify({ ...rp, live: live0 }));
  // au milieu de la tournée, en pause : un écart en minutes, dans le panneau et sur la fiche du camion rejoué
  await p.getByRole("button", { name: "Mettre la relecture en pause" }).click();
  const [lo, hi] = await p.evaluate(() => {
    const r = document.querySelector<HTMLInputElement>(".cl-replay-range")!;
    return [+r.min, +r.max];
  });
  await p.locator(".cl-replay-range").fill(String(Math.round(lo + (hi - lo) * 0.55)));
  await p.waitForTimeout(2600);
  const gap = await p.evaluate(() => ({
    panel: document.querySelector('[data-testid="replay-gap"]')?.textContent ?? "",
    n: Number(document.querySelector<HTMLElement>('[data-testid="replay-gap"]')?.dataset.gap),
    time: document.querySelector('[data-testid="replay-time"]')?.textContent ?? "",
    head: document.querySelector("#cl-replay-h")?.textContent ?? "",
    card: document.querySelector('[data-panel="truck:relecture"] .cl-card-fig')?.textContent ?? null,
    cards: document.querySelectorAll('[data-panel^="truck:"]').length,
    frise: document.querySelector(".aq-timeline .cl-tl-replay")?.textContent ?? "",
    hook: (window as any).__territoire.collecte.replay(),
  }));
  check(
    "écart au fantôme en minutes « à avancement égal » dans le panneau ; pas de durées totales (la tournée n'est pas finie)",
    Number.isFinite(gap.n) &&
      (gap.n === 0 ? /À égalité/.test(gap.panel) : new RegExp(`en (avance|retard) de ${Math.abs(gap.n)} min à avancement égal`).test(gap.panel)) &&
      !/durées/.test(gap.panel) &&
      Math.abs(Math.round(gap.hook.gapMin) - gap.n) <= 1,
    gap.panel,
  );
  check("fiche du camion rejoué : seule fiche dans la scène, écart en minutes mis en avant", gap.cards === 1 && !!gap.card && /^([+−]\d+ min|à égalité)$/.test(gap.card), `${gap.cards} fiche(s), « ${gap.card} »`);
  check("heure de la relecture : une heure du jour (« 9 h 42 ») et la semaine, jamais une date ; frise « Relecture · … »", /^\d{1,2} h \d{2}$/.test(gap.time) && gap.head === "Relecture · cette semaine" && gap.frise === "Relecture · cette semaine", `${gap.time} · ${gap.head} · frise « ${gap.frise} »`);
  // clavier : lecture au clavier, vitesse
  await p.getByRole("button", { name: "Reprendre la relecture" }).focus();
  await p.keyboard.press("Space");
  await p.getByRole("group", { name: "Vitesse de la relecture" }).getByRole("button", { name: "1 h/s" }).click();
  await p.waitForTimeout(500);
  const kb = await p.evaluate(() => (window as any).__territoire.collecte.replay());
  check("commandes au clavier : Espace relance la lecture, vitesse 1 h/s", kb.playing === true && kb.speed === 60, JSON.stringify({ playing: kb.playing, speed: kb.speed }));
  if (process.env.SHOT_CL_GHOST) {
    // à 1 h/s la relecture peut finir entre deux commandes : 10 min/s, puis pause si elle joue encore
    await p.getByRole("group", { name: "Vitesse de la relecture" }).getByRole("button", { name: "10 min/s" }).click();
    if (await p.evaluate(() => (window as any).__territoire.collecte.replay().playing)) await p.locator(".cl-play").click();
    // même instant que la capture précédente : 9 h 54 (174 min après le départ de 7 h)
    await p.locator(".cl-replay-range").fill("174");
    // la fiche dans la scène se recapture au plus toutes les 2 s : on attend qu'elle ait rattrapé le panneau
    await p.waitForTimeout(4500);
    await p.screenshot({ path: process.env.SHOT_CL_GHOST });
  }
  const clock1 = await p.evaluate(() => structuredClone((window as any).__territoire.store.getState().clock));
  check("la relecture ne déplace pas l'horloge commune (égalité profonde)", JSON.stringify(clock1) === JSON.stringify(clock0), `${JSON.stringify(clock0)} → ${JSON.stringify(clock1)}`);
  await p.getByRole("button", { name: "Revenir au direct" }).click();
  await p.waitForTimeout(800);
  const back = await trucksState(p);
  const rp2 = await p.evaluate(() => (window as any).__territoire.collecte.replay());
  check("« Revenir au direct » : relecture effacée, camions en direct rendus (points et fiches)", !rp2.active && (await featureCount(p, "cl-replay")) === 0 && back.dots === back.onDuty && back.onDuty >= 8 && !back.cards.includes("truck:relecture"), JSON.stringify({ ...back, cards: back.cards.length }));

  // changement d'environnement pendant une recherche : le worker est terminé au changement d'URL (le
  // module démonté disparaît dans le même rendu), aucun « done » n'arrive ensuite
  await p.locator(".tr-switcher-btn").click();
  const dialog = p.getByRole("dialog", { name: "Changer d'environnement" });
  await dialog.waitFor({ timeout: 5000 });
  await p.evaluate(() => {
    const w = window as any;
    // dans la page : instant du changement d'URL, et l'état de la recherche juste avant
    w.__clSwitch = { navAt: 0, stateBefore: "" };
    const id = setInterval(() => {
      if (location.pathname.startsWith("/carte/aqueduc")) {
        w.__clSwitch.navAt = Date.now();
        clearInterval(id);
      } else w.__clSwitch.stateBefore = document.querySelector<HTMLElement>('[data-testid="opt-status"]')?.dataset.state ?? "";
    }, 2);
    [...document.querySelectorAll<HTMLButtonElement>('[data-testid="optimizer"] button')].find((x) => x.textContent === "Relancer" || x.textContent === "Optimiser")!.click();
  });
  await p.waitForFunction(() => document.querySelector<HTMLElement>('[data-testid="opt-status"]')?.dataset.partial !== undefined, null, { timeout: 3000 }).catch(() => {});
  await dialog.getByRole("button", { name: /Aqueduc/ }).click();
  await p.waitForURL("**/carte/aqueduc**", { timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(6000);
  const sw = await optLog(p);
  const nav = await p.evaluate(() => (window as any).__clSwitch as { navAt: number; stateBefore: string });
  const doneAfter = sw.messages.filter((x) => x.type === "done" && x.at > nav.navAt);
  const lastStop = Math.max(...sw.terminatedAt);
  check(
    "changement d'environnement pendant la recherche : worker terminé au changement d'URL, aucun « done » ensuite",
    nav.navAt > 0 && nav.stateBefore === "running" && sw.created === sw.terminated && lastStop - nav.navAt < 200 && doneAfter.length === 0,
    JSON.stringify({ stateBefore: nav.stateBefore, created: sw.created, terminated: sw.terminated, stopMsAfterNav: lastStop - nav.navAt, doneAfter: doneAfter.length }),
  );
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();

  // mode classique : la fiche du camion rejouée en marqueur DOM, replacée à chaque image
  console.log("\n== /carte/collecte?mode=classic à 10:00 (relecture en marqueur DOM)");
  const ctx2 = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const q = await ctx2.newPage();
  const errors2 = collectErrors(q);
  await openCollecte(q, "classic", "10:00");
  await q.getByRole("button", { name: new RegExp(`tournée ${OPT_TOUR}$`) }).click();
  await q.getByRole("button", { name: "Rejouer la tournée" }).click();
  await q.locator('[data-testid="replay"]').waitFor({ timeout: 5000 });
  await q.waitForTimeout(1200);
  const pin = () => q.evaluate(() => ({ replay: document.querySelectorAll(".cl-pin .cl-card[data-replay]").length, all: document.querySelectorAll(".cl-pin").length, at: document.querySelector<HTMLElement>(".cl-pin")?.style.transform ?? "" }));
  const p1 = await pin();
  await q.waitForTimeout(600);
  const p2 = await pin();
  check("classique : relecture en marqueur DOM (le seul), qui avance à chaque image", p1.replay === 1 && p1.all === 1 && p2.at !== p1.at, JSON.stringify({ p1: { ...p1, at: undefined }, moved: p2.at !== p1.at }));
  await q.getByRole("button", { name: "Revenir au direct" }).click();
  await q.waitForTimeout(1500);
  const p3 = await pin();
  check("classique : « Revenir au direct » rend les marqueurs des camions en direct", p3.replay === 0 && p3.all >= 1 && p3.all <= 8, JSON.stringify({ ...p3, at: undefined }));
  check("aucune erreur console", errors2.length === 0, errors2.join(" | "));
  await ctx2.close();
}

/** Titres des alertes de bacs oubliés dans la cloche (ouverte puis refermée). */
async function binAlerts(p: Page) {
  const text = await bellText(p);
  return text.split("\n").filter((l) => /oubliés? signalés? dans/.test(l));
}

/**
 * Bacs oubliés, retours, carte des lenteurs et neige (spec 5.6, points 2 à 5 ; C8) : à 10:30, des bacs
 * oubliés marqués sur la carte ; l'alerte du jour de la cloche déplie leur liste dans le panneau ;
 * « Planifier un retour » ajoute un pas à l'exécution du camion, fait baisser puis disparaître l'alerte ;
 * à 09:00 (avant les décisions), l'alerte revient. La carte des lenteurs remplace l'état des rues. À
 * 08:00, après une nuit d'interdiction dans les zones A et B, la note de neige mène au Déneigement.
 */
async function collecteBins(b: Browser) {
  console.log("\n== /carte/collecte?mode=classic à 10:30 (bacs oubliés, retours, carte des lenteurs)");
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await openCollecte(p, "classic", "10:30");
  await p.waitForFunction(() => typeof (window as any).__territoire.store.getState().resume === "object" && (window as any).__territoire.collecte.bins().length > 0, null, { timeout: 15_000 }).catch(() => {});
  const marks = await p.evaluate(() => (window as any).__territoire.collecte.bins() as { id: string; label: string }[]);
  const dots = await featureCount(p, "cl-bins");
  check("10:30 : bacs oubliés signalés marqués sur la carte (un point chacun, un seul chiffre : l'heure « 9 h 42 »)", marks.length >= 1 && dots === marks.length && marks.every((x) => /^\d{1,2} h \d{2}$/.test(x.label)), `${marks.length} bacs, ${dots} points`);
  const before = await binAlerts(p);
  check("cloche : une seule alerte « N bacs oubliés signalés dans N tournées (simulé) »", before.length === 1 && /^\d+ bacs? oubliés? signalés? dans \d+ tournées? \(simulé\)$/.test(before[0]), before.join(" | "));
  const closed = await p.locator('[data-testid="bins"]').evaluate((e) => (e as HTMLDetailsElement).open).catch(() => null);
  // matin de neige avec des bacs oubliés, 1440 × 860 : le pied compact laisse « Aujourd'hui » lisible
  const today = await p.evaluate(() => {
    const body = document.querySelector<HTMLElement>(".cl-today")!.closest<HTMLElement>(".tr-envpanel-body") ?? document.querySelector<HTMLElement>(".cl-panel")!;
    const r = body.getBoundingClientRect();
    const rows = [...document.querySelectorAll<HTMLElement>(".cl-today tbody tr:not(.cl-group)")];
    return { visible: rows.filter((e) => { const q = e.getBoundingClientRect(); return q.top >= r.top - 0.5 && q.bottom <= r.bottom + 0.5; }).length, snow: !!document.querySelector('[data-testid="snow-note"]') };
  });
  check("10:30, neige de la nuit et bacs oubliés, 1440 × 860 : « Aujourd'hui » montre au moins 4 tournées sans défiler", today.snow && today.visible >= 4, JSON.stringify(today));
  // l'alerte du jour (focus C8 { collecte, report, bacs }) déplie la liste dans le panneau
  await p.locator(".tr-bell-btn").click();
  await p.locator(".tr-bell-item", { hasText: /oubliés? signalés? dans/ }).click();
  await p.waitForTimeout(600);
  const opened = await p.evaluate(() => ({
    open: document.querySelector<HTMLDetailsElement>('[data-testid="bins"]')?.open ?? false,
    rows: document.querySelectorAll('[data-testid="bins"] .cl-bin').length,
    buttons: [...document.querySelectorAll<HTMLButtonElement>('[data-testid="bins"] .cl-bin-btn')].map((x) => x.textContent),
    focus: (window as any).__territoire.store.getState().focus,
    summary: document.querySelector('[data-testid="bins"] summary')?.getAttribute("aria-label") ?? "",
    count: document.querySelector('[data-testid="bins"] .cl-bins-n')?.textContent ?? "",
  }));
  check(
    "alerte du jour → liste des bacs dépliée dans le panneau (repliée avant), un « Planifier un retour » par bac sans retour, focus consommé",
    closed === false && opened.open && opened.rows === marks.length && opened.buttons.length === marks.length && opened.buttons.every((x) => x === "Planifier un retour") && opened.focus === null && /^\d+ bacs? oubliés? signalés? dans \d+ tournées? \(simulé\)$/.test(opened.summary) && opened.count === String(marks.length),
    JSON.stringify({ closed, ...opened, buttons: opened.buttons.length }),
  );
  const leg = await legendVisibleCl(p);
  check("liste dépliée, 1440 × 860 : légende, mention de simulation et attributions visibles dans le pied du panneau", leg.ok, leg.detail);
  // la caméra sur le premier bac (rangée de la liste) : point et heure lisibles sur la carte
  const first = await p.locator('[data-testid="bins"] .cl-bin').first().getAttribute("data-bin");
  await p.locator('[data-testid="bins"] .cl-bin-street').first().click();
  await p.waitForTimeout(2500);
  if (process.env.SHOT_CL_BINS) await p.screenshot({ path: process.env.SHOT_CL_BINS });
  const tour = first!.split(":")[0];
  const run0 = await p.evaluate((id) => (window as any).__territoire.collecte.run(id), tour);
  await p.locator(`[data-bin="${first}"] .cl-bin-btn`).click();
  await p.waitForTimeout(400);
  const run1 = await p.evaluate((id) => (window as any).__territoire.collecte.run(id), tour);
  const row = await p.locator(`[data-bin="${first}"]`).innerText().catch(() => "");
  check(
    "« Planifier un retour » : un pas de plus à l'exécution du camion, un bac de plus ramassé, fin plus tardive ; rangée « Retour planifié »",
    !!run0 && run1.legs > run0.legs && run1.bins === run0.bins + 1 && run1.end > run0.end && /Retour planifié \d{1,2} h \d{2}/.test(row),
    JSON.stringify({ run0, run1, row: row.replace(/\n/g, " ") }),
  );
  const fewer = await p.evaluate(() => (window as any).__territoire.collecte.bins().length);
  check("le bac retourné quitte la carte", fewer === marks.length - 1, `${marks.length} → ${fewer}`);
  const focusAt = () =>
    p.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return { tag: a?.tagName ?? "", btn: !!a?.classList.contains("cl-bin-btn"), row: !!a?.classList.contains("cl-bin"), bin: a?.closest<HTMLElement>("[data-bin]")?.dataset.bin ?? null };
    });
  const kf = await focusAt();
  check("après « Planifier un retour », le focus clavier passe au bouton du bac suivant (pas à la page)", kf.btn && !!kf.bin && kf.bin !== first, JSON.stringify(kf));
  // tous les autres : l'alerte du jour disparaît
  for (let i = 0; i < 30; i++) {
    const btn = p.locator('[data-testid="bins"] .cl-bin-btn').first();
    if (!(await btn.count())) break;
    await btn.click();
    await p.waitForTimeout(150);
  }
  await p.waitForTimeout(400);
  const lastFocus = await focusAt();
  check("dernier retour planifié : le focus reste sur sa rangée", lastFocus.row && !!lastFocus.bin, JSON.stringify(lastFocus));
  const after = await binAlerts(p);
  const none = await p.evaluate(() => ({ bins: (window as any).__territoire.collecte.bins().length, summary: document.querySelector('[data-testid="bins"] summary')?.getAttribute("aria-label") ?? "" }));
  check("tous les retours planifiés : l'alerte des bacs oubliés disparaît de la cloche, plus aucun point", after.length === 0 && none.bins === 0 && /tous les retours sont planifiés/.test(none.summary), JSON.stringify({ after, ...none }));
  // 09:00, avant les décisions : l'alerte et les boutons reviennent (les actions restent, à leur heure)
  await setClock(p, atHour(SCENARIO_DAY, "09:00"));
  await p.waitForTimeout(1500);
  const back = await binAlerts(p);
  const back9 = await p.evaluate(() => ({ bins: (window as any).__territoire.collecte.bins().length, buttons: document.querySelectorAll('[data-testid="bins"] .cl-bin-btn').length }));
  check("09:00 (avant les décisions) : l'alerte revient, avec les bacs déjà signalés à 9 h et leurs boutons", back.length === 1 && back9.bins >= 1 && back9.buttons === back9.bins && back9.bins < marks.length, JSON.stringify({ back, ...back9 }));
  // (les décisions sont datées de quelques secondes après 10:30 : on revient à 10:32)
  await setClock(p, atHour(SCENARIO_DAY, "10:32"));
  await p.waitForTimeout(1500);
  check("retour à 10:32 : les retours planifiés comptent de nouveau, aucune alerte de bacs", (await binAlerts(p)).length === 0);

  // carte des lenteurs : elle remplace l'état des rues, jamais les deux à la fois
  await p.evaluate(() => {
    const w = window as any;
    w.__territoire.map.jumpTo(w.__territoire.collecte.camera());
  });
  await p.getByLabel("Carte des lenteurs (8 semaines)").check();
  await p.waitForFunction(() => (window as any).__territoire.collecte.slow().on, null, { timeout: 10_000 }).catch(() => {});
  const slow = await p.evaluate(() => (window as any).__territoire.collecte.slow());
  const legend = await p.locator(".cl-legend").innerText().catch(() => "");
  check(
    "carte des lenteurs (8 semaines) : rues tracées, des rues lentes, état des rues caché ; légende « < 30 s » (gris), « ≥ 30 s … » au lieu de « À faire »",
    slow.on && slow.edges > 100 && slow.slow > 10 && slow.streets === "none" && /< 30 s/.test(legend) && /≥ 30 s/.test(legend) && !/À faire/.test(legend),
    JSON.stringify({ ...slow, legend: legend.split("\n").slice(0, 4).join(" | ") }),
  );
  await p.waitForTimeout(2000);
  if (process.env.SHOT_CL_SLOW) await p.screenshot({ path: process.env.SHOT_CL_SLOW });
  await p.getByLabel("Carte des lenteurs (8 semaines)").uncheck();
  await p.waitForTimeout(300);
  const off = await p.evaluate(() => (window as any).__territoire.collecte.slow());
  check("carte des lenteurs éteinte : l'état des rues revient", !off.on && off.streets === "visible", JSON.stringify(off));
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();

  // HTML-in-Canvas : mêmes couches et même panneau ; les bacs et la carte des lenteurs n'ajoutent
  // aucune surface (les fiches des camions restent 8 au plus)
  console.log("\n== /carte/collecte?mode=hic à 10:30 (bacs oubliés, focus de l'alerte, carte des lenteurs)");
  const ctxH = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const h = await ctxH.newPage();
  const errorsH = collectErrors(h);
  await openCollecte(h, "hic", "10:30");
  const hicReady = await h
    .waitForFunction(() => {
      const w = window as any;
      const keys = [...document.querySelectorAll<HTMLElement>("[data-panel]")].map((e) => e.dataset.panel!);
      return keys.length > 0 && keys.every((k) => w.__territoire.hic.captures(k) >= 1) && w.__territoire.store.getState().api === "active" && w.__territoire.collecte.bins().length > 0;
    }, null, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  const surfaces = () => h.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-panel]")].map((e) => e.dataset.panel!));
  const s0 = await surfaces();
  const hBins = await h.evaluate(() => (window as any).__territoire.collecte.bins().length as number);
  const hDots = await featureCount(h, "cl-bins");
  check("HTML-in-Canvas 10:30 : bacs oubliés marqués (cl-bins = bins()), seulement des fiches de camion dans la scène (8 au plus)", hicReady && hBins >= 1 && hDots === hBins && s0.length >= 1 && s0.length <= 8 && s0.every((k) => k.startsWith("truck:")), JSON.stringify({ hicReady, hBins, hDots, surfaces: s0.length }));
  await h.locator(".tr-bell-btn").click();
  await h.locator(".tr-bell-item", { hasText: /oubliés? signalés? dans/ }).click();
  await h.waitForTimeout(800);
  const hOpen = await h.evaluate(() => ({ open: document.querySelector<HTMLDetailsElement>('[data-testid="bins"]')?.open ?? false, focus: (window as any).__territoire.store.getState().focus, rows: document.querySelectorAll('[data-testid="bins"] .cl-bin').length }));
  const s1 = await surfaces();
  check(
    "HTML-in-Canvas : l'alerte du jour déplie la liste des bacs, focus consommé ; autant de surfaces qu'avant (fiches de camion seulement, 8 au plus)",
    hOpen.open && hOpen.focus === null && hOpen.rows === hBins && s1.length === s0.length && s1.length <= 8 && s1.every((k) => k.startsWith("truck:")),
    JSON.stringify({ ...hOpen, surfaces: [s0.length, s1.length] }),
  );
  const vis = () => h.evaluate(() => {
    const map = (window as any).__territoire.map;
    return { slow: map.getLayoutProperty("cl-slow", "visibility") ?? "visible", streets: map.getLayoutProperty("cl-streets", "visibility") ?? "visible" };
  });
  await h.getByLabel("Carte des lenteurs (8 semaines)").check();
  await h.waitForFunction(() => (window as any).__territoire.collecte.slow().on, null, { timeout: 10_000 }).catch(() => {});
  const von = await vis();
  const s2 = await surfaces();
  check("HTML-in-Canvas : carte des lenteurs allumée, cl-slow visible et état des rues caché ; aucune surface ajoutée", von.slow === "visible" && von.streets === "none" && s2.length <= 8 && s2.every((k) => k.startsWith("truck:")), JSON.stringify({ ...von, surfaces: s2.length }));
  await h.getByLabel("Carte des lenteurs (8 semaines)").uncheck();
  await h.waitForTimeout(300);
  const voff = await vis();
  check("HTML-in-Canvas : carte des lenteurs éteinte, cl-slow caché et état des rues rendu", voff.slow === "none" && voff.streets === "visible", JSON.stringify(voff));
  check("aucune erreur console", errorsH.length === 0, errorsH.join(" | "));
  await ctxH.close();

  console.log("\n== /carte/collecte?mode=classic à 08:00 après une nuit d'interdiction (zones A et B)");
  const ctx2 = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const q = await ctx2.newPage();
  const errors2 = collectErrors(q);
  await openCollecte(q, "classic", "08:00");
  // la veille à 8 h : interdiction pour les zones A et B (décision du visiteur, en vigueur la nuit)
  const eve = atHour(dayStartOf(SCENARIO_DAY - 12 * 3_600_000), "08:00");
  await q.evaluate((at) => (window as any).__territoire.store.setState({ actions: [{ at, kind: "ban", zones: ["A", "B"] }] }), eve);
  const note = q.locator('[data-testid="snow-note"]');
  await note.waitFor({ timeout: 5_000 }).catch(() => {});
  const snow = await note.innerText().catch(() => "");
  const href = await note.locator("a").getAttribute("href").catch(() => null);
  check("08:00 : « Neige de la nuit : collecte ralentie (zones A, B) », (simulé), lien vers le Déneigement", snow.startsWith("Neige de la nuit : collecte ralentie (zones A, B)") && /\(simulé\)/.test(snow) && href === "/carte/deneigement?mode=classic", `${snow.replace(/\n/g, " | ")} → ${href}`);
  if (process.env.SHOT_CL_SNOW) await q.screenshot({ path: process.env.SHOT_CL_SNOW });
  await setClock(q, atHour(SCENARIO_DAY, "11:30"));
  await q.waitForTimeout(1500);
  check("11:30 : plus de note de neige (le ralentissement s'arrête à 11 h)", (await note.count()) === 0);
  await setClock(q, atHour(SCENARIO_DAY, "08:00"));
  await note.locator("a").click();
  const moved = await q.waitForURL("**/carte/deneigement?mode=classic", { timeout: 10_000 }).then(() => true).catch(() => false);
  check("« Voir le Déneigement » : l'environnement Déneigement s'ouvre", moved);
  check("aucune erreur console", errors2.length === 0, errors2.join(" | "));
  await ctx2.close();
}

/**
 * Zonage (mode `hic` ou `classic`), au cadrage d'ouverture (Centre-ville) : codes au sol (au moins 10,
 * 12 au plus, aucun doublon dans les étiquettes MapLibre) et hystérésis après une rotation de 10° ;
 * fiche avec « Ce qui est construit ici » et l'indice ; comparaison (deux colonnes, deux étiquettes au
 * sol ou deux marqueurs, une différence soulignée) ; filtre de la légende ; démontage vers l'Aqueduc.
 */
async function zonage(b: Browser, mode: "hic" | "classic") {
  const ZN = `/carte/zonage?mode=${mode}`;
  console.log(`\n== ${ZN} : zones, codes au sol, fiche, comparaison, filtre`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${ZN}`);
  const ready = await p
    .waitForFunction(() => (window as any).__territoire?.zonage && (window as any).__territoire.map.getLayer("zn-fill"), null, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  check("Zonage monté : couches zn-*, pilotage __territoire.zonage", ready);
  if (!ready) {
    check("aucune erreur console", errors.length === 0, errors.join(" | "));
    await ctx.close();
    return;
  }
  const labelState = () =>
    p.evaluate(() => {
      const w = window as any;
      const map = w.__territoire.map;
      const labels: string[] = w.__territoire.zonage.labels();
      const L = w.__hicMap?.layer;
      const keys: string[] = L ? [...L.panels.keys()] : [];
      const rendered: string[] = map.queryRenderedFeatures({ layers: ["zn-codes"] }).map((f: any) => f.properties.code);
      return {
        mode: w.__territoire.store.getState().mode,
        labels,
        keys,
        captured: keys.filter((k) => k.startsWith("zn:") && L.panels.get(k)?.tex).length,
        rendered: rendered.length,
        dup: rendered.filter((c) => labels.includes(c)),
        dom: document.querySelectorAll('[data-panel^="zn:"]').length,
        markers: document.querySelectorAll(".zn-flat").length,
      };
    });
  if (mode === "hic") {
    await p
      .waitForFunction(() => {
        const w = window as any;
        const L = w.__hicMap?.layer;
        const labels: string[] = w.__territoire.zonage.labels();
        return w.__territoire.store.getState().api === "active" && L && labels.length > 0 && labels.every((c) => L.panels.get(`zn:${c}`)?.tex);
      }, null, { timeout: 25_000 })
      .catch(() => {});
    await p.waitForTimeout(800);
    const s0 = await labelState();
    check(
      "HTML-in-Canvas : 10 à 12 codes au sol zn:* capturés, autant que labels(), aucun en double dans les étiquettes MapLibre",
      s0.mode === "hic" && s0.labels.length >= 10 && s0.labels.length <= 12 && s0.captured === s0.labels.length && s0.keys.length === s0.labels.length && s0.dup.length === 0 && s0.rendered > 0,
      JSON.stringify({ ...s0, labels: s0.labels.join(" "), keys: undefined }),
    );
    await p.evaluate(() => {
      const m = (window as any).__territoire.map;
      m.easeTo({ bearing: m.getBearing() + 10, duration: 600 });
    });
    await p.waitForTimeout(1600);
    const s1 = await labelState();
    const kept = s0.labels.filter((c) => s1.labels.includes(c)).length;
    check("rotation de 10° : au moins 10 des codes au sol restent (hystérésis), toujours 12 au plus", kept >= 10 && s1.labels.length <= 12 && s1.dup.length === 0, `${kept} gardés sur ${s0.labels.length} · ${s1.labels.length} affichés`);
    if (process.env.SHOT_ZN_HIC) {
      await p.screenshot({ path: process.env.SHOT_ZN_HIC });
      console.log(`capture : ${process.env.SHOT_ZN_HIC}`);
    }
    // clavier : un code au sol est un bouton focusable ; Entrée sélectionne sa zone
    const code = s1.labels[0];
    await p.evaluate((c) => document.querySelector<HTMLElement>(`[data-panel="zn:${c}"]`)?.focus(), code);
    await p.keyboard.press("Enter");
    await p.waitForTimeout(300);
    const kb = await p.evaluate(() => ({ selected: (window as any).__territoire.zonage.selected(), tag: document.activeElement?.tagName, panel: (document.activeElement as HTMLElement | null)?.dataset.panel }));
    check(`clavier : code au sol ${code} focusable (bouton), Entrée sélectionne sa zone`, kb.selected === code && kb.tag === "BUTTON" && kb.panel === `zn:${code}`, JSON.stringify(kb));
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  } else {
    await p.waitForTimeout(1500);
    const s0 = await labelState();
    check("mode classique : codes MapLibre affichés, aucune surface zn:*, aucune inscription HTML", s0.mode === "classic" && s0.rendered > 0 && s0.dom === 0 && s0.labels.length === 0, JSON.stringify({ ...s0, keys: undefined }));
  }

  // deux zones bien visibles, de groupes différents, hors du panneau (gauche) et de la fiche (droite)
  const pair = await p.evaluate(() => {
    const w = window as any;
    const z = w.__territoire.zonage;
    const seen = new Map<string, string>();
    for (const f of w.__territoire.map.queryRenderedFeatures({ layers: ["zn-fill"] })) seen.set(f.properties.code, f.properties.g);
    const r = w.__territoire.map.getContainer().getBoundingClientRect();
    const ok = [...seen].filter(([c]) => {
      const [x, y] = z.point(c);
      return x > 400 && x < 1040 && y > 160 && y < 620 && w.__territoire.map.queryRenderedFeatures([x - r.left, y - r.top], { layers: ["zn-fill"] })[0]?.properties.code === c;
    });
    const a = ok.find(([, g]) => g === "RES") ?? ok[0];
    const bz = ok.find(([, g]) => a && g !== a[1]);
    return a && bz ? [a[0], bz[0], a[1]] : null;
  });
  check("deux zones cliquables de groupes différents au centre de la vue", !!pair, JSON.stringify(pair));
  if (!pair) {
    await ctx.close();
    return;
  }
  const [A, B, groupA] = pair;
  const clickZone = async (code: string) => {
    const [x, y] = await p.evaluate((c) => (window as any).__territoire.zonage.point(c), code);
    await p.mouse.click(x, y);
    await p.waitForTimeout(400);
  };
  await clickZone(A);
  const card = p.locator('[data-testid="inspector"]');
  await card.waitFor({ timeout: 5_000 }).catch(() => {});
  const cardText = await card.innerText().catch(() => "");
  const sel = await p.evaluate(() => ({ selected: (window as any).__territoire.zonage.selected(), place: (window as any).__territoire.store.getState().place }));
  check(`clic sur ${A} : fiche avec « Ce qui est construit ici » et « Indice, à vérifier », lieu gardé (place.zone)`, sel.selected === A && cardText.includes(A) && cardText.includes("Ce qui est construit ici") && cardText.includes("Indice, à vérifier") && sel.place?.zone === A, `${JSON.stringify(sel)} · ${cardText.slice(0, 160).replace(/\n/g, " | ")}`);

  // comparaison
  await card.getByRole("button", { name: "Comparer" }).click();
  await clickZone(B);
  await p.locator(".zn-compare").waitFor({ timeout: 5_000 }).catch(() => {});
  if (mode === "hic") {
    await p
      .waitForFunction(() => ["zcmp:A", "zcmp:B"].every((k) => (window as any).__hicMap?.layer?.panels.get(k)?.tex), null, { timeout: 10_000 })
      .catch(() => {});
  }
  const cmp = await p.evaluate(
    ([a, b]) => {
      const w = window as any;
      const L = w.__hicMap?.layer;
      const filter = JSON.stringify(w.__territoire.map.getFilter("zn-codes"));
      return {
        compare: w.__territoire.zonage.compare(),
        cols: document.querySelectorAll(".zn-compare thead th[data-col]").length,
        diffs: document.querySelectorAll(".zn-compare .zn-diff").length,
        underlined: [...document.querySelectorAll<HTMLElement>(".zn-compare .zn-diff")].every((e) => getComputedStyle(e).textDecorationLine.includes("underline")),
        cards: document.querySelectorAll(".zn-card").length,
        zcmp: L ? ["zcmp:A", "zcmp:B"].filter((k) => L.panels.get(k)?.tex).length : 0,
        zcmpText: [...document.querySelectorAll<HTMLElement>('[data-panel^="zcmp:"], .zn-flat .zn-label')].map((e) => e.querySelector(".zn-label-code")?.textContent ?? ""),
        flat: [...document.querySelectorAll<HTMLElement>(".zn-flat button")].length,
        excluded: filter.includes(`"${a}"`) && filter.includes(`"${b}"`),
        surfaces: L ? [...L.panels.keys()].length : 0,
      };
    },
    [A, B],
  );
  check(
    `« Comparer » puis ${B} : deux colonnes, au moins une différence soulignée, une seule vue (pas de fiche en plus)`,
    JSON.stringify(cmp.compare) === JSON.stringify([A, B]) && cmp.cols === 2 && cmp.diffs >= 1 && cmp.underlined && cmp.cards === 0,
    JSON.stringify(cmp),
  );
  if (mode === "hic")
    check(
      "HTML-in-Canvas : étiquettes au sol zcmp:A et zcmp:B (« A · code », « B · code »), codes exclus des étiquettes MapLibre, 12 surfaces au plus",
      cmp.zcmp === 2 && cmp.zcmpText.join("|") === `A · ${A}|B · ${B}` && cmp.excluded && cmp.surfaces <= 12,
      JSON.stringify({ zcmp: cmp.zcmp, text: cmp.zcmpText, excluded: cmp.excluded, surfaces: cmp.surfaces }),
    );
  else check("mode classique : deux marqueurs de comparaison (boutons) « A · code », « B · code », codes exclus des étiquettes MapLibre", cmp.flat === 2 && cmp.zcmpText.join("|") === `A · ${A}|B · ${B}` && cmp.excluded, JSON.stringify({ flat: cmp.flat, text: cmp.zcmpText, excluded: cmp.excluded }));
  if (mode === "hic" && process.env.SHOT_ZN_COMPARE) {
    await p.waitForTimeout(800);
    await p.screenshot({ path: process.env.SHOT_ZN_COMPARE });
    console.log(`capture : ${process.env.SHOT_ZN_COMPARE}`);
  }
  if (mode === "classic" && process.env.SHOT_ZN_CLASSIC) {
    await p.screenshot({ path: process.env.SHOT_ZN_CLASSIC });
    console.log(`capture : ${process.env.SHOT_ZN_CLASSIC}`);
  }
  await p.getByRole("button", { name: "Fermer la comparaison" }).click();
  await p.waitForTimeout(500);
  const closed = await p.evaluate(() => ({ compare: (window as any).__territoire.zonage.compare(), cards: document.querySelectorAll(".zn-card").length, tables: document.querySelectorAll(".zn-compare").length, zcmp: document.querySelectorAll('[data-panel^="zcmp:"], .zn-flat').length }));
  check("« Fermer la comparaison » : retour à une fiche, plus d'étiquette de comparaison", closed.compare === null && closed.cards === 1 && closed.tables === 0 && closed.zcmp === 0, JSON.stringify(closed));

  // comparaison au clavier : « Comparer », puis le code de la deuxième zone dans la recherche (seul
  // chemin au clavier en mode classique)
  await card.getByRole("button", { name: "Comparer" }).click();
  const hint = await card.locator(".zn-picking").innerText().catch(() => "");
  await p.locator(".aq-search input").fill(B);
  const zoneHit = p.locator('[role="option"]', { has: p.locator(".tr-hit-l", { hasText: new RegExp(`^${B}$`) }) }).first();
  await zoneHit.waitFor({ timeout: 10_000 }).catch(() => {});
  await zoneHit.click().catch(() => {});
  await p.locator(".zn-compare").waitFor({ timeout: 5_000 }).catch(() => {});
  const viaSearch = await p.evaluate(() => ({ compare: (window as any).__territoire.zonage.compare(), focus: (window as any).__territoire.store.getState().focus }));
  check(
    `« Comparer » puis recherche « ${B} » : la zone cherchée devient B (compare() = [A, B]), consigne « ou cherchez son code »`,
    JSON.stringify(viaSearch.compare) === JSON.stringify([A, B]) && viaSearch.focus === null && hint.includes("ou cherchez son code"),
    `${JSON.stringify(viaSearch)} · ${hint}`,
  );

  // anneau de focus d'un code de zone (P44) : l'élément actif, sa bordure, son contour et son texte,
  // avec --tr-focus et --tr-ink résolus en couleurs calculées (témoin posé à côté de l'élément)
  const focusRing = () =>
    p.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      if (!e) return null;
      const probe = document.createElement("span");
      probe.style.cssText = "color: var(--tr-focus); background-color: var(--tr-ink)";
      (e.parentElement ?? document.body).appendChild(probe);
      const pc = getComputedStyle(probe);
      const focus = pc.color;
      const ink = pc.backgroundColor;
      probe.remove();
      const cs = getComputedStyle(e);
      return {
        panel: e.dataset.panel ?? null,
        flat: e.matches(".zn-flat .zn-label"),
        dimmed: e.hasAttribute("data-dimmed"),
        pressed: e.getAttribute("aria-pressed"),
        visible: e.matches(":focus-visible"),
        focus,
        ink,
        color: cs.color,
        border: `${cs.borderTopStyle} ${cs.borderTopWidth} ${cs.borderTopColor}`,
        outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
      };
    });

  // entrée de la légende du groupe de la zone A : filtre par groupe d'usage
  const entry = p.locator(`.zn-legend button[data-group="${groupA}"]`);

  // classique (P44, contrepartie) : filtre actif et comparaison ouverte, Tab jusqu'à un marqueur de
  // comparaison : contour de 2 px à --tr-focus
  if (mode === "classic") {
    await entry.click();
    await p.waitForTimeout(300);
    let ring = await focusRing();
    for (let i = 0; i < 80 && !ring?.flat; i++) {
      await p.keyboard.press("Tab");
      ring = await focusRing();
    }
    check(
      `classique, filtre « ${groupA} » actif : Tab jusqu'à un marqueur de comparaison, anneau de focus (contour 2px solid à --tr-focus) (P44)`,
      !!ring?.flat && ring.visible && ring.outline === `solid 2px ${ring.focus}`,
      JSON.stringify(ring),
    );
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await entry.click();
    await p.waitForTimeout(300);
  }
  await p.getByRole("button", { name: "Fermer la comparaison" }).click({ timeout: 5_000 }).catch(() => {});
  await p.waitForTimeout(300);

  // filtre par groupe d'usage (légende) : remplissages, étiquettes MapLibre et codes au sol
  const groundLabels = () =>
    p.evaluate(() => {
      const w = window as any;
      const groupOf = new Map<string, string>(w.__territoire.map.querySourceFeatures("zn-points").map((f: any) => [f.properties.code, f.properties.g]));
      return [...document.querySelectorAll<HTMLElement>('[data-panel^="zn:"]')].map((e) => {
        const code = (e.dataset.panel ?? "").slice(3);
        return { code, g: groupOf.get(code), dimmed: e.hasAttribute("data-dimmed"), captures: w.__territoire.hic.captures(`zn:${code}`) as number };
      });
    });
  const g0 = await groundLabels();
  await entry.click();
  await p.waitForTimeout(mode === "hic" ? 1200 : 300);
  const filt = await p.evaluate(() => ({ filter: (window as any).__territoire.zonage.filter(), opacity: JSON.stringify((window as any).__territoire.map.getPaintProperty("zn-fill", "fill-opacity")), text: JSON.stringify((window as any).__territoire.map.getPaintProperty("zn-codes", "text-opacity")) }));
  check(`légende : « ${groupA} » atténue les autres groupes (0,15) et leurs codes MapLibre, bouton enfoncé`, filt.filter === groupA && filt.opacity.includes(`"${groupA}"`) && filt.opacity.includes("0.15") && filt.text.includes(`"${groupA}"`) && (await entry.getAttribute("aria-pressed")) === "true", JSON.stringify(filt));
  if (mode === "hic") {
    const g1 = await groundLabels();
    const others = g1.filter((l) => l.g !== groupA);
    const recaptured = others.filter((l) => l.captures > (g0.find((x) => x.code === l.code)?.captures ?? Infinity)).length;
    check(
      `HTML-in-Canvas : codes au sol des autres groupes atténués (data-dimmed) et recapturés, ceux de « ${groupA} » pleins (P36)`,
      others.length > 0 && others.every((l) => l.dimmed) && g1.filter((l) => l.g === groupA).every((l) => !l.dimmed) && recaptured === others.filter((l) => g0.some((x) => x.code === l.code)).length,
      JSON.stringify({ labels: g1.map((l) => `${l.code}${l.dimmed ? "*" : ""}`).join(" "), recaptured }),
    );
    // P44 : un code atténué, non sélectionné, focalisé au clavier garde l'anneau de focus (bord double
    // de 7 px à --tr-focus) et son texte plein
    const dimmedCode = others.find((l) => l.dimmed)?.code ?? null;
    await p.keyboard.press("Shift");
    await p.evaluate((c) => document.querySelector<HTMLElement>(`[data-panel="zn:${c}"]:not([aria-pressed="true"])`)?.focus(), dimmedCode);
    await p.waitForTimeout(200);
    const ring = await focusRing();
    check(
      `HTML-in-Canvas, filtre « ${groupA} » actif : code atténué ${dimmedCode} focalisé au clavier, anneau de focus (bord double de 7px à --tr-focus) et texte plein (P44)`,
      !!ring && ring.panel === `zn:${dimmedCode}` && ring.dimmed && ring.pressed !== "true" && ring.visible && ring.border === `double 7px ${ring.focus}` && ring.color === ring.ink,
      JSON.stringify(ring),
    );
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
  await entry.click();
  await p.waitForTimeout(300);
  check("légende : second clic, filtre retiré", (await p.evaluate(() => (window as any).__territoire.zonage.filter())) === null);

  // filtre sur un autre groupe que celui de la zone sélectionnée : son code garde son accent, au sol
  // (HTML-in-Canvas : un code porté au sol, choisi au clavier) comme parmi les étiquettes MapLibre
  // (pleines, les deux modes)
  let S = A;
  if (mode === "hic") {
    const onGround = await p.evaluate(() => document.querySelector<HTMLElement>('[data-panel^="zn:"]')?.dataset.panel?.slice(3) ?? null);
    if (onGround) {
      await p.evaluate((c) => document.querySelector<HTMLElement>(`[data-panel="zn:${c}"]`)?.focus(), onGround);
      await p.keyboard.press("Enter");
      await p.waitForTimeout(300);
      await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      S = onGround;
    }
  }
  const groupB = await p.evaluate((code) => {
    const w = window as any;
    const groupOf = new Map<string, string>(w.__territoire.map.querySourceFeatures("zn-points").map((f: any) => [f.properties.code, f.properties.g]));
    const mine = groupOf.get(code);
    return [...document.querySelectorAll<HTMLElement>(".zn-legend button[data-group]")].map((e) => e.dataset.group!).find((g) => g !== mine) ?? null;
  }, S);
  const entryB = p.locator(`.zn-legend button[data-group="${groupB}"]`);
  await entryB.click();
  await p.waitForTimeout(mode === "hic" ? 1200 : 300);
  const kept = await p.evaluate((code) => {
    const w = window as any;
    const e = document.querySelector<HTMLElement>(`[data-panel="zn:${code}"]`);
    const cs = e ? getComputedStyle(e) : null;
    return {
      selected: w.__territoire.zonage.selected(),
      filter: w.__territoire.zonage.filter(),
      text: JSON.stringify(w.__territoire.map.getPaintProperty("zn-codes", "text-opacity")),
      ground: e ? { pressed: e.getAttribute("aria-pressed"), dimmed: e.hasAttribute("data-dimmed"), border: cs!.borderTopWidth, bg: cs!.backgroundColor } : null,
    };
  }, S);
  check(
    `légende : filtre « ${groupB} », la zone sélectionnée ${S} (autre groupe) garde son code plein : étiquette MapLibre à 1${mode === "hic" ? ", code au sol à l'accent (bord de 5 px, fond non pâli) bien qu'atténué (data-dimmed)" : ""}`,
    groupB !== null && kept.selected === S && kept.filter === groupB && kept.text.includes(`"${S}"`) && (mode !== "hic" || (kept.ground?.pressed === "true" && kept.ground.dimmed && kept.ground.border === "5px" && kept.ground.bg !== "rgba(255, 255, 255, 0.6)")),
    JSON.stringify({ groupB, ...kept }),
  );
  await entryB.click();
  await p.waitForTimeout(300);

  // adresse cherchée dans la barre : lieu commun écrit, sa zone sélectionnée, épingle à l'adresse ;
  // l'unité 7833-59-7788 a deux adresses au rôle, la première est « 225 rue des Forges » : le lieu
  // garde celle qu'on a choisie (P37)
  await p.locator(".aq-search input").fill("140 Saint-Antoine");
  const hit = p.locator('[role="option"]', { hasText: "140 rue Saint-Antoine" }).first();
  await hit.waitFor({ timeout: 15_000 }).catch(() => {});
  await hit.click().catch(() => {});
  await p.waitForFunction(() => !!(window as any).__territoire.store.getState().place?.mat, null, { timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const addr = await p.evaluate(() => {
    const w = window as any;
    return { place: w.__territoire.store.getState().place, selected: w.__territoire.zonage.selected(), focus: w.__territoire.store.getState().focus, pins: document.querySelectorAll(".zn-pin").length, card: document.querySelector('[data-testid="inspector"]')?.textContent ?? "" };
  });
  check(
    "recherche « 140 Saint-Antoine » : lieu commun (matricule, zone, l'adresse choisie et non la première de l'unité), zone sélectionnée, épingle, « Adresse sélectionnée : 140 rue Saint-Antoine », focus consommé",
    addr.place?.mat === "783359778800000000" && addr.place.label === "140 rue Saint-Antoine" && !!addr.place.zone && addr.selected === addr.place.zone && addr.pins === 1 && addr.card.includes("Adresse sélectionnée : 140 rue Saint-Antoine") && addr.focus === null,
    JSON.stringify({ ...addr, card: addr.card.slice(0, 80) }),
  );

  // vers l'Aqueduc : rien du Zonage ne reste
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Aqueduc/ }).click();
  await p.waitForURL(`**${AQ}**`, { timeout: 10_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__territoire.map.getLayer("aq-pipes"), null, { timeout: 20_000 }).catch(() => {});
  await p.waitForTimeout(500);
  const left = await p.evaluate(() => {
    const w = window as any;
    const style = w.__territoire.map.getStyle();
    const L = w.__hicMap?.layer;
    return {
      layers: style.layers.filter((l: any) => l.id.startsWith("zn-")).map((l: any) => l.id),
      sources: Object.keys(style.sources).filter((s) => s.startsWith("zn-")),
      surfaces: [...(L ? L.panels.keys() : []), ...[...document.querySelectorAll<HTMLElement>("[data-panel]")].map((e) => e.dataset.panel ?? "")].filter((k: string) => k.startsWith("zn:") || k.startsWith("zcmp:")),
      markers: document.querySelectorAll(".zn-flat, .zn-pin").length,
      api: !!w.__territoire.zonage,
    };
  });
  check("vers l'Aqueduc : aucune couche ni source zn-*, aucune surface zn:* ni zcmp:*, aucun marqueur, pilotage retiré", left.layers.length === 0 && left.sources.length === 0 && left.surfaces.length === 0 && left.markers === 0 && !left.api, JSON.stringify(left));
  // retour au Zonage : le lieu gardé (spec 5.4) resélectionne sa zone
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Zonage/ }).click();
  await p.waitForFunction(() => (window as any).__territoire.zonage?.selected(), null, { timeout: 20_000 }).catch(() => {});
  const back = await p.evaluate(() => ({ place: (window as any).__territoire.store.getState().place, selected: (window as any).__territoire.zonage?.selected() ?? null, pins: document.querySelectorAll(".zn-pin").length }));
  check("retour au Zonage : le lieu gardé est là, sa zone sélectionnée, épingle à l'adresse", back.place?.mat === addr.place?.mat && back.selected === addr.place?.zone && back.pins === 1, JSON.stringify(back));
  if (process.env[`SHOT_ZN_CARD_${mode.toUpperCase()}`]) {
    await p.waitForTimeout(2500);
    await p.screenshot({ path: process.env[`SHOT_ZN_CARD_${mode.toUpperCase()}`] });
    console.log(`capture : ${process.env[`SHOT_ZN_CARD_${mode.toUpperCase()}`]}`);
  }
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Unités au même point (copropriétés) le plus près du Centre-ville, 3 à 8 unités : matricules dans
 * l'ordre du rôle, et leur point. Lu dans data/evaluation/unites.json.
 */
async function stackedUnits(): Promise<{ mats: string[]; at: [number, number] }> {
  const d = JSON.parse(await readFile(new URL("../../data/evaluation/unites.json", import.meta.url), "utf8")) as { n: number; mat: string[]; x: number[]; y: number[] };
  const at = new Map<string, number[]>();
  for (let i = 0; i < d.n; i++) {
    const k = `${d.x[i]},${d.y[i]}`;
    at.set(k, [...(at.get(k) ?? []), i]);
  }
  let best: number[] = [];
  let bestD = Infinity;
  for (const idx of at.values()) {
    if (idx.length < 3 || idx.length > 8) continue;
    const dist = Math.hypot(d.x[idx[0]] / 1e6 + 72.5455, d.y[idx[0]] / 1e6 - 46.3455);
    if (dist < bestD) [best, bestD] = [idx, dist];
  }
  return { mats: best.map((i) => d.mat[i]), at: [d.x[best[0]] / 1e6, d.y[best[0]] / 1e6] };
}

/**
 * « Dessiner un secteur » à la souris : un rectangle de 320 × 240 px au centre de la carte (quatre
 * clics, puis un double-clic au quatrième sommet), puis attend le bilan du panneau et, en
 * HTML-in-Canvas, la surface `ev-sector`. Rend le centre de la carte (px de la page) et `drawing()`
 * tel que lu juste après le bouton.
 */
async function drawSector(p: Page, mode: "hic" | "classic") {
  const box = await p.evaluate(() => {
    const r = (window as any).__territoire.map.getContainer().getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  });
  const corners: [number, number][] = [
    [box.cx - 160, box.cy - 120],
    [box.cx + 160, box.cy - 120],
    [box.cx + 160, box.cy + 120],
    [box.cx - 160, box.cy + 120],
  ];
  await p.getByRole("button", { name: "Dessiner un secteur" }).click();
  const drawingOn: boolean = await p.evaluate(() => (window as any).__territoire.evaluation.drawing());
  for (const [x, y] of corners) {
    await p.mouse.click(x, y);
    await p.waitForTimeout(350);
  }
  await p.mouse.dblclick(corners[3][0], corners[3][1]);
  await p.locator(".ev-result").waitFor({ timeout: 5_000 }).catch(() => {});
  if (mode === "hic") await p.waitForFunction(() => !!(window as any).__hicMap?.layer?.panels.get("ev-sector")?.tex, null, { timeout: 10_000 }).catch(() => {});
  return { box, drawingOn };
}

/** Secteur dessiné par `evaluation` dans chaque mode : polygone et nombres de sector(), comparés d'un mode à l'autre. */
const evSectorDrawn: Partial<Record<"hic" | "classic", { ring: [number, number][]; sector: { units: number; total: number; revenue: number } | null }>> = {};

/**
 * Évaluation foncière (`ONLY=evaluation`), dans un mode : unités colorées au zoom de la ville et
 * bascule de coloration ; fiche d'une unité, « N unités à ce point » et ‹ › (la valeur posée dans la
 * scène suit) ; secteur dessiné (4 clics et un double-clic) avec son bilan, ses recettes « taux de
 * démo » et un taux changé ; secteur dans le fleuve vide ; Échap pendant un dessin ; cercle au
 * clavier ; adresse cherchée (P37) ; passage au Zonage pendant un dessin, puis retour (lieu gardé) ;
 * secteur tracé gardé après un passage au Zonage, puis « Effacer ».
 */
async function evaluation(b: Browser, mode: "hic" | "classic") {
  const EV = `/carte/evaluation?mode=${mode}`;
  console.log(`\n== ${EV} : unités, fiche, secteur dessiné, recettes`);
  const shot = async (name: string) => {
    const path = process.env[`SHOT_EV_${name}_${mode.toUpperCase()}`];
    if (!path) return;
    await p.screenshot({ path });
    console.log(`capture : ${path}`);
  };
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${EV}`);
  const ready = await p
    .waitForFunction(() => (window as any).__territoire?.evaluation && (window as any).__territoire.map.getLayer("ev-units"), null, { timeout: 60_000 })
    .then(() => true)
    .catch(() => false);
  check("Évaluation montée : couche ev-units, pilotage __territoire.evaluation", ready);
  if (!ready) {
    check("aucune erreur console", errors.length === 0, errors.join(" | "));
    await ctx.close();
    return;
  }
  const hicTex = (key: string) => p.evaluate((k) => !!(window as any).__hicMap?.layer?.panels.get(k)?.tex, key);
  const waitTex = (key: string) => p.waitForFunction((k) => !!(window as any).__hicMap?.layer?.panels.get(k)?.tex, key, { timeout: 10_000 }).catch(() => {});
  const jump = (center: [number, number], zoom: number) =>
    p.evaluate(
      ([c, z]) =>
        new Promise<void>((res) => {
          const m = (window as any).__territoire.map;
          m.once("idle", () => res());
          m.jumpTo({ center: c, zoom: z, pitch: 0, bearing: 0 });
        }),
      [center, zoom] as const,
    );
  const panelText = () => p.locator(".ev-panel").innerText().catch(() => "");

  // --- unités colorées au zoom de la ville
  await p.evaluate(() => new Promise<void>((res) => ((window as any).__territoire.map.loaded() ? res() : (window as any).__territoire.map.once("idle", () => res()))));
  await p.waitForTimeout(800);
  const city = await p.evaluate(() => {
    const w = window as any;
    return {
      mode: w.__territoire.store.getState().mode,
      zoom: Math.round(w.__territoire.map.getZoom() * 10) / 10,
      rendered: w.__territoire.map.queryRenderedFeatures({ layers: ["ev-units"] }).length,
      // unités dessinées dans la zone libre : à droite du panneau, au-dessus de la frise
      free: (() => {
        const map = w.__territoire.map;
        const r = map.getContainer().getBoundingClientRect();
        const left = document.querySelector(".ev-panel")!.getBoundingClientRect().right - r.left;
        const bottom = document.querySelector(".aq-timeline")!.getBoundingClientRect().top - r.top;
        const ids = new Set(map.queryRenderedFeatures([[left, 0], [r.width, bottom]], { layers: ["ev-units"] }).map((f: any) => f.id));
        return ids.size;
      })(),
      // dernière ligne de la légende entière, visible, sans être cachée par le pied
      legendLast: (() => {
        const li = [...document.querySelectorAll<HTMLElement>(".ev-classes li")].at(-1);
        const box = document.querySelector(".tr-envpanel-scroll")?.getBoundingClientRect();
        if (!li || !box) return false;
        const q = li.getBoundingClientRect();
        const top = document.elementFromPoint(q.left + 20, q.top + q.height / 2);
        return q.top >= box.top && q.bottom <= box.bottom + 0.5 && !!top && li.contains(top);
      })(),
      colorBy: w.__territoire.evaluation.colorBy(),
      color: JSON.stringify(w.__territoire.map.getPaintProperty("ev-units", "circle-color")),
      classes: document.querySelectorAll(".ev-classes li").length,
      legend: document.querySelector(".ev-classes")?.textContent ?? "",
    };
  });
  check(
    `zoom de la ville (${city.zoom}) : toute la ville dans la zone libre (99 % des 52 147 unités à droite du panneau, au-dessus de la frise), colorées par la valeur au m² (7 classes en $/m², gris « Non inscrit au rôle », dernière ligne visible)`,
    city.mode === mode && city.free >= 0.99 * 52_147 && city.legendLast && city.colorBy === "m2" && city.color.includes('"m2"') && city.classes === 8 && city.legend.includes("$/m²") && city.legend.includes("Non inscrit au rôle"),
    JSON.stringify({ ...city, color: undefined }),
  );
  await shot("CITY");
  await p.getByRole("radio", { name: "Valeur totale" }).click();
  await p.waitForTimeout(200);
  const total = await p.evaluate(() => ({ by: (window as any).__territoire.evaluation.colorBy(), color: JSON.stringify((window as any).__territoire.map.getPaintProperty("ev-units", "circle-color")), legend: document.querySelector(".ev-classes")?.textContent ?? "" }));
  await p.getByRole("radio", { name: "Année de construction" }).click();
  await p.waitForTimeout(200);
  const year = await p.evaluate(() => ({ by: (window as any).__territoire.evaluation.colorBy(), legend: document.querySelector(".ev-classes")?.textContent ?? "" }));
  await p.getByRole("radio", { name: "Valeur au m² de terrain" }).click();
  check(
    "bascule : « Valeur totale » (bornes en $), « Année de construction » (bornes en années), retour au m²",
    total.by === "total" && total.color.includes('"total"') && /\d\s?\$/.test(total.legend) && year.by === "annee" && /19\d\d à 19\d\d/.test(year.legend) && (await p.evaluate(() => (window as any).__territoire.evaluation.colorBy())) === "m2",
    JSON.stringify({ total: total.legend.slice(0, 60), year: year.legend.slice(0, 60) }),
  );

  // --- unités au même point : la première à l'ouverture, ‹ › passent de l'une à l'autre
  const stack = await stackedUnits();
  await jump(stack.at, 17.5);
  const [ux, uy] = (await p.evaluate((m) => (window as any).__territoire.evaluation.point(m), stack.mats[1])) as [number, number];
  await p.mouse.click(ux, uy);
  const card = p.locator('[data-testid="inspector"]');
  await card.waitFor({ timeout: 5_000 }).catch(() => {});
  if (mode === "hic") await waitTex(`ev-value:${stack.mats[0]}`);
  const opened = await p.evaluate(() => {
    const w = window as any;
    return {
      selected: w.__territoire.evaluation.selected(),
      stacked: w.__territoire.evaluation.stacked(),
      place: w.__territoire.store.getState().place,
      card: document.querySelector('[data-testid="inspector"]')?.textContent ?? "",
      pins: document.querySelectorAll(".ev-pin .ev-tag").length,
      tags: [...document.querySelectorAll<HTMLElement>('[data-panel^="ev-value:"]')].map((e) => e.dataset.panel),
    };
  });
  const scene0 = mode === "hic" ? await hicTex(`ev-value:${stack.mats[0]}`) : opened.pins === 1;
  check(
    `clic sur une unité d'un point à ${stack.mats.length} unités : la première s'ouvre, fiche avec « Matricule » et « ${stack.mats.length} unités à ce point », lieu gardé, ${mode === "hic" ? "ev-value capturée" : "marqueur de valeur"}`,
    opened.selected === stack.mats[0] && opened.stacked === stack.mats.length && opened.card.includes("Matricule") && opened.card.includes(`${stack.mats.length} unités à ce point`) && !/NaN|undefined/.test(opened.card) && !/indice/i.test(opened.card) && opened.place?.mat === stack.mats[0] && scene0,
    JSON.stringify({ ...opened, card: opened.card.slice(0, 120) }),
  );
  await card.getByRole("button", { name: "Unité suivante à ce point" }).click();
  if (mode === "hic") await waitTex(`ev-value:${stack.mats[1]}`);
  else await p.waitForTimeout(300);
  const next = await p.evaluate(() => ({ selected: (window as any).__territoire.evaluation.selected(), tags: [...document.querySelectorAll<HTMLElement>('[data-panel^="ev-value:"]')].map((e) => e.dataset.panel), pins: [...document.querySelectorAll(".ev-pin .ev-tag")].length }));
  const scene1 = mode === "hic" ? (await hicTex(`ev-value:${stack.mats[1]}`)) && next.tags.join() === `ev-value:${stack.mats[1]}` : next.pins === 1;
  await card.getByRole("button", { name: "Unité précédente à ce point" }).click();
  const prev = await p.evaluate(() => (window as any).__territoire.evaluation.selected());
  check("‹ › : l'unité suivante puis la précédente, la valeur dans la scène suit (une seule)", next.selected === stack.mats[1] && prev === stack.mats[0] && scene1, JSON.stringify({ next, prev }));
  await p.waitForTimeout(mode === "hic" ? 800 : 200);
  await shot("CARD");
  await card.getByRole("button", { name: "Fermer la fiche" }).click();
  await p.waitForTimeout(200);

  // --- secteur dessiné : quatre clics, puis un double-clic au quatrième sommet
  const { box, drawingOn } = await drawSector(p, mode);
  const drawn = await p.evaluate(() => {
    const w = window as any;
    const map = w.__territoire.map;
    const style = map.getStyle();
    const data = map.getSource("ev-sector")?.serialize().data;
    return {
      drawing: w.__territoire.evaluation.drawing(),
      sector: w.__territoire.evaluation.sector(),
      ring: data?.geometry?.coordinates?.[0]?.length ?? 0,
      coords: (data?.geometry?.coordinates?.[0] ?? []) as [number, number][],
      card: document.querySelector('[data-panel="ev-sector"], .ev-pin .ev-sector')?.textContent ?? "",
      zoom: map.getZoom(),
      draft: style.layers.filter((l: any) => l.id.startsWith("ev-draft")).length,
      revenue: document.querySelector('[data-testid="ev-revenue"]')?.textContent ?? "",
      pins: document.querySelectorAll(".ev-pin .ev-sector").length,
    };
  });
  const sectorShown = mode === "hic" ? await hicTex("ev-sector") : drawn.pins === 1;
  check(
    `« Dessiner un secteur », 4 clics et un double-clic : secteur à 4 sommets (aucun en double), ${drawn.sector?.units ?? 0} unités, recettes « taux de démo », ${mode === "hic" ? "ev-sector capturé" : "marqueur du bilan"}, plus de brouillon, pas de zoom`,
    drawingOn && !drawn.drawing && drawn.ring === 5 && (drawn.sector?.units ?? 0) > 0 && drawn.sector!.revenue > 0 && drawn.revenue.includes("Recettes foncières estimées") && drawn.revenue.includes("taux de démo, sans catégories d'immeubles ni exemptions") && drawn.draft === 0 && Math.abs(drawn.zoom - 17.5) < 0.01 && sectorShown,
    JSON.stringify({ ...drawn, coords: undefined, card: undefined }),
  );
  // le bilan dans la scène (surface ev-sector ou marqueur DOM) dit les nombres de sector() ; le même
  // polygone dessiné dans l'autre mode donne les mêmes nombres (modes équivalents)
  const sec = drawn.sector;
  check(
    `bilan du secteur dans la scène (${mode === "hic" ? "surface ev-sector" : "marqueur DOM"}) : valeur totale et recettes de sector()`,
    !!sec && drawn.card.includes(moneyShort(sec.total)) && drawn.card.includes(`Recettes estimées ${moneyShort(sec.revenue)}/an`),
    `${JSON.stringify(sec)} · « ${drawn.card.slice(0, 160)} »`,
  );
  evSectorDrawn[mode] = { ring: drawn.coords, sector: sec };
  const other = evSectorDrawn[mode === "hic" ? "classic" : "hic"];
  if (other) {
    const sameRing = other.ring.length === drawn.coords.length && other.ring.every(([x, y], i) => Math.abs(x - drawn.coords[i][0]) < 2e-6 && Math.abs(y - drawn.coords[i][1]) < 2e-6);
    check(
      `même polygone qu'en ${mode === "hic" ? "mode classique" : "HTML-in-Canvas"} : mêmes nombres de sector() (unités, valeur totale, recettes)`,
      sameRing && JSON.stringify(other.sector) === JSON.stringify(sec),
      `${mode === "hic" ? "classique" : "HTML-in-Canvas"} ${JSON.stringify(other.sector)} · ${mode === "hic" ? "HTML-in-Canvas" : "classique"} ${JSON.stringify(sec)} · polygone ${sameRing ? "identique" : "différent"}`,
    );
  }
  await p.waitForTimeout(mode === "hic" ? 800 : 200);
  await shot("SECTOR");
  const rate = p.locator('input[data-rate="residuel"]');
  await rate.fill("1.5");
  await p.waitForTimeout(200);
  const changed = await p.evaluate(() => ({ sector: (window as any).__territoire.evaluation.sector(), text: document.querySelector('[data-testid="ev-revenue"]')?.textContent ?? "" }));
  check("taux résiduel à 1,5 : les recettes changent (« taux saisis »)", changed.sector.revenue > drawn.sector!.revenue && changed.text.includes("taux saisis"), `${drawn.sector?.revenue} → ${changed.sector.revenue}`);
  // « 2,5 » tapé au clavier (virgule décimale) : 2,5 $ par 100 $, pas 25
  await rate.click();
  await p.keyboard.press("ControlOrMeta+a");
  await rate.pressSequentially("2,5");
  await p.waitForTimeout(200);
  const comma = await p.evaluate(() => ({ sector: (window as any).__territoire.evaluation.sector(), value: (document.querySelector('input[data-rate="residuel"]') as HTMLInputElement).value }));
  const perPoint = (changed.sector.revenue - drawn.sector!.revenue) / 0.75;
  check("taux résiduel « 2,5 » tapé avec une virgule : lu 2,5 (pas 25)", comma.value === "2,5" && Math.abs(comma.sector.revenue - (drawn.sector!.revenue + 1.75 * perPoint)) <= 3, `${JSON.stringify(comma)} · attendu ≈ ${Math.round(drawn.sector!.revenue + 1.75 * perPoint)}`);
  // vider le champ (tout sélectionner, Retour arrière) : il reste vide, le taux ne change pas ;
  // puis « ,5 » (commencer par la virgule) : lu 0,5 ; en sortie du champ vide, le taux revient
  const rateNow = () => p.evaluate(() => ({ sector: (window as any).__territoire.evaluation.sector(), value: (document.querySelector('input[data-rate="residuel"]') as HTMLInputElement).value }));
  await p.keyboard.press("ControlOrMeta+a");
  await p.keyboard.press("Backspace");
  await p.waitForTimeout(200);
  const emptied = await rateNow();
  await rate.pressSequentially(",5");
  await p.waitForTimeout(200);
  const lead = await rateNow();
  await p.keyboard.press("ControlOrMeta+a");
  await p.keyboard.press("Backspace");
  await p.keyboard.press("Tab");
  await p.waitForTimeout(200);
  const blurred = await rateNow();
  check(
    "champ du taux vidé : vide, taux inchangé ; « ,5 » tapé ensuite : lu 0,5 ; champ quitté vide : « 0,5 » revient",
    emptied.value === "" && emptied.sector.revenue === comma.sector.revenue && lead.value === ",5" && Math.abs(lead.sector.revenue - (drawn.sector!.revenue - 0.25 * perPoint)) <= 3 && blurred.value === "0,5" && blurred.sector.revenue === lead.sector.revenue,
    JSON.stringify({ emptied, lead, blurred }),
  );
  await p.getByRole("button", { name: /Revenir aux taux de démo/ }).click();
  await p.waitForTimeout(200);
  const demoBack = await rateNow();
  check("« Revenir aux taux de démo » : le champ dit 0,75, les recettes du dessin reviennent", demoBack.value === "0,75" && demoBack.sector.revenue === drawn.sector!.revenue, JSON.stringify(demoBack));

  // --- secteur dans le fleuve : aucune unité, des zéros, aucun NaN
  await jump([-72.525, 46.335], 15);
  await p.getByRole("button", { name: "Dessiner un secteur" }).click();
  for (const [dx, dy] of [
    [-90, -60],
    [90, -60],
    [90, 60],
  ]) {
    await p.mouse.click(box.cx + dx, box.cy + dy);
    await p.waitForTimeout(350);
  }
  await p.keyboard.press("Enter");
  await p.waitForTimeout(400);
  const river = await p.evaluate(() => ({ sector: (window as any).__territoire.evaluation.sector(), text: document.querySelector(".ev-result")?.textContent ?? "" }));
  check(
    "secteur dans le fleuve (Entrée) : « Aucune unité dans ce secteur », zéros, médiane et âge « — » (pas « Non inscrit au rôle »), aucun NaN",
    river.sector?.units === 0 && river.sector.total === 0 && river.sector.revenue === 0 && river.text.includes("Aucune unité dans ce secteur") && river.text.includes("—") && !river.text.includes("Non inscrit au rôle") && !/NaN|undefined/.test(river.text),
    JSON.stringify({ ...river, text: river.text.slice(0, 120) }),
  );

  // --- Échap pendant un dessin : plus de brouillon, plus de dessin
  await p.getByRole("button", { name: "Dessiner un secteur" }).click();
  await p.mouse.click(box.cx - 50, box.cy);
  await p.waitForTimeout(350);
  await p.mouse.click(box.cx + 50, box.cy);
  await p.waitForTimeout(350);
  const draftMid = await p.evaluate(() => (window as any).__territoire.map.getStyle().layers.filter((l: any) => l.id.startsWith("ev-draft")).length);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(200);
  const esc = await p.evaluate(() => {
    const w = window as any;
    return { drawing: w.__territoire.evaluation.drawing(), draft: w.__territoire.map.getStyle().layers.filter((l: any) => l.id.startsWith("ev-draft")).length, source: !!w.__territoire.map.getSource("ev-draft"), dblZoom: w.__territoire.map.doubleClickZoom.isEnabled() };
  });
  check("Échap pendant un dessin : brouillon retiré (couches et source), dessin fini, zoom au double-clic rendu", draftMid === 2 && !esc.drawing && esc.draft === 0 && !esc.source && esc.dblZoom, JSON.stringify({ draftMid, ...esc }));

  // --- Entrée sur un autre bouton pendant un dessin : le bouton s'active, le secteur ne se ferme pas
  await jump([-72.545, 46.345], 14);
  await p.getByRole("button", { name: "Dessiner un secteur" }).click();
  for (const [dx, dy] of [
    [-60, -40],
    [60, -40],
    [60, 40],
  ]) {
    await p.mouse.click(box.cx + dx, box.cy + dy);
    await p.waitForTimeout(350);
  }
  const circleBtn = p.getByRole("button", { name: "Cercle autour du centre" });
  await circleBtn.focus();
  await p.keyboard.press("Enter");
  await p.waitForTimeout(200);
  const enterOther = await p.evaluate(() => ({ drawing: (window as any).__territoire.evaluation.drawing(), sector: (window as any).__territoire.evaluation.sector(), expanded: [...document.querySelectorAll("button")].find((e) => e.textContent === "Cercle autour du centre")?.getAttribute("aria-expanded") }));
  await p.keyboard.press("Escape");
  check("Entrée sur « Cercle autour du centre » pendant un dessin : le bouton s'ouvre, le dessin continue, aucun secteur fermé", enterOther.drawing && enterOther.sector === null && enterOther.expanded === "true", JSON.stringify(enterOther));

  // --- cercle au clavier : Tab, curseur, Entrée (le cercle est déjà ouvert au clavier ci-dessus)
  await circleBtn.focus();
  if ((await circleBtn.getAttribute("aria-expanded")) !== "true") await p.keyboard.press("Enter");
  await p.keyboard.press("Tab");
  const onSlider = await p.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type);
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  if (mode === "hic") await waitTex("ev-sector");
  await p.waitForTimeout(300);
  const circle = await p.evaluate(() => ({ sector: (window as any).__territoire.evaluation.sector(), title: document.querySelector(".ev-result h3")?.textContent ?? "" }));
  const circleShown = mode === "hic" ? await hicTex("ev-sector") : (await p.locator(".ev-pin .ev-sector").count()) === 1;
  check("cercle au clavier (Tab, flèche, Tab, Entrée) : 600 m autour du centre, des unités, bilan dans la scène", onSlider === "range" && (circle.sector?.units ?? 0) > 0 && circle.title.includes("600 m") && circleShown, JSON.stringify({ onSlider, ...circle }));
  // deuxième « Calculer » moins de 2 s après : le bilan dans la scène montre les recettes du nouveau cercle
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  await p.waitForTimeout(300);
  const again = await p.evaluate(() => ({ sector: (window as any).__territoire.evaluation.sector(), card: document.querySelector('[data-panel="ev-sector"], .ev-pin .ev-sector')?.textContent ?? "" }));
  check(
    "deuxième « Calculer » (700 m) dans les 2 s : la fiche du secteur montre les recettes du nouveau cercle",
    again.sector.units > circle.sector.units && again.card.includes(`Recettes estimées ${moneyShort(again.sector.revenue)}/an`) && again.card.includes(moneyShort(again.sector.total)),
    JSON.stringify(again),
  );

  // --- adresse cherchée : l'unité, avec l'adresse choisie (P37)
  await p.locator(".aq-search input").fill("140 Saint-Antoine");
  const hit = p.locator('[role="option"]', { hasText: "140 rue Saint-Antoine" }).first();
  await hit.waitFor({ timeout: 15_000 }).catch(() => {});
  await hit.click().catch(() => {});
  await p.waitForFunction(() => (window as any).__territoire.evaluation.selected() === "783359778800000000", null, { timeout: 10_000 }).catch(() => {});
  const addr = await p.evaluate(() => ({ selected: (window as any).__territoire.evaluation.selected(), place: (window as any).__territoire.store.getState().place, focus: (window as any).__territoire.store.getState().focus, card: document.querySelector('[data-testid="inspector"]')?.textContent ?? "" }));
  check(
    "recherche « 140 Saint-Antoine » : unité 7833-59-7788, fiche à « 140 rue Saint-Antoine » (pas la première adresse au rôle), lieu gardé, focus consommé",
    addr.selected === "783359778800000000" && addr.place?.label === "140 rue Saint-Antoine" && !!addr.place.zone && addr.card.includes("140 rue Saint-Antoine") && addr.focus === null,
    JSON.stringify({ ...addr, card: addr.card.slice(0, 80) }),
  );

  // --- vers le Zonage pendant un dessin : rien de l'Évaluation ne reste
  await p.getByRole("button", { name: "Dessiner un secteur" }).click();
  await p.mouse.click(box.cx - 200, box.cy - 100);
  await p.waitForTimeout(350);
  await p.evaluate(() => ((window as any).__evApi = (window as any).__territoire.evaluation));
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Zonage/ }).click();
  await p.waitForFunction(() => (window as any).__territoire.zonage?.selected(), null, { timeout: 30_000 }).catch(() => {});
  await p.waitForTimeout(500);
  const left = await p.evaluate(() => {
    const w = window as any;
    const style = w.__territoire.map.getStyle();
    const L = w.__hicMap?.layer;
    return {
      drawing: w.__evApi.drawing(),
      layers: style.layers.filter((l: any) => l.id.startsWith("ev-")).map((l: any) => l.id),
      sources: Object.keys(style.sources).filter((s) => s.startsWith("ev-")),
      surfaces: [...(L ? L.panels.keys() : []), ...[...document.querySelectorAll<HTMLElement>("[data-panel]")].map((e) => e.dataset.panel ?? "")].filter((k: string) => k.startsWith("ev-")),
      markers: document.querySelectorAll(".ev-pin").length,
      dblZoom: w.__territoire.map.doubleClickZoom.isEnabled(),
      cursor: w.__territoire.map.getCanvasContainer().style.cursor,
      api: !!w.__territoire.evaluation,
      zone: w.__territoire.zonage?.selected() ?? null,
      place: w.__territoire.store.getState().place,
    };
  });
  check(
    "vers le Zonage pendant un dessin : drawing() faux, aucune couche ni source ev-*, aucune surface ni marqueur, zoom au double-clic rendu, pilotage retiré ; le Zonage sélectionne la zone du lieu gardé",
    !left.drawing && left.layers.length === 0 && left.sources.length === 0 && left.surfaces.length === 0 && left.markers === 0 && left.dblZoom && left.cursor !== "crosshair" && !left.api && left.zone === left.place?.zone && left.place?.mat === "783359778800000000",
    JSON.stringify(left),
  );
  // retour à l'Évaluation : le lieu gardé (spec 5.4) resélectionne son unité
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Évaluation/ }).click();
  await p.waitForFunction(() => (window as any).__territoire.evaluation?.selected(), null, { timeout: 30_000 }).catch(() => {});
  const back = await p.evaluate(() => ({ selected: (window as any).__territoire.evaluation?.selected() ?? null, card: document.querySelector('[data-testid="inspector"]')?.textContent ?? "", sector: (window as any).__territoire.evaluation?.sector() ?? null }));
  check("retour à l'Évaluation : l'unité du lieu gardé est sélectionnée, fiche à l'adresse choisie, aucun secteur", back.selected === "783359778800000000" && back.card.includes("140 rue Saint-Antoine") && back.sector === null, JSON.stringify({ ...back, card: back.card.slice(0, 80) }));

  // --- secteur gardé d'une visite à l'autre : tracé, Zonage, retour ; puis « Effacer »
  // `polygons` : polygones que porte la source ev-sector (ses deux couches sont toujours là)
  const kept = () =>
    p.evaluate(() => {
      const w = window as any;
      const data = w.__territoire.map.getSource("ev-sector")?.serialize().data;
      const features: any[] = data?.type === "Feature" ? [data] : (data?.features ?? []);
      return {
        sector: w.__territoire.evaluation.sector(),
        polygons: features.filter((f) => f.geometry?.type === "Polygon").length,
        ring: JSON.stringify(features[0]?.geometry?.coordinates ?? null),
        result: document.querySelector(".ev-result")?.textContent ?? "",
        card: document.querySelector('[data-panel="ev-sector"], .ev-pin .ev-sector')?.textContent ?? "",
        surface: !!w.__hicMap?.layer?.panels.get("ev-sector")?.tex,
        pins: document.querySelectorAll(".ev-pin .ev-sector").length,
      };
    });
  const viaSwitcher = async (name: RegExp, ready: string) => {
    await p.locator(".tr-switcher-btn").click();
    await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name }).click();
    await p.waitForFunction(ready, null, { timeout: 30_000 }).catch(() => {});
  };
  await jump([-72.545, 46.345], 14);
  await drawSector(p, mode);
  const before = await kept();
  await viaSwitcher(/Zonage/, "!!(window.__territoire.zonage && window.__territoire.map.getLayer('zn-fill'))");
  await viaSwitcher(/Évaluation/, "!!(window.__territoire.evaluation && window.__territoire.map.getSource('ev-sector'))");
  if (mode === "hic") await waitTex("ev-sector");
  await p.waitForTimeout(500);
  const after = await kept();
  check(
    `secteur tracé, Zonage, retour : mêmes nombres de sector(), la source ev-sector porte le même polygone (1), bilan au panneau et ${mode === "hic" ? "surface ev-sector" : "marqueur"} dans la scène`,
    (before.sector?.units ?? 0) > 0 && before.polygons === 1 && JSON.stringify(after.sector) === JSON.stringify(before.sector) && after.polygons === 1 && after.ring === before.ring && before.result !== "" && after.result === before.result && before.card.includes(moneyShort(before.sector?.total ?? 0)) && after.card === before.card && (mode === "hic" ? after.surface : after.pins === 1),
    JSON.stringify({ before: { sector: before.sector, polygons: before.polygons }, after: { ...after, ring: after.ring === before.ring, result: after.result === before.result, card: after.card === before.card } }),
  );
  await p.locator(".ev-result").getByRole("button", { name: "Effacer" }).click({ timeout: 5_000 }).catch(() => {});
  await p.waitForTimeout(500);
  const cleared = await kept();
  check("« Effacer » : plus de secteur, la source ev-sector ne porte aucun polygone, plus de bilan", after.sector !== null && after.polygons === 1 && cleared.sector === null && cleared.polygons === 0 && cleared.result === "" && cleared.card === "" && cleared.pins === 0, JSON.stringify(cleared));
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Adresse « numéro rue » de l'index de recherche (data/evaluation/recherche.json) : son unique unité,
 * seule à son point, et la zone de l'unité ; ce que le lieu commun doit garder d'un environnement à
 * l'autre.
 */
async function addressPlace(num: number, street: string): Promise<{ mat: string; zone: string; label: string } | null> {
  const d = JSON.parse(await readFile(new URL("../../data/evaluation/recherche.json", import.meta.url), "utf8")) as { zones: string[]; streets: string[]; mat: string[]; x: number[]; y: number[]; zone: number[]; addr: [number, number, number, string][] };
  const s = d.streets.indexOf(street);
  const units = d.addr.filter(([, st, n, suf]) => st === s && n === num && !suf).map(([u]) => u);
  if (units.length !== 1) return null;
  const u = units[0];
  const alone = d.mat.filter((_, i) => d.x[i] === d.x[u] && d.y[i] === d.y[u]).length === 1;
  return alone ? { mat: d.mat[u], zone: d.zones[d.zone[u]], label: `${num} ${street}` } : null;
}

/**
 * Lieu commun d'un environnement à l'autre (spec 5.4), dans les deux modes : « 564 des Forges » cherché
 * depuis l'Aqueduc ouvre l'Évaluation sur son unité ; au Zonage, la zone de l'adresse est sélectionnée
 * et une épingle posée ; de retour à l'Évaluation, `selected()` est son matricule ; puis au Zonage, la
 * même zone est toujours sélectionnée.
 */
async function placeAcrossEnvs(b: Browser) {
  const want = await addressPlace(564, "rue des Forges");
  for (const mode of ["hic", "classic"] as const) {
    console.log(`\n== ${AQ}?mode=${mode} : « 564 des Forges » cherché, puis Zonage → Évaluation → Zonage (lieu gardé)`);
    check("index de recherche : « 564 rue des Forges », une seule unité, seule à son point", !!want, JSON.stringify(want));
    if (!want) return;
    const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const errors = collectErrors(p);
    await p.goto(`${BASE}${AQ}?mode=${mode}`);
    await p.waitForFunction(() => (window as any).__aqueduc && (window as any).__territoire?.map.getLayer("aq-pipes"), null, { timeout: 45_000 }).catch(() => {});
    await pin(p);
    await p.evaluate(() => ((window as any).__noReload = true));
    const switchTo = async (name: RegExp, path: string) => {
      await p.locator(".tr-switcher-btn").click();
      await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name }).click();
      await p.waitForURL(`**${path}**`, { timeout: 10_000 }).catch(() => {});
    };
    const state = () =>
      p.evaluate(() => {
        const w = window as any;
        return {
          env: w.__territoire.env as string,
          place: w.__territoire.store.getState().place as { mat?: string; zone?: string; label?: string } | null,
          zone: (w.__territoire.zonage?.selected() ?? null) as string | null,
          unit: (w.__territoire.evaluation?.selected() ?? null) as string | null,
          pins: document.querySelectorAll(".zn-pin").length,
          pinLabel: document.querySelector(".zn-pin [aria-label]")?.getAttribute("aria-label") ?? "",
          mode: w.__territoire.store.getState().mode as string,
          noReload: w.__noReload === true,
        };
      });

    // depuis l'Aqueduc : l'adresse est un résultat de l'Évaluation ; la choisir y mène, sur son unité
    await p.locator(".aq-search input").fill("564 des Forges");
    const hit = p.locator('[role="option"]', { has: p.locator(".tr-hit-l", { hasText: /^564 rue des Forges$/ }) }).first();
    const offered = await hit.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
    const hitText = offered ? (await hit.innerText()).replace(/\n/g, " ") : "";
    await hit.click().catch(() => {});
    await p.waitForURL("**/carte/evaluation**", { timeout: 10_000 }).catch(() => {});
    await p.waitForFunction((m) => (window as any).__territoire.evaluation?.selected() === m, want.mat, { timeout: 45_000 }).catch(() => {});
    const ev0 = await state();
    check(
      "depuis l'Aqueduc, « 564 des Forges » : résultat proposé (Évaluation foncière), choisi → /carte/evaluation, son unité sélectionnée, lieu gardé (matricule, zone, adresse choisie)",
      offered && /Évaluation foncière/.test(hitText) && ev0.env === "evaluation" && ev0.unit === want.mat && ev0.place?.mat === want.mat && ev0.place?.zone === want.zone && ev0.place?.label === want.label && ev0.mode === mode,
      `« ${hitText} » ${JSON.stringify(ev0)}`,
    );

    await switchTo(/Zonage/, "/carte/zonage");
    await p.waitForFunction(() => (window as any).__territoire.zonage?.selected() && document.querySelector(".zn-pin"), null, { timeout: 45_000 }).catch(() => {});
    const zn1 = await state();
    check(
      `au Zonage : la zone de l'adresse (${want.zone}) est sélectionnée, une épingle « Adresse sélectionnée : ${want.label} »`,
      zn1.env === "zonage" && zn1.zone === want.zone && zn1.pins === 1 && zn1.pinLabel === `Adresse sélectionnée : ${want.label}` && zn1.place?.mat === want.mat,
      JSON.stringify(zn1),
    );

    await switchTo(/Évaluation/, "/carte/evaluation");
    await p.waitForFunction(() => (window as any).__territoire.evaluation?.selected(), null, { timeout: 45_000 }).catch(() => {});
    const ev1 = await state();
    check(`à l'Évaluation : selected() est le matricule de l'adresse (${want.mat})`, ev1.env === "evaluation" && ev1.unit === want.mat && ev1.place?.label === want.label, JSON.stringify(ev1));

    await switchTo(/Zonage/, "/carte/zonage");
    await p.waitForFunction(() => (window as any).__territoire.zonage?.selected() && document.querySelector(".zn-pin"), null, { timeout: 45_000 }).catch(() => {});
    const zn2 = await state();
    check(
      `de retour au Zonage : la même zone (${want.zone}) toujours sélectionnée, l'épingle à l'adresse, sans rechargement`,
      zn2.env === "zonage" && zn2.zone === want.zone && zn2.pins === 1 && zn2.place?.mat === want.mat && zn2.noReload,
      JSON.stringify(zn2),
    );
    check("aucune erreur console", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }
}

/**
 * Ouvre « Planifier un rinçage » dans l'Aqueduc (s'il n'est pas déjà ouvert) et choisit le
 * Centre-ville et sa journée qui rince 13C1949, la conduite du bris ; rend le formulaire et cette journée.
 */
async function flushForm(p: Page) {
  const toggle = p.getByRole("button", { name: "Planifier un rinçage" });
  await toggle.waitFor({ timeout: 30_000 }).catch(() => {});
  if ((await toggle.getAttribute("aria-expanded").catch(() => null)) !== "true") await toggle.click();
  const form = p.getByTestId("flush-form");
  await form.waitFor({ timeout: 30_000 });
  const tranche = await p.evaluate(async () => {
    const w = window as any;
    const body = await (await fetch("/api/aqueduc/rincage")).json();
    const c = body.campaigns.find((x: any) => x.sectorId === "centre-ville");
    const seg = w.__aqueduc.net.segById.get("13C1949");
    const k = c.steps.findIndex((s: any) => s.segs.includes(seg));
    return c.tranches.findIndex(([f, t]: [number, number]) => k >= f && k < t);
  });
  await form.getByLabel("Secteur", { exact: true }).selectOption("centre-ville");
  await form.getByLabel("Journée", { exact: true }).selectOption(String(tranche));
  await p.waitForTimeout(300);
  return { form, tranche };
}

/**
 * Planifie dans l'Aqueduc, l'horloge épinglée à `at`, la journée du Centre-ville qui rince 13C1949,
 * au départ proposé ; rend l'action `rincage` posée par ce clic (heure et plan), null si aucune
 * nouvelle action n'a été posée (un plan plus ancien ne compte pas).
 */
async function planFlush(p: Page, at: number): Promise<{ at: number; plan: any } | null> {
  const count = () => p.evaluate(() => ((window as any).__territoire.store.getState().actions as { kind: string }[]).filter((a) => a.kind === "rincage").length);
  await pin(p, at);
  const before = await count();
  const { form } = await flushForm(p);
  await form.getByRole("button", { name: "Planifier", exact: true }).click();
  await p.getByTestId("flush-planned").waitFor({ timeout: 5_000 }).catch(() => {});
  if ((await count()) !== before + 1) return null;
  return p.evaluate(() => {
    const a = (window as any).__territoire.store.getState().actions.findLast((x: any) => x.kind === "rincage");
    return { at: a.at as number, plan: a.plan };
  });
}

/**
 * Rinçage de secteur (`ONLY=rincagePlan`), dans un mode, horloge épinglée à 13:20 : départ proposé à
 * 14:00 ; Centre-ville, journée qui rince 13C1949 : note de conflit avec le bris et « Partir à
 * 18 h 45 », note de saison (24 novembre), « Planifier » jamais désactivé ; la tranche sur la carte
 * (couches aq-flush-*) ; départ à 22:00 : « s'arrête à minuit » ; « Planifier » pose une action
 * `rincage` et la cloche gagne « Avis d'eau colorée » ; « Annuler le rinçage » pose `rincage-annule`
 * sans retirer le plan des actions, et l'avis disparaît.
 */
async function rincagePlan(b: Browser, mode: "hic" | "classic") {
  const url = `${AQ}?mode=${mode}`;
  const shot = (name: string) => process.env[`SHOT_RC_${name}_${mode.toUpperCase()}`];
  console.log(`\n== ${url} : planifier un rinçage de secteur`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${url}`);
  await p.waitForFunction(() => (window as any).__territoire?.rincage, null, { timeout: 45_000 });
  await pin(p, atHour(SCENARIO_DAY, "13:20"));
  const rc = (f: string) => p.evaluate((k) => (window as any).__territoire.rincage[k](), f);
  const kinds = () => p.evaluate(() => ((window as any).__territoire.store.getState().actions as { kind: string }[]).map((a) => a.kind));

  // la journée de la campagne du Centre-ville qui rince la conduite du bris
  const { form, tranche } = await flushForm(p);
  const time = form.locator('input[type="time"]');
  check("13:20 : départ proposé à 14:00", (await time.inputValue()) === "14:00", await time.inputValue());
  const conflict = form.locator('.aq-flush-notes li[data-kind="conflict"]');
  const propose = form.getByRole("button", { name: "Partir à 18 h 45" });
  const planBtn = form.getByRole("button", { name: "Planifier", exact: true });
  const draft = await rc("draft");
  check(
    `Centre-ville, journée ${tranche + 1} (13C1949) à 14:00 : note de conflit avec le bris et « Partir à 18 h 45 »`,
    (await conflict.isVisible()) && /^Chevauche le bris de conduite 13C1949 \(14 h à 18 h 43\) sur \d+ étapes? : départ proposé à 18 h 45, après la remise en eau/.test(await conflict.innerText()) && (await propose.isVisible()) && draft?.tranche === tranche && draft?.sectorId === "centre-ville",
    (await conflict.innerText().catch(() => "")).slice(0, 120),
  );
  check("note de saison visible (24 novembre)", await form.locator('.aq-flush-notes li[data-kind="season"]').isVisible());
  check("« Planifier » reste actif malgré les notes", await planBtn.isEnabled());
  const panel = await p.getByTestId("flush").innerText();
  check(
    "résumé : étapes, durée, eau (estimé), adresses touchées, avis d'eau colorée, couverture du secteur (km rincés sur km), crédit des vannes et poteaux",
    /Étapes/.test(panel) && /Durée/.test(panel) && /m³ \(estimé\)/.test(panel) && /Adresses touchées/.test(panel) && /Avis d'eau colorée/.test(panel) && /\d+ km rincés sur \d+ km du secteur ; les conduites sans poteau d'incendie en aval ne peuvent pas être rincées dans un seul sens/.test(panel) && panel.includes("Vannes et poteaux d'incendie : Ville de Trois-Rivières, Données Québec, CC-BY 4.0"),
    panel.replace(/\n/g, " | ").slice(0, 240),
  );
  await p.waitForTimeout(1300);
  const view = await p.evaluate(() => {
    const w = window as any;
    const map = w.__territoire.map;
    const r = map.getContainer().getBoundingClientRect();
    const d = w.__territoire.rincage.draft();
    const inView = d.steps.filter((s: any) => {
      const q = map.project(s.at);
      return q.x >= 0 && q.y >= 0 && q.x <= r.width && q.y <= r.height;
    }).length;
    return { shown: w.__territoire.rincage.shown(), layers: map.getStyle().layers.filter((l: any) => l.id.startsWith("aq-flush-")).map((l: any) => l.id), inView, steps: d.steps.length };
  });
  check(
    "carte : la tranche en préparation (conduites numérotées, poteaux, vannes) dans les couches aq-flush-*, poteaux dans la vue",
    view.shown?.steps === view.steps && view.shown.pipes > view.steps && !view.shown.planned && view.layers.length === 5 && view.inView === view.steps,
    JSON.stringify(view),
  );
  if (shot("PANEL")) {
    // le panneau défile : le haut de la section, puis sa fin (suffixe « -2 »)
    await p.evaluate(() => document.querySelector('[data-testid="flush"]')?.scrollIntoView({ block: "start" }));
    await p.locator(".aq-layers").screenshot({ path: shot("PANEL") });
    await p.evaluate(() => document.querySelector('[data-testid="flush"] .aq-flush-credit')?.scrollIntoView({ block: "end" }));
    await p.locator(".aq-layers").screenshot({ path: shot("PANEL")!.replace(/\.png$/, "-2.png") });
    console.log(`capture : ${shot("PANEL")}`);
  }
  if (shot("MAP")) {
    await p.waitForTimeout(1500);
    await p.screenshot({ path: shot("MAP") });
    console.log(`capture : ${shot("MAP")}`);
  }

  await propose.click();
  await p.waitForTimeout(200);
  check("« Partir à 18 h 45 » : départ à 18:45, plus de conflit", (await time.inputValue()) === "18:45" && !(await conflict.isVisible()), await time.inputValue());

  await time.fill("22:00");
  await p.waitForTimeout(200);
  const late = await rc("draft");
  const midnight = form.locator('.aq-flush-notes li[data-kind="midnight"]');
  check(
    "départ à 22:00 d'une journée de plus de 2 h 40 : « s'arrête à minuit », « Planifier » actif",
    late.end - late.start > 160 * 60_000 && (await midnight.isVisible()) && (await midnight.innerText()).includes("s'arrête à minuit") && (await planBtn.isEnabled()),
    await midnight.innerText().catch(() => ""),
  );

  const before = (await kinds()).filter((k) => k === "rincage").length;
  await planBtn.click();
  await p.getByTestId("flush-planned").waitFor({ timeout: 5_000 }).catch(() => {});
  const after = await kinds();
  const plannedText = await p.getByTestId("flush").innerText();
  check(
    "« Planifier » : une action rincage, plan affiché (journée, départ 22 h 00) avec « Annuler le rinçage »",
    after.filter((k) => k === "rincage").length === before + 1 && /Rinçage planifié/.test(plannedText) && plannedText.includes(`journée ${tranche + 1} sur`) && plannedText.includes("22 h 00"),
    plannedText.replace(/\n/g, " | ").slice(0, 160),
  );
  const bell = await bellText(p);
  check("cloche : « Avis d'eau colorée » dès le plan", bell.includes("Avis d'eau colorée"), bell.replace(/\n/g, " | ").slice(0, 200));
  await p.waitForTimeout(1100);
  const planned = await rc("shown");
  check("carte : la tranche planifiée reste affichée", planned?.planned === true && planned.steps === late.steps.length, JSON.stringify(planned));

  // pendant l'exécution : étape en cours, vannes fermées, poteau ouvert (feature-state)
  await setClock(p, late.steps[0].t0 + 16 * 60_000);
  await p.waitForTimeout(1300);
  const run = await p.evaluate(() => {
    const w = window as any;
    const map = w.__territoire.map;
    const s = w.__territoire.rincage.active();
    const v = w.__territoire.rincage.valves();
    const step = w.__territoire.store.getState().actions.findLast((a: any) => a.kind === "rincage").plan.steps[0];
    return {
      phase: s?.phase,
      closed: v.closed.length,
      open: v.open,
      cur: step.segs.every((si: number) => map.getFeatureState({ source: "aq-flush-pipes", id: si }).cur === true),
      fermee: step.valves.every((l: string) => map.getFeatureState({ source: "aq-flush-points", id: `v:${l}` }).fermee === true),
      ouvert: map.getFeatureState({ source: "aq-flush-points", id: `h:${step.hydrant}` }).ouvert === true,
    };
  });
  check("22:16 : rinçage de l'étape 1, ses conduites mises en évidence, vannes fermées et poteau ouvert sur la carte", run.phase === "rincage" && run.cur && run.fermee && run.ouvert && run.open !== null, JSON.stringify(run));
  // l'alerte « Rinçage en cours » de la cloche mène à l'étape : section sur l'étape, caméra sur son poteau
  await p.evaluate(() => (window as any).__territoire.map.jumpTo({ center: [-72.6, 46.37], zoom: 13 }));
  await p.locator(".tr-bell-btn").click();
  await p.locator(".tr-bell-item", { hasText: "Rinçage en cours" }).click();
  await p.waitForTimeout(1600);
  const focused = await p.evaluate(() => {
    const w = window as any;
    const step = w.__territoire.store.getState().actions.findLast((a: any) => a.kind === "rincage").plan.steps[0];
    const c = w.__territoire.map.getCenter();
    return { d: Math.hypot(c.lng - step.at[0], (c.lat - step.at[1]) * 1.45), zoom: w.__territoire.map.getZoom(), focus: w.__territoire.store.getState().focus, item: document.querySelector('[data-testid="flush"] li[data-focus]')?.getAttribute("data-step") ?? null };
  });
  check("cloche → « Rinçage en cours » : caméra sur le poteau de l'étape 1, étape marquée dans la section, focus consommé", focused.d < 0.002 && focused.zoom >= 16 && focused.focus === null && focused.item === "0", JSON.stringify(focused));
  if (shot("RUN")) {
    const at = await p.evaluate(() => (window as any).__territoire.store.getState().actions.findLast((a: any) => a.kind === "rincage").plan.steps[0].at);
    await p.evaluate((c) => (window as any).__territoire.map.jumpTo({ center: c, zoom: 16.5 }), at);
    await p.waitForTimeout(2000);
    await p.screenshot({ path: shot("RUN") });
    console.log(`capture : ${shot("RUN")}`);
  }

  await p.getByRole("button", { name: "Annuler le rinçage" }).click();
  await p.waitForTimeout(300);
  const cancelled = await kinds();
  const bell2 = await bellText(p);
  const valves = await rc("valves");
  check(
    "« Annuler le rinçage » : action rincage-annule, le plan reste dans les actions, vannes rouvertes, plus d'avis dans la cloche",
    cancelled.includes("rincage-annule") && cancelled.filter((k) => k === "rincage").length === before + 1 && valves.closed.length === 0 && valves.open === null && !bell2.includes("Avis d'eau colorée"),
    JSON.stringify({ cancelled, valves }),
  );
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/**
 * Rinçage en cours (`ONLY=rincageRun`), dans un mode. Planifié à 13:20 pour 14:00 (Centre-ville, journée
 * qui rince 13C1949) :
 *  - à t0 + 2 min de l'étape 1, puis 4 s à ×60 : la fiche de l'équipe se déplace à l'écran (3 images
 *    échantillonnées au moins) et son texte change ; en HTML-in-Canvas, 3 captures au plus en 4 s ;
 *  - à t0 + 16 min : vannes fermées de l'étape, étiquettes `valve:*` et `hydrant:*` (capturées en
 *    HTML-in-Canvas, marqueurs DOM en classique), alerte « Rinçage en cours », avis d'eau colorée ;
 *  - à 13:59 : plus d'équipe, plan « planifié » ; de retour à t0 + 16 min, l'équipe revient ;
 *  - récit du bris ouvert : l'alerte du rinçage le quitte, ouvre la section sur l'étape (P41) et mène la
 *    caméra à l'équipe en route (focusFlush) ;
 *  - vers le Déneigement pendant le rinçage : aucune demande de redessin en 1 s, aucune couche aq-flush-* ;
 *  - « Annuler le rinçage » : plus d'équipe, d'étiquette ni d'alerte « Rinçage en cours » ;
 *  - section ouverte, retour par la recherche : la caméra va au résultat, pas à la tranche (P39).
 */
async function rincageRun(b: Browser, mode: "hic" | "classic") {
  const hic = mode === "hic";
  const url = `${AQ}?mode=${mode}`;
  const shot = (name: string) => process.env[`SHOT_RR_${name}_${mode.toUpperCase()}`];
  console.log(`\n== ${url} : rinçage en cours sur l'horloge commune`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  await p.goto(`${BASE}${url}`);
  await p.waitForFunction(() => (window as any).__territoire?.rincage, null, { timeout: 45_000 });
  const rc = (f: string) => p.evaluate((k) => (window as any).__territoire.rincage[k](), f);

  // planifier à 13:20 la journée qui rince 13C1949, départ proposé (14:00)
  const plan = (await planFlush(p, atHour(SCENARIO_DAY, "13:20")))?.plan ?? null;
  check("plan posé à 13:20 : départ à 14:00", !!plan && localTime(plan.start) === "14:00", plan ? localTime(plan.start) : "aucun plan");
  if (!plan) return void (await ctx.close());
  const s0 = plan.steps[0];
  const CREW = "crew:rincage";

  // ce que la scène montre : fiche de l'équipe (texte, position à l'écran), étiquettes, captures
  const scene = () =>
    p.evaluate(
      ([hic, crewKey]) => {
        const w = window as any;
        const crew = document.querySelector<HTMLElement>("[data-crew]");
        const tags = [...document.querySelectorAll<HTMLElement>("[data-flush-tag]")].map((e) => e.dataset.flushTag!).sort();
        const r = crew?.getBoundingClientRect();
        const pos = hic ? (w.__territoire.hic?.placementOf(crewKey) ?? null) : r && r.width ? { x: r.left + r.width / 2, y: r.bottom } : null;
        const captures: Record<string, number> = {};
        if (hic) for (const k of [crewKey, ...tags]) captures[k] = w.__territoire.hic?.captures(k) ?? 0;
        // classique : marqueur DOM de MapLibre ; HTML-in-Canvas : surface dans le canvas
        const host = crew ? (crew.closest(".maplibregl-marker") ? "marker" : crew.closest("canvas") ? "canvas" : "other") : null;
        return { crew: crew?.textContent ?? null, tags, pos: pos as { x: number; y: number } | null, captures, host };
      },
      [hic, CREW] as const,
    );

  // --- étape 1, t0 + 2 min : l'équipe en route, caméra sur elle
  await setClock(p, s0.t0 + 2 * 60_000);
  await p.waitForTimeout(300);
  const crewAt = (await rc("active"))?.crew ?? s0.at;
  await p.evaluate((c) => (window as any).__territoire.map.jumpTo({ center: c, zoom: 17.5, pitch: 45 }), crewAt);
  await p.waitForTimeout(2500);
  const first = await scene();
  check(
    `t0 + 2 min : fiche de l'équipe « étape 1 sur N », « Déplacement », temps restant « 18 min », ${hic ? "surface dans le canvas" : "marqueur DOM"}`,
    !!first.crew && first.crew.includes(`Équipe de rinçage · étape 1 sur ${plan.steps.length}`) && first.crew.includes("Déplacement") && first.crew.includes("18 min") && first.host === (hic ? "canvas" : "marker"),
    `${first.host} · ${first.crew ?? "aucune fiche"}`,
  );
  // 4 s à ×60 (4 min simulées) : le temps restant change à chaque seconde réelle, la phase passe à la
  // manœuvre à t0 + 5 min ; le contenu de la fiche suit au plus toutes les 2 s (RULES.md)
  await p.evaluate(() => {
    const st = (window as any).__territoire.store;
    const c = st.getState().clock;
    const now = Date.now();
    st.setState({ clock: { t0: c.t0 + (now - c.startedAt) * c.speed, speed: 60, startedAt: now } });
  });
  const samples = [await scene()];
  const t0 = Date.now();
  while (Date.now() - t0 < 4000) {
    await p.waitForTimeout(200);
    samples.push(await scene());
  }
  let moves = 0;
  let texts = 0;
  for (let i = 1; i < samples.length; i++) {
    const [a, c] = [samples[i - 1].pos, samples[i].pos];
    if (a && c && Math.hypot(c.x - a.x, c.y - a.y) > 0.25) moves++;
    if (samples[i].crew !== samples[i - 1].crew) texts++;
  }
  const caps = (samples.at(-1)!.captures[CREW] ?? 0) - (samples[0].captures[CREW] ?? 0);
  check(
    `4 s à ×60 : la fiche de l'équipe se déplace sur au moins 3 images échantillonnées, son texte change${hic ? ", 3 captures au plus" : ""}`,
    moves >= 3 && texts >= 1 && (!hic || (caps >= 1 && caps <= 3)),
    `${moves} déplacements et ${texts} changements de texte sur ${samples.length} échantillons${hic ? `, ${caps} captures` : ""} ; « ${samples[0].crew?.slice(0, 60)} » → « ${samples.at(-1)!.crew?.slice(0, 60)} »`,
  );

  // --- t0 + 16 min : rinçage de l'étape 1 (vannes fermées, poteau ouvert)
  await setClock(p, s0.t0 + 16 * 60_000);
  await p.evaluate((c) => (window as any).__territoire.map.jumpTo({ center: c, zoom: 17, pitch: 45 }), s0.at);
  await p.waitForTimeout(2500);
  const valves = await rc("valves");
  const run = await scene();
  const want = [`hydrant:${s0.hydrant}`, ...s0.valves.map((v: string) => `valve:${v}`)].sort();
  check("t0 + 16 min : vannes fermées de l'étape 1, poteau ouvert", JSON.stringify([...valves.closed].sort()) === JSON.stringify([...s0.valves].sort()) && valves.open === s0.hydrant, JSON.stringify(valves));
  check(
    `étiquettes valve:* et hydrant:* de l'étape 1${hic ? ", capturées" : " (marqueurs DOM)"}`,
    JSON.stringify(run.tags) === JSON.stringify(want) && (!hic || want.every((k) => (run.captures[k] ?? 0) >= 1)),
    JSON.stringify({ tags: run.tags, captures: run.captures }),
  );
  const tagText = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-flush-tag]")].map((e) => `${e.dataset.flushTag}=${e.textContent}`).join(" "));
  check("étiquettes : « Fermée » sur les vannes, « Ouvert » sur le poteau", want.every((k) => tagText.includes(k)) && /valve:[^=]+=[^ ]*Fermée/.test(tagText) && /hydrant:[^=]+=[^ ]*Ouvert/.test(tagText), tagText);
  check(
    "fiche : « Rinçage · N L/s », vannes fermées et poteau ouvert, volume (m³, estimé) et vannes de l'étape, crédit",
    !!run.crew && /Rinçage · \d+ L\/s/.test(run.crew) && run.crew.includes(`${s0.valves.length} vannes fermées · poteau ${s0.hydrant} ouvert`) && /m³ \(estimé\)/.test(run.crew) && s0.valves.every((v: string) => run.crew!.includes(v)) && run.crew.includes("Vannes et poteaux d'incendie : Ville de Trois-Rivières, Données Québec, CC-BY 4.0"),
    run.crew ?? "aucune fiche",
  );
  const notice = await p.getByTestId("flush-notice").innerText().catch(() => "");
  check("panneau : avis d'eau colorée en cours (adresses, jusqu'à quand)", /Eau colorée possible/.test(notice) && /\d+ adresses?/.test(notice), notice);
  // la liste est repliée (<details>) : son texte, pas son rendu
  const steps = (await p.getByTestId("flush").locator(".aq-flush-steps li").first().textContent().catch(() => "")) ?? "";
  check("liste des étapes : volume (m³) et vannes de chaque étape (P40)", /m³/.test(steps) && s0.valves.every((v: string) => steps.includes(v)), steps.replace(/\n/g, " "));
  const bell = await bellText(p);
  check("cloche : « Rinçage en cours dans le secteur Centre-ville » et « Avis d'eau colorée »", bell.includes("Rinçage en cours dans le secteur Centre-ville") && bell.includes("Avis d'eau colorée"), bell.replace(/\n/g, " | ").slice(0, 240));
  if (shot("RUN")) {
    await p.evaluate(() => document.querySelector('[data-testid="flush-notice"]')?.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(2200);
    await p.screenshot({ path: shot("RUN") });
    console.log(`capture : ${shot("RUN")}`);
  }

  // --- retour en arrière avant le départ, puis de nouveau pendant le rinçage (Review Focus 4)
  await setClock(p, atHour(SCENARIO_DAY, "13:59"));
  await p.waitForTimeout(1500);
  const before = await scene();
  const phase = (await rc("active"))?.phase;
  check("13:59 : plus d'équipe ni d'étiquette, le plan est « planifié »", before.crew === null && before.tags.length === 0 && phase === "planifie", JSON.stringify({ crew: before.crew, tags: before.tags, phase }));
  await setClock(p, s0.t0 + 16 * 60_000);
  await p.waitForTimeout(2500);
  const again = await scene();
  check("de retour à t0 + 16 min : l'équipe et ses étiquettes reviennent", !!again.crew && JSON.stringify(again.tags) === JSON.stringify(want) && (!hic || (again.captures[CREW] ?? 0) >= 1), JSON.stringify({ crew: !!again.crew, tags: again.tags }));

  // --- récit du bris ouvert : l'alerte du rinçage le quitte et ouvre la section sur l'étape (P41)
  await p.evaluate(() => (window as any).__aqueduc.scenario.start());
  await p.getByTestId("story").waitFor({ timeout: 5_000 }).catch(() => {});
  await p.waitForTimeout(500);
  const storyAt = await p.evaluate(() => {
    const c = (window as any).__territoire.store.getState().clock;
    return c.t0 + (Date.now() - c.startedAt) * c.speed;
  });
  await p.locator(".tr-bell-btn").click();
  await p.locator(".tr-bell-item", { hasText: "Rinçage en cours" }).click();
  await p.waitForTimeout(1600);
  const left = await p.evaluate(() => {
    const w = window as any;
    const c = w.__territoire.store.getState().clock;
    const crew = w.__territoire.rincage.active()?.crew ?? null;
    const step = w.__territoire.store.getState().actions.findLast((a: any) => a.kind === "rincage").plan.steps[0];
    const m = w.__territoire.map.getCenter();
    // pas de fonction nommée dans le navigateur (tsx y ajoute __name)
    const [dc, dh] = [crew, step.at].map((q: [number, number] | null) => (q ? Math.hypot(m.lng - q[0], (m.lat - q[1]) * 1.45) : null));
    return {
      story: w.__aqueduc.store.getState().scenario.active,
      section: !!document.querySelector('[data-testid="flush-planned"]'),
      item: document.querySelector('[data-testid="flush"] li[data-focus]')?.getAttribute("data-step") ?? null,
      t: c.t0 + (Date.now() - c.startedAt) * c.speed,
      focus: w.__territoire.store.getState().focus,
      phase: w.__territoire.rincage.active()?.phase ?? null,
      crewD: dc,
      hydrantD: dh as number,
      zoom: w.__territoire.map.getZoom(),
    };
  });
  // l'équipe est en route (14:01, étape 1) : la caméra va à elle, pas au poteau (≈ 200 m plus loin)
  check(
    "cloche → « Rinçage en cours » pendant le déplacement : caméra sur l'équipe (focusFlush), pas sur le poteau",
    left.phase === "deplacement" && left.crewD !== null && left.crewD < 0.0008 && left.hydrantD > 0.0015 && left.zoom >= 16,
    JSON.stringify({ phase: left.phase, crewD: left.crewD, hydrantD: left.hydrantD, zoom: left.zoom }),
  );
  check(
    "récit ouvert, cloche → « Rinçage en cours » : le récit se ferme, section du plan visible, étape 1 marquée, heure gardée",
    !left.story && left.section && left.item === "0" && Math.abs(left.t - storyAt) < 60_000 && left.focus === null,
    JSON.stringify({ ...left, t: localTime(left.t), storyAt: localTime(storyAt) }),
  );

  // --- vers le Déneigement pendant le rinçage : plus de boucle de redessin, aucune couche aq-flush-*
  await setClock(p, s0.t0 + 2 * 60_000);
  await p.evaluate((c) => (window as any).__territoire.map.jumpTo({ center: c, zoom: 17.5 }), crewAt);
  await p.waitForTimeout(1500);
  await p.evaluate(() => {
    const map = (window as any).__territoire.map;
    const orig = map.triggerRepaint;
    (window as any).__repaints = 0;
    map.triggerRepaint = function (...a: unknown[]) {
      (window as any).__repaints++;
      return orig.apply(this, a);
    };
  });
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Déneigement/ }).click();
  await p.waitForURL("**/carte/deneigement**", { timeout: 10_000 }).catch(() => {});
  await p.locator(".tr-envpanel h2", { hasText: "Déneigement" }).waitFor({ timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const away = await p.evaluate(
    () =>
      new Promise<{ repaints: number; layers: string[]; crew: boolean; tags: number }>((resolve) => {
        const w = window as any;
        const r0 = w.__repaints;
        setTimeout(
          () =>
            resolve({
              repaints: w.__repaints - r0,
              layers: w.__territoire.map.getStyle().layers.filter((l: any) => l.id.startsWith("aq-flush-")).map((l: any) => l.id),
              crew: !!document.querySelector("[data-crew]"),
              tags: document.querySelectorAll("[data-flush-tag]").length,
            }),
          1000,
        );
      }),
  );
  check("Déneigement pendant le rinçage : aucune demande de redessin en 1 s, aucune couche aq-flush-*, ni fiche ni étiquette", away.repaints === 0 && away.layers.length === 0 && !away.crew && away.tags === 0, JSON.stringify(away));
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Aqueduc/ }).click();
  await p.waitForURL(`**${AQ}**`, { timeout: 10_000 }).catch(() => {});
  await p.waitForFunction(() => (window as any).__territoire?.rincage, null, { timeout: 30_000 }).catch(() => {});

  // --- « Annuler le rinçage » pendant une étape : équipe rentrée, vannes rouvertes, plus d'alerte
  await setClock(p, s0.t0 + 16 * 60_000);
  await p.getByRole("button", { name: "Annuler le rinçage" }).click();
  await p.waitForTimeout(1500);
  const done = await scene();
  const bell2 = await bellText(p);
  check(
    "« Annuler le rinçage » : ni fiche d'équipe ni étiquette valve:*, plus de « Rinçage en cours » dans la cloche",
    done.crew === null && done.tags.length === 0 && !bell2.includes("Rinçage en cours") && (await rc("valves")).closed.length === 0,
    JSON.stringify({ crew: done.crew, tags: done.tags }),
  );

  // --- section ouverte (brouillon), retour par la recherche : la caméra va au capteur cherché (P39)
  const toggle = p.getByRole("button", { name: "Planifier un rinçage" });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await p.getByTestId("flush-form").waitFor({ timeout: 10_000 }).catch(() => {});
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name: /Déneigement/ }).click();
  await p.waitForURL("**/carte/deneigement**", { timeout: 10_000 }).catch(() => {});
  await p.locator(".tr-envpanel h2", { hasText: "Déneigement" }).waitFor({ timeout: 10_000 }).catch(() => {});
  await p.locator(".aq-search input").fill("P-01");
  await p.locator(".tr-search-list [role=option]").first().waitFor({ timeout: 5_000 }).catch(() => {});
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.waitForURL(`**${AQ}**`, { timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const cam = await p.evaluate(() => {
    const w = window as any;
    const at = w.__aqueduc?.net.sensorById.get("P-01")?.at;
    const c = w.__territoire.map.getCenter();
    return { d: at ? Math.hypot(c.lng - at[0], (c.lat - at[1]) * 1.45) : null, zoom: w.__territoire.map.getZoom(), open: !!document.querySelector('[data-testid="flush-form"]') };
  });
  check("section du rinçage ouverte, retour par la recherche « P-01 » : caméra sur le capteur, pas sur la tranche", cam.open && cam.d !== null && cam.d < 0.001 && cam.zoom >= 16, JSON.stringify(cam));
  check("aucune erreur console", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/** Comme `legendVisible`, pour le panneau de la Collecte : légende et attributions dans le pied fixe, visibles. */
async function legendVisibleCl(p: Page) {
  return p.evaluate(() => {
    const panel = document.querySelector<HTMLElement>(".cl-panel");
    const items = [document.querySelector<HTMLElement>(".cl-sim-note"), ...document.querySelectorAll<HTMLElement>(".cl-legend .cl-credit"), document.querySelector<HTMLElement>(".cl-slow-toggle")];
    if (!panel || items.some((e) => !e)) return { ok: false, detail: "absent" };
    const r = panel.getBoundingClientRect();
    const ok = items.map((e) => {
      const q = e!.getBoundingClientRect();
      const top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
      return q.height > 0 && q.top >= r.top && q.bottom <= r.bottom + 0.5 && !!top && e!.contains(top) && !!e!.closest(".tr-envpanel-foot");
    });
    return { ok: ok.every(Boolean), detail: `panneau ${Math.round(r.top)}–${Math.round(r.bottom)} · ${items.map((e) => { const q = e!.getBoundingClientRect(); return `${Math.round(q.top)}–${Math.round(q.bottom)}`; }).join(" ")}` };
  });
}

/**
 * Filtre des erreurs console (`ONLY=consoleFilter`) : dans une vraie page de la démo, trois erreurs du
 * fond de carte externe (refus CORS, « Failed to load resource » d'une tuile, AJAXError et son `url`)
 * vont sur une ligne NOTE, non comptées ; une erreur de l'application et une exception comptent
 * toujours, même quand leur texte cite le fond de carte.
 */
async function consoleFilter(b: Browser) {
  console.log("\n== erreurs console : le fond de carte externe à part, l'application comptée");
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  const errors = collectErrors(p);
  // une tuile du fond refusée par le réseau : « Failed to load resource », à l'adresse de la tuile
  await p.route(`https://${BASEMAP_HOST}/**`, (r) => r.abort("failed"));
  await p.goto(`${BASE}/a-propos`);
  await p.evaluate((host) => {
    console.error(`Access to fetch at 'https://${host}/sprites/ofm_f384/ofm.png' from origin '${location.origin}' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.`);
    const e = Object.assign(new Error("Failed to fetch"), { name: "AJAXError", url: `https://${host}/fonts/Noto%20Sans%20Regular/0-255.pbf`, status: 0 });
    console.error(e);
    const img = new Image();
    img.src = `https://${host}/tiles/demo.png`;
    document.body.append(img);
    console.error(`Rapport : erreur de la démo (fond https://${host}/styles/liberty cité, non visé)`);
    setTimeout(() => {
      throw new Error("exception de la démo");
    });
  }, BASEMAP_HOST);
  await p.waitForTimeout(1_000);
  check(
    "erreurs du fond de carte externe non comptées ; l'erreur et l'exception de l'application comptées",
    errors.length === 2 && errors[0].startsWith("console : Rapport : erreur de la démo") && errors[1] === "exception : exception de la démo",
    errors.join(" | "),
  );
  await ctx.close();
}

/**
 * `ONLY=zonage,routes` : ne lance que les fonctions nommées (liste séparée par des virgules) ; sans
 * ONLY, toutes.
 */
const ONLY = new Set((process.env.ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean));
async function step<A extends unknown[]>(f: (...args: A) => Promise<void>, ...args: A) {
  if (ONLY.size === 0 || ONLY.has(f.name)) await f(...args);
}

const b = await chromium.launch();
try {
  await step(homeWithoutJs, b);
  await step(homeJs, b);
  await step(aboutPage, b);
  await step(consoleFilter, b);
  await step(ssrWithoutJs, b);
  await step(rapportsSsr, b);
  await step(rapportsDirect, b);
  await step(rapportsLive, b, "hic");
  await step(rapportsLive, b, "classic");
  await step(rapportsFigure, b, "hic");
  await step(rapportsFigure, b, "classic");
  await step(rapportsLater, b);
  await step(rapportsBoundary, b);
  await step(rapportsRincage, b, "hic");
  await step(rapportsRincage, b, "classic");
  await step(rapportsNature, b);
  await step(rapportsPrint, b, "hic");
  await step(rapportsPrint, b, "classic");
  await step(routes);
  await step(bellInScene, b);
  await step(collecte, b);
  await step(collecteLive, b);
  await step(collecteOptim, b);
  await step(collecteBins, b);
  await step(movingHic, b);
  await step(deneigement, b, "hic");
  await step(deneigement, b, "classic");
  await step(zonage, b, "hic");
  await step(zonage, b, "classic");
  await step(evaluation, b, "hic");
  await step(evaluation, b, "classic");
  await step(placeAcrossEnvs, b);
  await step(rincagePlan, b, "hic");
  await step(rincagePlan, b, "classic");
  await step(rincageRun, b, "hic");
  await step(rincageRun, b, "classic");
  await step(meteoDown, b);
  await step(snowDay, b);
  await step(envSwitch, b);
  await step(narrow, b, false);
  await step(narrow, b, true);
  await step(classic, b);
  await step(homeHic, b);
  await step(defaultMode, b);
  await step(startupError, b);
  await step(undergroundHic, b);
  await step(scenarioHic, b);
  await step(scenarioClassic, b);
  await step(appBar, b);
  await step(withoutApi);
  await step(fallbackNote, b);
  await step(benchPage);
} finally {
  await b.close();
}
console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert.");
process.exit(failures ? 1 : 0);
