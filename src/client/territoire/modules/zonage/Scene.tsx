"use client";
/**
 * Inscriptions du Zonage dans la scène.
 *  - HTML-in-Canvas : au plus 12 codes de zone posés au sol (surfaces `zn:<code>` de `HicHost`, 180 ×
 *    56 px, `mipmap`, placées par `placeGround` au point d'étiquette, masquées par les bâtiments). Ils
 *    sont choisis par `pickLabels` (les plus proches du centre de l'écran, hystérésis) parmi les zones
 *    dont le point est à l'écran (marge de 40 px) et dont l'emprise projetée a au moins 140 px de
 *    large ; choix refait à `moveend` et toutes les 500 ms pendant un mouvement. Le haut des codes
 *    pointe vers le cap de la caméra arrondi à 45°, mis à jour avec le choix (aucune recapture). En
 *    comparaison, `zcmp:A` et `zcmp:B` (« A · RES-1234 ») remplacent les codes des deux zones.
 *  - Classique : les codes sont les étiquettes MapLibre (`zn-codes`) ; les deux zones comparées ont un
 *    marqueur DOM (bouton).
 *  - Les deux modes : une épingle à l'adresse sélectionnée (recherche, ou Évaluation).
 */
import { useEffect, useMemo, useRef } from "react";
import type { Map as MlMap } from "maplibre-gl";
import { pickLabels } from "@/lib/zonage/labels";
import type { ZonageData } from "@/lib/zonage/data";
import { metersPerPixel, placeGround, pxPerMeter, type PanelPlacement } from "../../../hic3d/geometry";
import { HicHost, type HicHostProps, type SurfaceSpec } from "../../../hic3d/HicHost";
import { TRANSITION_MS } from "../../../hic3d/panelLayer";
import { Pin } from "../../scene/Pin";
import { hicActive, hicFallback } from "../../store";
import { useTerritoire } from "../../useTerritoire";
import type { SceneCtx } from "../types";
import { isDimmed } from "./layers";
import { comparedPair, useZonage, zonageStore } from "./state";
import { LABEL_SIZE, labelKey, compareKey, ZoneLabel } from "./ZoneLabel";

type ML = typeof import("maplibre-gl");

/** Codes au sol, au plus (budget d'interface), comparaison comprise. */
export const LABEL_MAX = 12;
/** Marge (px) : le point d'étiquette doit être à l'écran, à cette distance du bord au moins. */
export const LABEL_MARGIN = 40;
/** Largeur projetée minimale (px) de l'emprise d'une zone pour porter son code au sol. */
export const LABEL_MIN_BOX = 140;
/** Choix refait pendant un mouvement de la caméra, toutes les… (ms). */
export const LABEL_EVERY_MS = 500;
/** Taille d'un px CSS du code, en px écran au centre de la vue. */
const SCALE = 0.65;
/** Compensation de la distance, bornée (comme les marquages des autres environnements). */
const DISTANCE: [number, number] = [0.85, 1.5];
/** Opacité des parties d'un code cachées par un bâtiment ; plus faible pour un groupe atténué. */
const GROUND_GHOST = 0.35;
const GROUND_GHOST_DIMMED = 0.12;

/** Données du Zonage préparées pour la scène, la fiche et la légende (une fois par page). */
export interface ZonageView {
  d: ZonageData;
  index: Map<string, number>;
  palette: Record<string, string>;
  /** emprise de chaque zone : minLng, minLat, maxLng, maxLat */
  boxes: Float64Array;
}

/** Cap de la caméra arrondi à 45°. */
export const roundHeading = (bearing: number) => Math.round(bearing / 45) * 45 || 0;

