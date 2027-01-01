/**
 * Preuves de l'outil de gestion du territoire : captures, vidéo de la visite et résultats, mesurés
 * sur un serveur de production.
 *
 *   npm run build && npx next start -p 3300
 *   BASE_URL=http://localhost:3300 npm run proofs:territoire
 *
 * Sorties de l'outil (docs/territoire/) :
 * - accueil.png : accueil (thème clair) à 14:05, alertes en cours, cinq environnements ;
 * - aqueduc-hic.png : Aqueduc en HTML-in-Canvas à 14:05 (bris non isolé) ;
 * - deneigement-2330-hic.png : Déneigement en HTML-in-Canvas à 23:30, zones A et B en vigueur
 *   (décidées à 08:00 en deux gestes), feux allumés pris dans la phase haute du clignotement ;
 * - deneigement-fiche-zone-a.png : la fiche de la zone A, ouverte d'un clic sur son marquage ;
 * - bascule-1-aqueduc.png, bascule-2-deneigement.png : le même canvas avant et après le passage de
 *   l'Aqueduc au Déneigement par le sélecteur (même objet carte, même canvas, sans rechargement) ;
 * - sans-api.png : Chrome sans l'API (`--disable-blink-features=CanvasDrawElement`), mode classique,
 *   bandeau avec le bouton de la vidéo ;
 * - collecte-1000-hic.png : Collecte en HTML-in-Canvas à 10:00, camions en tournée et leurs fiches
 *   dans la scène, qui les suivent ; collecte-fiche-tournee.png : la fiche d'une tournée, ouverte d'un
 *   clic sur la fiche d'un camion ;
 * - collecte-masque-{hic,classic}.png : le lendemain à 10:35, la fiche d'un camion au centre-ville à
 *   moitié masquée par un immeuble (clic traversant sur la partie cachée, fiche ouverte sur la partie
 *   dégagée) ; en classique, à la même caméra, le marqueur DOM reste devant ;
 * - collecte-optimiseur.png, collecte-fantome.png : optimiseur en Web Worker et comparaison, puis
 *   relecture contre le fantôme du parcours optimisé roulé sous les aléas de la même semaine ;
 * - collecte-bacs.png, collecte-lenteurs.png : à 10:30, bacs oubliés signalés et un retour planifié,
 *   puis la carte des lenteurs (8 semaines) ;
 * - lot 2b, à une densité de 2 (section `lot2b` de proofs.json) : zonage-codes-{hic,classic}.png
 *   (un code de zone posé au sol, en partie derrière un bâtiment : clic traversant sur la partie
 *   cachée, reçu par le code sur la partie dégagée) ; zonage-comparaison-{hic,classic}.png (deux
 *   zones comparées, étiquettes A et B sur leurs zones) ; evaluation-unite-{hic,classic}.png (la
 *   valeur d'une unité posée sur elle, à 4 px près) ; evaluation-secteur-{hic,classic}.png (bilan
 *   d'un secteur dessiné, dans la scène) ; rincage-plan.png et rincage-plan-classic.png (plan à
 *   13:20, conflit avec le bris) ; rincage-equipe-{hic,classic}.png (fiche de l'équipe qui suit sa
 *   route, puis vannes fermées et poteau ouvert) ;
 * - lot 3, à une densité de 2 (section `lot3` de proofs.json), à 15:00 après l'isolation du bris et un
 *   rinçage du Centre-ville planifié à 14:50 : rapport-{direction-generale,travaux-publics,amenagement,
 *   evaluation-finances}-{hic,classic}.png (chaque rapport par-dessus la scène, défilé jusqu'à sa
 *   figure prise dans la scène) ; rapport-travaux-publics.pdf, sa page 1 en PNG à 110 dpi
 *   (rapport-travaux-publics-p1.png) et rapport-travaux-publics-secteurs-aqueduc.csv ; le format, les
 *   pages et le pied de page de chaque PDF sont relevés par poppler (`pdfinfo`, `pdftotext`,
 *   `pdftoppm`, `pdfimages`), requis ;
 * - visite-{accueil,aqueduc,decision,nuit,collecte,zonage,evaluation,rincage}.png : images extraites
 *   de la vidéo de la visite.
 *
 * Vidéo de la visite (environ 20 s, moins de 3 Mo) : accueil → Aqueduc (bris) → Déneigement
 * (décision, puis 23:30) → Collecte le lendemain matin (×60, camions et fiches) → Zonage (codes au
 * sol) → Évaluation (secteur dessiné) → rinçage du lendemain (l'équipe, les vannes, le poteau), écrite
 * dans public/territoire/visite-hic.webm (la vidéo proposée par le bandeau sans l'API). La carte est
 * enregistrée dans la page par `recordMap` (src/client/aqueduc/video.ts, transpilé et injecté tel
 * quel), avec son bandeau de crédits (`VISIT_CREDITS`), puis montée sans les arrivées dans chaque
 * environnement ; l'accueil, sans carte, est filmé par Playwright, puis ffmpeg assemble le tout.
 *
 * Toujours dans docs/territoire/ : proofs.json, environnement (navigateur, WebGL, `"gpu"`),
 * `sameMapAcrossEnvs` et détails de chaque preuve.
 *
 * Preuves détaillées de l'environnement Aqueduc (docs/aqueduc/) : occlusion-{classic,hic}.png,
 * sol-hic.png, coupe-hic.png, souterrain-hic.png, focus-hic.png, video-{classic,hic}.webm (export du
 * scénario) et leurs images à 5 s, proofs.json (clic sur une partie masquée, arbre ARIA, focus).
 *
 * `ONLY=territoire` ou `ONLY=aqueduc` limite à l'une des deux séries ; `STEPS=collecte` (ou
 * `collecte-direct`, `-masque`, `-optim`, `-bacs`), `STEPS=zonage`, `evaluation`, `rincage`, `lot3`,
 * `STEPS=visite`… pour la mise au point. Chromium de Playwright, WebGL
 * logiciel (SwiftShader). Demande `ffmpeg` et `ffprobe`. L'horloge commune est épinglée par
 * `window.__territoire.store` sur la journée de référence (`SCENARIO_DAY`, ou son lendemain pour la
 * Collecte au centre-ville et la fin de la visite) à l'ouverture de chaque page : les captures ne
 * dépendent pas de l'heure du lancement.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "playwright";
import ts from "typescript";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { DIRECTION_IDS, DIRECTIONS, type DirectionId } from "../src/lib/rapports/directions";
import { NON_OFFICIAL_LINE } from "../src/lib/rapports/format";
import { VISIT_CREDITS } from "../src/lib/territoire/about";
import { atHour, hourLabel } from "../src/lib/territoire/day";
import { boxOverlaps, cutLines, cutText, type CutLine } from "../tests/e2e/labels";
import { figurePages, footerClear, pdfTexts, POPPLER } from "../tests/e2e/pdf";

const BASE = process.env.BASE_URL ?? "http://localhost:3300";
const OUT = process.env.OUT ?? "docs/territoire";
const OUT_AQ = process.env.OUT_AQ ?? "docs/aqueduc";
const PUBLIC_VIDEO = process.env.PUBLIC_VIDEO ?? "public/territoire/visite-hic.webm";
const ONLY = process.env.ONLY ?? "";
const VIEW = { width: 1440, height: 860 };
const PROFILE = process.env.PROFILE ?? path.join(os.tmpdir(), "territoire-proofs-profile");
const FLAGS = ["--enable-blink-features=CanvasDrawElement"];

type Mode = "classic" | "hic";
/** Heures épinglées de la journée de référence. */
const AT = {
  /** avant le bris de 14:00 (preuves détaillées de l'aqueduc) */
  noon: atHour(SCENARIO_DAY, "12:00"),
  /** décision du déneigement en deux gestes, avant la décision par défaut de 10:00 */
  morning: atHour(SCENARIO_DAY, "08:00"),
  /** bris non isolé : alerte critique à l'accueil, incident dans l'aqueduc */
  afterBreak: atHour(SCENARIO_DAY, "14:05"),
  /** interdiction en vigueur, feux allumés */
  night: atHour(SCENARIO_DAY, "23:30"),
  /** collecte en cours : camions en tournée, fiches dans la scène */
  collecte: atHour(SCENARIO_DAY, "10:00"),
  /** bacs oubliés déjà signalés le matin */
  bins: atHour(SCENARIO_DAY, "10:30"),
  /** lendemain matin (mercredi), après la nuit d'interdiction : collecte de la vidéo (horloge ×60) */
  nextMorning: atHour(SCENARIO_DAY + 36 * 3_600_000, "10:00"),
  /** lendemain, 10:35 : un camion collecte au centre-ville, parmi les immeubles (fiche masquée) */
  downtown: atHour(SCENARIO_DAY + 36 * 3_600_000, "10:35"),
};
/** Tournée de la fiche masquée par un immeuble : à 10:35 le lendemain, elle collecte au centre-ville. */
const DOWNTOWN_TOUR = "mer-ord-10";
/** Tournée de l'optimiseur et de la course fantôme (la plus longue du mardi, comme le smoke). */
const OPT_TOUR = "mar-ord-7";

const run = (part: "territoire" | "aqueduc") => !ONLY || ONLY === part;
/**
 * `STEPS=visite,sans-api` (mise au point) : ces preuves de l'outil seulement ; proofs.json n'est pas
 * réécrit, sauf les preuves du lot 2b (`zonage`, `evaluation`, `rincage`) et du lot 3 (`lot3`) :
 * elles y remplacent les anciennes, avec les images qu'elles viennent d'écrire, et `lot2b.reprise`
 * ou `lot3.reprise` dit quand et où ; les autres sections restent telles quelles.
 */
const STEPS = process.env.STEPS ? process.env.STEPS.split(",") : null;
const step = (name: string) => !STEPS || STEPS.includes(name);

// ---------------------------------------------------------------------------------------------
// Outils communs

/** Épingle l'horloge commune (×1) par `window.__territoire.store`. */
async function setClock(p: Page, at: number) {
  await p.waitForFunction(() => (window as any).__territoire?.store, null, { timeout: 45_000 });
  await p.evaluate((t) => (window as any).__territoire.store.setState({ clock: { t0: t, speed: 1, startedAt: Date.now() } }), at);
}

/** Horloge épinglée, puis une lecture du flux de l'aqueduc à cette heure. */
async function pinAqueduc(p: Page, at: number) {
  await setClock(p, at);
  await p.waitForFunction((t) => (window as any).__aqueduc.store.getState().live.t >= t, at, { timeout: 15_000 });
}

/** Caméra arrêtée, tuiles chargées, surfaces capturées, puis un temps pour les dernières images. */
async function settle(p: Page, extra = 2500) {
  await p.evaluate(
    () =>
      new Promise<void>((r) => {
        const m = (window as any).__territoire.map;
        if (m.loaded() && !m.isMoving() && m.areTilesLoaded()) return r();
        const t = setTimeout(r, 20_000);
        m.once("idle", () => (clearTimeout(t), r()));
      }),
  );
  await p
    .waitForFunction(() => {
      const L = (window as any).__hicMap?.layer;
      return !L || [...L.panels.values()].every((q: any) => q.tex);
    }, null, { timeout: 20_000 })
    .catch(() => {});
  await p.waitForTimeout(extra);
}

const shot = (p: Page, dir: string, name: string, fullPage = false) => p.screenshot({ path: `${dir}/${name}.png`, fullPage });
const state = (p: Page) =>
  p.evaluate(() => {
    const s = (window as any).__territoire.store.getState();
    return { mode: s.mode, api: s.api, fallback: s.fallback, env: s.env };
  });
/** Zone:état de l'interdiction, dans l'ordre A, B, C (`window.__territoire.snow`). */
const snowPlans = (p: Page) => p.evaluate(() => ((window as any).__territoire.snow.plans() as { zone: string; ban: string }[]).map((x) => `${x.zone}:${x.ban}`).join(" "));

/** Attend le début de la phase haute (opacité 1) du clignotement des feux allumés, puis une image. */
async function highBlink(p: Page) {
  await p
    .waitForFunction(() => {
      const w = window as any;
      const cur = w.__territoire.map.getPaintProperty("dn-lights", "circle-opacity")?.[2];
      const fresh = cur === 1 && w.__proofPhase !== 1;
      w.__proofPhase = cur;
      return fresh;
    }, null, { timeout: 5_000, polling: 30 })
    .catch(() => {});
  await p.waitForTimeout(120);
}

/** Nouvel onglet avec les erreurs de la page relevées. */
async function newPage(ctx: BrowserContext) {
  const p = await ctx.newPage();
  // tsx (esbuild, keepNames) enveloppe les fonctions nommées des callbacks dans __name
  await p.addInitScript("window.__name = (f) => f");
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  return { p, errors };
}

/** Vue 3D en HTML-in-Canvas, API active et marquages capturés. */
async function openHic(ctx: BrowserContext, env: "aqueduc" | "deneigement") {
  const { p, errors } = await newPage(ctx);
  await p.goto(`${BASE}/carte/${env}?mode=hic`);
  if (env === "aqueduc") await p.waitForFunction(() => (window as any).__aqueduc?.store.getState().live.t > 0, null, { timeout: 60_000 });
  else await p.waitForFunction(() => (window as any).__territoire?.snow, null, { timeout: 60_000 });
  await p.waitForFunction(() => (window as any).__territoire.store.getState().api === "active" && (window as any).__hicMap?.layer, null, { timeout: 30_000 });
  return { p, errors };
}

/** Passe à `env` par le sélecteur d'environnement (navigation côté client). */
async function switchTo(p: Page, name: RegExp, env: string) {
  await p.locator(".tr-switcher-btn").click();
  await p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name }).click();
  await p.waitForFunction((e) => (window as any).__territoire.env === e, env, { timeout: 15_000 });
}

function environment(webgl: string, browser: string) {
  return {
    date: new Date().toISOString(),
    browser: `Chromium ${browser}`,
    flags: FLAGS,
    webgl,
    gpu: !/SwiftShader|llvmpipe|software/i.test(webgl),
    cpu: `${os.cpus()[0]?.model} × ${os.cpus().length}`,
    viewport: VIEW,
    deviceScaleFactor: 1,
    base: BASE,
  };
}

/** Instants (s) des images d'un fichier vidéo, lus par ffprobe (MediaRecorder n'écrit pas la durée). */
function probe(file: string) {
  const pts = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", file])
    .toString()
    .split("\n")
    .map((l) => parseFloat(l))
    .filter(Number.isFinite);
  const [codec, width, height] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height", "-of", "csv=p=0", file]).toString().trim().split(",");
  return { codec, width: Number(width), height: Number(height), frames: pts.length, lastFrameS: Math.max(...pts) };
}

// ---------------------------------------------------------------------------------------------
// Outil de gestion du territoire (docs/territoire)

/** Accueil, thème clair, à 14:05 : alertes en tête, cinq environnements. */
async function home(b: Browser) {
  const ctx = await b.newContext({ viewport: VIEW, deviceScaleFactor: 1, colorScheme: "light" });
  const { p, errors } = await newPage(ctx);
  await p.goto(`${BASE}/`);
  await setClock(p, AT.afterBreak);
  await p.locator(".tr-alert", { hasText: "Bris de conduite" }).waitFor({ timeout: 10_000 });
  await p.waitForTimeout(800);
  await shot(p, OUT, "accueil", true);
  const r = {
    file: `${OUT}/accueil.png`,
    stamp: await p.locator(".tr-home-stamp").innerText(),
    alerts: await p.locator(".tr-alert").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-sev")} · ${(e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 90)}`)),
    envs: await p.locator(".tr-envcard").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-env")}${e.querySelector("a") ? "" : " (à venir)"}`)),
    collecte: await p.locator('.tr-envcard[data-env="collecte"] .tr-status').innerText().catch(() => ""),
    errors,
  };
  await ctx.close();
  return r;
}

/** Aqueduc en HTML-in-Canvas à 14:05, caméra de départ. */
async function aqueducHic(ctx: BrowserContext) {
  const { p, errors } = await openHic(ctx, "aqueduc");
  await pinAqueduc(p, AT.afterBreak);
  await settle(p, 3000);
  await shot(p, OUT, "aqueduc-hic");
  const r = {
    file: `${OUT}/aqueduc-hic.png`,
    state: await state(p),
    surfaces: await p.evaluate(() => [...(window as any).__hicMap.layer.panels.keys()]),
    incident: await p.evaluate(() => !!(window as any).__aqueduc.store.getState().incident),
    errors,
  };
  await p.close();
  return r;
}

/**
 * Déneigement en HTML-in-Canvas : décision A + B à 08:00 (deux zones cochées, un bouton), puis 23:30
 * (A et B en vigueur, feux allumés) ; ensuite la fiche de la zone A, d'un clic sur son marquage.
 */
