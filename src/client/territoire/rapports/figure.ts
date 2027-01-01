/**
 * Figure d'un rapport, prise dans la scène persistante (spec 5.4). Une seule à la fois :
 *  1. sans carte (`ctx` nul, démarrage en échec) : « WebGL 2 indisponible dans ce navigateur » ou « la
 *     carte n'a pas démarré » ;
 *  2. la caméra, le style du conteneur et le rapport de pixels sont gardés ; la perte du contexte
 *     WebGL est guettée ;
 *  3. le conteneur passe à 800 × 450 px CSS (en haut à gauche, sous le rapport qui le recouvre), le
 *     rapport de pixels à 2 : l'image fait 1600 × 900 ; caméra `cameraForBounds(CITY_BOUNDS, 24)`, à
 *     plat, nord en haut ;
 *  4. le module de l'environnement (sauf la Direction générale) est monté en « mode figure » : ses
 *     couches seules ;
 *  5. les étiquettes du rapport sont disposées (`layoutLabels`) ; une étiquette sans place libre n'est
 *     pas posée, et la légende la compte et la nomme ; points et traits de rappel sont des couches
 *     MapLibre (`rp-points`, `rp-leaders`) dans les deux modes ; en HTML-in-Canvas, les boîtes sont des
 *     surfaces `rp:<clé>` posées au sol (`FigureLabels`) ;
 *  6. un rendu, puis `idle` ;
 *  7. HTML-in-Canvas : chaque surface attend sa capture jusqu'à `labelDeadline` ; celles qui ne sont
 *     pas prêtes quittent l'image (surface, point et trait) et la légende le dit ;
 *  8. au `render` suivant, le canvas WebGL est recopié dans un canvas 2D de 1600 × 900 (encore lisible
 *     à cet instant, comme pour la vidéo) ; en classique, les boîtes y sont redessinées (`drawLabels`) ;
 *  9. PNG (`toBlob`), adresse d'objet.
 * Le nettoyage (toujours, et tout de suite quand une autre figure est demandée) retire les couches du
 * module et `rp-*`, les surfaces, rend le conteneur, le rapport de pixels et la caméra. Le délai de
 * 10 s court dès la demande, attente de la carte comprise (F11) : une arrivée directe attend le
 * démarrage de la carte sans que ce soit un échec.
 *
 * Seule la dernière figure prise est gardée (clé : direction, heure, mode, étiquettes, secteur) : la
 * revoir ne la reprend pas ; une autre la remplace et son adresse d'objet est révoquée (F16). Un échec
 * n'est jamais gardé : la demande suivante réessaie.
 */
import { createStore } from "zustand/vanilla";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import type { DirectionId } from "@/lib/rapports/directions";
import { CITY_BOUNDS, labelHeight, layoutLabels } from "@/lib/rapports/labels";
import type { Report } from "@/lib/rapports/model";
import type { EnvId } from "@/lib/territoire/envs";
import { loadModule } from "../modules";
import type { SceneCtx } from "../modules/types";
import type { Mode } from "../store";
import { drawLabels, LABEL_COLORS, type LabelBox } from "./drawLabels";

/** Délai d'une figure, de la demande à l'image (spec 5.4). */
export const FIGURE_TIMEOUT_MS = 10_000;
/** Image de la figure : 800 × 450 px CSS au rapport de pixels 2, soit 1600 × 900. */
export const FIGURE_CSS: [number, number] = [800, 450];
export const FIGURE_RATIO = 2;
/** Marge (px CSS) autour de la ville dans l'image. */
const CITY_PADDING = 24;

/** Échéance des inscriptions : 4 s après `idle`, au plus tard 9 s après la demande. */
export const labelDeadline = (start: number, idle: number) => Math.min(idle + 4000, start + 9000);

/** Raisons d'une figure indisponible (« Figure indisponible : <raison> »). */
export const FIGURE_REASONS = {
  webgl2: "WebGL 2 indisponible dans ce navigateur",
  map: "la carte n'a pas démarré",
  lost: "contexte WebGL perdu",
  data: "données de l'environnement indisponibles",
  timeout: "délai de 10 s dépassé",
} as const;

