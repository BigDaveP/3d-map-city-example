"use client";
/**
 * Surfaces de test des vérifications de bout en bout (jamais montées sans le drapeau de requête
 * `?hicTest=moving`) : `n` surfaces (1 par défaut, 8 au plus avec `&n=8`) suivent chacune un point
 * qui parcourt 200 m vers l'est en 4 s, en aller-retour, à partir du centre de la vue au montage
 * (lignes parallèles espacées de 150 m). Le texte change toutes les 250 ms (distance parcourue) : la
 * cadence de capture d'une surface mobile (une toutes les 2 s) est vérifiée contre une donnée plus
 * rapide qu'elle. Générique : l'environnement qui la monte ne lui passe que la carte.
 * Pilotage : `window.__hicTest = { clicks }` (clics reçus par les surfaces).
 */
import { useEffect, useMemo, useState } from "react";
import type { Map as MlMap } from "maplibre-gl";
import { HicHost, type HicHostProps, type SurfaceSpec } from "./HicHost";
import type { Metrics } from "./metrics";

type ML = typeof import("maplibre-gl");

const W = 172;
const H = 40;
const TRIP_M = 200;
const TRIP_MS = 4000;
const TEXT_MS = 250;
const SPACING_M = 150;
/** au-dessus des toits : la surface reste visible et cliquable (l'occlusion est vérifiée ailleurs) */
const LIFT_M = 40;
const M_PER_DEG_LAT = 111_320;

export const fixtureKey = (i: number) => `test:moving:${i}`;

/** Distance parcourue (m) à l'instant `now` (aller-retour de 2 × 4 s depuis `t0`). */
function travelled(t0: number, now: number) {
  const s = (((now - t0) % (2 * TRIP_MS)) + 2 * TRIP_MS) % (2 * TRIP_MS);
  return (TRIP_M * (s < TRIP_MS ? s : 2 * TRIP_MS - s)) / TRIP_MS;
}

function Tag({ k, t0, onClick }: { k: string; t0: number; onClick(): void }) {
  const scene = { "data-panel": k, drawable: "" };
  const [m, setM] = useState(() => travelled(t0, Date.now()));
  useEffect(() => {
    const id = setInterval(() => setM(travelled(t0, Date.now())), TEXT_MS);
    return () => clearInterval(id);
  }, [t0]);
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ width: W, height: H, boxSizing: "border-box", border: "2px solid #1d5fd1", borderRadius: 6, background: "#fff", color: "#142133", font: "600 13px system-ui, sans-serif", cursor: "pointer" }}
      {...scene}
    >
      Surface de test · {Math.round(m)} m
    </button>
  );
}

export default function MovingFixture({ ml, map, metrics, onFallback }: { ml: ML; map: MlMap; metrics: Metrics; onFallback(reason: string): void }) {
  const [{ origin, t0, n }] = useState(() => {
    const c = map.getCenter();
    const q = Number(new URLSearchParams(location.search).get("n"));
    return { origin: [c.lng, c.lat] as [number, number], t0: Date.now(), n: Number.isInteger(q) && q >= 1 && q <= 8 ? q : 1 };
  });
  useEffect(() => {
    const w = window as unknown as { __hicTest?: { clicks: number } };
    w.__hicTest = { clicks: 0 };
    return () => void delete w.__hicTest;
  }, []);
  const surfaces = useMemo<SurfaceSpec[]>(() => {
    const mPerDegLng = M_PER_DEG_LAT * Math.cos((origin[1] * Math.PI) / 180);
    const click = () => {
      const w = window as unknown as { __hicTest?: { clicks: number } };
      if (w.__hicTest) w.__hicTest.clicks++;
    };
    return Array.from({ length: n }, (_, i) => {
      const k = fixtureKey(i);
      const lat = origin[1] + ((i - (n - 1) / 2) * SPACING_M) / M_PER_DEG_LAT;
      return {
        key: k,
        w: W,
        h: H,
        version: 0,
        focusable: true,
        moving: true,
        anchorAt: (now: number): [number, number] => [origin[0] + travelled(t0, now) / mPerDegLng, lat],
        render: () => <Tag k={k} t0={t0} onClick={click} />,
      };
    });
  }, [origin, t0, n]);
  const options = useMemo<HicHostProps["layerOptions"]>(
    () => ({
      anchor: () => ({ lng: origin[0], lat: origin[1], lift: LIFT_M, facade: 0 }),
      orientation: () => "billboard",
      effects: () => ({ fog: false, shadow: false, transition: "none", transitionMs: 0 }),
    }),
    [origin],
  );
  return <HicHost ml={ml} map={map} metrics={metrics} surfaces={surfaces} layerOptions={options} onFallback={onFallback} />;
}
