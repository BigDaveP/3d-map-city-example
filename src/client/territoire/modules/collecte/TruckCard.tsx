"use client";
/**
 * Fiche d'un camion : « Équipe 3 · ordures », un seul chiffre mis en avant (l'écart de la fin projetée
 * au plan : « +12 min » ou « à l'heure ») et, en petit, l'avancement et le remplissage (pendant une
 * panne : « Panne — arrêt 47 min »). Le même bouton
 * sert de surface face caméra qui suit le camion dans la scène (`drawable`, HTML-in-Canvas) et de
 * marqueur DOM en mode classique. Focusable au clavier ; il ouvre la fiche de la tournée.
 */
import { useThrottled } from "../../../hic3d/useThrottled";
import { cardLine, selectTour, useCollecteSel, type TruckView } from "./state";

/** Taille de la surface dans la scène (px CSS). */
export const CARD_SIZE = { w: 168, h: 66 } as const;
export const cardKey = (id: string) => `truck:${id}`;

export function TruckCard({ view, drawable }: { view: TruckView; drawable?: boolean }) {
  const { selection } = useCollecteSel();
  const selected = selection === view.id;
  // texte affiché : au plus une mise à jour toutes les 2 s (une capture par élément toutes les 2 s)
  const shown = useThrottled(`${view.gap}|${cardLine(view)}|${view.late ? 1 : 0}`);
  const [gap, line, late] = shown.split("|");
  const scene = drawable ? { "data-panel": cardKey(view.id), drawable: "", style: { width: CARD_SIZE.w, height: CARD_SIZE.h } } : {};
  return (
    <button
      type="button"
      className="cl-card"
      data-late={late === "1" || undefined}
      aria-pressed={selected}
      aria-label={`${view.title} : ${gap === "à l'heure" ? "à l'heure" : `${gap} sur le plan`}, ${line.replace(" · ", ", ")} (simulé). Ouvrir la fiche de la tournée.`}
      onClick={() => selectTour(view.id)}
      {...scene}
    >
      <span className="cl-card-t">{view.title}</span>
      <span className="cl-card-fig aq-num">{gap}</span>
      <span className="cl-card-sub aq-num">{line}</span>
    </button>
  );
}