/**
 * Raison de l'échec de la figure d'après ce qui est su, dans cet ordre : WebGL 2, carte, contexte,
 * données, délai ; null si rien ne l'empêche.
 */
export function figureOutcome(e: { webgl2: boolean; map: boolean; lost: boolean; elapsedMs: number; dataFailed: boolean; timeoutMs: number }): string | null {
  if (!e.webgl2) return FIGURE_REASONS.webgl2;
  if (!e.map) return FIGURE_REASONS.map;
  if (e.lost) return FIGURE_REASONS.lost;
  if (e.dataFailed) return FIGURE_REASONS.data;
  if (e.elapsedMs >= e.timeoutMs) return FIGURE_REASONS.timeout;
  return null;
}

/** Suffixe de la légende : comment les inscriptions sont arrivées sur l'image. */
export const MODE_SUFFIX: Record<Mode, string> = {
  hic: "— inscriptions rendues dans la scène",
  classic: "— inscriptions redessinées sur l'image",
};

/**
 * Légende de la figure prise : celle du rapport, le mode (seulement s'il reste des inscriptions sur
 * l'image : `onImage`), puis les inscriptions absentes de l'image : pas prêtes à temps
 * (HTML-in-Canvas, R14), puis sans place libre (`unplaced`, leurs titres).
 */
export function figureCaption(base: string, mode: Mode, missing: number, unplaced: readonly string[] = [], onImage?: number): string {
  const how = onImage === 0 ? "" : ` ${MODE_SUFFIX[mode]}`;
  const note = missing > 0 ? ` ; ${missing} ${missing > 1 ? "inscriptions pas prêtes à temps : absentes" : "inscription pas prête à temps : absente"} de l'image` : "";
  const n = unplaced.length;
  const off = n > 0 ? ` ; ${n} ${n > 1 ? "inscriptions non placées" : "inscription non placée"} : ${unplaced.join(", ")}` : "";
  return `${base}${how}${note}${off}`;
}

export interface FigureLabelOut {
  key: string;
  /** [x, y, w, h] en px CSS de l'image (800 × 450) */
  box: LabelBox;
  lines: string[];
}

/** Surface d'une inscription telle que placée et capturée dans la scène, relevée avant le nettoyage (F14). */
export interface HicRecord {
  key: string;
  /** centre de la surface à l'écran (px CSS du canvas), null si elle n'était pas placée */
  at: [number, number] | null;
  captures: number;
}

export type FigureState =
  | { status: "idle" }
  | { status: "preparing" }
  | { status: "ready"; url: string; caption: string; labels: FigureLabelOut[]; missing: number; unplaced: string[]; hic?: HicRecord[] }
  | { status: "failed"; reason: string };

type Ready = Extract<FigureState, { status: "ready" }>;

/** Inscriptions HTML-in-Canvas en cours de capture, rendues par `FigureLabels`. */
export interface FigureHic {
  /** numéro de la prise : `FigureLabels` repart de zéro (ancres, captures) à chaque prise */
  run: number;
  ctx: SceneCtx;
  keys: string[];
  boxes: LabelBox[];
  lines: string[][];
}

export const figureStore = createStore<{ key: string | null; state: FigureState; hic: FigureHic | null }>()(() => ({ key: null, state: { status: "idle" }, hic: null }));

/** Clé d'une figure : ce qui la change (direction, heure, mode, étiquettes, secteur tracé). */
export const figureKey = (direction: DirectionId, spec: Report["figure"], mode: Mode) => `${direction}|${spec.t0}|${mode}|${JSON.stringify(spec.labels)}|${spec.sector}`;

/** Surface HTML-in-Canvas d'une étiquette. */
export const surfaceKey = (key: string) => `rp:${key}`;

/** Environnement dont le module dessine le fond de la figure (aucun pour la Direction générale). */
const ENV_OF: Record<Report["figure"]["kind"], EnvId | null> = { ville: null, aqueduc: "aqueduc", zonage: "zonage", evaluation: "evaluation" };

const RP_LAYERS = ["rp-points", "rp-leaders"] as const;

class FigureError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}
const ABORTED = new Error("figure abandonnée");