/** Zones candidates à un code au sol, avec leur distance au centre de l'écran (px). */
function candidates(map: MlMap, v: ZonageView, exclude: ReadonlySet<string>): { code: string; dist: number }[] {
  const c = map.getContainer();
  const W = c.clientWidth;
  const H = c.clientHeight;
  const out: { code: string; dist: number }[] = [];
  v.d.zones.forEach((z, i) => {
    if (exclude.has(z.code)) return;
    const p = map.project(z.lp);
    if (p.x < LABEL_MARGIN || p.x > W - LABEL_MARGIN || p.y < LABEL_MARGIN || p.y > H - LABEL_MARGIN) return;
    const b = v.boxes;
    let lo = Infinity;
    let hi = -Infinity;
    for (const [x, y] of [[b[4 * i], b[4 * i + 1]], [b[4 * i + 2], b[4 * i + 1]], [b[4 * i], b[4 * i + 3]], [b[4 * i + 2], b[4 * i + 3]]] as const) {
      const q = map.project([x, y]);
      lo = Math.min(lo, q.x);
      hi = Math.max(hi, q.x);
    }
    if (hi - lo < LABEL_MIN_BOX) return;
    out.push({ code: z.code, dist: Math.hypot(p.x - W / 2, p.y - H / 2) });
  });
  return out;
}

function layerOptions(ml: ML, map: MlMap, v: ZonageView, heading: { current: number }): HicHostProps["layerOptions"] {
  const anchors = new Map<string, { lngLat: [number, number]; x: number; y: number; z: number; unit: number }>();
  const anchor = (code: string) => {
    let a = anchors.get(code);
    const i = v.index.get(code);
    if (!a && i !== undefined) {
      const lp = v.d.zones[i].lp;
      const m = ml.MercatorCoordinate.fromLngLat(lp, 0);
      a = { lngLat: lp, x: m.x, y: m.y, z: m.z, unit: m.meterInMercatorCoordinateUnits() };
      anchors.set(code, a);
    }
    return a ?? null;
  };
  return {
    place: (key, { bearing, zoom }): PanelPlacement | null => {
      const s = zonageStore.getState();
      const code = key.startsWith("zn:") ? key.slice(3) : key === compareKey("A") ? s.selection : key === compareKey("B") ? s.compare : null;
      const a = code ? anchor(code) : null;
      if (!a) return null;
      const c = map.getCenter();
      const ratio = Math.min(DISTANCE[1], Math.max(DISTANCE[0], pxPerMeter(map, [c.lng, c.lat], bearing) / pxPerMeter(map, a.lngLat, bearing) || 1));
      return placeGround(a, LABEL_SIZE.w, LABEL_SIZE.h, a.unit, SCALE * ratio * metersPerPixel(a.lngLat[1], zoom), heading.current, bearing);
    },
    effects: () => ({ fog: true, shadow: false, transition: "dissolve", transitionMs: TRANSITION_MS }),
    ghost: (key) => {
      const code = key.startsWith("zn:") ? key.slice(3) : null;
      const i = code ? v.index.get(code) : undefined;
      const s = zonageStore.getState();
      // le code sélectionné garde son accent sous un filtre (zonage.css) : fantôme ordinaire
      return i !== undefined && code !== s.selection && isDimmed(v.d.groups[v.d.zones[i].g].code, s.group) ? GROUND_GHOST_DIMMED : GROUND_GHOST;
    },
  };
}