async function deneigementHic(ctx: BrowserContext) {
  const { p, errors } = await openHic(ctx, "deneigement");
  await setClock(p, AT.morning);
  await p.waitForTimeout(600);
  const box = (z: string) => p.locator(".dn-zone-opt", { hasText: `Zone ${z}` }).locator("input");
  await box("A").check();
  await box("B").check();
  await p.getByRole("button", { name: "Décider pour ce soir" }).click();
  await p.waitForTimeout(300);
  const at0800 = await snowPlans(p);
  await setClock(p, AT.night);
  await p.waitForFunction(() => {
    const w = window as any;
    const L = w.__hicMap.layer;
    return ["zone:A", "zone:B", "zone:C"].every((k) => L.panels.get(k)?.tex) && w.__territoire.snow.plans()[0].ban === "en-vigueur";
  }, null, { timeout: 20_000 });
  await settle(p, 2500);
  await highBlink(p);
  await shot(p, OUT, "deneigement-2330-hic");
  const night = {
    file: `${OUT}/deneigement-2330-hic.png`,
    state: await state(p),
    plans0800: at0800,
    plans2330: await snowPlans(p),
    decided: await p.locator(".dn-decided").innerText(),
    marks: await p.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.maplibregl-canvas > [data-panel^="zone:"]')].map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()),
    ),
    lightsOpacity: await p.evaluate(() => (window as any).__territoire.map.getPaintProperty("dn-lights", "circle-opacity")),
  };

  // fiche de la zone A : clic sur son marquage, dans la scène
  const pt = await p.evaluate(() => {
    const q = (window as any).__hicMap.layer.panels.get("zone:A");
    const r = (window as any).__territoire.map.getCanvas().getBoundingClientRect();
    if (!q?.proj) return null;
    const [x, y] = q.proj.project(q.w / 2, q.h * 0.3);
    return { x: r.left + x, y: r.top + y };
  });
  if (!pt) throw new Error("marquage de la zone A absent de la scène");
  await p.mouse.move(pt.x, pt.y);
  await p.waitForTimeout(800);
  await p.mouse.click(pt.x, pt.y);
  const card = await p.locator("[data-testid=inspector]").innerText({ timeout: 5_000 });
  await settle(p, 1500);
  await highBlink(p);
  await shot(p, OUT, "deneigement-fiche-zone-a");
  const inspector = { file: `${OUT}/deneigement-fiche-zone-a.png`, click: pt, inspector: card.split("\n").filter(Boolean).slice(0, 12), errors };
  await p.close();
  return { night, inspector };
}

/** Passage de l'Aqueduc au Déneigement par le sélecteur : même carte, même canvas, sans rechargement. */
async function envSwitch(ctx: BrowserContext) {
  const { p, errors } = await openHic(ctx, "aqueduc");
  await pinAqueduc(p, AT.afterBreak);
  await settle(p, 2500);
  const before = await p.evaluate(() => {
    const w = window as any;
    w.__proofMap = w.__territoire.map;
    w.__proofCanvas = w.__territoire.map.getCanvas();
    w.__proofNoReload = true;
    return { env: w.__territoire.env, id: w.__territoire.map.__id, url: location.pathname, surfaces: [...w.__hicMap.layer.panels.keys()].length };
  });
  await shot(p, OUT, "bascule-1-aqueduc");
  await switchTo(p, /Déneigement/, "deneigement");
  await p.waitForFunction(() => {
    const L = (window as any).__hicMap?.layer;
    return L && ["zone:A", "zone:B", "zone:C"].every((k) => L.panels.get(k)?.tex);
  }, null, { timeout: 20_000 });
  await settle(p, 2500);
  await shot(p, OUT, "bascule-2-deneigement");
  const after = await p.evaluate(() => {
    const w = window as any;
    return {
      env: w.__territoire.env,
      id: w.__territoire.map.__id,
      url: location.pathname,
      sameMap: w.__territoire.map === w.__proofMap,
      sameCanvas: w.__territoire.map.getCanvas() === w.__proofCanvas,
      canvases: document.querySelectorAll("canvas.maplibregl-canvas").length,
      noReload: w.__proofNoReload === true,
      surfaces: [...w.__hicMap.layer.panels.keys()],
    };
  });
  await p.close();
  return {
    files: [`${OUT}/bascule-1-aqueduc.png`, `${OUT}/bascule-2-deneigement.png`],
    before,
    after,
    sameMap: after.sameMap && after.sameCanvas && after.noReload && after.id === before.id && after.canvases === 1,
    errors,
  };
}

/** Chrome sans l'API : mode classique, bandeau et bouton de la vidéo (le fichier existe). */
async function withoutApi() {
  const nb = await chromium.launch({ args: ["--disable-blink-features=CanvasDrawElement"] });
  const p = await nb.newPage({ viewport: VIEW, deviceScaleFactor: 1, colorScheme: "light" });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${BASE}/carte/deneigement?mode=hic`);
  await p.waitForFunction(() => (window as any).__territoire?.snow, null, { timeout: 60_000 });
  await setClock(p, AT.night);
  await p.locator("[data-testid=noapi]").waitFor({ timeout: 8_000 });
  await p.getByRole("button", { name: "Voir la version HTML-in-Canvas en vidéo" }).waitFor({ timeout: 8_000 }).catch(() => {});
  await settle(p, 2500);
  await shot(p, OUT, "sans-api");
  const r = {
    file: `${OUT}/sans-api.png`,
    state: await state(p),
    hicLayer: await p.evaluate(() => (window as any).__hicMap?.layer ?? null),
    bandeau: await p.locator("[data-testid=noapi]").innerText(),
    boutonVideo: await p.getByRole("button", { name: "Voir la version HTML-in-Canvas en vidéo" }).count(),
    errors,
  };
  await nb.close();
  return r;
}

/** `recordMap` et le bandeau de crédits de l'application, transpilés pour la page (aucun import à l'exécution). */
function recorderScript() {
  const src = readFileSync("src/client/aqueduc/video.ts", "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  return `(() => { const exports = {}; ${js}\nwindow.__video = exports; })();`;
}

/** Une journée en ms (le rinçage de la vidéo est planifié le lendemain du scénario). */
const DAY_MS = 24 * 3_600_000;
/** Évaluation dans la vidéo : Saint-Philippe et le Centre-ville en biais, le secteur dessiné au milieu. */
const EV_VIDEO = { center: [-72.5485, 46.3475] as [number, number], zoom: 15.4, pitch: 45, bearing: -15 };
/** Coins du secteur dessiné dans la vidéo (px de la page). */
const EV_VIDEO_CORNERS: [number, number][] = [
  [600, 300],
  [930, 270],
  [980, 560],
  [640, 590],
];

/**
 * Vidéo de la visite : partie carte d'abord, enregistrée dans la page par `recordMap` avec le bandeau
 * des crédits, d'un seul tenant (la carte survit aux changements d'environnement) :
 *  - Aqueduc à 14:05, le bris (lent tour) ; sélecteur → Déneigement ; décision A + B, la zone C
 *    retirée de la décision par défaut ; 23:30, A et B en vigueur ;
 *  - Collecte le lendemain à 10:00, horloge ×60 : les camions roulent, leurs fiches les suivent ;
 *  - Zonage, caméra d'arrivée : codes de zone posés au sol, lent tour ;
 *  - Évaluation : « Dessiner un secteur », quatre clics et un double-clic, le bilan posé dans la scène ;
 *  - Aqueduc, rinçage du lendemain (planifié d'avance) : l'équipe arrive à son poteau à ×300, vannes
 *    fermées, puis le poteau s'ouvre (×10 ensuite, le temps que les captures suivent).
 * Les arrivées dans un environnement (chargement, captures) sont coupées au montage : seuls les
 * intervalles notés dans `keep` sont gardés. Puis l'accueil filmé par Playwright à la taille de la
 * carte, posé sur le même bandeau ; le tout assemblé par ffmpeg. Les modules (Collecte, Zonage,
 * Évaluation, données du rinçage) sont chargés une fois avant l'enregistrement.
 */
async function visit(b: Browser, ctx: BrowserContext) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "territoire-visite-"));
  /** durée de l'enregistrement de la carte ; le montage n'en garde que les intervalles `keep` */
  const MAP_MAX_MS = 60_000;
  const HOME_S = 2;
  const marks: Record<string, number> = {};

  // 0. modules chargés une fois : Collecte, Zonage, Évaluation, puis l'Aqueduc
  const { p, errors } = await newPage(ctx);
  await p.goto(`${BASE}/carte/collecte?mode=hic`);
  await p.waitForFunction(() => (window as any).__territoire?.collecte, null, { timeout: 60_000 });
  await switchTo(p, /Zonage/, "zonage");
  await p.waitForFunction(() => (window as any).__territoire.zonage && (window as any).__territoire.map.getLayer("zn-fill"), null, { timeout: 60_000 });
  await switchTo(p, /Évaluation/, "evaluation");
  await p.waitForFunction(() => (window as any).__territoire.evaluation && (window as any).__territoire.map.getLayer("ev-units"), null, { timeout: 60_000 });
  await switchTo(p, /Aqueduc/, "aqueduc");
  await p.waitForFunction(() => (window as any).__aqueduc?.store.getState().live.t > 0, null, { timeout: 60_000 });
  await p.waitForFunction(() => (window as any).__territoire.store.getState().api === "active" && (window as any).__hicMap?.layer, null, { timeout: 30_000 });
  // rinçage du lendemain, planifié d'avance à 08:20 : Centre-ville, journée 1, départ 09:00 ; puis
  // le formulaire refermé et la caméra d'arrivée de l'Aqueduc rétablie (le plan cadre sa tranche)
  const arrival = await p.evaluate(() => {
    const m = (window as any).__territoire.map;
    return { center: m.getCenter().toArray(), zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing() };
  });
  await setClock(p, atHour(SCENARIO_DAY + DAY_MS, "08:20"));
  await p.getByRole("button", { name: "Planifier un rinçage" }).click();
  const form = p.getByTestId("flush-form");
  await form.waitFor({ timeout: 30_000 });
  await form.getByLabel("Secteur", { exact: true }).selectOption("centre-ville");
  await p.waitForTimeout(400);
  await form.getByRole("button", { name: "Planifier", exact: true }).click();
  await p.getByTestId("flush-planned").waitFor({ timeout: 5_000 });
  const plan = await p.evaluate(() => (window as any).__territoire.store.getState().actions.findLast((a: any) => a.kind === "rincage").plan);
  const k = Math.max(1, plan.steps.findIndex((s: { valves: string[] }, i: number) => i > 0 && s.valves.length >= 2));
  const flushStep = plan.steps[k] as { t0: number; at: [number, number]; hydrant: string; valves: string[] };
  await pinAqueduc(p, AT.afterBreak);
  const toggle = p.locator(".aq-flush-toggle");
  if ((await toggle.count()) && (await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
  await p.evaluate((c) => (window as any).__territoire.map.jumpTo(c), arrival);
  await settle(p, 2500);
  await p.addScriptTag({ content: recorderScript() });
  await p.evaluate(
    ([credits, ms]) => {
      const w = window as any;
      w.__visitT0 = performance.now();
      w.__visit = w.__video.recordMap(w.__territoire.map, credits, ms).then(
        (r: { url: string; size: number; ms: number }) =>
          fetch(r.url)
            .then((x) => x.blob())
            .then(
              (blob) =>
                new Promise((ok) => {
                  const fr = new FileReader();
                  fr.onload = () => ok({ size: r.size, ms: r.ms, data: String(fr.result).split(",")[1] });
                  fr.readAsDataURL(blob);
                }),
            ),
      );
      // lent tour autour du centre-ville pendant le bris
      const m = w.__territoire.map;
      m.easeTo({ bearing: m.getBearing() + 12, duration: 1600, easing: (t: number) => t });
    },
    [[...VISIT_CREDITS], MAP_MAX_MS] as const,
  );
  /** secondes écoulées depuis le début de l'enregistrement (horloge de la page) */
  const now = () => p.evaluate(() => (performance.now() - (window as any).__visitT0) / 1000);
  /** pendant l'enregistrement, la page est saturée (un rendu par image) : clics directs, sans les
   * attentes de stabilité de Playwright, sur les mêmes contrôles qu'un visiteur */
  const pick = async (name: RegExp) => {
    await p.evaluate(() => document.querySelector<HTMLButtonElement>(".tr-switcher-btn")!.click());
    const btn = p.getByRole("dialog", { name: "Changer d'environnement" }).getByRole("button", { name });
    await btn.waitFor({ timeout: 5_000 });
    await btn.dispatchEvent("click");
  };
  const still = () => p.waitForFunction(() => !(window as any).__territoire.map.isMoving() && (window as any).__territoire.map.areTilesLoaded(), null, { timeout: 10_000, polling: 100 }).catch(() => {});
  await p.waitForTimeout(1600);
  marks.selecteur = await now();
  await pick(/Déneigement/);
  marks.selecteurOuvert = await now();
  await p.waitForFunction(() => {
    const w = window as any;
    const L = w.__hicMap?.layer;
    return w.__territoire.snow && L && ["zone:A", "zone:B", "zone:C"].every((k) => L.panels.get(k)?.tex);
  }, null, { timeout: 15_000 });
  marks.arrivee = await now();
  const plansDefault = await snowPlans(p);
  // l'état par défaut (A, B, C programmées) reste un instant à l'écran
  await p.waitForTimeout(800);
  // décision : la zone C retirée de la décision par défaut (A, B, C) ; ses feux s'éteignent
  await p.locator(".dn-zone-opt", { hasText: "Zone C" }).locator("input").dispatchEvent("click");
  await p.getByRole("button", { name: "Décider pour ce soir" }).dispatchEvent("click");
  marks.decision = await now();
  const plansDecided = await snowPlans(p);
  // le marquage de C est recapturé (au plus une capture par élément toutes les 2 s)
  await p.waitForTimeout(1500);
  await setClock(p, AT.night);
  marks.nuit = await now();
  await p.waitForTimeout(400);
  const plansNight = await snowPlans(p);
  await p.waitForTimeout(500);
  marks.finDeneigement = await now();

  // lendemain matin : la Collecte, horloge ×60 (les camions roulent) ; l'heure est posée avant
  // l'arrivée, qui cadre les secteurs du jour
  await p.evaluate((t) => (window as any).__territoire.store.setState({ clock: { t0: t, speed: 60, startedAt: Date.now() } }), AT.nextMorning);
  await pick(/Collecte/);
  await p.waitForFunction(() => (window as any).__territoire.env === "collecte" && (window as any).__territoire.collecte, null, { timeout: 15_000 });
  await still();
  const cardsOk = await cardsCaptured(p, 15_000);
  marks.camions = await now();
  const collecteAt = {
    fiches: (await cardPlacements(p)).map((x) => x.key),
    camions: await truckCounts(p),
    vitesse: await p.evaluate(() => (window as any).__territoire.store.getState().clock.speed),
    capturees: cardsOk,
  };
  // caméra immobile : les camions roulent, leurs fiches les suivent
  await p.waitForTimeout(2300);
  marks.finCollecte = await now();

  // Zonage : codes de zone posés au sol, lent tour (horloge ×1)
  await p.evaluate(() => {
    const st = (window as any).__territoire.store;
    const c = st.getState().clock;
    st.setState({ clock: { t0: c.t0 + (Date.now() - c.startedAt) * c.speed, speed: 1, startedAt: Date.now() } });
  });
  await pick(/Zonage/);
  await p.waitForFunction(() => (window as any).__territoire.env === "zonage", null, { timeout: 15_000 });
  await still();
  await zonageLabelsReady(p);
  const zonageAt = await p.evaluate(() => ({ codes: (window as any).__territoire.zonage.labels() as string[] }));
  marks.zonage = await now();
  await p.evaluate(() => {
    const m = (window as any).__territoire.map;
    m.easeTo({ bearing: m.getBearing() + 10, duration: 2800, easing: (t: number) => t });
  });
  await p.waitForTimeout(2800);
  marks.finZonage = await now();

  // Évaluation : un secteur dessiné, son bilan posé dans la scène
  await pick(/Évaluation/);
  await p.waitForFunction(() => (window as any).__territoire.env === "evaluation" && (window as any).__territoire.map.getLayer("ev-units"), null, { timeout: 15_000 });
  await still();
  await p.evaluate((c) => (window as any).__territoire.map.jumpTo(c), EV_VIDEO);
  await still();
  await p.waitForTimeout(300);
  marks.evaluation = await now();
  await p.getByRole("button", { name: "Dessiner un secteur" }).dispatchEvent("click");
  for (const [x, y] of EV_VIDEO_CORNERS) {
    await p.mouse.click(x, y);
    await p.waitForTimeout(220);
  }
  await p.mouse.dblclick(EV_VIDEO_CORNERS[3][0], EV_VIDEO_CORNERS[3][1]);
  await p.waitForFunction(() => (window as any).__hicMap?.layer?.panels.get("ev-sector")?.tex, null, { timeout: 10_000 }).catch(() => {});
  const evaluationAt = await p.evaluate(() => ({ sector: (window as any).__territoire.evaluation.sector() }));
  await p.waitForTimeout(1300);
  marks.finEvaluation = await now();

  // Aqueduc, rinçage du lendemain : l'équipe en route vers le poteau de l'étape, à ×300
  await setClock(p, flushStep.t0 + 4 * 60_000);
  await pick(/Aqueduc/);
  await p.waitForFunction(() => (window as any).__territoire.env === "aqueduc" && (window as any).__aqueduc?.store.getState().live.t > 0, null, { timeout: 15_000 });
  await still();
  await p.evaluate((at) => (window as any).__territoire.map.jumpTo({ center: at, zoom: 16.9, pitch: 50, bearing: -20, offset: [180, 70] }), flushStep.at);
  await still();
  await p.waitForFunction(() => (window as any).__hicMap?.layer?.panels.get("crew:rincage")?.tex, null, { timeout: 10_000 }).catch(() => {});
  await p.evaluate((t) => (window as any).__territoire.store.setState({ clock: { t0: t, speed: 300, startedAt: Date.now() } }), flushStep.t0 + 4 * 60_000);
  marks.rincage = await now();
  // ×300 jusqu'à l'ouverture du poteau (t0 + 15 min), puis ×10 : la fiche et les étiquettes,
  // recapturées au plus toutes les 2 s, rattrapent l'état du rinçage
  await p.waitForTimeout(2300);
  await p.evaluate(() => {
    const st = (window as any).__territoire.store;
    const c = st.getState().clock;
    st.setState({ clock: { t0: c.t0 + (Date.now() - c.startedAt) * c.speed, speed: 10, startedAt: Date.now() } });
  });
  await p.waitForTimeout(1700);
  marks.finRincage = await now();
  const rincageAt = await p.evaluate(() => ({
    active: (window as any).__territoire.rincage.active(),
    vannes: (window as any).__territoire.rincage.valves(),
    fiche: (document.querySelector("[data-crew]")?.textContent ?? "").replace(/\s+/g, " ").trim(),
  }));
  if (marks.finRincage > MAP_MAX_MS / 1000 - 0.5) throw new Error(`visite : l'enregistrement (${MAP_MAX_MS / 1000} s) est plus court que la visite (${marks.finRincage.toFixed(1)} s)`);

  const rec = (await p.evaluate(() => (window as any).__visit)) as { size: number; ms: number; data: string };
  const box = await p.evaluate(() => {
    const c = (window as any).__territoire.map.getCanvas() as HTMLCanvasElement;
    return { w: c.width - (c.width % 2), h: c.height - (c.height % 2) };
  });
  await p.close();
  const mapFile = path.join(tmp, "carte.webm");
  writeFileSync(mapFile, Buffer.from(rec.data, "base64"));
  const mapProbe = probe(mapFile);
  const strip = mapProbe.height - box.h;
  /** intervalles gardés de l'enregistrement de la carte (s) */
  const keep: [string, number, number][] = [
    ["aqueduc", 0, marks.selecteurOuvert],
    ["deneigement", marks.arrivee - 0.3, marks.finDeneigement],
    ["collecte", marks.camions - 0.2, marks.finCollecte],
    ["zonage", marks.zonage - 0.2, marks.finZonage],
    ["evaluation", marks.evaluation - 0.2, marks.finEvaluation],
    ["rincage", marks.rincage - 0.1, marks.finRincage],
  ];
  /** temps de la vidéo finale d'un instant de l'enregistrement de la carte */
  const out = (t: number) => {
    let acc = HOME_S;
    for (const [, a, z] of keep) {
      if (t <= z) return acc + Math.max(0, t - a);
      acc += z - a;
    }
    return acc;
  };

  // 2. accueil, à la taille de l'image de la carte, filmé par Playwright (alertes en haut de page)
  const hctx = await b.newContext({ viewport: { width: box.w, height: box.h }, deviceScaleFactor: 1, colorScheme: "light", recordVideo: { dir: tmp, size: { width: box.w, height: box.h } } });
  const hp = await hctx.newPage();
  const born = Date.now();
  await hp.goto(`${BASE}/`);
  await setClock(hp, AT.afterBreak);
  const bris = hp.locator(".tr-alert", { hasText: "Bris de conduite" });
  await bris.waitFor({ timeout: 10_000 });
  await hp.waitForTimeout(400);
  const ready = (Date.now() - born) / 1000;
  await hp.waitForTimeout(800);
  await bris.getByRole("link", { name: /Ouvrir/ }).hover();
  await hp.waitForTimeout(HOME_S * 1000);
  const homeRaw = (await hp.video()!.path())!;
  await hctx.close();

  // 3. assemblage : accueil + bandeau (découpé dans la première image de la carte), puis les
  // intervalles gardés de la carte
  const stripPng = path.join(tmp, "bandeau.png");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", mapFile, "-vf", `crop=${box.w}:${strip}:0:${box.h}`, "-frames:v", "1", stripPng]);
  const file = PUBLIC_VIDEO;
  execFileSync("ffmpeg", [
    "-v", "error", "-y",
    "-ss", ready.toFixed(2), "-t", String(HOME_S), "-i", homeRaw,
    "-loop", "1", "-t", String(HOME_S), "-i", stripPng,
    "-i", mapFile,
    "-filter_complex",
    [
      `[0:v]scale=${box.w}:${box.h},setsar=1,fps=25,setpts=PTS-STARTPTS[h]`,
      `[1:v]fps=25,setsar=1[s]`,
      `[h][s]vstack=inputs=2,format=yuv420p[home]`,
      `[2:v]fps=25,setsar=1,format=yuv420p,split=${keep.length}${keep.map((_, i) => `[m${i}]`).join("")}`,
      ...keep.map(([, a, z], i) => `[m${i}]trim=start=${a.toFixed(2)}:end=${z.toFixed(2)},setpts=PTS-STARTPTS[k${i}]`),
      `[home]${keep.map((_, i) => `[k${i}]`).join("")}concat=n=${keep.length + 1}:v=1:a=0[v]`,
    ].join(";"),
    "-map", "[v]", "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "37", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4", "-an", file,
  ]);
  const visitProbe = probe(file);
  // images de contrôle : accueil, bris, décision prise (juste avant 23:30), 23:30, collecte du
  // lendemain, zonage, secteur dessiné, rinçage
  const frames: Record<string, number> = {
    accueil: 1.0,
    aqueduc: out(1.0),
    decision: out(marks.nuit - 0.2),
    nuit: out(marks.finDeneigement - 0.15),
    collecte: out(marks.finCollecte - 0.3),
    zonage: out(marks.finZonage - 0.3),
    evaluation: out(marks.finEvaluation - 0.3),
    rincage: out(marks.finRincage - 0.2),
  };
  const images: Record<string, string> = {};
  for (const [name, t] of Object.entries(frames)) {
    const f = `${OUT}/visite-${name}.png`;
    execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", t.toFixed(2), "-i", file, "-frames:v", "1", f]);
    images[name] = `${f} (${t.toFixed(1)} s)`;
  }
  rmSync(tmp, { recursive: true, force: true });
  const r2 = (x: number) => Number(x.toFixed(2));
  return {
    file,
    octets: statSync(file).size,
    ffprobe: visitProbe,
    durationS: r2(visitProbe.lastFrameS + 1 / 25),
    parts: {
      accueilS: HOME_S,
      carte: keep.map(([name, a, z]) => ({ name, deS: r2(a), aS: r2(z), dureeS: r2(z - a) })),
      carteEnregistreeS: r2(marks.finRincage),
      carteImagesEnregistrees: mapProbe.frames,
      carteImagesParS: Number((mapProbe.frames / mapProbe.lastFrameS).toFixed(1)),
      taille: `${box.w}×${box.h}`,
      bandeau: strip,
    },
    marksS: Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, r2(out(v))])),
    credits: VISIT_CREDITS,
    plans: { aLArrivee: plansDefault, apresDecision: plansDecided, a2330: plansNight },
    collecte: collecteAt,
    zonage: zonageAt,
    evaluation: evaluationAt,
    rincage: { secteur: plan.sectorName, journee: `${plan.tranche + 1} sur ${plan.tranches}`, etape: k + 1, poteau: flushStep.hydrant, ...rincageAt },
    recordMap: { octets: rec.size, ms: Math.round(rec.ms) },
    images,
    errors,
  };
}

