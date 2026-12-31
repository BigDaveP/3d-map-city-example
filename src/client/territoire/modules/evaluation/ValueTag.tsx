"use client";
/**
 * Valeur de l'unité sélectionnée, posée sur l'unité (spec 5.2) : un seul chiffre, la valeur totale au
 * rôle ; le reste est dans la fiche. Surface face caméra `ev-value:<matricule>` à 12 m au-dessus de
 * l'unité en HTML-in-Canvas (`drawable`), marqueur DOM en mode classique. Elle suit l'unité affichée :
 * une autre unité du même point a une autre clé, donc une autre surface.
 */
import { moneyShort } from "@/lib/evaluation/aggregate";
import { NON_INSCRIT } from "./rows";

/** Taille de la surface dans la scène (px CSS). */
export const TAG_SIZE = { w: 150, h: 50 } as const;
export const valueKey = (mat: string) => `ev-value:${mat}`;

export function ValueTag({ mat, value, drawable }: { mat: string; value: number; drawable?: boolean }) {
  const scene = drawable ? { "data-panel": valueKey(mat), drawable: "", style: { width: TAG_SIZE.w, height: TAG_SIZE.h } } : {};
  const figure = value > 0 ? moneyShort(value) : NON_INSCRIT;
  return (
    <div className="ev-tag" role="note" aria-label={`Valeur au rôle de l'unité sélectionnée : ${figure}`} {...scene}>
      <span className="ev-tag-t">Valeur au rôle 2026</span>
      <span className="ev-tag-fig aq-num">{figure}</span>
    </div>
  );
}
