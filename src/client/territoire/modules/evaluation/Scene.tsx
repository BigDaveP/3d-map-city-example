"use client";
/**
 * Inscriptions de l'Évaluation dans la scène (spec 5.2, 5.5) :
 *  - HTML-in-Canvas : la valeur de l'unité sélectionnée (`ev-value:<matricule>`, face caméra, à 12 m
 *    au-dessus de l'unité) et le bilan du secteur (`ev-sector`, face caméra au point d'étiquette du
 *    polygone ou au centre du cercle), masqués par les bâtiments ; une recapture immédiate à chaque
 *    nouveau secteur (`version`).
 *  - Classique : les mêmes contenus en marqueurs DOM.
 * Le secteur et son brouillon sont des couches MapLibre (`layers.ts`), dans les deux modes.
 */
import { useMemo } from "react";
import type { Map as MlMap } from "maplibre-gl";
import { unitAt } from "@/lib/evaluation/data";
import { metersPerPixel, placePanel, pxPerMeter, type PanelPlacement } from "../../../hic3d/geometry";
import { HicHost, type HicHostProps, type SurfaceSpec } from "../../../hic3d/HicHost";
import { TRANSITION_MS } from "../../../hic3d/panelLayer";
import { Pin } from "../../scene/Pin";
import { hicActive, hicFallback } from "../../store";
import { useTerritoire } from "../../useTerritoire";
import type { SceneCtx } from "../types";
import type { EvaluationView } from "./index";
import { SECTOR_KEY, SECTOR_SIZE, SectorCard } from "./SectorCard";
import { evaluationStore, sectorAnchor, useEvaluation, type Sector } from "./state";
import { TAG_SIZE, ValueTag, valueKey } from "./ValueTag";

type ML = typeof import("maplibre-gl");

/** Hauteur du bas des inscriptions au-dessus de leur point (m). */
export const LIFT_M = 12;
/** Taille d'un px CSS de l'inscription, en px écran au centre de la vue. */
const SCALE = 1;
/** Compensation de la distance, bornée (comme les fiches de la Collecte). */
const DISTANCE: [number, number] = [0.7, 2];

/** Numéro de chaque secteur (version de la surface : un nouveau secteur est recapturé sans attendre). */
const serials = new WeakMap<Sector, number>();
let serial = 0;
const sectorVersion = (s: Sector) => serials.get(s) ?? (serials.set(s, ++serial), serial);

function layerOptions(ml: ML, map: MlMap, view: EvaluationView): HicHostProps["layerOptions"] {
  return {
    place: (key, { bearing, pitch, zoom }): PanelPlacement | null => {
      const s = evaluationStore.getState();
      let at: [number, number] | null = null;
      let size: { w: number; h: number } = TAG_SIZE;
      if (key === SECTOR_KEY && s.sector) {
        at = sectorAnchor(s.sector);
        size = SECTOR_SIZE;
      } else if (key.startsWith("ev-value:") && s.selection !== null && valueKey(view.d.mat[s.selection]) === key) at = unitAt(view.d, s.selection);
      if (!at) return null;
      const m = ml.MercatorCoordinate.fromLngLat(at, 0);
      const c = map.getCenter();
      const ratio = Math.min(DISTANCE[1], Math.max(DISTANCE[0], pxPerMeter(map, [c.lng, c.lat], bearing) / pxPerMeter(map, at, bearing) || 1));
      const mPerPx = SCALE * ratio * metersPerPixel(at[1], zoom);
      return placePanel(m, size.w, size.h, m.meterInMercatorCoordinateUnits(), mPerPx, LIFT_M, "billboard", bearing, pitch, 0);
    },
    effects: () => ({ fog: true, shadow: false, transition: "dissolve", transitionMs: TRANSITION_MS }),
    ghost: () => 0,
  };
}

function HicMarks({ ctx, view }: { ctx: SceneCtx; view: EvaluationView }) {
  const { ml, map, metrics } = ctx;
  const selection = useEvaluation((s) => s.selection);
  const sector = useEvaluation((s) => s.sector);
  const options = useMemo(() => layerOptions(ml, map, view), [ml, map, view]);
  const surfaces = useMemo<SurfaceSpec[]>(() => {
    const list: SurfaceSpec[] = [];
    if (selection !== null) {
      const mat = view.d.mat[selection];
      list.push({ key: valueKey(mat), ...TAG_SIZE, version: 0, focusable: false, render: () => <ValueTag mat={mat} value={view.d.vi[selection]} drawable /> });
    }
    if (sector) list.push({ key: SECTOR_KEY, ...SECTOR_SIZE, version: sectorVersion(sector), focusable: false, render: () => <SectorCard view={view} sector={sector} drawable /> });
    return list;
  }, [selection, sector, view]);
  return <HicHost ml={ml} map={map} metrics={metrics} surfaces={surfaces} layerOptions={options} onFallback={hicFallback} onActive={hicActive} />;
}

function ClassicMarks({ ctx, view }: { ctx: SceneCtx; view: EvaluationView }) {
  const selection = useEvaluation((s) => s.selection);
  const sector = useEvaluation((s) => s.sector);
  const unitPoint = useMemo(() => (selection === null ? null : unitAt(view.d, selection)), [selection, view]);
  const sectorPoint = useMemo(() => (sector ? sectorAnchor(sector) : null), [sector]);
  return (
    <>
      {selection !== null && unitPoint && (
        <Pin key={view.d.mat[selection]} ml={ctx.ml} map={ctx.map} at={unitPoint} anchor="bottom" className="ev-pin">
          <ValueTag mat={view.d.mat[selection]} value={view.d.vi[selection]} />
        </Pin>
      )}
      {sector && sectorPoint && (
        <Pin ml={ctx.ml} map={ctx.map} at={sectorPoint} anchor="bottom" className="ev-pin">
          <SectorCard view={view} sector={sector} />
        </Pin>
      )}
    </>
  );
}

export function EvaluationScene({ ctx, view }: { ctx: SceneCtx; view: EvaluationView }) {
  const mode = useTerritoire((s) => s.mode);
  return mode === "hic" ? <HicMarks ctx={ctx} view={view} /> : <ClassicMarks ctx={ctx} view={view} />;
}