// ---------------------------------------------------------------------------------------------
// Collecte (docs/territoire/collecte-*.png)

/** Collecte au cadrage des secteurs du jour, horloge épinglée à `at` (×1). */
async function openCollecte(ctx: BrowserContext, mode: Mode, at: number) {
  const { p, errors } = await newPage(ctx);
  await p.goto(`${BASE}/carte/collecte?mode=${mode}`);
  await p.waitForFunction(() => (window as any).__territoire?.collecte, null, { timeout: 60_000 });
  await setClock(p, at);
  await p.evaluate(() => {
    const w = window as any;
    w.__territoire.map.jumpTo(w.__territoire.collecte.camera());
  });
  return { p, errors };
}

/** Fiches des camions montées dans la scène, toutes capturées au moins une fois (API active). */
async function cardsCaptured(p: Page, timeout = 45_000) {
  return p
    .waitForFunction(() => {
      const w = window as any;
      const keys = [...document.querySelectorAll<HTMLElement>('[data-panel^="truck:"]')].map((e) => e.dataset.panel!);
      return w.__territoire.store.getState().api === "active" && keys.length > 0 && keys.every((k) => w.__territoire.hic.captures(k) >= 1);
    }, null, { timeout })
    .then(() => true)
    .catch(() => false);
}

/** Fiches des camions dans la scène : clés et centres à l'écran (px CSS du canvas). */
const cardPlacements = (p: Page) =>
  p.evaluate(() => {
    const w = window as any;
    return [...document.querySelectorAll<HTMLElement>('[data-panel^="truck:"]')].map((e) => {
      const q = w.__territoire.hic.placementOf(e.dataset.panel!) as { x: number; y: number } | null;
      return { key: e.dataset.panel!, at: q ? [Math.round(q.x), Math.round(q.y)] : null, captures: w.__territoire.hic.captures(e.dataset.panel!) as number };
    });
  });

/** Camions du jour à l'heure de la page : en service, partis, total. */
const truckCounts = (p: Page) =>
  p.evaluate(() => {
    const t = (window as any).__territoire.collecte.trucks() as { state: string }[];
    return { enService: t.filter((x) => x.state !== "avant" && x.state !== "fini").length, total: t.length, etats: [...new Set(t.map((x) => x.state))].sort() };
  });

const inspectorLines = async (p: Page, n = 14) => ((await p.locator("[data-testid=inspector]").innerText({ timeout: 5_000 }).catch(() => "")) || "").split("\n").filter(Boolean).slice(0, n);

/**
 * 10:00 de la journée de référence en HTML-in-Canvas, au cadrage des secteurs du jour : camions en
 * tournée, leurs fiches dans la scène (8 au plus), qui les suivent ; puis la fiche d'une tournée ouverte
 * d'un clic sur la fiche d'un camion, dans la scène.
 */
async function collecteLive(ctx: BrowserContext) {
  const { p, errors } = await openCollecte(ctx, "hic", AT.collecte);
  const ready = await cardsCaptured(p);
  await settle(p, 2500);
  // 3 s : les fiches suivent leur camion, au plus une capture par fiche toutes les 2 s
  const a = await cardPlacements(p);
  await p.waitForTimeout(3000);
  const z = await cardPlacements(p);
  await shot(p, OUT, "collecte-1000-hic");
  const moved = a.map((x, i) => (x.at && z[i]?.at ? Math.hypot(z[i].at![0] - x.at[0], z[i].at![1] - x.at[1]) : 0));
  const live = {
    file: `${OUT}/collecte-1000-hic.png`,
    state: await state(p),
    ready,
    camions: await truckCounts(p),
    fiches: z.map((x) => x.key),
    titres: await p.locator('[data-panel^="truck:"] .cl-card-t').allInnerTexts(),
    chiffres: await p.locator('[data-panel^="truck:"] .cl-card-fig').allInnerTexts(),
    sur3s: { deplacementPx: moved.map((d) => Number(d.toFixed(1))), capturesMax: Math.max(...a.map((x, i) => (z[i]?.captures ?? 0) - x.captures)) },
    panneau: (await p.locator(".tr-envpanel").innerText()).split("\n").filter(Boolean).slice(0, 6),
    attribution: (await p.locator(".maplibregl-ctrl-attrib").textContent()) ?? "",
    errors,
  };

  // clic sur la fiche d'un camion (la première dégagée, au milieu de la zone libre) : fiche de la tournée
  let clicked: { key: string; x: number; y: number } | null = null;
  for (const c of z) {
    if (!c.at || c.at[0] < 420 || c.at[0] > 1300 || c.at[1] < 120 || c.at[1] > 640) continue;
    const pt = await p.evaluate((k) => {
      const w = window as any;
      const q = w.__territoire.hic.placementOf(k);
      const r = w.__territoire.map.getCanvas().getBoundingClientRect();
      return q ? { x: r.left + q.x, y: r.top + q.y } : null;
    }, c.key);
    if (!pt) continue;
    await p.mouse.move(pt.x, pt.y);
    await p.waitForTimeout(700);
    const pt2 = await p.evaluate((k) => {
      const w = window as any;
      const q = w.__territoire.hic.placementOf(k);
      const r = w.__territoire.map.getCanvas().getBoundingClientRect();
      return q ? { x: r.left + q.x, y: r.top + q.y } : null;
    }, c.key);
    if (!pt2) continue;
    await p.mouse.click(pt2.x, pt2.y);
    if (await p.locator("[data-testid=inspector]").waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) {
      clicked = { key: c.key, x: Math.round(pt2.x), y: Math.round(pt2.y) };
      break;
    }
  }
  await p.mouse.move(700, 120);
  await settle(p, 3000);
  await shot(p, OUT, "collecte-fiche-tournee");
  const card = {
    file: `${OUT}/collecte-fiche-tournee.png`,
    clic: clicked,
    fiche: await inspectorLines(p, 40),
    barres: await p.locator(".cl-bar").count(),
    errors,
  };
  await p.close();
  return { live, card };
}

/**
 * Fiche mobile masquée par un immeuble : le lendemain à 10:35, un camion collecte au centre-ville. Vue
 * basse (pitch 75, zoom 18) vers le camion, cap cherché de 140° à 200° par pas de 2,5° : celui où la part
 * de la fiche derrière un bâtiment plus proche que le camion est la plus près de la moitié. L'horloge est
 * réépinglée à 10:35 avant chaque vue (le camion est au même endroit). Le pointeur posé sur la partie
 * masquée traverse vers la carte ; sur la partie dégagée, il ouvre la fiche de la tournée. Même caméra
 * et même heure en classique : le marqueur DOM reste devant l'immeuble.
 */
