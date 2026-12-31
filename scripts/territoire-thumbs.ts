/**
 * Vignettes des environnements (accueil, sélecteur) : vraies captures de la scène 3D, sans
 * l'interface, écrites dans public/territoire/mini-{env}.webp (voir src/lib/territoire/thumbs.ts).
 *
 *   npm run build && npx next start -p 3300 &
 *   BASE_URL=http://localhost:3300 npm run thumbs:territoire
 *   ONLY=zonage,evaluation : seulement ces vignettes (mise au point).
 *
 * - Aqueduc : caméra de départ en mode HTML-in-Canvas, horloge épinglée à 12:00 de la journée de
 *   référence (secteurs et étiquettes de capteurs dessinés dans la scène).
 * - Déneigement : 23:30, décision par défaut (les trois zones en vigueur), feux allumés, capturés dans
 *   la phase haute du clignotement.
 * - Collecte : 10:00 de la journée de référence en mode HTML-in-Canvas, au cadrage des secteurs du jour :
 *   rues du jour par état, camions en tournée et leurs fiches dans la scène (fiches capturées). La carte
 *   se redessine sans cesse (fiches mobiles) : on attend un délai fixe plutôt que l'événement `idle`.
 * - Zonage : caméra d'arrivée (centre-ville, zoom 16, inclinaison 50°) en mode HTML-in-Canvas, zones
 *   colorées par groupe d'usage et codes de zone posés au sol, tous capturés.
 * - Évaluation : les unités du rôle colorées par la valeur au m² de terrain (coloration par défaut),
 *   vue du dessus de part et d'autre de la rivière Saint-Maurice (`EVALUATION_THUMB`), plus près que
 *   la caméra d'arrivée (toute la ville).
 *
 * L'horloge est épinglée par `window.__territoire.store` ; la barre, le panneau, le sélecteur, la frise
 * et les commandes de la carte sont masqués pendant la capture. Fenêtre de 1440 × 600 à une densité de
 * 2 (capture de 2880 × 1200), réduite à 1152 × 480 (2× la vignette de l'accueil) et encodée en WebP par
 * le Chromium de Playwright, qualité abaissée jusqu'à passer sous 120 Ko. Aucune dépendance de plus.
 * Environnement sans GPU (SwiftShader).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, type Browser, type Page } from "playwright";
import { SCENARIO_DAY } from "../src/lib/aqueduc/scenario";
import { atHour } from "../src/lib/territoire/day";
import type { EnvId } from "../src/lib/territoire/envs";
import { THUMBS } from "../src/lib/territoire/thumbs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const OUT = new URL("../public/territoire/", import.meta.url);
const VIEW = { width: 1440, height: 600 };
const MAX_BYTES = 120 * 1024;
/** Densité des captures : réduites ensuite à la taille du fichier, plus nettes qu'à 1. */
const DPR = 2;

/** Interface masquée : seule la carte reste (la carte se redimensionne seule). */
const HIDE_SHELL = `
  .aq-bar, .aq-noapi, .tr-envpanel, .tr-switcher, .aq-timeline, .aq-inspector, .aq-story, .aq-perf,
  .aq-loading, .maplibregl-control-container, nextjs-portal { display: none !important; }
`;

/** Évaluation : de part et d'autre de la rivière Saint-Maurice, campagne comprise, vu du dessus. */
const EVALUATION_THUMB = { center: [-72.585, 46.352] as [number, number], zoom: 12.2, pitch: 0, bearing: 0 };

async function setClock(p: Page, at: number) {
  await p.waitForFunction(() => (window as any).__territoire?.store, null, { timeout: 45_000 });
  await p.evaluate((t) => (window as any).__territoire.store.setState({ clock: { t0: t, speed: 1, startedAt: Date.now() } }), at);
}

/**
 * La carte a fini de charger ses tuiles et de dessiner (événement `idle`), 15 s au plus. Fonction en
 * texte : tsx ajouterait `__name` aux fonctions nommées, inconnu dans la page.
 */
async function idle(p: Page) {
  await p.evaluate(`new Promise((resolve) => {
    const map = window.__territoire && window.__territoire.map;
    if (!map) return resolve();
    map.once("idle", resolve);
    map.triggerRepaint();
    setTimeout(resolve, 15000);
  })`);
}

/** Capture de la fenêtre, réduite à la taille du fichier et encodée en WebP sous 120 Ko. */
async function encode(b: Browser, png: Buffer): Promise<Buffer> {
  const { width, height } = THUMBS.aqueduc;
  const p = await b.newPage();
  const out = await p.evaluate(
    async ({ src, width, height, max }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = width;
      c.height = height;
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, width, height);
      let url = "";
      for (let q = 0.86; q >= 0.4; q -= 0.06) {
        url = c.toDataURL("image/webp", q);
        if ((url.length - "data:image/webp;base64,".length) * 0.75 < max) break;
      }
      return url;
    },
    { src: `data:image/png;base64,${png.toString("base64")}`, width, height, max: MAX_BYTES },
  );
  await p.close();
  if (!out.startsWith("data:image/webp")) throw new Error("ce Chromium n'encode pas le WebP");
  return Buffer.from(out.split(",")[1], "base64");
}

async function open(b: Browser, path: string) {
  const ctx = await b.newContext({ viewport: VIEW, deviceScaleFactor: DPR });
  const p = await ctx.newPage();
  await p.goto(`${BASE}${path}`);
  await p.waitForFunction(() => (window as any).__territoire?.map, null, { timeout: 45_000 });
  await p.addStyleTag({ content: HIDE_SHELL });
  return { ctx, p };
}