interface Run {
  key: string;
  /** numéro de la prise (voir `FigureHic.run`) */
  id: number;
  started: number;
  ac: AbortController;
  /** démarrage de la carte attendu : la capture commence à la prochaine demande avec sa carte */
  waiting: boolean;
  lost: boolean;
  /** retraits, dans l'ordre de la pose (joués à l'envers) */
  undo: (() => void)[];
  timer: ReturnType<typeof setTimeout>;
}

let run: Run | null = null;
let runs = 0;
/** prises commencées (étape 1) depuis le chargement de la page : pilotage (aucune prise jetée, m8) */
let captures = 0;

/** Pilotage : nombre de prises commencées depuis le chargement de la page. */
export const figureCaptures = () => captures;
/** pilotage (vérifications) : la prise attend ici, inscriptions posées, tant que `hold` est tenu */
let hold: { promise: Promise<void>; release: () => void } | null = null;

/**
 * Pilotage : retient (`true`) ou relâche (`false`) les prises à l'étape 6, couches et inscriptions
 * posées, pour observer une figure « en préparation » ou la quitter à ce moment ; le délai court.
 */
export function holdFigure(on: boolean) {
  if (on && !hold) {
    let release = () => {};
    const promise = new Promise<void>((f) => (release = f));
    hold = { promise, release };
  } else if (!on && hold) {
    hold.release();
    hold = null;
  }
}
let cached: { key: string; state: Ready } | null = null;
let timeoutMs = FIGURE_TIMEOUT_MS;

/** Pilotage (vérification du délai) : délai des figures suivantes, en ms. */
export function setFigureTimeoutMs(ms: number) {
  timeoutMs = ms;
}

/** Nettoyage d'une figure : chaque retrait une fois, même si un autre échoue. */
function cleanup(r: Run) {
  clearTimeout(r.timer);
  const undo = r.undo.splice(0).reverse();
  for (const f of undo) {
    try {
      f();
    } catch {
      // un retrait qui échoue (contexte perdu) ne doit pas empêcher les suivants
    }
  }
}

function fail(r: Run, reason: string) {
  if (run !== r) return;
  run = null;
  r.ac.abort();
  cleanup(r);
  figureStore.setState({ state: { status: "failed", reason }, hic: null });
}

/**
 * Abandonne la figure en cours (le rapport se ferme, une autre est demandée) : nettoyage immédiat.
 * Avec `key`, seulement si la figure en cours est celle-là.
 */
export function abortFigure(key?: string) {
  const r = run;
  if (!r || (key !== undefined && r.key !== key)) return;
  run = null;
  r.ac.abort();
  cleanup(r);
  const s = figureStore.getState();
  figureStore.setState({ hic: null, ...(s.key === r.key && s.state.status === "preparing" ? { key: null, state: { status: "idle" } } : {}) });
}

/**
 * Demande la figure `key` de `spec` dans le mode `mode`. `starting` : la carte démarre encore (ni
 * `ctx` ni échec connu), ou les données de la figure arrivent ; la demande attend, sous le délai de
 * 10 s, qu'on la refasse prête. Sans `ctx` et sans `starting`, la carte n'a pas démarré (étape 1).
 */
export function requestFigure(ctx: SceneCtx | null, spec: Report["figure"], mode: Mode, key: string, starting = false) {
  if (cached?.key === key) {
    abortFigure();
    figureStore.setState({ key, state: cached.state, hic: null });
    return;
  }
  if (run?.key === key) {
    if (run.waiting && !starting) {
      run.waiting = false;
      void capture(run, ctx, spec, mode);
    }
    return;
  }
  abortFigure();
  if (cached) {
    URL.revokeObjectURL(cached.state.url);
    cached = null;
  }
  const r: Run = { key, id: ++runs, started: performance.now(), ac: new AbortController(), waiting: starting, lost: false, undo: [], timer: undefined as unknown as ReturnType<typeof setTimeout> };
  r.timer = setTimeout(() => fail(r, outcome(r, { elapsedMs: performance.now() - r.started }) ?? FIGURE_REASONS.timeout), timeoutMs);
  run = r;
  figureStore.setState({ key, state: { status: "preparing" }, hic: null });
  if (!starting) void capture(r, ctx, spec, mode);
}