async function collecteMasked(ctx: BrowserContext) {
  const key = `truck:${DOWNTOWN_TOUR}`;
  const { p, errors } = await openCollecte(ctx, "hic", AT.downtown);
  await cardsCaptured(p);
  /**
   * Part masquée de la fiche, lue dans l'image : les texels du fond blanc de la fiche (lus dans sa
   * texture), projetés à l'écran ; un pixel de l'image rendue encore blanc à cet endroit est dégagé,
   * sinon un bâtiment est passé devant (la profondeur est celle du rendu, pas une estimation).
   */
  const coverage = () =>
    p.evaluate(
      (k) =>
        new Promise<{ share: number; hidden: [number, number][]; open: [number, number][] } | null>((resolve) => {
          const w = window as any;
          const m = w.__territoire.map;
          const q = w.__hicMap?.layer?.panels.get(k);
          if (!q?.proj || !q.tex) return resolve(null);
          const canvas = m.getCanvas() as HTMLCanvasElement;
          const box = canvas.getBoundingClientRect();
          const gl = m.painter.context.gl as WebGL2RenderingContext;
          const scale = canvas.width / canvas.clientWidth;
          m.once("render", () => {
            const prev = gl.getParameter(gl.FRAMEBUFFER_BINDING);
            // texture de la fiche : fond blanc opaque
            const tw = Math.ceil(q.w * scale);
            const th = Math.ceil(q.h * scale);
            const fb = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, q.tex, 0);
            const tex = new Uint8Array(tw * th * 4);
            gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, tex);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.deleteFramebuffer(fb);
            const hidden: [number, number][] = [];
            const open: [number, number][] = [];
            const px = new Uint8Array(4);
            // loin des bords de la fiche (coins arrondis, ombre) : 10 px au moins
            for (let v = 10; v <= q.h - 10; v += 3)
              for (let u = 10; u <= q.w - 10; u += 4) {
                const i = (Math.round(v * scale) * tw + Math.round(u * scale)) * 4;
                if (tex[i + 3] < 250 || tex[i] < 245 || tex[i + 1] < 245 || tex[i + 2] < 245) continue;
                const [x, y] = q.proj.project(u, v);
                if (x < 0 || y < 0 || x >= canvas.clientWidth || y >= canvas.clientHeight) continue;
                gl.readPixels(Math.round(x * scale), canvas.height - 1 - Math.round(y * scale), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
                (px[0] >= 238 && px[1] >= 238 && px[2] >= 238 ? open : hidden).push([box.left + x, box.top + y]);
              }
            gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
            const n = hidden.length + open.length;
            resolve(n ? { share: hidden.length / n, hidden, open } : null);
          });
          m.triggerRepaint();
        }),
      key,
    );
  /** horloge réépinglée à 10:35, caméra basse centrée sur le camion au cap `bearing` */
  const view = async (bearing: number) => {
    await setClock(p, AT.downtown);
    const at = await p.evaluate((id) => ((window as any).__territoire.collecte.trucks() as { id: string; at: [number, number] }[]).find((x) => x.id === id)?.at ?? null, DOWNTOWN_TOUR);
    if (!at) throw new Error(`collecte : ${DOWNTOWN_TOUR} absent à 10:35 le lendemain`);
    await p.evaluate((c) => (window as any).__territoire.map.jumpTo(c), { center: at, zoom: 18, pitch: 75, bearing, offset: [170, -60] } as never);
    await p.waitForTimeout(2500);
    return coverage();
  };
  let best: { bearing: number; share: number } | null = null;
  for (let bearing = 140; bearing <= 200; bearing += 2.5) {
    const c = await view(bearing);
    if (c && c.share >= 0.25 && c.share <= 0.75 && (!best || Math.abs(c.share - 0.5) < Math.abs(best.share - 0.5))) best = { bearing, share: c.share };
  }
  if (!best) throw new Error("collecte : aucune vue où un immeuble masque une partie de la fiche");
  await view(best.bearing);
  await p.waitForFunction((k) => (window as any).__territoire.hic.captures(k) >= 1, key, { timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(1000);
  const cov = await coverage();
  await shot(p, OUT, "collecte-masque-hic");
  const camera = await p.evaluate(() => {
    const m = (window as any).__territoire.map;
    const c = m.getCenter();
    return { center: [Number(c.lng.toFixed(6)), Number(c.lat.toFixed(6))], zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing() };
  });

  /** pointeur posé, verdict d'occlusion, puis clic : élément sous le pointeur, fiche ouverte ? */
  const probe = async (pt: [number, number] | undefined) => {
    if (!pt) return null;
    const before = await p.evaluate(() => ({ passThrough: 0, blocked: 0, ...(window as any).__occlusion }));
    await p.mouse.move(pt[0], pt[1]);
    await p.waitForTimeout(900);
    const top = await p.evaluate(([x, y]) => {
      const e = document.elementFromPoint(x, y) as HTMLElement | null;
      return e ? `${e.tagName.toLowerCase()}${e.closest("[data-panel]") ? `@${e.closest("[data-panel]")!.getAttribute("data-panel")}` : ""}` : null;
    }, pt);
    await p.mouse.click(pt[0], pt[1]);
    const opened = await p.locator("[data-testid=inspector]").innerText({ timeout: 1200 }).catch(() => "");
    const after = await p.evaluate(() => ({ passThrough: 0, blocked: 0, ...(window as any).__occlusion }));
    if (opened) await p.keyboard.press("Escape");
    await p.waitForTimeout(400);
    return { point: pt.map(Math.round), elementFromPoint: top, passThrough: after.passThrough - before.passThrough, fiche: opened.split("\n")[0] ?? "" };
  };
  // dans chaque partie, le point le plus éloigné de l'autre (loin de la limite entre les deux)
  const farthest = (l: [number, number][] = [], o: [number, number][] = []) =>
    l.reduce<{ pt?: [number, number]; d: number }>((acc, pt) => {
      const d = Math.min(Infinity, ...o.map((q) => Math.hypot(q[0] - pt[0], q[1] - pt[1])));
      return d > acc.d ? { pt, d } : acc;
    }, { d: -1 }).pt;
  const clicMasque = await probe(farthest(cov?.hidden, cov?.open));
  const clicDegage = await probe(farthest(cov?.open, cov?.hidden));
  await p.close();

  // même caméra, mode classique : le marqueur DOM est au premier plan, devant l'immeuble
  const { p: q, errors: errorsC } = await openCollecte(ctx, "classic", AT.downtown);
  await q.evaluate((c) => (window as any).__territoire.map.jumpTo(c), camera as never);
  await settle(q, 1000);
  await setClock(q, AT.downtown);
  await q.waitForTimeout(3500);
  await shot(q, OUT, "collecte-masque-classic");
  const pin = await q.evaluate((id) => {
    const w = window as any;
    const m = w.__territoire.map;
    const el = [...document.querySelectorAll<HTMLElement>(".cl-pin .cl-card")].find((e) => e.querySelector(".cl-card-t")?.textContent?.startsWith("Équipe 10"));
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const r = m.getCanvas().getBoundingClientRect();
    const x = b.left + b.width * 0.75;
    const y = b.top + b.height / 2;
    const top = document.elementFromPoint(x, y) as HTMLElement | null;
    return { titre: el.querySelector(".cl-card-t")?.textContent, batiment: m.queryRenderedFeatures([x - r.left, y - r.top], { layers: ["building-3d"] }).length > 0, devant: !!top?.closest(".cl-pin"), id };
  }, DOWNTOWN_TOUR);
  await q.close();
  return {
    hic: { file: `${OUT}/collecte-masque-hic.png`, tournee: DOWNTOWN_TOUR, heure: "mercredi 25 nov., 10 h 35", camera, capRetenu: best.bearing, partMasquee: cov ? Number(cov.share.toFixed(2)) : null, clicMasque, clicDegage, errors },
    classic: { file: `${OUT}/collecte-masque-classic.png`, marqueur: pin, errors: errorsC },
  };
}

/**
 * Optimiseur en Web Worker sur la tournée `OPT_TOUR` à 10:00 (premier résultat, final, comparaison),
 * puis relecture contre le fantôme du parcours optimisé roulé sous les aléas de la même semaine.
 */
async function collecteOptim(ctx: BrowserContext) {
  const { p, errors } = await openCollecte(ctx, "hic", AT.collecte);
  await cardsCaptured(p);
  await p.getByRole("button", { name: new RegExp(`tournée ${OPT_TOUR}$`) }).click();
  await p.locator('[data-testid="optimizer"]').waitFor({ timeout: 5000 });
  await p.waitForFunction(() => (window as any).__collecteOpt?.created >= 1, null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const run = await p.evaluate(
    () =>
      new Promise<{ partialMs: number; doneMs: number; state: string }>((resolve) => {
        const go = [...document.querySelectorAll<HTMLButtonElement>('[data-testid="optimizer"] button')].find((x) => x.textContent === "Optimiser")!;
        const t0 = performance.now();
        go.click();
        let partial = -1;
        const id = setInterval(() => {
          const s = document.querySelector<HTMLElement>('[data-testid="opt-status"]');
          const now = performance.now();
          if (partial < 0 && s?.dataset.partial !== undefined) partial = now - t0;
          if (s?.dataset.state === "done" || s?.dataset.state === "error" || now - t0 > 10_000) {
            clearInterval(id);
            resolve({ partialMs: Math.round(partial), doneMs: Math.round(now - t0), state: s?.dataset.state ?? "" });
          }
        }, 4);
      }),
  );
  const compare = await p.evaluate(() => {
    const t = document.querySelector('[data-testid="opt-compare"]');
    return {
      colonnes: [...(t?.querySelectorAll("thead th") ?? [])].map((x) => (x.textContent ?? "").trim()),
      lignes: [...(t?.querySelectorAll("tbody tr") ?? [])].map((r) => [r.querySelector("th")?.textContent ?? (r as HTMLElement).dataset.key, ...[...r.querySelectorAll("td")].map((c) => c.textContent ?? "")].join(" | ")),
      etat: (document.querySelector('[data-testid="opt-status"]')?.textContent ?? "").trim(),
    };
  });
  await p.locator('[data-testid="opt-compare"]').scrollIntoViewIfNeeded();
  await p.waitForTimeout(800);
  await shot(p, OUT, "collecte-optimiseur");
  const optim = { file: `${OUT}/collecte-optimiseur.png`, tournee: OPT_TOUR, worker: run, comparaison: compare, trace: await p.evaluate(() => (window as any).__territoire.collecte.optimised()), errors };

  // relecture contre le fantôme « optimisé, mêmes aléas » ; en pause aux 55 % de la partie déjà jouée
  await p.locator(".cl-tour").scrollIntoViewIfNeeded();
  await p.locator(".cl-replay-start select").selectOption("opt");
  await p.getByRole("button", { name: "Rejouer la tournée" }).click();
  await p.locator('[data-testid="replay"]').waitFor({ timeout: 5000 });
  await p.getByRole("button", { name: "Mettre la relecture en pause" }).click();
  const [lo, hi] = await p.evaluate(() => {
    const r = document.querySelector<HTMLInputElement>(".cl-replay-range")!;
    return [+r.min, +r.max];
  });
  await p.locator(".cl-replay-range").fill(String(Math.round(lo + (hi - lo) * 0.55)));
  // la fiche du camion rejoué se recapture au plus toutes les 2 s : elle rattrape le panneau
  await p.waitForTimeout(4500);
  await settle(p, 1500);
  await shot(p, OUT, "collecte-fantome");
  const ghost = {
    file: `${OUT}/collecte-fantome.png`,
    tournee: OPT_TOUR,
    fantome: await p.evaluate(() => document.querySelector<HTMLSelectElement>(".cl-replay-start select, .cl-ghost-pick select")?.selectedOptions[0]?.textContent ?? ""),
    titre: await p.locator("#cl-replay-h").innerText().catch(() => ""),
    heure: await p.locator('[data-testid="replay-time"]').innerText().catch(() => ""),
    jusqua: await p.locator('[data-testid="replay-until"]').innerText().catch(() => ""),
    ecart: await p.locator('[data-testid="replay-gap"]').innerText().catch(() => ""),
    ficheScene: await p.locator('[data-panel="truck:relecture"]').innerText().catch(() => ""),
    frise: await p.locator(".aq-timeline .cl-tl-replay").innerText().catch(() => ""),
    pilotage: await p.evaluate(() => (window as any).__territoire.collecte.replay()),
    horlogeCommune: await p.evaluate(() => (window as any).__territoire.store.getState().clock.speed),
    errors,
  };
  await p.close();
  return { optim, ghost };
}

/** 10:30 : bacs oubliés signalés, liste dépliée, un retour planifié ; puis la carte des lenteurs. */
async function collecteBins(ctx: BrowserContext) {
  const { p, errors } = await openCollecte(ctx, "hic", AT.bins);
  await cardsCaptured(p);
  await p.waitForFunction(() => (window as any).__territoire.collecte.bins().length > 0, null, { timeout: 15_000 }).catch(() => {});
  const marks = await p.evaluate(() => (window as any).__territoire.collecte.bins() as { id: string; label: string }[]);
  await p.locator(".tr-bell-btn").click();
  const alerte = (await p.locator(".tr-bell-item", { hasText: /oubliés? signalés? dans/ }).innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  await p.locator(".tr-bell-item", { hasText: /oubliés? signalés? dans/ }).click();
  await p.waitForTimeout(800);
  const first = await p.locator('[data-testid="bins"] .cl-bin').first().getAttribute("data-bin");
  await p.locator('[data-testid="bins"] .cl-bin-street').first().click();
  await p.waitForTimeout(1500);
  const tour = first?.split(":")[0] ?? "";
  const run0 = await p.evaluate((id) => (window as any).__territoire.collecte.run(id), tour);
  await p.locator(`[data-bin="${first}"] .cl-bin-btn`).click();
  await p.waitForTimeout(600);
  const run1 = await p.evaluate((id) => (window as any).__territoire.collecte.run(id), tour);
  await p.mouse.move(800, 120);
  await settle(p, 2500);
  await shot(p, OUT, "collecte-bacs");
  const bins = {
    file: `${OUT}/collecte-bacs.png`,
    signales: marks.length,
    etiquettes: marks.map((x) => x.label),
    alerte,
    bac: first,
    retour: { avant: run0, apres: run1, rangee: (await p.locator(`[data-bin="${first}"]`).innerText().catch(() => "")).replace(/\n/g, " ") },
    restants: await p.evaluate(() => (window as any).__territoire.collecte.bins().length),
    surfaces: await p.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-panel]")].map((e) => e.dataset.panel!)),
    errors,
  };

  // carte des lenteurs (8 semaines), au cadrage des secteurs du jour
  await p.evaluate(() => {
    const w = window as any;
    w.__territoire.map.jumpTo(w.__territoire.collecte.camera());
  });
  await p.getByLabel("Carte des lenteurs (8 semaines)").check();
  await p.waitForFunction(() => (window as any).__territoire.collecte.slow().on, null, { timeout: 10_000 }).catch(() => {});
  await settle(p, 3000);
  await shot(p, OUT, "collecte-lenteurs");
  const slow = {
    file: `${OUT}/collecte-lenteurs.png`,
    pilotage: await p.evaluate(() => (window as any).__territoire.collecte.slow()),
    legende: (await p.locator(".cl-legend").innerText().catch(() => "")).split("\n").filter(Boolean),
    errors,
  };
  await p.close();
  return { bins, slow };
}

// ---------------------------------------------------------------------------------------------
// Lot 2b : Zonage, Évaluation, rinçage (docs/territoire/{zonage,evaluation,rincage}-*.png)

/** Densité des captures du lot 2b, montrées telles quelles : 2 (écran haute densité). */
const DPR_2B = 2;
/** Caméra d'arrivée du Zonage (src/client/territoire/modules/zonage/state.ts). */
const ZN_CAMERA = { center: [-72.5455, 46.3455] as [number, number], zoom: 16, pitch: 50, bearing: -20 };
/** Quartier de l'Évaluation : Saint-Philippe et le Centre-ville, vus en biais. */
const EV_CAMERA = { center: [-72.5505, 46.3462] as [number, number], zoom: 15.6, pitch: 45, bearing: -15 };
/** Hauteur du bas de la valeur d'une unité au-dessus de son point (src/client/territoire/modules/evaluation/Scene.tsx). */
const EV_LIFT_M = 12;

/** Page du lot 2b à densité 2, erreurs relevées ; l'horloge épinglée à midi de la journée de référence. */
async function open2b(b: Browser, url: string, ready: string, at = AT.noon, options: BrowserContextOptions = {}) {
  const ctx = await b.newContext({ viewport: VIEW, deviceScaleFactor: DPR_2B, colorScheme: "light", locale: "fr-CA", ...options });
  const { p, errors } = await newPage(ctx);
  await p.goto(`${BASE}${url}`);
  // une page qui ne se monte pas (flux de l'aqueduc lent, sans GPU) est rechargée une fois
  const ok = await p.waitForFunction(ready, null, { timeout: 60_000 }).then(() => true, () => false);
  if (!ok) {
    errors.push(`rechargée : ${url} non prête en 60 s`);
    await p.reload();
    await p.waitForFunction(ready, null, { timeout: 60_000 });
  }
  await setClock(p, at);
  return { ctx, p, errors };
}

/** Caméra posée, carte au repos et surfaces capturées (`settle`). */
async function jumpSettle(p: Page, cam: object, extra = 2500) {
  await p.evaluate((c) => (window as any).__territoire.map.jumpTo(c), cam as never);
  await settle(p, extra);
}

/** Codes au sol capturés : autant que `labels()`, tous avec leur texture. */
const zonageLabelsReady = (p: Page) =>
  p
    .waitForFunction(() => {
      const w = window as any;
      const L = w.__hicMap?.layer;
      const labels: string[] = w.__territoire.zonage?.labels() ?? [];
      return w.__territoire.store.getState().api === "active" && L && labels.length > 0 && labels.every((c) => L.panels.get(`zn:${c}`)?.tex);
    }, null, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);

/**
 * Points opaques des codes au sol (`zn:*`), classés par les bâtiments dessinés devant eux : un code
 * est posé au sol, donc tout bâtiment dessiné à cet endroit de l'écran le masque. Méthode du marquage
 * de l'Aqueduc (`glyphPoints`) : un texel opaque entouré de texels opaques (5 × 5), projeté à
 * l'écran ; masqué si un bâtiment est sous ce point et ses quatre voisins à 6 px, dégagé si aucun
 * bâtiment n'est sous ses huit voisins.
 */
const groundCodePoints = (p: Page) =>
  p.evaluate(() => {
    const w = window as any;
    const map = w.__territoire.map;
    const L = w.__hicMap.layer;
    const canvas = map.getCanvas() as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    const gl = map.painter.context.gl as WebGL2RenderingContext;
    const scale = canvas.width / canvas.clientWidth;
    const out: { key: string; hidden: [number, number][]; open: [number, number][] }[] = [];
    for (const q of L.panels.values() as Iterable<any>) {
      if (!q.key.startsWith("zn:") || !q.proj || !q.tex) continue;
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
      const hidden: [number, number][] = [];
      const open: [number, number][] = [];
      for (let v = 4; v < q.h - 4; v += 3)
        for (let u = 4; u < q.w - 4; u += 3) {
          let full = true;
          for (let dv = -2; dv <= 2 && full; dv++)
            for (let du = -2; du <= 2 && full; du++) full = px[(Math.round((v + dv) * scale) * tw + Math.round((u + du) * scale)) * 4 + 3] >= 200;
          if (!full) continue;
          const [x, y] = q.proj.project(u, v);
          if (x < 20 || x > box.width - 20 || y < 60 || y > box.height - 150) continue;
          // une autre surface dessus : point ambigu
          const others = [...L.panels.values()].some((o: any) => {
            if (o === q || !o.proj) return false;
            const uv = o.proj.unproject(x, y);
            return uv && uv[0] >= -6 && uv[1] >= -6 && uv[0] <= o.w + 6 && uv[1] <= o.h + 6;
          });
          if (others) continue;
          const hits = [[0, 0], [-6, 0], [6, 0], [0, -6], [0, 6], [-10, -10], [10, 10], [-10, 10], [10, -10]].map((d) => map.queryRenderedFeatures([x + d[0], y + d[1]], { layers: ["building-3d"] }).length > 0);
          if (hits.slice(0, 5).every(Boolean)) hidden.push([box.left + x, box.top + y]);
          else if (!hits.some(Boolean)) open.push([box.left + x, box.top + y]);
        }
      out.push({ key: q.key, hidden, open });
    }
    return out;
  });

/** Dans `l`, le point le plus éloigné de ceux de `o` (loin de la limite entre les deux parties). */
const farthestFrom = (l: [number, number][], o: [number, number][]) =>
  l.reduce<{ pt?: [number, number]; d: number }>((acc, pt) => {
    const d = Math.min(Infinity, ...o.map((q) => Math.hypot(q[0] - pt[0], q[1] - pt[1])));
    return d > acc.d ? { pt, d } : acc;
  }, { d: -1 }).pt;

/**
 * Codes de zone au sol (HTML-in-Canvas), masqués par les bâtiments : vue basse sur le centre-ville
 * (zoom 16,8, inclinaison 58° puis 68°), cap cherché de 0° à 340° par pas de 20° jusqu'à un code en partie
 * derrière un bâtiment (des bâtiments sont dessinés sous ses points, `groundCodePoints`), confirmé par
 * le pointeur ; à une même caméra, le code à la plus grande part masquée (son fantôme se voit). Le pointeur posé sur la partie masquée traverse vers la carte (le bouton du
 * code ne reçoit pas le clic) ; sur la partie dégagée, le bouton reçoit le clic et sa zone est
 * sélectionnée. Même caméra en classique : codes en étiquettes MapLibre, au-dessus des bâtiments.
 */
async function zonageCodes(b: Browser) {
  const { ctx, p, errors } = await open2b(b, "/carte/zonage?mode=hic", "window.__territoire?.zonage && window.__territoire.map.getLayer('zn-fill')");
  await zonageLabelsReady(p);
  let pick: { cam: object; key: string; hidden: [number, number][]; open: [number, number][] } | null = null;
  /** Élément sous le pointeur posé en `pt` : le bouton du code `key`, ou autre chose (la carte). */
  const hits = async (pt: [number, number], key: string) => {
    await p.mouse.move(pt[0], pt[1]);
    await p.waitForTimeout(700);
    return p.evaluate(([x, y, k]) => !!document.elementFromPoint(x as number, y as number)?.closest(`[data-panel="${k}"]`), [pt[0], pt[1], key] as const);
  };
  for (let k = 0; k < 36 && !pick; k++) {
    // inclinaison de 58° d'abord (codes lisibles), puis 68°
    const cam = { center: ZN_CAMERA.center, zoom: 16.8, pitch: k < 18 ? 58 : 68, bearing: (k % 18) * 20 };
    await jumpSettle(p, cam, 1500);
    await zonageLabelsReady(p);
    // une image de plus : placements et projections de la vue posée
    await p.waitForTimeout(800);
    const pts = await groundCodePoints(p);
    // la plus grande part masquée d'abord : le fantôme se voit sur la capture
    const share = (x: { hidden: unknown[]; open: unknown[] }) => x.hidden.length / (x.hidden.length + x.open.length);
    const ok = pts.filter((x) => x.hidden.length >= 4 && x.open.length >= 4).sort((a, z) => share(z) - share(a));
    // l'oracle (bâtiment dessiné sous le point) confirmé par le pointeur : sur la partie masquée, le
    // code ne reçoit pas le pointeur ; sur la partie dégagée, il le reçoit
    for (const c of ok) {
      const hid = farthestFrom(c.hidden, c.open);
      const opn = farthestFrom(c.open, c.hidden);
      if (hid && opn && !(await hits(hid, c.key)) && (await hits(opn, c.key))) {
        pick = { cam, ...c };
        break;
      }
    }
    await p.mouse.move(720, 120);
  }
  if (!pick) throw new Error("zonage : aucune vue où un bâtiment masque une partie d'un code au sol");
  await jumpSettle(p, pick.cam, 2500);
  await zonageLabelsReady(p);
  const pts = (await groundCodePoints(p)).find((x) => x.key === pick!.key) ?? pick;
  await shot(p, OUT, "zonage-codes-hic");
  const code = pick.key.slice(3);
  // chaque code au sol de la vue, au pointeur posé au milieu de son image : le bouton du code le
  // reçoit-il (dégagé), ou la carte (masqué par un bâtiment) ? L'oracle des bâtiments
  // (`queryRenderedFeatures`) ne sert qu'à proposer des points : il se trompe en vue basse.
  const centres = await p.evaluate(() => {
    const w = window as any;
    const box = w.__territoire.map.getCanvas().getBoundingClientRect();
    return [...w.__hicMap.layer.panels.values()]
      .filter((q: any) => q.key.startsWith("zn:") && q.proj && q.tex)
      .map((q: any) => {
        const [x, y] = q.proj.project(q.w / 2, q.h / 2);
        return { key: q.key as string, pt: [box.left + x, box.top + y] as [number, number], onScreen: x > 20 && x < box.width - 20 && y > 60 && y < box.height - 150 };
      });
  });
  const auMilieu: { code: string; recoitLePointeur: boolean }[] = [];
  for (const c of centres) if (c.onScreen) auMilieu.push({ code: c.key.slice(3), recoitLePointeur: await hits(c.pt, c.key) });
  await p.mouse.move(720, 120);
  // clics comptés sur le bouton du code lui-même
  await p.evaluate((k) => {
    const w = window as any;
    w.__codeClicks = 0;
    document.querySelector(`[data-panel="${k}"]`)!.addEventListener("click", () => w.__codeClicks++);
  }, pick.key);
  const probe = async (pt: [number, number] | undefined) => {
    if (!pt) return null;
    const before = await p.evaluate(() => ({ clicks: (window as any).__codeClicks, passThrough: (window as any).__occlusion?.passThrough ?? 0 }));
    await p.mouse.move(pt[0], pt[1]);
    await p.waitForTimeout(900);
    const top = await p.evaluate(([x, y]) => {
      const e = document.elementFromPoint(x, y) as HTMLElement | null;
      return e ? `${e.tagName.toLowerCase()}${e.closest("[data-panel]") ? `@${e.closest("[data-panel]")!.getAttribute("data-panel")}` : ""}` : null;
    }, pt);
    await p.mouse.click(pt[0], pt[1]);
    await p.waitForTimeout(500);
    const after = await p.evaluate(() => ({ clicks: (window as any).__codeClicks, passThrough: (window as any).__occlusion?.passThrough ?? 0, selected: (window as any).__territoire.zonage.selected() }));
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
    return { point: pt.map(Math.round), elementFromPoint: top, clicsSurLeCode: after.clicks - before.clicks, passThrough: after.passThrough - before.passThrough, zoneSelectionnee: after.selected };
  };
  const clicMasque = await probe(farthestFrom(pts.hidden, pts.open));
  const clicDegage = await probe(farthestFrom(pts.open, pts.hidden));
  const hic = {
    file: `${OUT}/zonage-codes-hic.png`,
    camera: pick.cam,
    state: await state(p),
    codes: await p.evaluate(() => (window as any).__territoire.zonage.labels()),
    codeMasque: code,
    pointsMasques: pts.hidden.length,
    pointsDegages: pts.open.length,
    pointeurAuMilieuDesCodes: auMilieu,
    clicMasque,
    clicDegage,
    occlusion: await p.evaluate(() => (window as any).__occlusion),
    errors,
  };
  await ctx.close();

  const c = await open2b(b, "/carte/zonage?mode=classic", "window.__territoire?.zonage && window.__territoire.map.getLayer('zn-fill')");
  await jumpSettle(c.p, pick.cam, 2500);
  await shot(c.p, OUT, "zonage-codes-classic");
  const classic = {
    file: `${OUT}/zonage-codes-classic.png`,
    state: await state(c.p),
    etiquettesMapLibre: await c.p.evaluate(() => (window as any).__territoire.map.queryRenderedFeatures({ layers: ["zn-codes"] }).length),
    surfacesZn: await c.p.evaluate(() => document.querySelectorAll('[data-panel^="zn:"]').length),
    // l'étiquette du même code : dessinée par-dessus le bâtiment qui masque le code en HTML-in-Canvas
    codeMasque: await c.p.evaluate((k) => {
      const map = (window as any).__territoire.map;
      const f = map.queryRenderedFeatures({ layers: ["zn-codes"] }).find((x: any) => x.properties.code === k);
      return f ? { code: k, dessinee: true } : { code: k, dessinee: false };
    }, code),
    errors: c.errors,
  };
  await c.ctx.close();
  return { hic, classic };
}

/**
 * Comparaison de deux zones (spec 5.1) : deux zones de groupes différents au centre de la caméra
 * d'arrivée, « Comparer », puis la deuxième ; en HTML-in-Canvas, les étiquettes au sol `zcmp:A` et
 * `zcmp:B`, chacune sur sa zone ; en classique, deux marqueurs DOM.
 */
async function zonageCompare(b: Browser, mode: Mode) {
  const { ctx, p, errors } = await open2b(b, `/carte/zonage?mode=${mode}`, "window.__territoire?.zonage && window.__territoire.map.getLayer('zn-fill')");
  await jumpSettle(p, ZN_CAMERA, 2000);
  if (mode === "hic") await zonageLabelsReady(p);
  const pair = await p.evaluate(() => {
    const w = window as any;
    const z = w.__territoire.zonage;
    const map = w.__territoire.map;
    const r = map.getContainer().getBoundingClientRect();
    const seen = new Map<string, string>();
    for (const f of map.queryRenderedFeatures({ layers: ["zn-fill"] })) seen.set(f.properties.code, f.properties.g);
    const ok = [...seen].filter(([c]) => {
      const [x, y] = z.point(c);
      return x > 440 && x < 940 && y > 380 && y < 640 && map.queryRenderedFeatures([x - r.left, y - r.top], { layers: ["zn-fill"] })[0]?.properties.code === c;
    });
    const a = ok.find(([, g]) => g === "RES") ?? ok[0];
    const bz = ok.find(([c, g]) => a && g !== a[1] && c !== a[0] && g !== "PEV");
    return a && bz ? [a[0], bz[0]] : null;
  });
  if (!pair) throw new Error("zonage : pas deux zones cliquables au centre de la vue");
  const [A, B] = pair;
  const clickZone = async (code: string) => {
    const [x, y] = await p.evaluate((c) => (window as any).__territoire.zonage.point(c), code);
    await p.mouse.click(x, y);
    await p.waitForTimeout(500);
  };
  await clickZone(A);
  await p.locator('[data-testid="inspector"]').getByRole("button", { name: "Comparer" }).click();
  await clickZone(B);
  await p.locator(".zn-compare").waitFor({ timeout: 5_000 });
  if (mode === "hic") await p.waitForFunction(() => ["zcmp:A", "zcmp:B"].every((k) => (window as any).__hicMap?.layer?.panels.get(k)?.tex), null, { timeout: 10_000 }).catch(() => {});
  await p.mouse.move(720, 120);
  await settle(p, 2500);
  await shot(p, OUT, `zonage-comparaison-${mode}`);
  const r = await p.evaluate(
    ([a, b, hic]) => {
      const w = window as any;
      const z = w.__territoire.zonage;
      const where = (side: "A" | "B", code: string) => {
        const [x, y] = z.point(code);
        if (hic) {
          const q = w.__territoire.hic.placementOf(`zcmp:${side}`);
          const box = w.__territoire.map.getCanvas().getBoundingClientRect();
          return q ? { ecartPx: Math.round(Math.hypot(box.left + q.x - x, box.top + q.y - y) * 10) / 10 } : null;
        }
        const el = [...document.querySelectorAll<HTMLElement>(".zn-flat")].find((e) => e.textContent?.includes(`${side} · ${code}`));
        const q = el?.getBoundingClientRect();
        return q ? { ecartPx: Math.round(Math.hypot(q.left + q.width / 2 - x, q.top + q.height / 2 - y) * 10) / 10 } : null;
      };
      return {
        compare: z.compare(),
        etiquettes: [...document.querySelectorAll<HTMLElement>('[data-panel^="zcmp:"], .zn-flat .zn-label')].map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()),
        surfaces: hic ? ["zcmp:A", "zcmp:B"].filter((k) => w.__hicMap.layer.panels.get(k)?.tex) : [],
        captures: hic ? { A: w.__territoire.hic.captures("zcmp:A"), B: w.__territoire.hic.captures("zcmp:B") } : null,
        placement: { A: where("A", a), B: where("B", b) },
        lignes: [...document.querySelectorAll<HTMLElement>(".zn-compare tbody tr")].map((tr) => (tr.textContent ?? "").replace(/\s+/g, " ").trim()).slice(0, 14),
        differences: document.querySelectorAll(".zn-compare .zn-diff").length,
      };
    },
    [A, B, mode === "hic"] as const,
  );
  const out = { file: `${OUT}/zonage-comparaison-${mode}.png`, state: await state(p), zones: [A, B], ...r, errors };
  await ctx.close();
  return out;
}

/** Près de la rue Sainte-Angèle, au nord du centre-ville : des maisons de ville. */
const EV_UNIT_NEAR: [number, number] = [-72.5445, 46.3488];

/**
 * Logement (CUBF 1000) seul à son point, avec bâtiment et année au rôle, le plus proche de
 * `EV_UNIT_NEAR` (data/evaluation/unites.json).
 */
function loneUnit(): { mat: string; at: [number, number] } {
  const d = JSON.parse(readFileSync("data/evaluation/unites.json", "utf8")) as { n: number; mat: string[]; x: number[]; y: number[]; vi: number[]; vb: number[]; an: number[]; cubf: number[] };
  const count = new Map<string, number>();
  for (let i = 0; i < d.n; i++) count.set(`${d.x[i]},${d.y[i]}`, (count.get(`${d.x[i]},${d.y[i]}`) ?? 0) + 1);
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < d.n; i++) {
    if (count.get(`${d.x[i]},${d.y[i]}`) !== 1 || !(d.vi[i] > 0) || !(d.vb[i] > 0) || !(d.an[i] > 0) || d.cubf[i] !== 1000) continue;
    const dist = Math.hypot(d.x[i] / 1e6 - EV_UNIT_NEAR[0], (d.y[i] / 1e6 - EV_UNIT_NEAR[1]) * 1.45);
    if (dist < bestD) [best, bestD] = [i, dist];
  }
  return { mat: d.mat[best], at: [d.x[best] / 1e6, d.y[best] / 1e6] };
}