async function save(env: EnvId, buf: Buffer) {
  const file = new URL(THUMBS[env].src.replace("/territoire/", ""), OUT);
  await writeFile(file, buf);
  console.log(`${env.padEnd(12)} ${(buf.length / 1024).toFixed(1).padStart(6)} Ko  ${file.pathname}`);
  if (buf.length >= MAX_BYTES) throw new Error(`${env} : ${buf.length} octets (≥ 120 Ko)`);
}

async function aqueduc(b: Browser) {
  const { ctx, p } = await open(b, "/carte/aqueduc?mode=hic");
  await setClock(p, atHour(SCENARIO_DAY, "12:00"));
  const ok = await p
    .waitForFunction(() => {
      const w = window as any;
      const panels = [...(w.__hicMap?.layer?.panels.values() ?? [])];
      return w.__territoire.store.getState().mode === "hic" && panels.length > 0 && panels.every((q: any) => q.tex);
    }, null, { timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  if (!ok) throw new Error("aqueduc : HTML-in-Canvas inactif ou surfaces non capturées");
  await idle(p);
  await p.waitForTimeout(2500);
  await save("aqueduc", await encode(b, await p.screenshot()));
  await ctx.close();
}

async function deneigement(b: Browser) {
  const { ctx, p } = await open(b, "/carte/deneigement?mode=hic");
  await p.waitForFunction(() => (window as any).__territoire?.snow, null, { timeout: 45_000 });
  await setClock(p, atHour(SCENARIO_DAY, "23:30"));
  await p.waitForFunction(() => {
    const w = window as any;
    const L = w.__hicMap?.layer;
    const plans = w.__territoire.snow.plans() as { ban: string }[];
    return L && ["zone:A", "zone:B", "zone:C"].every((k) => L.panels.get(k)?.tex) && plans.every((x) => x.ban === "en-vigueur");
  }, null, { timeout: 30_000 });
  await idle(p);
  await p.waitForTimeout(2000);
  // phase haute du clignotement des feux allumés (opacité 1), repérée à son début
  await p.waitForFunction(() => {
    const w = window as any;
    const cur = w.__territoire.map.getPaintProperty("dn-lights", "circle-opacity")?.[2];
    const fresh = cur === 1 && w.__thumbPhase !== 1;
    w.__thumbPhase = cur;
    return fresh;
  }, null, { timeout: 5_000, polling: 30 });
  await p.waitForTimeout(120);
  await save("deneigement", await encode(b, await p.screenshot()));
  await ctx.close();
}

async function collecte(b: Browser) {
  const { ctx, p } = await open(b, "/carte/collecte?mode=hic");
  await p.waitForFunction(() => (window as any).__territoire?.collecte, null, { timeout: 45_000 });
  await setClock(p, atHour(SCENARIO_DAY, "10:00"));
  await p.evaluate(() => {
    const w = window as any;
    w.__territoire.map.jumpTo(w.__territoire.collecte.camera());
  });
  const ok = await p
    .waitForFunction(() => {
      const w = window as any;
      const keys = [...document.querySelectorAll<HTMLElement>('[data-panel^="truck:"]')].map((e) => e.dataset.panel!);
      return w.__territoire.store.getState().api === "active" && keys.length > 0 && keys.every((k) => w.__territoire.hic.captures(k) >= 1);
    }, null, { timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  if (!ok) throw new Error("collecte : HTML-in-Canvas inactif ou fiches des camions non capturées");
  // tuiles et fiches : la carte ne passe jamais au repos tant que des fiches bougent
  await p.waitForTimeout(6000);
  await save("collecte", await encode(b, await p.screenshot()));
  await ctx.close();
}

async function zonage(b: Browser) {
  const { ctx, p } = await open(b, "/carte/zonage?mode=hic");
  const ok = await p
    .waitForFunction(() => {
      const w = window as any;
      const L = w.__hicMap?.layer;
      const labels: string[] = w.__territoire.zonage?.labels() ?? [];
      return w.__territoire.store.getState().api === "active" && L && labels.length > 0 && labels.every((c) => L.panels.get(`zn:${c}`)?.tex);
    }, null, { timeout: 45_000 })
    .then(() => true)
    .catch(() => false);
  if (!ok) throw new Error("zonage : HTML-in-Canvas inactif ou codes au sol non capturés");
  await idle(p);
  await p.waitForTimeout(2500);
  const labels = await p.evaluate(() => (window as any).__territoire.zonage.labels() as string[]);
  console.log(`zonage : ${labels.length} codes au sol (${labels.join(" ")})`);
  await save("zonage", await encode(b, await p.screenshot()));
  await ctx.close();
}

async function evaluation(b: Browser) {
  const { ctx, p } = await open(b, "/carte/evaluation?mode=hic");
  await p.waitForFunction(() => (window as any).__territoire?.evaluation && (window as any).__territoire.map.getLayer("ev-units"), null, { timeout: 60_000 });
  await p.evaluate((cam) => (window as any).__territoire.map.jumpTo(cam), EVALUATION_THUMB);
  await idle(p);
  await p.waitForTimeout(2000);
  const shown = await p.evaluate(() => (window as any).__territoire.map.queryRenderedFeatures({ layers: ["ev-units"] }).length as number);
  if (shown < 1000) throw new Error(`évaluation : ${shown} unités dessinées`);
  console.log(`évaluation : ${shown} unités dessinées`);
  await save("evaluation", await encode(b, await p.screenshot()));
  await ctx.close();
}

await mkdir(OUT, { recursive: true });
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const b = await chromium.launch();
try {
  for (const [env, f] of [["aqueduc", aqueduc], ["deneigement", deneigement], ["collecte", collecte], ["zonage", zonage], ["evaluation", evaluation]] as const) {
    if (!ONLY.length || ONLY.includes(env)) await f(b);
  }
} finally {
  await b.close();
}
