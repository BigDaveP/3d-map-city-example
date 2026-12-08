"use client";
/**
 * Inscriptions de la Collecte dans la scène : une fiche par camion en service dans la vue (`TruckCard`),
 * 8 au plus, les plus proches du centre de la vue, le camion sélectionné toujours, sans qu'une fiche en
 * recouvre une autre à l'écran (`pickCards`).
 *  - HTML-in-Canvas : surface face caméra au-dessus du camion (`truck:<tournée>`), masquée par les
 *    bâtiments. Un camion qui roule a une surface mobile : la couche relit sa position à chaque image
 *    (`anchorAt`, horloge commune par `simNow`) ; à l'arrêt (pause, vidage), une surface fixe. Un camion
 *    au garage ou rentré n'a pas de fiche (démontée, pas garée : plus de redessin, plus de focus).
 *  - Classique : marqueurs DOM équivalents, replacés toutes les 250 ms.
 * Avec `?hicTest=moving` (vérifications de bout en bout), seulement les surfaces de test : deux hôtes
 * HTML-in-Canvas ne peuvent pas coexister (même couche `hic-panels`).
 */
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Map as MlMap } from "maplibre-gl";
import { positionAt, type Run } from "@/lib/collecte/run";
import { metersPerPixel, placePanel, pxPerMeter, type PanelPlacement } from "../../../hic3d/geometry";
import { HicHost, type HicHostProps, type SurfaceSpec } from "../../../hic3d/HicHost";
import { TRANSITION_MS, type LngLat } from "../../../hic3d/panelLayer";
import { hicActive, hicFallback, simNow } from "../../store";
import { useTerritoire } from "../../useTerritoire";
import type { SceneCtx } from "../types";
import { pickCards, type CollecteModel, type Rect } from "./live";
import { useCollecteSel, useTrucks, type TruckView } from "./state";
import { CARD_SIZE, cardKey, TruckCard } from "./TruckCard";

type ML = typeof import("maplibre-gl");

/** Surfaces de test (vérifications de bout en bout) : chargées seulement avec `?hicTest=moving`. */
const MovingFixture = dynamic(() => import("../../../hic3d/MovingFixture"), { ssr: false });

/** Le drapeau de test `?hicTest=moving` est-il posé ? (lu une fois par page) */
export const movingTest = () => typeof location !== "undefined" && new URLSearchParams(location.search).get("hicTest") === "moving";

/** Taille d'un px CSS de la fiche, en px écran au centre de la vue. */
const SCALE = 1;
/** Compensation de la distance, bornée : les fiches restent lisibles au loin, discrètes au premier plan. */
const DISTANCE: [number, number] = [0.7, 2];
/** Hauteur du bas de la fiche au-dessus du camion (px CSS de la fiche). */
const LIFT_PX = 12;
/** Marge entre deux fiches à l'écran (px). */
const GAP_PX = 4;

/** Position du camion à l'instant `now` (horloge murale) sur l'horloge commune ; null hors service. Ne lève jamais. */
function follow(m: CollecteModel, run: Run): (now: number) => LngLat | null {
  return (now) => {
    try {
      const p = positionAt(m.g, run, simNow(now));
      return p.state === "avant" || p.state === "fini" ? null : p.at;
    } catch {
      return null;
    }
  };
}

interface View {
  center: [number, number];
  /** emprise visible [ouest, sud, est, nord], élargie d'un dixième */
  box: [number, number, number, number];
}

function viewOf(map: MlMap): View {
  const b = map.getBounds();
  const dx = (b.getEast() - b.getWest()) / 10;
  const dy = (b.getNorth() - b.getSouth()) / 10;
  return { center: map.getCenter().toArray() as [number, number], box: [b.getWest() - dx, b.getSouth() - dy, b.getEast() + dx, b.getNorth() + dy] };
}

/** Centre et emprise de la vue, relus à la fin de chaque mouvement de caméra. */
function useView(map: MlMap): View {
  const [view, setView] = useState(() => viewOf(map));
  useEffect(() => {
    const update = () => setView(viewOf(map));
    map.on("moveend", update);
    return () => void map.off("moveend", update);
  }, [map]);
  return view;
}

const inBox = ([x, y]: [number, number], [w, s, e, n]: View["box"]) => x >= w && x <= e && y >= s && y <= n;

function layerOptions(ml: ML, map: MlMap, fixed: Map<string, LngLat>): HicHostProps["layerOptions"] {
  return {
    place: (key, { bearing, pitch, zoom, at }): PanelPlacement | null => {
      // camion qui roule : position de l'image (`at`) ; à l'arrêt : sa position fixe
      const p = at ?? fixed.get(key);
      if (!p) return null;
      const m = ml.MercatorCoordinate.fromLngLat(p, 0);
      const c = map.getCenter();
      const ratio = Math.min(DISTANCE[1], Math.max(DISTANCE[0], pxPerMeter(map, [c.lng, c.lat], bearing) / pxPerMeter(map, p, bearing) || 1));
      const mPerPx = SCALE * ratio * metersPerPixel(p[1], zoom);
      return placePanel(m, CARD_SIZE.w, CARD_SIZE.h, m.meterInMercatorCoordinateUnits(), mPerPx, LIFT_PX * mPerPx, "billboard", bearing, pitch, 0);
    },
    effects: () => ({ fog: true, shadow: false, transition: "dissolve", transitionMs: TRANSITION_MS }),
    ghost: () => 0,
  };
}