/**
 * Où est posée la valeur de l'unité, par rapport à l'unité. HTML-in-Canvas : le milieu du bas de la
 * surface `ev-value:*` (placement de la dernière image) comparé à la projection du point de l'unité
 * relevé de 12 m, calculée à part avec la matrice de la même image ; et, vue du dessus, au point de
 * l'unité au sol (`point(mat)`). Classique : le milieu du bas du marqueur DOM, au point de l'unité.
 */
const valueAnchor = (p: Page, mat: string, at: [number, number], hic: boolean) =>
  p.evaluate(
    ([m, at, hic, lift]) => {
      const w = window as any;
      const map = w.__territoire.map;
      const box = map.getCanvas().getBoundingClientRect();
      const [gx, gy] = w.__territoire.evaluation.point(m) as [number, number];
      if (!hic) {
        const el = document.querySelector<HTMLElement>(".ev-pin");
        const q = el?.getBoundingClientRect();
        return q ? { sol: [Math.round(gx), Math.round(gy)], basDuMarqueur: [Math.round(q.left + q.width / 2), Math.round(q.bottom)], ecartPx: Math.round(Math.hypot(q.left + q.width / 2 - gx, q.bottom - gy) * 10) / 10 } : null;
      }
      const q = w.__hicMap.layer.panels.get(`ev-value:${m}`);
      if (!q?.proj) return null;
      const [bx, by] = q.proj.project(q.w / 2, q.h);
      // point de l'unité relevé de `lift` m, projeté par la matrice de la dernière image
      const ll = { lng: at[0], lat: at[1] };
      const x = (ll.lng + 180) / 360;
      const s = Math.sin((ll.lat * Math.PI) / 180);
      const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
      const unit = 1 / (2 * Math.PI * 6371008.8 * Math.cos((ll.lat * Math.PI) / 180));
      const M = w.__hicMap.layer.mvp as number[];
      const v = [x, y, lift * unit, 1];
      const c = [0, 1, 2, 3].map((i) => M[i] * v[0] + M[4 + i] * v[1] + M[8 + i] * v[2] + M[12 + i] * v[3]);
      const sx = ((c[0] / c[3] + 1) / 2) * box.width;
      const sy = ((1 - c[1] / c[3]) / 2) * box.height;
      return {
        sol: [Math.round(gx), Math.round(gy)],
        basDeLaSurface: [Math.round(box.left + bx), Math.round(box.top + by)],
        uniteA12m: [Math.round(box.left + sx), Math.round(box.top + sy)],
        ecartPx: Math.round(Math.hypot(bx - sx, by - sy) * 10) / 10,
        ecartAuSolPx: Math.round(Math.hypot(box.left + bx - gx, box.top + by - gy) * 10) / 10,
      };
    },
    [mat, at, hic, EV_LIFT_M] as const,
  );