/** État pour `figureOutcome`, carte démarrée. */
function outcome(r: Run, e: { elapsedMs?: number; dataFailed?: boolean } = {}) {
  return figureOutcome({ webgl2: true, map: true, lost: r.lost, elapsedMs: e.elapsedMs ?? performance.now() - r.started, dataFailed: !!e.dataFailed, timeoutMs });
}

/** `p`, ou un rejet dès que la figure est abandonnée (aussi quand elle l'a été pendant l'attente). */
function until<T>(r: Run, p: Promise<T>): Promise<T> {
  const signal = r.ac.signal;
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) return reject(ABORTED);
    const stop = () => reject(ABORTED);
    signal.addEventListener("abort", stop, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", stop);
        if (signal.aborted) reject(ABORTED);
        else resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener("abort", stop);
        reject(signal.aborted ? ABORTED : e);
      },
    );
  });
}

/** Prochain évènement `type` de la carte (l'écoute est retirée si la figure est abandonnée). */
function next(r: Run, map: MlMap, type: "idle" | "render", before?: () => void): Promise<void> {
  let off = () => {};
  const p = new Promise<void>((resolve) => {
    const f = () => {
      map.off(type, f);
      before?.();
      resolve();
    };
    map.on(type, f);
    off = () => map.off(type, f);
  });
  r.undo.push(() => off());
  map.triggerRepaint();
  return until(r, p);
}

const frame = (r: Run) => until(r, new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

/** Le navigateur crée-t-il un contexte WebGL 2 ? (cause d'une carte qui n'a pas démarré) */
function hasWebgl2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

function contextLost(map: MlMap): boolean {
  try {
    return !!(map as unknown as { painter?: { context?: { gl?: WebGL2RenderingContext } } }).painter?.context?.gl?.isContextLost();
  } catch {
    return false;
  }
}

/** Accès de pilotage de l'hôte HTML-in-Canvas monté (`HicHost`) : captures et placement d'une surface. */
function hicMap(): { captures?(k: string): number; placementOf?(k: string): { x: number; y: number } | null } | undefined {
  return (window as unknown as { __hicMap?: ReturnType<typeof hicMap> }).__hicMap;
}

/** Point de la boîte le plus proche de p (p lui-même s'il est dedans). */
const nearest = ([x, y, w, h]: LabelBox, [px, py]: [number, number]): [number, number] => [Math.min(Math.max(px, x), x + w), Math.min(Math.max(py, y), y + h)];

function rpData(map: MlMap, points: [number, number][], boxes: LabelBox[], leaders: boolean[], keep: boolean[]) {
  const ll = (p: [number, number]): [number, number] => {
    const q = map.unproject(p);
    return [q.lng, q.lat];
  };
  const pts: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  const lines: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  points.forEach((p, i) => {
    if (!keep[i]) return;
    pts.features.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: ll(p) } });
    if (leaders[i]) lines.features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [ll(p), ll(nearest(boxes[i], p))] } });
  });
  return { pts, lines };
}