function HicLabels({ ctx, view }: { ctx: SceneCtx; view: ZonageView }) {
  const { ml, map, metrics } = ctx;
  const labelled = useZonage((s) => s.labelled);
  const selection = useZonage((s) => s.selection);
  const compare = useZonage((s) => s.compare);
  const group = useZonage((s) => s.group);
  const heading = useRef(roundHeading(map.getBearing()));
  // lu une fois par la couche : lit l'état courant (codes, comparaison, cap) à chaque image
  const options = useMemo(() => layerOptions(ml, map, view, heading), [ml, map, view]);

  // --- choix des codes au sol : à l'arrivée, à moveend, toutes les 500 ms pendant un mouvement
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const choose = () => {
      const s = zonageStore.getState();
      const pair = comparedPair(s);
      const next = pickLabels(candidates(map, view, new Set(pair ?? [])), s.labelled, LABEL_MAX - (pair ? 2 : 0));
      const h = roundHeading(map.getBearing());
      const turned = h !== heading.current;
      heading.current = h;
      if (next.join(" ") !== s.labelled.join(" ")) zonageStore.setState({ labelled: next });
      if (turned) map.triggerRepaint();
    };
    const start = () => {
      timer ??= setInterval(choose, LABEL_EVERY_MS);
    };
    const end = () => {
      clearInterval(timer);
      timer = undefined;
      choose();
    };
    choose();
    map.on("movestart", start);
    map.on("moveend", end);
    const off = zonageStore.subscribe((s, prev) => {
      if (s.selection !== prev.selection || s.compare !== prev.compare) choose();
    });
    return () => {
      off();
      map.off("movestart", start);
      map.off("moveend", end);
      clearInterval(timer);
      zonageStore.setState({ labelled: [] });
    };
  }, [map, view]);

  const surfaces = useMemo<SurfaceSpec[]>(() => {
    const spec = (code: string, side?: "A" | "B"): SurfaceSpec[] => {
      const i = view.index.get(code);
      if (i === undefined) return [];
      const g = view.d.groups[view.d.zones[i].g];
      const selected = !side && code === selection;
      // les deux zones comparées restent pleines : elles sont le sujet de la comparaison
      const dimmed = !side && isDimmed(g.code, group);
      return [
        {
          key: side ? compareKey(side) : labelKey(code),
          ...LABEL_SIZE,
          // sélection ou atténuation changée : recapture tout de suite
          version: (selected ? 1 : 0) + (dimmed ? 2 : 0),
          focusable: true,
          mipmap: true,
          render: () => <ZoneLabel code={code} group={g.code} groupLabel={g.label} color={view.palette[g.code]} side={side} selected={selected} dimmed={dimmed} drawable />,
        },
      ];
    };
    const list = labelled.flatMap((c) => spec(c));
    if (selection && compare) list.push(...spec(selection, "A"), ...spec(compare, "B"));
    return list;
  }, [labelled, selection, compare, group, view]);

  return <HicHost ml={ml} map={map} metrics={metrics} surfaces={surfaces} layerOptions={options} onFallback={hicFallback} onActive={hicActive} />;
}

function ClassicMarks({ ctx, view }: { ctx: SceneCtx; view: ZonageView }) {
  const selection = useZonage((s) => s.selection);
  const compare = useZonage((s) => s.compare);
  if (!selection || !compare) return null;
  return (
    <>
      {([["A", selection], ["B", compare]] as const).map(([side, code]) => {
        const i = view.index.get(code);
        if (i === undefined) return null;
        const z = view.d.zones[i];
        const g = view.d.groups[z.g];
        return (
          <Pin key={side} ml={ctx.ml} map={ctx.map} at={z.lp} anchor="center" className="zn-flat">
            <ZoneLabel code={code} group={g.code} groupLabel={g.label} color={view.palette[g.code]} side={side} />
          </Pin>
        );
      })}
    </>
  );
}

export function ZonageScene({ ctx, view }: { ctx: SceneCtx; view: ZonageView }) {
  const mode = useTerritoire((s) => s.mode);
  const place = useTerritoire((s) => s.place);
  return (
    <>
      {mode === "hic" ? <HicLabels ctx={ctx} view={view} /> : <ClassicMarks ctx={ctx} view={view} />}
      {place?.mat && (
        <Pin ml={ctx.ml} map={ctx.map} at={place.at} anchor="bottom" className="zn-pin">
          <span className="zn-pin-dot" role="img" aria-label={`Adresse sélectionnée : ${place.label}`} />
        </Pin>
      )}
    </>
  );
}