/**
 * Évaluation : la valeur de l'unité sélectionnée posée sur l'unité (à 4 px près), puis le bilan d'un
 * secteur dessiné (quatre clics et un double-clic) posé dans la scène, ses nombres ceux de `sector()`.
 */
async function evaluation2b(b: Browser, mode: Mode) {
  const hic = mode === "hic";
  const { ctx, p, errors } = await open2b(b, `/carte/evaluation?mode=${mode}`, "window.__territoire?.evaluation && window.__territoire.map.getLayer('ev-units')");
  const { mat, at } = loneUnit();
  // vue du dessus, l'unité au centre : le bas de la valeur sur le point de l'unité
  await jumpSettle(p, { center: at, zoom: 17.6, pitch: 0, bearing: 0 }, 1500);
  const [ux, uy] = (await p.evaluate((m) => (window as any).__territoire.evaluation.point(m), mat)) as [number, number];
  await p.mouse.click(ux, uy);
  await p.locator('[data-testid="inspector"]').waitFor({ timeout: 5_000 });
  if (hic) await p.waitForFunction((k) => (window as any).__hicMap?.layer?.panels.get(k)?.tex, `ev-value:${mat}`, { timeout: 10_000 }).catch(() => {});
  await settle(p, 1500);
  const top = await valueAnchor(p, mat, at, hic);
  // vue en biais pour la capture : même mesure
  await jumpSettle(p, { center: at, zoom: 17.6, pitch: 55, bearing: -25, offset: [120, 60] }, 2500);
  const oblique = await valueAnchor(p, mat, at, hic);
  await p.mouse.move(720, 120);
  await shot(p, OUT, `evaluation-unite-${mode}`);
  const card = await inspectorLines(p, 24);
  const unite = {
    file: `${OUT}/evaluation-unite-${mode}.png`,
    state: await state(p),
    matricule: mat,
    selection: await p.evaluate(() => (window as any).__territoire.evaluation.selected()),
    valeurDansLaScene: await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-panel^="ev-value:"], .ev-pin .ev-tag')].map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim())),
    ancrageVueDuDessus: top,
    ancrageEnBiais: oblique,
    fiche: card,
    errors,
  };
  await p.locator('[data-testid="inspector"]').getByRole("button", { name: "Fermer la fiche" }).click();
  await p.waitForTimeout(300);

  // secteur dessiné : quatre clics, puis un double-clic au quatrième sommet
  await jumpSettle(p, EV_CAMERA, 2000);
  const corners: [number, number][] = [
    [560, 300],
    [900, 260],
    [960, 560],
    [600, 600],
  ];
  await p.getByRole("button", { name: "Dessiner un secteur" }).click();
  for (const [x, y] of corners) {
    await p.mouse.click(x, y);
    await p.waitForTimeout(350);
  }
  await p.mouse.dblclick(corners[3][0], corners[3][1]);
  await p.locator(".ev-result").waitFor({ timeout: 5_000 });
  if (hic) await p.waitForFunction(() => (window as any).__hicMap?.layer?.panels.get("ev-sector")?.tex, null, { timeout: 10_000 }).catch(() => {});
  await p.mouse.move(720, 120);
  await settle(p, 2500);
  await shot(p, OUT, `evaluation-secteur-${mode}`);
  const sector = await p.evaluate(() => (window as any).__territoire.evaluation.sector());
  const secteur = {
    file: `${OUT}/evaluation-secteur-${mode}.png`,
    state: await state(p),
    sommets: corners,
    polygone: await p.evaluate(() => (window as any).__territoire.map.getSource("ev-sector")?.serialize().data?.geometry?.coordinates?.[0] ?? null),
    sector,
    bilanDansLaScene: await p.evaluate(() => (document.querySelector('[data-panel="ev-sector"], .ev-pin .ev-sector')?.textContent ?? "").replace(/\s+/g, " ").trim()),
    capture: hic ? await p.evaluate(() => !!(window as any).__hicMap.layer.panels.get("ev-sector")?.tex) : null,
    panneau: (await p.locator(".ev-result").innerText()).split("\n").filter(Boolean).slice(0, 16),
    errors,
  };
  await ctx.close();
  return { unite, secteur };
}

/** Journée de la campagne du Centre-ville qui rince la conduite du bris (13C1949), lue dans la page. */
const breakTranche = (p: Page) =>
  p.evaluate(async () => {
    const w = window as any;
    const body = await (await fetch("/api/aqueduc/rincage")).json();
    const c = body.campaigns.find((x: any) => x.sectorId === "centre-ville");
    const seg = w.__aqueduc.net.segById.get("13C1949");
    const k = c.steps.findIndex((s: any) => s.segs.includes(seg));
    return c.tranches.findIndex(([f, t]: [number, number]) => k >= f && k < t) as number;
  });

/**
 * Rinçage planifié (spec 5.3), 13:20 : Centre-ville, la journée qui rince 13C1949, départ proposé à
 * 14:00 ; note de conflit avec le bris (« Partir à 18 h 45 »), note de saison, résumé et couverture,
 * la tranche sur la carte. Page entière : panneau et carte.
 */
async function rincagePlan2b(b: Browser, mode: Mode) {
  const { ctx, p, errors } = await open2b(b, `/carte/aqueduc?mode=${mode}`, "window.__territoire?.rincage && window.__aqueduc?.store.getState().live.t > 0", atHour(SCENARIO_DAY, "13:20"));
  await p.getByRole("button", { name: "Planifier un rinçage" }).click();
  const form = p.getByTestId("flush-form");
  await form.waitFor({ timeout: 30_000 });
  const tranche = await breakTranche(p);
  await form.getByLabel("Secteur", { exact: true }).selectOption("centre-ville");
  await form.getByLabel("Journée", { exact: true }).selectOption(String(tranche));
  await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelector(".aq-flush-notes")?.scrollIntoView({ block: "end" }));
  await p.mouse.move(1000, 120);
  await settle(p, 2500);
  await shot(p, OUT, mode === "hic" ? "rincage-plan" : "rincage-plan-classic");
  const r = {
    file: `${OUT}/${mode === "hic" ? "rincage-plan" : "rincage-plan-classic"}.png`,
    state: await state(p),
    heure: "mardi 24 nov., 13 h 20",
    journee: tranche + 1,
    depart: await form.locator('input[type="time"]').inputValue(),
    notes: await form.locator(".aq-flush-notes li").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-kind")} · ${(e.textContent ?? "").replace(/\s+/g, " ").trim()}`)),
    planifierActif: await form.getByRole("button", { name: "Planifier", exact: true }).isEnabled(),
    resume: (await p.getByTestId("flush").innerText()).split("\n").filter(Boolean).filter((l, i, a) => i >= a.indexOf("Étapes")).slice(0, 24),
    carte: await p.evaluate(() => ({ shown: (window as any).__territoire.rincage.shown(), couches: (window as any).__territoire.map.getStyle().layers.filter((l: any) => l.id.startsWith("aq-flush-")).map((l: any) => l.id) })),
    errors,
  };
  await ctx.close();
  return r;
}

/**
 * Rinçage en cours (spec 5.3, 5.5) : planifié à 08:20 pour 09:00 (Centre-ville, première journée).
 * Première étape après la première qui ferme au moins deux vannes : l'équipe part du poteau de
 * l'étape d'avant ; de t0 + 30 s, 4 s à ×60 (en route), la fiche de l'équipe la suit à l'écran
 * (positions échantillonnées, captures comptées) ; à t0 + 16 min, vannes fermées et poteau ouvert,
 * leurs étiquettes dans la scène, la fiche à jour.
 */
async function rincageCrew2b(b: Browser, mode: Mode) {
  const hic = mode === "hic";
  const { ctx, p, errors } = await open2b(b, `/carte/aqueduc?mode=${mode}`, "window.__territoire?.rincage && window.__aqueduc?.store.getState().live.t > 0", atHour(SCENARIO_DAY, "08:20"));
  await p.getByRole("button", { name: "Planifier un rinçage" }).click();
  const form = p.getByTestId("flush-form");
  await form.waitFor({ timeout: 30_000 });
  await form.getByLabel("Secteur", { exact: true }).selectOption("centre-ville");
  await p.waitForTimeout(500);
  await form.getByRole("button", { name: "Planifier", exact: true }).click();
  await p.getByTestId("flush-planned").waitFor({ timeout: 5_000 });
  const plan = await p.evaluate(() => (window as any).__territoire.store.getState().actions.findLast((a: any) => a.kind === "rincage").plan);
  const k = Math.max(1, plan.steps.findIndex((s: { valves: string[] }, i: number) => i > 0 && s.valves.length >= 2));
  const s1 = plan.steps[k];
  const CREW = "crew:rincage";
  const scene = () =>
    p.evaluate(
      ([hic, k]) => {
        const w = window as any;
        const crew = document.querySelector<HTMLElement>("[data-crew]");
        const r = crew?.getBoundingClientRect();
        const box = w.__territoire.map.getCanvas().getBoundingClientRect();
        const q = hic ? w.__territoire.hic.placementOf(k) : null;
        const pos = hic ? (q ? { x: box.left + q.x, y: box.top + q.y } : null) : r && r.width ? { x: r.left + r.width / 2, y: r.bottom } : null;
        const tags = [...document.querySelectorAll<HTMLElement>("[data-flush-tag]")].map((e) => `${e.dataset.flushTag} = ${(e.textContent ?? "").replace(/\s+/g, " ").trim()}`).sort();
        return { crew: (crew?.textContent ?? "").replace(/\s+/g, " ").trim() || null, pos, tags, captures: hic ? (w.__territoire.hic.captures(k) as number) : null };
      },
      [hic, CREW] as const,
    );
  // t0 + 30 s : en route du poteau de l'étape d'avant vers le sien
  await setClock(p, s1.t0 + 30_000);
  await p.waitForTimeout(400);
  const mid: [number, number] = [(s1.prev[0] + s1.at[0]) / 2, (s1.prev[1] + s1.at[1]) / 2];
  await jumpSettle(p, { center: mid, zoom: 17.2, pitch: 50, bearing: -20 }, 2500);
  await p.evaluate(() => {
    const st = (window as any).__territoire.store;
    const c = st.getState().clock;
    const now = Date.now();
    st.setState({ clock: { t0: c.t0 + (now - c.startedAt) * c.speed, speed: 60, startedAt: now } });
  });
  const samples = [await scene()];
  const started = Date.now();
  while (Date.now() - started < 4000) {
    await p.waitForTimeout(250);
    samples.push(await scene());
  }
  let moves = 0;
  for (let i = 1; i < samples.length; i++) {
    const [a, c] = [samples[i - 1].pos, samples[i].pos];
    if (a && c && Math.hypot(c.x - a.x, c.y - a.y) > 0.25) moves++;
  }
  const first = samples[0];
  const last = samples.at(-1)!;
  const route = {
    heures: `étape ${k + 1}, de t0 + 30 s, 4 s à ×60`,
    echantillons: samples.length,
    deplacements: moves,
    distancePx: first.pos && last.pos ? Math.round(Math.hypot(last.pos.x - first.pos.x, last.pos.y - first.pos.y)) : null,
    capturesEn4s: hic ? (last.captures ?? 0) - (first.captures ?? 0) : null,
    fiche: [first.crew, last.crew],
  };
  // t0 + 16 min : vannes fermées, poteau ouvert
  await setClock(p, s1.t0 + 16 * 60_000);
  await jumpSettle(p, { center: s1.at, zoom: 17.2, pitch: 45, bearing: 25, offset: [260, 0] }, 3000);
  await p.mouse.move(1000, 120);
  const now = await scene();
  await shot(p, OUT, `rincage-equipe-${mode}`);
  const r = {
    file: `${OUT}/rincage-equipe-${mode}.png`,
    state: await state(p),
    plan: { secteur: plan.sectorName, journee: `${plan.tranche + 1} sur ${plan.tranches}`, depart: "09:00", etape: k + 1, poteau: s1.hydrant, vannes: s1.valves },
    enRoute: route,
    aT0Plus16: { phase: await p.evaluate(() => (window as any).__territoire.rincage.active()?.phase), vannes: await p.evaluate(() => (window as any).__territoire.rincage.valves()), fiche: now.crew, etiquettes: now.tags, hote: await p.evaluate(() => (document.querySelector("[data-crew]")?.closest(".maplibregl-marker") ? "marqueur DOM" : document.querySelector("[data-crew]")?.closest("canvas") ? "canvas" : null)) },
    errors,
  };
  await ctx.close();
  return r;
}

async function lot2b(b: Browser, results: Record<string, unknown>) {
  const out: Record<string, unknown> = { deviceScaleFactor: DPR_2B };
  if (step("zonage")) {
    const codes = await zonageCodes(b);
    Object.assign(out, { zonage_codes_hic: codes.hic, zonage_codes_classic: codes.classic });
    for (const mode of ["hic", "classic"] as const) out[`zonage_comparaison_${mode}`] = await zonageCompare(b, mode);
  }
  if (step("evaluation"))
    for (const mode of ["hic", "classic"] as const) {
      const ev = await evaluation2b(b, mode);
      Object.assign(out, { [`evaluation_unite_${mode}`]: ev.unite, [`evaluation_secteur_${mode}`]: ev.secteur });
    }
  if (step("rincage"))
    for (const mode of ["hic", "classic"] as const) {
      out[`rincage_plan_${mode}`] = await rincagePlan2b(b, mode);
      out[`rincage_equipe_${mode}`] = await rincageCrew2b(b, mode);
    }
  if (Object.keys(out).length > 1) results.lot2b = out;
}

// ---------------------------------------------------------------------------------------------
// Lot 3 : rapports des directions (docs/territoire/rapport-*)

/** Heure des rapports du lot 3 : 15:00 de la journée de référence, bris isolé et rinçage planifié. */
const AT_LOT3 = atHour(SCENARIO_DAY, "15:00");
/**
 * Heure du rinçage planifié, avant celle des rapports : l'horloge y est repartie à 15:00 juste avant
 * chaque ouverture, et une décision posée après le `t0` du rapport n'y compte pas (R21).
 */
const FLUSH_LOT3 = atHour(SCENARIO_DAY, "14:50");

