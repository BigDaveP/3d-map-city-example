"use client";
/**
 * Environnement Évaluation foncière (spec 5.2) : les 52 147 unités du rôle 2026, colorées en quantiles
 * (valeur au m² de terrain, valeur totale ou année de construction), la fiche d'une unité (et des
 * unités au même point), un secteur dessiné à la main ou un cercle au clavier avec son bilan et ses
 * recettes estimées aux taux de démo. Le chargement attend les unités (`/api/evaluation/unites`,
 * versionnée) ; le montage pose les couches et les abonnements, le démontage les retire tous (dessin
 * en cours compris). Le secteur tracé, lui, reste pour la page : il est redessiné au retour, et seuls
 * « Effacer » ou un nouveau dessin le retirent.
 *
 * Lieu commun (`place`, spec 5.4) : choisir une unité ou une adresse l'écrit ; au montage, l'unité du
 * lieu gardé (`place.mat`, venu du Zonage par exemple) est sélectionnée ; une zone seule ne demande rien.
 *
 * Pilotage (vérifications de bout en bout) : `window.__territoire.evaluation = { selected(), stacked(),
 * sector(), colorBy(), point(mat), drawing() }` (point : [x, y] de l'unité dans la page, px CSS).
 */
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import { quantileBreaks, unitMetric, type ColorBy } from "@/lib/evaluation/aggregate";
import { unitAt, type EvaluationData } from "@/lib/evaluation/data";
import { ROLE_ATTRIBUTION } from "@/lib/territoire/about";
import { refDataUrl } from "@/lib/territoire/refDataUrl";
import { setFocus, territoireStore, type Focus } from "../../store";
import type { EnvModule, SceneCtx } from "../types";
import { attachDrawer } from "./draw";
import { EvaluationInspector } from "./Inspector";
import { applyEvaluationLayers, CLASSES, removeEvaluationLayers, setColorBy, setSector, setSelectedUnit } from "./layers";
import { EvaluationPanel } from "./Panel";
import { EvaluationScene } from "./Scene";
import {
  EVALUATION_CAMERA,
  evaluationSector,
  evaluationStore,
  resetEvaluation,
  sectorPolygon,
  sectorResult,
  sectorRevenue,
  selectUnit,
  setSectorValue,
  stackOf,
  stopDrawing,
  unitIndex,
} from "./state";
import "./evaluation.css";

/** Zoom minimal quand la caméra est amenée sur une unité (recherche, lieu gardé). */
const FOCUS_ZOOM = 16.5;
/** Tolérance (px) d'un clic autour d'une unité. */
const CLICK_PX = 5;

/** Données de l'Évaluation préparées pour la scène, le panneau et la fiche (une fois par page). */
export interface EvaluationView {
  d: EvaluationData;
  /** valeur foncière de la ville (somme des valeurs de l'immeuble), $ */
  cityTotal: number;
  /** bornes des 7 classes de quantiles, par mesure */
  breaks: Record<ColorBy, number[]>;
}

export function evaluationView(d: EvaluationData): EvaluationView {
  let cityTotal = 0;
  for (let i = 0; i < d.n; i++) cityTotal += d.vi[i];
  const all = Array.from({ length: d.n }, (_, i) => i);
  const breaks = Object.fromEntries(
    (["m2", "total", "annee"] as const).map((by) => [
      by,
      quantileBreaks(
        all.map((i) => unitMetric(d, i, by)),
        CLASSES,
        by,
      ),
    ]),
  ) as Record<ColorBy, number[]>;
  return { d, cityTotal, breaks };
}

