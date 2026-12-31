"use client";
/**
 * Mode classique du rinçage en cours : les mêmes inscriptions que les surfaces HTML-in-Canvas, en
 * marqueurs DOM toujours au premier plan. La fiche de l'équipe est replacée toutes les 250 ms sur
 * l'horloge commune (comme les camions de la Collecte) ; les étiquettes des vannes fermées et du
 * poteau ouvert sont fixes, 8 au plus, et partent avec l'étape. Comme dans la scène, des étiquettes
 * qui se recouvrent à l'écran s'empilent (tige plus haute) et la fiche passe au-dessus d'elles
 * (`stackLevels`, recalculé à la fin de chaque mouvement de caméra).
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Map as MlMap } from "maplibre-gl";
import { Pin } from "../../territoire/scene/Pin";
import { SURFACE_SIZE } from "../scene/marks";
import { CrewCard, crewAnchor, useFlushScene } from "./CrewCard";
import { stackLevels, STACK_GAP_PX } from "./live";
import { ValveTag } from "./ValveTag";

/** Tige d'une étiquette au niveau 0 (px) ; chaque niveau l'allonge d'une étiquette et d'un écart. */
const STEM_PX = 20;
const stem = (level: number) => ({ height: STEM_PX + level * (SURFACE_SIZE.valve.h + STACK_GAP_PX) });

/** Rend à nouveau le composant à la fin de chaque mouvement de caméra. */
function useMoveEnd(map: MlMap): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const bump = () => setN((x) => x + 1);
    map.on("moveend", bump);
    return () => void map.off("moveend", bump);
  }, [map]);
  return n;
}

type ML = typeof import("maplibre-gl");

/** Fiche de l'équipe : marqueur replacé toutes les 250 ms. */
function CrewPin({ ml, map, level }: { ml: ML; map: MlMap; level: number }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const div = document.createElement("div");
    div.className = "aq-pin aq-crew-pin";
    // un clic sur la fiche ne doit pas atteindre la carte (qui désélectionnerait)
    div.addEventListener("click", (e) => e.stopPropagation());
    const marker = new ml.Marker({ element: div, anchor: "bottom" }).setLngLat(crewAnchor(Date.now()) ?? map.getCenter()).addTo(map);
    const tick = setInterval(() => {
      const at = crewAnchor(Date.now());
      if (at) marker.setLngLat(at);
    }, 250);
    setEl(div);
    return () => {
      clearInterval(tick);
      marker.remove();
    };
  }, [ml, map]);
  return el
    ? createPortal(
        <>
          <CrewCard />
          <span className="aq-stem" style={stem(level)} aria-hidden="true" />
        </>,
        el,
      )
    : null;
}

export function FlushMarkers({ ml, map }: { ml: ML; map: MlMap }) {
  const { crew, tags } = useFlushScene();
  useMoveEnd(map);
  // l'équipe se tient au poteau quand l'étape a des étiquettes : sa fiche passe au-dessus d'elles
  const at = crew && tags.length ? crewAnchor(Date.now()) : null;
  const { levels, crew: crewLevel } = stackLevels(
    tags.map((t) => map.project(t.at)),
    SURFACE_SIZE.valve,
    at ? map.project(at) : null,
    SURFACE_SIZE.crew,
    { w: map.getCanvas().clientWidth, h: map.getCanvas().clientHeight },
  );
  return (
    <>
      {tags.map((t, i) => (
        <Pin key={t.key} ml={ml} map={map} at={t.at} anchor="bottom" className="aq-pin aq-flush-tag-pin">
          <ValveTag tag={t} />
          <span className="aq-stem" style={stem(levels[i])} aria-hidden="true" />
        </Pin>
      ))}
      {crew && <CrewPin ml={ml} map={map} level={crewLevel} />}
    </>
  );
}