/** État de la figure du rapport vivant (`window.__rapports.figure()`). */
type FigureProbe = {
  status: string;
  reason?: string;
  url?: string;
  caption?: string;
  missing?: number;
  unplaced?: string[];
  labels?: { key: string; box: [number, number, number, number]; lines: string[] }[];
  hic?: { key: string; at: [number, number] | null; captures: number }[];
  width?: number;
  height?: number;
};

/**
 * Bris isolé (vannes fermées à l'étape « Isolation » du scénario : dans la coupe de la scène en
 * HTML-in-Canvas, dans la fiche en classique), puis « Explorer librement ». Rend vrai si les deux
 * vannes sont fermées.
 */
async function isolateBreak(p: Page, mode: Mode) {
  await p.getByRole("button", { name: "Lancer le scénario de bris" }).click();
  await p.locator("[data-testid=story]").waitFor({ timeout: 5_000 });
  await p.getByRole("button", { name: "Étape suivante", exact: true }).click();
  await p.waitForTimeout(1800);
  await p.evaluate(() => new Promise((r) => ((window as any).__aqueduc.map.loaded() && !(window as any).__aqueduc.map.isMoving() ? r(null) : (window as any).__aqueduc.map.once("idle", r))));
  if (mode === "classic") {
    const valves = p.locator("[data-testid=inspector] .aq-cut-card button");
    await valves.first().waitFor({ timeout: 8_000 });
    await valves.nth(0).click();
    await valves.nth(1).click();
  } else {
    await p.waitForFunction(() => {
      const q = (window as any).__hicMap?.layer?.panels.get("cut:13C1949");
      return q && q.tex && q.proj && q.visible !== null;
    }, null, { timeout: 15_000 });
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
  const closed = await p.waitForFunction(() => (window as any).__aqueduc.store.getState().scenario.valvesClosed, null, { timeout: 12_000 }).then(() => true, () => false);
  await p.getByRole("button", { name: "Explorer librement" }).click();
  return closed;
}

/** Ouvre un rapport sans rechargement, l'horloge épinglée à 15:00 juste avant : « Rapports » dans la barre, puis sa carte. */
async function openReport(p: Page, d: DirectionId) {
  await setClock(p, AT_LOT3);
  await p.locator(".aq-app .aq-bar").getByRole("link", { name: "Rapports", exact: true }).click({ timeout: 10_000 });
  await p.waitForFunction(() => (window as any).__rapports?.state().direction === "index" && document.querySelector(".rp-screen .rp-card"), null, { timeout: 10_000 });
  await p.locator(".rp-screen .rp-card a", { hasText: DIRECTIONS[d].title }).click({ timeout: 10_000 });
  await p.waitForFunction((d) => (window as any).__rapports?.state().direction === d && document.querySelector(".rp-screen h1"), d, { timeout: 10_000 });
  // les tableaux des secteurs viennent de /api/rapports/aqueduc
  if (d === "travaux-publics") await p.waitForFunction(() => document.querySelectorAll('.rp-screen [data-table="secteurs-aqueduc"] tbody tr').length === 10, null, { timeout: 15_000 });
}

/** Figure prête (ou en échec), au plus 15 s : son état. */
async function reportFigure(p: Page): Promise<FigureProbe> {
  await p
    .waitForFunction(() => {
      const f = (window as any).__rapports?.figure();
      return f && (f.status === "failed" || (f.status === "ready" && f.width > 0));
    }, null, { timeout: 15_000, polling: 100 })
    .catch(() => {});
  return p.evaluate(() => (window as any).__rapports.figure() as FigureProbe);
}

/**
 * Bande et intérieur de chaque boîte d'étiquette dans l'image de la figure (px de l'image : 2 × px
 * CSS) : la bande gauche #1f3a5f (à 30 près) et l'intérieur blanc (à 20 près), aux positions
 * disposées par `layoutLabels`, dans les deux modes (smoke `figureReady`).
 */
async function stripeChecks(p: Page, f: FigureProbe) {
  const labels = f.labels ?? [];
  const pts = labels.flatMap((l): [number, number][] => {
    const [x, y, w, h] = l.box;
    return [
      [2 * (x + 2), 2 * (y + h / 2)],
      [2 * (x + w - 5), 2 * (y + h - 5)],
    ];
  });
  const px = await p.evaluate(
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
    { url: f.url!, pts },
  );
  const near = (v: number[], rgb: number[], tol: number) => rgb.every((c, i) => Math.abs(v[i] - c) <= tol);
  const defauts = labels.filter((_, i) => !near(px[2 * i], [0x1f, 0x3a, 0x5f], 30) || !near(px[2 * i + 1], [255, 255, 255], 20)).map((l) => l.key);
  return { boites: labels.length, conformes: labels.length - defauts.length, defauts };
}

/**
 * PDF du rapport affiché (`page.pdf`, `preferCSSPageSize`), lu par poppler : `pdfinfo` (format et
 * pages), le pied « Démo non officielle — données ouvertes et simulations · <période> » sur chaque
 * page (`pdftotext`), puis sur l'image de chaque page rien d'autre que lui dans sa bande (F19 : un
 * pied posé sur le texte s'extrairait quand même, d'où l'image), et la page de l'image 1600 × 900.
 */
async function reportPdf(p: Page, file: string, period: string) {
  writeFileSync(file, await p.pdf({ preferCSSPageSize: true }));
  const info = execFileSync("pdfinfo", [file], { encoding: "utf8" });
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1] ?? 0);
  const foot = `${NON_OFFICIAL_LINE} · ${period}`;
  const texts = pdfTexts(file, pages).map((t) => t.replace(/\s+/g, " "));
  const dir = mkdtempSync(path.join(os.tmpdir(), "rapport-pages-"));
  try {
    const bande = footerClear(file, dir, pages);
    return {
      pdfinfo: /^Page size:.*$/m.exec(info)?.[0] ?? "",
      pages,
      piedParPage: texts.map((t) => t.includes(foot)),
      bandeDuPied: bande.map((x) => x || "seul dans sa bande"),
      figureEnPage: figurePages(file),
      page1: texts[0]?.trim().slice(0, 600) ?? "",
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Chaque tableau du rapport par son bouton « CSV » : nom du fichier, première ligne, nombre de lignes ; `keep` garde celui du tableau nommé. */
async function reportCsvs(p: Page, keep: { slug: string; file: string } | null) {
  const out: { tableau: string; fichier: string; premiereLigne: string; lignes: number; crlf: boolean; bom: boolean }[] = [];
  for (const slug of await p.locator(".rp-screen [data-table]").evaluateAll((els) => els.map((e) => e.getAttribute("data-table")!))) {
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10_000 }), p.locator(`.rp-screen [data-table="${slug}"] button`, { hasText: "CSV" }).click()]);
    const text = readFileSync((await dl.path())!, "utf8");
    if (keep?.slug === slug) await dl.saveAs(keep.file);
    const lines = text.split("\r\n").filter((l) => l.length > 0);
    out.push({ tableau: slug, fichier: dl.suggestedFilename(), premiereLigne: lines[0].replace(/^\uFEFF/, ""), lignes: lines.length, crlf: text.endsWith("\r\n") && !/[^\r]\n/.test(text), bom: text.startsWith("\uFEFF") });
  }
  return out;
}

/**
 * Rapports (spec 5.8), dans un mode, à une densité de 2 : horloge à 15:00 de la journée de référence,
 * le bris isolé (vannes fermées à l'étape « Isolation ») et un rinçage du Centre-ville planifié à
 * 14:50. Puis, l'un après l'autre sans rechargement, les quatre rapports par « Rapports » dans la
 * barre : figure prise dans la scène (état, taille, légende, bandes des boîtes), capture de l'écran
 * défilé jusqu'à la figure (`rapport-<direction>-<mode>.png`), PDF lu par poppler (format, pages, pied
 * sur chaque page et seul dans sa bande), CSV de chaque tableau. En HTML-in-Canvas, le PDF des
 * Travaux publics (et sa page 1 en PNG) et le CSV des secteurs de l'aqueduc sont gardés.
 */
async function rapports3(b: Browser, mode: Mode) {
  const { ctx, p, errors } = await open2b(b, `/carte/aqueduc?mode=${mode}`, `window.__territoire?.rincage && window.__aqueduc?.store.getState().live.t > 0${mode === "hic" ? " && window.__hicMap?.layer" : ""}`, AT_LOT3, { acceptDownloads: true });
  const isolee = await isolateBreak(p, mode);
  await setClock(p, FLUSH_LOT3);
  const toggle = p.getByRole("button", { name: "Planifier un rinçage" });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  const form = p.getByTestId("flush-form");
  await form.waitFor({ timeout: 30_000 });
  await form.getByLabel("Secteur", { exact: true }).selectOption("centre-ville");
  await p.waitForTimeout(500);
  await form.getByRole("button", { name: "Planifier", exact: true }).click();
  await p.getByTestId("flush-planned").waitFor({ timeout: 5_000 });
  const actions = await p.evaluate(() => ((window as any).__territoire.store.getState().actions as { kind: string; at: number }[]).map((a) => ({ kind: a.kind, at: a.at })));
  const tmp = mkdtempSync(path.join(os.tmpdir(), "rapports-pdf-"));
  const out: Record<string, unknown> = {
    heure: "mardi 24 nov. 2026, 15 h 00",
    decisions: actions.map((a) => `${a.kind} à ${hourLabel(a.at)}`),
    vannesFermees: isolee,
  };
  try {
    for (const d of DIRECTION_IDS) {
      await openReport(p, d);
      const f = await reportFigure(p);
      const head = await p.evaluate(() => ({
        titre: document.querySelector(".rp-screen h1")?.textContent ?? "",
        periode: document.querySelector(".rp-screen .rp-period")?.textContent ?? "",
        meta: [...document.querySelectorAll(".rp-screen .rp-meta > span")].map((e) => e.textContent ?? "").join(" · "),
        chiffres: [...document.querySelectorAll(".rp-screen .rp-key")].map((k) => ({ label: k.querySelector("dt")?.textContent ?? "", valeur: k.querySelector(".rp-value")?.textContent ?? "", nature: k.querySelector(".rp-nature")?.textContent ?? "" })),
        journal: [...document.querySelectorAll(".rp-screen .rp-journal li")].map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()),
        alertes: document.querySelectorAll(".rp-screen .rp-alerts li").length,
        legende: [...document.querySelectorAll(".rp-screen .rp-figure .rp-legend")].map((e) => e.textContent ?? ""),
        limites: [...document.querySelectorAll(".rp-screen .rp-limits li")].map((e) => e.textContent ?? ""),
      }));
      const coupees = await cutLines(p, f.labels ?? []);
      const figure = {
        statut: f.status,
        ...(f.reason ? { raison: f.reason } : {}),
        taille: f.width && f.height ? `${f.width} × ${f.height}` : null,
        legende: f.caption ?? null,
        etiquettes: f.labels?.length ?? 0,
        absentes: f.missing ?? 0,
        nonPlacees: f.unplaced ?? [],
        bandes: f.status === "ready" ? await stripeChecks(p, f) : null,
        surfacesHic: mode === "hic" ? { surfaces: f.hic?.length ?? 0, capturesParSurface: [...new Set((f.hic ?? []).map((h) => h.captures))] } : null,
        // lignes plus larges que leur boîte (finies par « … » dans l'image), chevauchements de boîtes
        lignesCoupees: coupees.map(cutText),
        chevauchements: boxOverlaps(f.labels ?? []),
        centreVille: d === "travaux-publics" ? (f.labels?.find((l) => l.key === "secteur:centre-ville")?.lines ?? null) : undefined,
      };
      // l'écran, défilé jusqu'à la figure : titre « Figure », image, légende, début des tableaux
      await p.evaluate(() => {
        const s = document.querySelector<HTMLElement>(".rp-screen")!;
        const fig = s.querySelector<HTMLElement>(".rp-figure")!;
        s.scrollTop += fig.getBoundingClientRect().top - s.getBoundingClientRect().top - 16;
      });
      await p.mouse.move(1430, 400);
      await p.waitForTimeout(400);
      const name = `rapport-${d}-${mode}`;
      await shot(p, OUT, name);
      const keepTp = mode === "hic" && d === "travaux-publics";
      const pdf = await reportPdf(p, keepTp ? `${OUT}/rapport-travaux-publics.pdf` : path.join(tmp, `${name}.pdf`), head.periode);
      if (keepTp) execFileSync("pdftoppm", ["-png", "-r", "110", "-f", "1", "-l", "1", "-singlefile", `${OUT}/rapport-travaux-publics.pdf`, `${OUT}/rapport-travaux-publics-p1`]);
      const csv = await reportCsvs(p, keepTp ? { slug: "secteurs-aqueduc", file: `${OUT}/rapport-travaux-publics-secteurs-aqueduc.csv` } : null);
      lot3Checks(`${d} (${mode})`, d, figure, coupees, pdf, csv);
      out[d.replace(/-/g, "_")] = {
        file: `${OUT}/${name}.png`,
        ...head,
        figure,
        pdf: { ...(keepTp ? { file: `${OUT}/rapport-travaux-publics.pdf`, page1: `${OUT}/rapport-travaux-publics-p1.png` } : {}), ...pdf },
        csv: keepTp ? csv.map((c) => (c.tableau === "secteurs-aqueduc" ? { ...c, file: `${OUT}/rapport-travaux-publics-secteurs-aqueduc.csv` } : c)) : csv,
      };
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  out.state = await state(p);
  out.errors = errors;
  if (!isolee) lot3Failures.push(`${mode} : vannes du bris non fermées`);
  if (errors.length) lot3Failures.push(`${mode} : erreurs de la page : ${errors.join(" | ")}`);
  await ctx.close();
  return out;
}

/** Vérifications du lot 3 en échec (figure, bandes, surfaces, PDF, CSV, erreurs) : dites à la fin, et le script sort en erreur. */
const lot3Failures: string[] = [];

/** Relève ce qui ne va pas dans un rapport du lot 3 (les valeurs viennent de `rapports3`). */
function lot3Checks(
  name: string,
  d: DirectionId,
  figure: { statut: string; taille: string | null; etiquettes: number; absentes: number; nonPlacees: string[]; bandes: { boites: number; defauts: string[] } | null; surfacesHic: { surfaces: number; capturesParSurface: number[] } | null; centreVille?: string[] | null },
  coupees: CutLine[],
  pdf: { pdfinfo: string; pages: number; piedParPage: boolean[]; bandeDuPied: string[]; figureEnPage: number[] },
  csv: { tableau: string; lignes: number; crlf: boolean; bom: boolean }[],
) {
  const fail = (what: string) => lot3Failures.push(`${name} : ${what}`);
  if (figure.statut !== "ready" || figure.taille !== "1600 × 900") fail(`figure ${figure.statut}, ${figure.taille ?? "sans taille"}`);
  if (figure.absentes) fail(`${figure.absentes} inscription(s) absente(s) de l'image`);
  if (figure.nonPlacees.length) fail(`inscription(s) non placée(s) : ${figure.nonPlacees.join(", ")}`);
  if (figure.bandes && figure.bandes.defauts.length) fail(`bande ou intérieur hors couleur : ${figure.bandes.defauts.join(", ")}`);
  if (figure.surfacesHic && (figure.surfacesHic.surfaces !== figure.etiquettes || figure.surfacesHic.capturesParSurface.join() !== "1")) fail(`surfaces ${figure.surfacesHic.surfaces} pour ${figure.etiquettes} étiquettes, captures ${figure.surfacesHic.capturesParSurface.join("/")}`);
  // R24 : aucune ligne après un titre coupée (état, chiffres, nature) ; un titre trop long finit par
  // « … » (limite dite dans « À propos », relevée dans lignesCoupees) ; le Centre-ville en 4 lignes entières
  const cut = coupees.filter((c) => c.line > 0 || c.key === "secteur:centre-ville");
  if (cut.length) fail(`ligne(s) coupée(s) : ${cut.map(cutText).join(" ; ")}`);
  if (d === "travaux-publics" && figure.centreVille?.length !== 4) fail(`Centre-ville en ${figure.centreVille?.length ?? 0} ligne(s) : ${JSON.stringify(figure.centreVille)}`);
  if (!/612 x 792 pts \(letter\)/.test(pdf.pdfinfo)) fail(`PDF hors lettre US : ${pdf.pdfinfo}`);
  if (!pdf.pages || pdf.piedParPage.some((x) => !x)) fail(`pied absent : ${JSON.stringify(pdf.piedParPage)}`);
  const bande = pdf.bandeDuPied.filter((x) => x !== "seul dans sa bande");
  if (bande.length) fail(`bande du pied occupée : ${bande.join(" ; ")}`);
  if (figure.statut === "ready" && !pdf.figureEnPage.length) fail("image de la figure absente du PDF");
  for (const c of csv) if (!c.bom || !c.crlf || c.lignes < 2) fail(`CSV ${c.tableau} : BOM ${c.bom}, CRLF ${c.crlf}, ${c.lignes} lignes`);
}

async function lot3(b: Browser, results: Record<string, unknown>) {
  if (!step("lot3")) return;
  if (!POPPLER) throw new Error("preuves du lot 3 : poppler (pdftotext, pdftoppm, pdfimages, pdfinfo) est requis");
  const out: Record<string, unknown> = { deviceScaleFactor: DPR_2B, heure: "15:00", scene: "bris isolé à l'étape « Isolation » du scénario, rinçage du Centre-ville planifié à 14:50" };
  for (const mode of ["hic", "classic"] as const) out[mode] = await rapports3(b, mode);
  results.lot3 = out;
  for (const f of lot3Failures) console.log(`ÉCHEC  lot 3, ${f}`);
  console.log(lot3Failures.length ? `lot 3 : ${lot3Failures.length} vérification(s) en échec` : "lot 3 : toutes les vérifications passent");
}

async function territoire(b: Browser, ctx: BrowserContext, results: Record<string, unknown>) {
  mkdirSync(OUT, { recursive: true });
  if (step("accueil")) results.accueil = await home(b);
  if (step("aqueduc")) results.aqueduc_hic = await aqueducHic(ctx);
  if (step("deneigement")) {
    const dn = await deneigementHic(ctx);
    results.deneigement_2330_hic = dn.night;
    results.fiche_zone_a = dn.inspector;
  }
  if (step("bascule")) {
    const sw = await envSwitch(ctx);
    results.bascule = sw;
    results.sameMapAcrossEnvs = sw.sameMap;
  }
  // `STEPS=collecte` : les quatre séries ; `STEPS=collecte-masque` (direct, masque, optim, bacs) : une seule
  const cl = (part: string) => step("collecte") || step(`collecte-${part}`);
  const collecte: Record<string, unknown> = {};
  if (cl("direct")) {
    const live = await collecteLive(ctx);
    Object.assign(collecte, { direct_1000_hic: live.live, fiche_tournee: live.card });
  }
  if (cl("masque")) {
    const masked = await collecteMasked(ctx);
    Object.assign(collecte, { masque_hic: masked.hic, masque_classic: masked.classic });
  }
  if (cl("optim")) {
    const opt = await collecteOptim(ctx);
    Object.assign(collecte, { optimiseur: opt.optim, fantome: opt.ghost });
  }
  if (cl("bacs")) {
    const bins = await collecteBins(ctx);
    Object.assign(collecte, { bacs: bins.bins, lenteurs: bins.slow });
  }
  if (Object.keys(collecte).length) results.collecte = collecte;
  await lot2b(b, results);
  await lot3(b, results);
  if (step("visite")) results.visite = await visit(b, ctx);
  // après la vidéo : le bandeau propose le fichier publié
  if (step("sans-api")) results.sans_api = await withoutApi();
}

// ---------------------------------------------------------------------------------------------
// Preuves détaillées de l'environnement Aqueduc (docs/aqueduc)

/**
 * Centre-ville vu du nord-nord-est, bas sur l'horizon : des bâtiments passent devant son marquage au
 * sol et une tour coupe l'étiquette du capteur P-01 (vérifié à l'œil, 1440 × 860).
 */
const CAM_OCCLUSION = { center: [-72.543, 46.344], zoom: 17.3, pitch: 70, bearing: 200 };
/** Vue large inclinée : marquages de secteurs posés au sol, en perspective. */
const CAM_GROUND = { center: [-72.548, 46.348], zoom: 15.0, pitch: 60, bearing: -25 };

async function openAq(ctx: BrowserContext, mode: Mode, cam?: object) {
  const { p, errors } = await newPage(ctx);
  await p.goto(`${BASE}/carte/aqueduc?mode=${mode}`);
  await p.waitForFunction(() => (window as any).__aqueduc?.store.getState().live.t > 0, null, { timeout: 60_000 });
  await pinAqueduc(p, AT.noon);
  if (mode === "hic") await p.waitForFunction(() => (window as any).__hicMap?.layer, null, { timeout: 20_000 });
  if (cam) await p.evaluate((c) => (window as any).__aqueduc.map.jumpTo(c), cam as never);
  await settle(p);
  return { p, errors };
}

/** Points d'un glyphe opaque du marquage du Centre-ville, masqué / dégagé par les bâtiments (méthode du smoke). */
async function glyphPoints(p: Page) {
  return p.evaluate(() => {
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
    for (let v = 3; v < q.h - 3; v += 2)
      for (let u = 3; u < q.w - 3; u += 2) {
        let full = true;
        for (let dv = -2; dv <= 2 && full; dv++)
          for (let du = -2; du <= 2 && full; du++) full = px[(Math.round((v + dv) * scale) * tw + Math.round((u + du) * scale)) * 4 + 3] >= 200;
        if (!full) continue;
        const [x, y] = q.proj.project(u, v);
        if (x < 20 || x > box.width - 20 || y < 40 || y > box.height - 150) continue;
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
    return { hidden, open };
  });
}

async function clickAt(p: Page, pt: { x: number; y: number }) {
  const before = await p.evaluate(() => ({ passThrough: 0, queries: 0, ...(window as any).__occlusion }));
  await p.mouse.move(pt.x, pt.y);
  await p.waitForTimeout(900);
  const top = await p.evaluate(({ x, y }) => {
    const e = document.elementFromPoint(x, y);
    return e ? `${e.tagName.toLowerCase()}${(e as HTMLElement).closest?.("[data-panel]") ? `@${(e as HTMLElement).closest("[data-panel]")!.getAttribute("data-panel")}` : ""}` : null;
  }, pt);
  await p.mouse.click(pt.x, pt.y);
  await p.waitForTimeout(400);
  const r = await p.evaluate((b) => {
    const w = window as any;
    return { passThrough: (w.__occlusion?.passThrough ?? 0) - b.passThrough, queries: (w.__occlusion?.queries ?? 0) - b.queries, selection: w.__aqueduc.store.getState().selection };
  }, before);
  await p.keyboard.press("Escape");
  await p.evaluate(() => (window as any).__aqueduc.store.setState({ selection: null }));
  return { point: pt, elementFromPoint: top, ...r };
}

/** Tab depuis le haut de la page jusqu'à une étiquette de capteur ; Entrée ouvre sa fiche. */
async function keyboardFocus(p: Page, mode: Mode) {
  // départ du haut du document, sans clic (un clic sur la carte sélectionnerait une conduite)
  await p.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    (window as any).__aqueduc.store.setState({ selection: null });
  });
  for (let i = 1; i <= 80; i++) {
    await p.keyboard.press("Tab");
    const f = await p.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return a?.dataset.sensor ? { sensor: a.dataset.sensor, inCanvas: !!a.closest("canvas"), label: a.getAttribute("aria-label") } : null;
    });
    if (f) {
      await p.waitForTimeout(1200);
      if (mode === "hic") await shot(p, OUT_AQ, "focus-hic");
      await p.keyboard.press("Enter");
      const insp = await p.locator("[data-testid=inspector]").innerText({ timeout: 5_000 }).catch(() => "");
      await p.keyboard.press("Escape");
      return { tabs: i, ...f, enterOpensInspector: insp.includes(f.sensor), inspector: insp.split("\n").slice(0, 3).join(" · ") };
    }
  }
  return { tabs: null };
}