/** Monte l'Évaluation sur la carte ; renvoie le démontage complet. */
function mountEvaluation(map: MlMap, view: EvaluationView): () => void {
  const { d } = view;
  applyEvaluationLayers(map, d);
  let disposed = false;
  let detachDraw: (() => void) | null = null;

  // --- état → carte : coloration, unité sélectionnée, secteur, dessin
  const syncDrawing = (drawing: boolean) => {
    if (drawing && !detachDraw)
      detachDraw = attachDrawer(
        map,
        (poly) => {
          detachDraw = null;
          setSectorValue({ kind: "polygon", poly });
        },
        () => {
          detachDraw = null;
          stopDrawing();
        },
      );
    else if (!drawing && detachDraw) {
      detachDraw();
      detachDraw = null;
    }
  };
  const s0 = evaluationStore.getState();
  setColorBy(map, s0.colorBy, view.breaks[s0.colorBy]);
  setSector(map, s0.sector ? sectorPolygon(s0.sector) : null); // secteur gardé d'une visite précédente
  const offState = evaluationStore.subscribe((s, prev) => {
    if (s.colorBy !== prev.colorBy) setColorBy(map, s.colorBy, view.breaks[s.colorBy]);
    if (s.selection !== prev.selection) setSelectedUnit(map, s.selection);
    if (s.sector !== prev.sector) setSector(map, s.sector ? sectorPolygon(s.sector) : null);
    if (s.drawing !== prev.drawing) syncDrawing(s.drawing);
  });

  const flyTo = (at: [number, number]) => map.easeTo({ center: at, zoom: Math.max(map.getZoom(), FOCUS_ZOOM), duration: 1200 });
  const show = (i: number, label?: string) => {
    selectUnit(d, i, label);
    flyTo(unitAt(d, i));
  };

  // --- lieu gardé (adresse ou unité choisie ailleurs) : son unité est sélectionnée
  const place = territoireStore.getState().place;
  const kept = place?.mat ? unitIndex(d, place.mat) : -1;
  if (kept >= 0) show(kept, place!.label);

  // --- clic sur la carte : l'unité la plus proche du pointeur (la première de son point), ou aucune
  const onClick = (e: MapMouseEvent) => {
    if (evaluationStore.getState().drawing) return;
    const { x, y } = e.point;
    const hits = map.queryRenderedFeatures(
      [
        [x - CLICK_PX, y - CLICK_PX],
        [x + CLICK_PX, y + CLICK_PX],
      ],
      { layers: ["ev-units"] },
    );
    let best = -1;
    let bestD = Infinity;
    for (const f of hits) {
      const i = Number(f.id);
      const p = map.project(unitAt(d, i));
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist < bestD) [best, bestD] = [i, dist];
    }
    selectUnit(d, best < 0 ? null : stackOf(d, best)[0]);
  };
  map.on("click", onClick);

  // --- élément mis en avant (recherche) : unité, avec l'adresse choisie
  const applyFocus = (f: Focus) => {
    if (!f || f.env !== "evaluation") return;
    setFocus(null);
    const i = unitIndex(d, f.id);
    if (i >= 0) show(i, f.label);
  };
  applyFocus(territoireStore.getState().focus);
  const offFocus = territoireStore.subscribe((s, prev) => s.focus !== prev.focus && applyFocus(s.focus));

  // --- pilotage
  const w = window as unknown as { __territoire?: Record<string, unknown> };
  const api = {
    selected: () => {
      const i = evaluationStore.getState().selection;
      return i === null ? null : d.mat[i];
    },
    stacked: () => {
      const i = evaluationStore.getState().selection;
      return i === null ? 0 : stackOf(d, i).length;
    },
    sector: () => {
      const { sector, rates } = evaluationStore.getState();
      if (!sector) return null;
      const { agg } = sectorResult(d, sector);
      return { units: agg.units, total: agg.totalValue, revenue: sectorRevenue(d, sector, rates).total };
    },
    colorBy: () => evaluationStore.getState().colorBy,
    drawing: () => evaluationStore.getState().drawing,
    point: (mat: string): [number, number] | null => {
      if (disposed) return null;
      const i = unitIndex(d, mat);
      if (i < 0) return null;
      const p = map.project(unitAt(d, i));
      const r = map.getContainer().getBoundingClientRect();
      return [r.left + p.x, r.top + p.y];
    },
  };
  if (w.__territoire) w.__territoire.evaluation = api;

  return () => {
    disposed = true;
    offFocus();
    offState();
    map.off("click", onClick);
    detachDraw?.();
    detachDraw = null;
    removeEvaluationLayers(map);
    // le lieu commun reste : il suit le visiteur dans l'environnement suivant
    resetEvaluation();
    if (w.__territoire?.evaluation === api) delete w.__territoire.evaluation;
  };
}

let viewLoad: Promise<EvaluationView> | null = null;

/**
 * Unités du rôle préparées (`evaluationView`), chargées une fois par page et partagées par le module
 * et le rapport (bilan du secteur tracé) ; un échec n'est pas retenu : le prochain appel réessaie.
 */
export function loadEvaluationView(): Promise<EvaluationView> {
  viewLoad ??= fetch(refDataUrl("evaluation/unites"))
    .then(async (r) => {
      if (!r.ok) throw new Error(`Les unités du rôle d'évaluation n'ont pas pu être chargées (HTTP ${r.status}).`);
      return evaluationView((await r.json()) as EvaluationData);
    })
    .catch((e: unknown) => {
      viewLoad = null;
      throw e;
    });
  return viewLoad;
}

/** Charge les unités du rôle, puis rend le module (un par page, voir `loadModule`). */
export async function loadEvaluation(): Promise<EnvModule> {
  const view = await loadEvaluationView();

  function Scene({ ctx }: { ctx: SceneCtx }) {
    return <EvaluationScene ctx={ctx} view={view} />;
  }
  function Panel({ ctx }: { ctx: SceneCtx }) {
    return <EvaluationPanel ctx={ctx} view={view} />;
  }
  function Inspector() {
    return <EvaluationInspector view={view} />;
  }

  return {
    id: "evaluation",
    camera: EVALUATION_CAMERA,
    attribution: [ROLE_ATTRIBUTION],
    mount: ({ map }) => mountEvaluation(map, view),
    Scene,
    Panel,
    Inspector,
    // figure d'un rapport : les unités colorées par valeur totale, et le secteur tracé s'il y en a un
    // (gardé pour la page) ; le retrait ne touche ni au secteur ni à l'état du panneau
    figure({ map }) {
      applyEvaluationLayers(map, view.d);
      setColorBy(map, "total", view.breaks.total);
      const sector = evaluationSector();
      if (sector) setSector(map, sectorPolygon(sector));
      return () => removeEvaluationLayers(map);
    },
  };
}
