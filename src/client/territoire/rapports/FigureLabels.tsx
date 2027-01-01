"use client";
/**
 * Inscriptions d'une figure de rapport en mode HTML-in-Canvas (spec 5.4) : une surface `rp:<clé>` par
 * étiquette, la boîte `.rp-flabel` de 184 px (`LABEL_W`) (la même que `drawLabels` redessine en classique), posée
 * au sol (`placeGround`, cap 0) au centre de sa boîte dans l'image, à l'échelle exacte de l'écran :
 * un px CSS de la surface est un px CSS de la carte. Vue de dessus : ni brouillard, ni ombre, ni
 * transition (aucune image prise à mi-fondu) ; les parties cachées par un bâtiment restent pleines
 * (`ghost` 1). Rien ne bouge ni ne change après la pose : une capture par surface.
 */
import { useMemo, useRef } from "react";
import { LABEL_W } from "@/lib/rapports/labels";
import { metersPerPixel, placeGround, type PanelPlacement } from "../../hic3d/geometry";
import { HicHost, type HicHostProps, type SurfaceSpec } from "../../hic3d/HicHost";
import type { SceneCtx } from "../modules/types";
import { hicActive, hicFallback } from "../store";
import type { LabelBox } from "./drawLabels";
import { surfaceKey } from "./figure";

interface Anchor {
  x: number;
  y: number;
  z: number;
  unit: number;
  lat: number;
  h: number;
}

export function FigureLabels({ ctx, keys, boxes, lines }: { ctx: SceneCtx; keys: string[]; boxes: LabelBox[]; lines: string[][] }) {
  const { ml, map, metrics } = ctx;
  // centre de chaque boîte, dé-projeté une fois (la caméra de la figure ne bouge plus)
  const anchors = useRef(new Map<string, Anchor>());
  keys.forEach((k, i) => {
    const key = surfaceKey(k);
    if (anchors.current.has(key)) return;
    const [x, y, w, h] = boxes[i];
    const at = map.unproject([x + w / 2, y + h / 2]);
    const m = ml.MercatorCoordinate.fromLngLat(at, 0);
    anchors.current.set(key, { x: m.x, y: m.y, z: m.z, unit: m.meterInMercatorCoordinateUnits(), lat: at.lat, h });
  });

  // lu une fois par la couche : lit les ancres courantes
  const options = useMemo<HicHostProps["layerOptions"]>(
    () => ({
      place: (key, { zoom, bearing }): PanelPlacement | null => {
        const a = anchors.current.get(key);
        return a ? placeGround(a, LABEL_W, a.h, a.unit, metersPerPixel(a.lat, zoom), 0, bearing) : null;
      },
      effects: () => ({ fog: false, shadow: false, transition: "none", transitionMs: 0 }),
      ghost: () => 1,
    }),
    [],
  );

  const surfaces = useMemo<SurfaceSpec[]>(
    () =>
      keys.map((k, i) => {
        const key = surfaceKey(k);
        const h = boxes[i][3];
        const [first, ...rest] = lines[i];
        return {
          key,
          w: LABEL_W,
          h,
          version: 0,
          focusable: false,
          mipmap: true,
          render: () => (
            <div className="rp-flabel" data-panel={key} {...{ drawable: "" }} aria-hidden="true" style={{ width: LABEL_W, height: h }}>
              <b>{first}</b>
              {rest.map((l, j) => (
                <span key={j}>{l}</span>
              ))}
            </div>
          ),
        };
      }),
    [keys, boxes, lines],
  );

  return <HicHost ml={ml} map={map} metrics={metrics} surfaces={surfaces} layerOptions={options} onFallback={hicFallback} onActive={hicActive} />;
}