async function capture(r: Run, ctx: SceneCtx | null, spec: Report["figure"], mode: Mode) {
  captures++;
  try {
    // 1. pas de carte : la raison du démarrage manqué
    if (!ctx) throw new FigureError(hasWebgl2() ? FIGURE_REASONS.map : FIGURE_REASONS.webgl2);
    const { map } = ctx;
    if (contextLost(map)) {
      r.lost = true;
      throw new FigureError(FIGURE_REASONS.lost);
    }

    // 2. ce qui sera rendu, et la perte du contexte
    const container = map.getContainer();
    const canvas = map.getCanvas();
    const savedStyle = container.style.cssText;
    // le rapport de pixels imposé (aucun pour la scène : la carte suit devicePixelRatio), pas sa valeur
    const savedOverride = (map as unknown as { _overridePixelRatio?: number | null })._overridePixelRatio ?? null;
    const savedCamera = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), padding: map.getPadding() };
    const onLost = () => {
      r.lost = true;
      fail(r, FIGURE_REASONS.lost);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    r.undo.push(() => canvas.removeEventListener("webglcontextlost", onLost));
    // (joués à l'envers : conteneur, rapport de pixels, taille, caméra)
    r.undo.push(() => map.jumpTo(savedCamera));
    r.undo.push(() => map.resize());
    // null : la carte suit de nouveau devicePixelRatio (zoom du navigateur, autre écran)
    r.undo.push(() => map.setPixelRatio(savedOverride as number));
    r.undo.push(() => void (container.style.cssText = savedStyle));

    // 3. l'image : 800 × 450 px CSS au rapport 2, la ville entière à plat
    const [W, H] = FIGURE_CSS;
    Object.assign(container.style, { position: "absolute", inset: "0 auto auto 0", width: `${W}px`, height: `${H}px` });
    map.setPixelRatio(FIGURE_RATIO);
    map.resize();
    map.jumpTo({ pitch: 0, bearing: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    const cam = map.cameraForBounds(CITY_BOUNDS, { padding: CITY_PADDING, bearing: 0 });
    map.jumpTo({ ...cam, pitch: 0, bearing: 0 });

    // couches posées sur la carte : retirées avec elle. Contexte perdu (MapLibre n'a plus de style) :
    // au retour du contexte, une fois refait le style de l'instantané de MapLibre, qui les contient encore
    const layersOff: (() => void)[] = [];
    r.undo.push(() => {
      const off = () =>
        layersOff.forEach((f) => {
          try {
            f();
          } catch {
            // déjà retirées
          }
        });
      if (map.style) return off();
      map.once("webglcontextrestored", () => (map.style?.loaded() ? off() : map.once("style.load", off)));
    });

    // 4. le fond de l'environnement (module en mode figure)
    const env = ENV_OF[spec.kind];
    if (env) {
      const mod = await until(r, loadModule(env)!).catch((e: unknown) => {
        if (e === ABORTED) throw e;
        console.error("Figure du rapport : le module de l'environnement n'a pas chargé", e);
        throw new FigureError(FIGURE_REASONS.data);
      });
      if (mod.figure) {
        let unmount: () => void;
        try {
          unmount = mod.figure(ctx, { t0: spec.t0, incidentActive: spec.incidentActive });
        } catch (e) {
          console.error("Figure du rapport : le mode figure du module a échoué", e);
          throw new FigureError(outcome(r, { dataFailed: true }) ?? FIGURE_REASONS.data);
        }
        layersOff.push(() => unmount());
      }
    }

    // 5. étiquettes, points et traits de rappel ; une étiquette sans place libre n'est pas posée
    //    (ni boîte, ni point, ni trait) : la légende la compte et la nomme
    const projected = spec.labels.map((l): [number, number] => {
      const p = map.project(l.at);
      return [p.x, p.y];
    });
    const all = layoutLabels(
      projected,
      spec.labels.map((l) => labelHeight(l.lines.length)),
      [W, H],
    );
    const unplaced = spec.labels.filter((_, i) => !all[i].placed).map((l) => l.lines[0]);
    const on = all.map((_, i) => i).filter((i) => all[i].placed);
    const labels = on.map((i) => spec.labels[i]);
    const points = on.map((i) => projected[i]);
    const boxes = on.map((i) => all[i].box);
    const leaders = on.map((i) => all[i].leader);
    const keep = labels.map(() => true);
    const data = rpData(map, points, boxes, leaders, keep);
    map.addSource("rp-leaders", { type: "geojson", data: data.lines });
    map.addSource("rp-points", { type: "geojson", data: data.pts });
    map.addLayer({ id: "rp-leaders", type: "line", source: "rp-leaders", layout: { "line-cap": "round" }, paint: { "line-color": LABEL_COLORS.stripe, "line-width": 1.5 } });
    map.addLayer({
      id: "rp-points",
      type: "circle",
      source: "rp-points",
      paint: { "circle-radius": 4, "circle-color": LABEL_COLORS.stripe, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 },
    });
    layersOff.push(() => {
      for (const id of RP_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of RP_LAYERS) if (map.getSource(id)) map.removeSource(id);
    });
    const hic = mode === "hic" && labels.length > 0;
    if (hic) {
      figureStore.setState({ hic: { run: r.id, ctx, keys: labels.map((l) => l.key), boxes, lines: labels.map((l) => l.lines) } });
      r.undo.push(() => figureStore.setState({ hic: null }));
    }

    // (pilotage : la prise retenue ici, tout posé)
    if (hold) await until(r, hold.promise);

    // 6. un rendu, puis la carte au repos (tuiles, données des couches)
    await next(r, map, "idle");
    const idleAt = performance.now();

    // 7. HTML-in-Canvas : chaque inscription capturée, jusqu'à l'échéance
    let missing = 0;
    if (hic) {
      const deadline = labelDeadline(r.started, idleAt);
      const captured = (k: string) => (hicMap()?.captures?.(surfaceKey(k)) ?? 0) >= 1;
      while (!labels.every((l) => captured(l.key)) && performance.now() < deadline) await frame(r);
      labels.forEach((l, i) => (keep[i] = captured(l.key)));
      missing = keep.filter((k) => !k).length;
      if (missing) {
        // celles qui ne sont pas prêtes quittent l'image : surface, point et trait
        const kept = labels.map((_, i) => i).filter((i) => keep[i]);
        figureStore.setState({
          hic: kept.length ? { run: r.id, ctx, keys: kept.map((i) => labels[i].key), boxes: kept.map((i) => boxes[i]), lines: kept.map((i) => labels[i].lines) } : null,
        });
        const d = rpData(map, points, boxes, leaders, keep);
        (map.getSource("rp-leaders") as GeoJSONSource).setData(d.lines);
        (map.getSource("rp-points") as GeoJSONSource).setData(d.pts);
        while (canvas.querySelectorAll('[data-panel^="rp:"]').length !== kept.length) await frame(r);
        await next(r, map, "idle");
      }
    }
    const why = outcome(r);
    if (why) throw new FigureError(why);

    // 8. au rendu suivant : le canvas WebGL, encore lisible, recopié (et les boîtes redessinées en classique)
    const out = document.createElement("canvas");
    out.width = W * FIGURE_RATIO;
    out.height = H * FIGURE_RATIO;
    const c2 = out.getContext("2d")!;
    await next(r, map, "render", () => c2.drawImage(canvas, 0, 0, out.width, out.height));
    const kept = labels.map((l, i) => ({ key: l.key, box: boxes[i], lines: l.lines })).filter((_, i) => keep[i]);
    if (!hic)
      drawLabels(
        c2,
        kept.map((l) => l.box),
        kept.map((l) => l.lines),
        FIGURE_RATIO,
      );
    const after = outcome(r);
    if (after) throw new FigureError(after);
    // placement et captures des surfaces, relevés avant que le nettoyage ne les retire (F14)
    const hicRecord: HicRecord[] | undefined = hic
      ? kept.map((l) => {
          const at = hicMap()?.placementOf?.(surfaceKey(l.key)) ?? null;
          return { key: l.key, at: at ? [at.x, at.y] : null, captures: hicMap()?.captures?.(surfaceKey(l.key)) ?? 0 };
        })
      : undefined;

    // 9. l'image
    // (un canvas 2D de 1600 × 900 s'encode toujours ; un échec ne peut venir que du contexte)
    const blob = await until(r, new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png")));
    if (!blob) throw new FigureError(FIGURE_REASONS.lost);
    if (run !== r) return;
    const state: Ready = { status: "ready", url: URL.createObjectURL(blob), caption: figureCaption(spec.caption, mode, missing, unplaced, kept.length), labels: kept, missing, unplaced, hic: hicRecord };
    run = null;
    cleanup(r);
    cached = { key: r.key, state };
    figureStore.setState({ state, hic: null });
  } catch (e) {
    if (e === ABORTED || run !== r) return;
    // une erreur imprévue (couche refusée…) : l'environnement n'a pas pu être dessiné ; la cause
    // va à la console, le visiteur lit la raison
    if (!(e instanceof FigureError)) console.error("Figure du rapport : erreur imprévue pendant la prise", e);
    fail(r, e instanceof FigureError ? e.reason : (outcome(r, { dataFailed: true }) ?? FIGURE_REASONS.data));
  }
}