function HicCards({ ctx, m, views }: { ctx: SceneCtx; m: CollecteModel; views: readonly TruckView[] }) {
  const { ml, map, metrics } = ctx;
  // positions des fiches fixes (camions à l'arrêt), lues par la couche à chaque image
  const fixed = useMemo(() => new Map<string, LngLat>(), []);
  const options = useMemo(() => layerOptions(ml, map, fixed), [ml, map, fixed]);
  // une fonction de suivi par exécution (stable tant que l'exécution ne change pas)
  const follows = useMemo(() => new WeakMap<Run, (now: number) => LngLat | null>(), []);
  const surfaces = useMemo<SurfaceSpec[]>(() => {
    fixed.clear();
    return views.map((v) => {
      const key = cardKey(v.id);
      if (!v.moving) fixed.set(key, v.pos.at);
      let anchorAt = follows.get(v.run);
      if (!anchorAt) follows.set(v.run, (anchorAt = follow(m, v.run)));
      return { key, ...CARD_SIZE, version: 0, focusable: true, ...(v.moving ? { moving: true, anchorAt } : {}), render: () => <TruckCard view={v} drawable /> };
    });
  }, [views, m, fixed, follows]);
  return <HicHost ml={ml} map={map} metrics={metrics} surfaces={surfaces} layerOptions={options} onFallback={hicFallback} onActive={hicActive} />;
}

/** Marqueur DOM d'un camion (mode classique), replacé toutes les 250 ms sur l'horloge commune. */
function TruckPin({ ml, map, m, view }: { ml: ML; map: MlMap; m: CollecteModel; view: TruckView }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const run = useRef(view.run);
  run.current = view.run;
  const start = useRef(view.pos.at);
  useEffect(() => {
    const div = document.createElement("div");
    div.className = "cl-pin";
    // un clic sur la fiche ne doit pas atteindre la carte (qui désélectionnerait)
    div.addEventListener("click", (e) => e.stopPropagation());
    const marker = new ml.Marker({ element: div, anchor: "bottom", offset: [0, -10] }).setLngLat(start.current).addTo(map);
    const tick = setInterval(() => {
      const at = follow(m, run.current)(Date.now());
      if (at) marker.setLngLat(at);
    }, 250);
    setEl(div);
    return () => {
      clearInterval(tick);
      marker.remove();
    };
  }, [ml, map, m]);
  return el ? createPortal(<TruckCard view={view} />, el) : null;
}

export function CollecteScene({ ctx, m }: { ctx: SceneCtx; m: CollecteModel }) {
  const mode = useTerritoire((s) => s.mode);
  const [test] = useState(movingTest);
  if (test) return mode === "hic" ? <MovingFixture ml={ctx.ml} map={ctx.map} metrics={ctx.metrics} onFallback={hicFallback} /> : null;
  return <Trucks ctx={ctx} m={m} hic={mode === "hic"} />;
}

function Trucks({ ctx, m, hic }: { ctx: SceneCtx; m: CollecteModel; hic: boolean }) {
  const { trucks } = useTrucks(m);
  const { selection } = useCollecteSel();
  const view = useView(ctx.map);
  // camions en service dans la vue (un camion hors champ n'a pas de fiche, sauf le sélectionné)
  const onDuty = trucks.filter((v) => v.onDuty && (v.id === selection || inBox(v.pos.at, view.box)));
  // emprise de chaque fiche à l'écran (au-dessus du camion) : une fiche qui en recouvrirait une autre est écartée
  const rect = (id: string): Rect | null => {
    const v = onDuty.find((x) => x.id === id);
    if (!v) return null;
    const p = ctx.map.project(v.pos.at);
    return [p.x - CARD_SIZE.w / 2 - GAP_PX, p.y - LIFT_PX - CARD_SIZE.h - GAP_PX, p.x + CARD_SIZE.w / 2 + GAP_PX, p.y - LIFT_PX + GAP_PX];
  };
  const ids = pickCards(onDuty.map((v) => ({ id: v.id, at: v.pos.at })), view.center, selection, 8, rect).join(",");
  // ordre stable (celui du jour) : une fiche ne change pas de rang quand les camions bougent
  const shown = useMemo(() => new Set(ids.split(",")), [ids]);
  const views = onDuty.filter((v) => shown.has(v.id));
  if (hic) return <HicCards ctx={ctx} m={m} views={views} />;
  return (
    <>
      {views.map((v) => (
        <TruckPin key={v.id} ml={ctx.ml} map={ctx.map} m={m} view={v} />
      ))}
    </>
  );
}
