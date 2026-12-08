"use client";
/**
 * Inscriptions de la Collecte dans la scène : une fiche par camion en service (`TruckCard`), 8 au plus,
 * seulement si elle tient entière dans la zone libre de la carte (ni sous le panneau, la fiche ou la
 * frise, ni hors champ), la sélectionnée d'abord, puis celles des camions en retard, puis les fiches
 * déjà montées (hystérésis), puis les
 * plus proches du centre de la zone libre, sans qu'une fiche en recouvre une autre (`pickCards`).
 *  - HTML-in-Canvas : surface face caméra au-dessus du camion (`truck:<tournée>`), masquée par les
 *    bâtiments. Un camion qui roule a une surface mobile : la couche relit sa position à chaque image
 *    (`anchorAt`, horloge commune par `simNow`) ; à l'arrêt (pause, vidage), une surface fixe. Un camion
 *    au garage ou rentré n'a pas de fiche (démontée, pas garée : plus de redessin, plus de focus). La
 *    fiche du camion sélectionné change de `version` : son liseré est recapturé sans attendre.
 *  - Classique : marqueurs DOM équivalents, replacés toutes les 250 ms.
 * Pendant une relecture (`replay.ts`), les fiches des camions en direct laissent la place à une seule :
 * celle du camion rejoué (`ReplayCard`, surface mobile sur l'horloge de la relecture pendant la lecture,
 * fixe en pause et replacée à chaque déplacement du curseur ; ou marqueur DOM replacé à chaque image de
 * la lecture), soumise aux mêmes règles (zone libre, 8 au plus) ; le fantôme a son point.
 * Avec `?hicTest=moving` (vérifications de bout en bout), seulement les surfaces de test : deux hôtes
 * HTML-in-Canvas ne peuvent pas coexister (même couche `hic-panels`).
 */
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import type { Map as MlMap } from "maplibre-gl";
import { positionAt, type Run } from "@/lib/collecte/run";
import { metersPerPixel, placePanel, pxPerMeter, type PanelPlacement } from "../../../hic3d/geometry";
import { HicHost, type HicHostProps, type SurfaceSpec } from "../../../hic3d/HicHost";
import { TRANSITION_MS, type LngLat } from "../../../hic3d/panelLayer";
import { hicActive, hicFallback, simNow } from "../../store";
import { useTerritoire } from "../../useTerritoire";
import type { SceneCtx } from "../types";
import { freeArea } from "./camera";
import { followReplay, ReplayCard, ReplayPin, useReplay, useReplayRuns, useReplayT } from "./Ghost";
import { replayNow, replayStore } from "./replay";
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

/**
 * Rend à nouveau le composant à la fin de chaque mouvement de caméra, à chaque redimensionnement, et
 * juste après un changement de `layout` (la fiche de la tournée qui s'ouvre ou se ferme change la zone
 * libre : elle n'est mesurable qu'une fois affichée).
 */
function useCameraMoves(map: MlMap, layout: unknown): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const bump = () => setN((x) => x + 1);
    map.on("moveend", bump);
    map.on("resize", bump);
    return () => {
      map.off("moveend", bump);
      map.off("resize", bump);
    };
  }, [map]);
  useEffect(() => {
    const id = requestAnimationFrame(() => setN((x) => x + 1));
    return () => cancelAnimationFrame(id);
  }, [layout]);
  return n;
}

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

/** Clé de la fiche du camion rejoué. */
const REPLAY_KEY = "truck:relecture";

