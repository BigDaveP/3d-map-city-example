"use client";
/**
 * Surfaces HTML-in-Canvas du rinçage en cours, ajoutées à celles de l'aqueduc (`scene/Surfaces.tsx`) :
 *  - `crew:rincage` : la fiche de l'équipe, surface mobile face caméra (`moving`, `anchorAt` sur
 *    l'horloge commune), recapturée au plus toutes les 2 s ;
 *  - `valve:<libellé>`, `hydrant:<poteau>` : étiquettes fixes face caméra des vannes fermées et du
 *    poteau ouvert de l'étape en cours, 8 au plus (`stepTags`).
 * Positions des étiquettes dans `fixed` (dans l'ordre de `stepTags`), lu par le placement de la couche à
 * chaque image ; des étiquettes qui se recouvrent à l'écran s'empilent, et la fiche passe au-dessus.
 */
import type { SurfaceSpec } from "../../hic3d/HicHost";
import { SURFACE_SIZE } from "../scene/marks";
import { CREW_KEY, CrewCard, crewAnchor } from "./CrewCard";
import { STACK_GAP_PX, type FlushTag } from "./live";
import { ValveTag } from "./ValveTag";

/**
 * Hauteur du bas d'une étiquette (ou de la fiche) au-dessus de son point au niveau 0 (px CSS) ; chaque
 * niveau d'empilement (`stackLevels`) l'élève de la hauteur d'une étiquette et d'un écart.
 */
export const TAG_LIFT_PX = 14;
export const liftPx = (level: number) => TAG_LIFT_PX + level * (SURFACE_SIZE.valve.h + STACK_GAP_PX);

export function flushSurfaces(scene: { crew: boolean; tags: readonly FlushTag[] }, fixed: Map<string, [number, number]>): SurfaceSpec[] {
  fixed.clear();
  for (const t of scene.tags) fixed.set(t.key, t.at);
  return [
    ...scene.tags.map((t) => ({ key: t.key, ...SURFACE_SIZE[t.kind], version: 0, focusable: false, render: () => <ValveTag tag={t} drawable /> })),
    ...(scene.crew ? [{ key: CREW_KEY, ...SURFACE_SIZE.crew, version: 0, focusable: true, moving: true, anchorAt: crewAnchor, render: () => <CrewCard drawable /> }] : []),
  ];
}