/** Export vidéo du scénario de bris (bouton « Exporter la vidéo » du récit) et image à 5 s. */
async function exportVideo(ctx: BrowserContext, mode: Mode) {
  const { p, errors } = await openAq(ctx, mode);
  await p.evaluate(() => (window as any).__aqueduc.play("rapport"));
  await p.waitForTimeout(2500);
  await settle(p, 1500);
  const t = Date.now();
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60_000 }), p.getByRole("button", { name: "Exporter la vidéo" }).click()]);
  const file = `${OUT_AQ}/video-${mode}.webm`;
  await dl.saveAs(file);
  await p.waitForFunction(() => /Vidéo enregistrée/.test(document.querySelector(".aq-story-export .aq-note")?.textContent ?? ""), null, { timeout: 10_000 }).catch(() => {});
  const msg = await p.locator(".aq-story-export .aq-note").innerText().catch(() => "");
  const r: Record<string, unknown> = { file, octets: statSync(file).size, message: msg, wallMs: Date.now() - t, errors };
  const v = probe(file);
  r.ffprobe = { stream: `${v.codec},${v.width},${v.height}`, frames: v.frames, lastFrameS: v.lastFrameS };
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "5", "-i", file, "-frames:v", "1", `${OUT_AQ}/video-${mode}-image-5s.png`]);
  r.image5s = `${OUT_AQ}/video-${mode}-image-5s.png`;
  await p.close();
  return r;
}

async function aqueduc(ctx: BrowserContext, results: Record<string, unknown>) {
  mkdirSync(OUT_AQ, { recursive: true });
  const stateAq = (p: Page) =>
    p.evaluate(() => {
      const s = (window as any).__aqueduc.territoire.getState();
      return { mode: s.mode, api: s.api, fallback: s.fallback };
    });

  // 1. occlusion : même caméra ; en HTML-in-Canvas les bâtiments masquent le marquage au sol et les
  // étiquettes, en classique les étiquettes DOM restent au premier plan
  for (const mode of ["classic", "hic"] as const) {
    const { p, errors } = await openAq(ctx, mode, CAM_OCCLUSION);
    await shot(p, OUT_AQ, `occlusion-${mode}`);
    const r: Record<string, unknown> = { state: await stateAq(p), camera: CAM_OCCLUSION };
    if (mode === "hic") {
      // 2. clic sur la partie masquée d'un marquage : traverse vers la carte ; témoin dégagé : sélectionne
      const g = await glyphPoints(p);
      r.glyphes = g;
      if (g?.hidden) r.clicMasque = await clickAt(p, g.hidden);
      if (g?.open) r.clicDegage = await clickAt(p, g.open);
    } else {
      // l'étiquette DOM du Centre-ville reçoit le clic même là où un bâtiment se dresse devant le lieu
      const pt = await p.evaluate(() => {
        const el = [...document.querySelectorAll<HTMLElement>(".aq-flat-sector")].find((e) => /centre-ville/i.test(e.textContent ?? ""));
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const { map } = (window as any).__aqueduc;
        const box = map.getCanvas().getBoundingClientRect();
        const x = b.left + b.width / 2;
        const y = b.top + b.height / 2;
        return { x, y, building: map.queryRenderedFeatures([x - box.left, y - box.top], { layers: ["building-3d"] }).length > 0 };
      });
      r.etiquetteCentreVille = pt;
      if (pt) r.clic = await clickAt(p, pt);
    }
    r.errors = errors;
    results[`occlusion_${mode}`] = r;
    await p.close();
  }

  // 3. marquages au sol, en perspective
  {
    const { p } = await openAq(ctx, "hic", CAM_GROUND);
    await shot(p, OUT_AQ, "sol-hic");
    results.sol_hic = { state: await stateAq(p), surfaces: await p.evaluate(() => [...(window as any).__hicMap.layer.panels.keys()]) };
    await p.close();
  }

  // 4. coupe sous la rue (étape d'isolation), vannes ouvertes
  {
    const { p, errors } = await openAq(ctx, "hic");
    await p.evaluate(() => (window as any).__aqueduc.play("isolation"));
    await p.waitForTimeout(2200);
    await p.waitForFunction(() => (window as any).__hicMap.layer.panels.get("cut:13C1949")?.tex, null, { timeout: 20_000 }).catch(() => {});
    await settle(p, 3000);
    await shot(p, OUT_AQ, "coupe-hic");
    results.coupe_hic = {
      state: await stateAq(p),
      cut: await p.evaluate(() => !!(window as any).__hicMap.layer.panels.get("cut:13C1949")?.tex),
      valves: await p.evaluate(() => [...document.querySelectorAll('[data-panel="cut:13C1949"] button.aq-valve')].map((e) => e.textContent)),
      errors,
    };
    await p.close();
  }

  // 5. vue souterraine sur le tronçon du scénario
  {
    const { p, errors } = await openAq(ctx, "hic");
    await p.evaluate(() => {
      const { map, net, store } = (window as any).__aqueduc;
      const c = net.data.segments.features[net.segById.get("13C1949")].geometry.coordinates;
      map.jumpTo({ center: c[Math.floor(c.length / 2)], zoom: 17.2, pitch: 62, bearing: -25 });
      store.setState({ underground: true });
    });
    await p.waitForFunction(() => (window as any).__aqueduc.tubes?.stats.instances > 0, null, { timeout: 20_000 }).catch(() => {});
    await settle(p, 3000);
    await shot(p, OUT_AQ, "souterrain-hic");
    results.souterrain_hic = { state: await stateAq(p), instances: await p.evaluate(() => (window as any).__aqueduc.tubes.stats.instances), errors };
    await p.close();
  }

  // 6. arbre d'accessibilité et focus au clavier, dans les deux modes (vue d'ouverture)
  for (const mode of ["classic", "hic"] as const) {
    const { p } = await openAq(ctx, mode);
    const aria = await p.locator("body").ariaSnapshot();
    // capteurs et secteurs listés à part : une coupe commune laissait tomber les secteurs
    const lines = aria.split("\n").map((l) => l.trim()).filter((l) => /^- '?button/.test(l));
    results[`aria_${mode}`] = {
      capteurs: lines.filter((l) => /(pression|débit|réservoir|point de mesure).*\(simulation\)/i.test(l)).slice(0, 8),
      secteurs: lines.filter((l) => /Secteur .*\(simulé\)/.test(l)),
    };
    results[`focus_${mode}`] = await keyboardFocus(p, mode);
    await p.close();
  }

  // 7. export vidéo de la séquence (10 s) et image à 5 s : marquages dans le cadre en HTML-in-Canvas seulement
  for (const mode of ["classic", "hic"] as const) results[`video_${mode}`] = await exportVideo(ctx, mode);
}

// ---------------------------------------------------------------------------------------------

async function main() {
  const ctx = await chromium.launchPersistentContext(PROFILE, { args: FLAGS, viewport: VIEW, deviceScaleFactor: 1, acceptDownloads: true, colorScheme: "light" });
  // contextes neufs (accueil, vidéo de l'accueil) : un navigateur à part, mêmes drapeaux
  const b = await chromium.launch({ args: FLAGS });
  const p = await ctx.newPage();
  const webgl = String(await p.evaluate(`(() => { const gl = document.createElement("canvas").getContext("webgl2"); const e = gl && gl.getExtension("WEBGL_debug_renderer_info"); return gl ? (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : "aucun WebGL2"; })()`));
  const env = environment(webgl, b.version());
  await p.close();
  const written: string[] = [];
  try {
    if (run("territoire")) {
      const results: Record<string, unknown> = { environment: env };
      await territoire(b, ctx, results);
      if (!STEPS) writeFileSync(`${OUT}/proofs.json`, JSON.stringify(results, null, 2) + "\n"), written.push(`${OUT}/proofs.json`);
      else {
        // preuves des lots 2b et 3 relancées seules : remplacées dans proofs.json (les autres sections
        // restent telles quelles), pour que le relevé et les images viennent du même lancement
        const file = `${OUT}/proofs.json`;
        const prev = JSON.parse(readFileSync(file, "utf8")) as Record<string, Record<string, unknown> | undefined>;
        const { date, browser, webgl, gpu, cpu } = env;
        const redone = (["lot2b", "lot3"] as const).filter((k) => results[k]);
        for (const k of redone) prev[k] = { ...prev[k], ...(results[k] as Record<string, unknown>), reprise: { etapes: STEPS, date, browser, webgl, gpu, cpu } };
        if (redone.length) {
          writeFileSync(file, JSON.stringify(prev, null, 2) + "\n");
          written.push(`${file} (${redone.join(", ")} : ${STEPS.join(", ")})`);
        }
      }
      console.log(JSON.stringify(results, null, 2));
    }
    if (run("aqueduc") && !STEPS) {
      const results: Record<string, unknown> = { environment: env };
      await aqueduc(ctx, results);
      writeFileSync(`${OUT_AQ}/proofs.json`, JSON.stringify(results, null, 2) + "\n");
      written.push(`${OUT_AQ}/proofs.json`);
      console.log(JSON.stringify(results, null, 2));
    }
  } finally {
    await ctx.close();
    await b.close();
  }
  console.log(written.length ? `Écrit : ${written.join(", ")}` : "proofs.json non réécrit (STEPS hors des lots 2b et 3)");
  // preuves écrites pour qu'on voie l'échec, mais le script sort en erreur : ne pas les garder
  if (lot3Failures.length) {
    console.error(`${lot3Failures.length} vérification(s) du lot 3 en échec (voir les lignes ÉCHEC) : preuves à ne pas garder`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