function HicCards({ ctx, m, views, replay, selection }: { ctx: SceneCtx; m: CollecteModel; views: readonly TruckView[]; replay: { main: Run; ghost: Run | null } | null; selection: string | null }) {
  const { ml, map, metrics } = ctx;
  // relecture en pause : fiche fixe, à l'heure du curseur (-1 pendant la lecture)
  const paused = useStore(replayStore, (s) => (s.playing ? -1 : s.t));
  // positions des fiches fixes (camions à l'arrêt), lues par la couche à chaque image
  const fixed = useMemo(() => new Map<string, LngLat>(), []);
  const options = useMemo(() => layerOptions(ml, map, fixed), [ml, map, fixed]);
  // une fonction de suivi par exécution (stable tant que l'exécution ne change pas)
  const follows = useMemo(() => new WeakMap<Run, (now: number) => LngLat | null>(), []);
  const main = replay?.main ?? null;
  const ghost = replay?.ghost ?? null;
  const replayAnchor = useMemo(() => (main ? followReplay(m, main) : null), [m, main]);
  const surfaces = useMemo<SurfaceSpec[]>(() => {
    fixed.clear();
    if (main && replayAnchor) {
      const playing = paused < 0;
      if (!playing) {
        const at = replayAnchor(Date.now());
        if (at) fixed.set(REPLAY_KEY, at);
      }
      return [{ key: REPLAY_KEY, ...CARD_SIZE, version: 0, focusable: true, ...(playing ? { moving: true, anchorAt: replayAnchor } : {}), render: () => <ReplayCard m={m} main={main} ghost={ghost} drawable cardKey={REPLAY_KEY} /> }];
    }
    return views.map((v) => {
      const key = cardKey(v.id);
      if (!v.moving) fixed.set(key, v.pos.at);
      let anchorAt = follows.get(v.run);
      if (!anchorAt) follows.set(v.run, (anchorAt = follow(m, v.run)));
      return { key, ...CARD_SIZE, version: v.id === selection ? 1 : 0, focusable: true, ...(v.moving ? { moving: true, anchorAt } : {}), render: () => <TruckCard view={v} drawable /> };
    });
  }, [views, m, fixed, follows, main, ghost, replayAnchor, paused, selection]);
  // curseur déplacé en pause : la fiche fixe change de place, une image
  useEffect(() => {
    if (paused >= 0) map.triggerRepaint();
  }, [paused, map]);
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
  const replay = useReplay();
  const runs = useReplayRuns(m);
  // pendant une relecture, quelques rendus par seconde : la fiche suit la zone libre
  useReplayT();
  useCameraMoves(ctx.map, selection);
  // zone libre de la carte (px du canvas), relue à chaque rendu (chaque seconde, mouvement de caméra,
  // sélection) : la fiche, le panneau replié ou déplié, la frise
  const free = freeArea(ctx.map);
  const cx = (free[0] + free[2]) / 2;
  const cy = (free[1] + free[3]) / 2;
  // fiches candidates : camion en service projeté à l'écran, fiche posée au-dessus (marge comprise)
  const replaying = replay.active && runs.main !== null;
  const onDuty = replaying ? [] : trucks.filter((v) => v.onDuty);
  const cand = (id: string, at: [number, number], late = false) => {
    const p = ctx.map.project(at);
    const rect: Rect = [p.x - CARD_SIZE.w / 2 - GAP_PX, p.y - LIFT_PX - CARD_SIZE.h - GAP_PX, p.x + CARD_SIZE.w / 2 + GAP_PX, p.y - LIFT_PX + GAP_PX];
    return { id, d: Math.hypot(p.x - cx, p.y - cy), rect, late };
  };
  const cands = replaying ? [cand(REPLAY_KEY, positionAt(m.g, runs.main!, replayNow()).at)] : onDuty.map((v) => cand(v.id, v.pos.at, v.late));
  // hystérésis : les fiches montées au rendu précédent restent tant qu'elles sont dans la zone libre
  const prev = useRef<string[]>([]);
  const picked = pickCards(cands, { selected: replaying ? REPLAY_KEY : selection, free, prev: prev.current });
  prev.current = picked;
  const ids = picked.join(",");
  // ordre stable (celui du jour) : une fiche ne change pas de rang quand les camions bougent
  const shown = useMemo(() => new Set(ids.split(",")), [ids]);
  const views = onDuty.filter((v) => shown.has(v.id));
  const replayCard = replaying && shown.has(REPLAY_KEY) ? { main: runs.main!, ghost: runs.ghost } : null;
  if (hic) return <HicCards ctx={ctx} m={m} views={views} replay={replayCard} selection={selection} />;
  if (replayCard) return <ReplayPin ml={ctx.ml} map={ctx.map} m={m} main={replayCard.main} ghost={replayCard.ghost} />;
  return (
    <>
      {views.map((v) => (
        <TruckPin key={v.id} ml={ctx.ml} map={ctx.map} m={m} view={v} />
      ))}
    </>
  );
}
