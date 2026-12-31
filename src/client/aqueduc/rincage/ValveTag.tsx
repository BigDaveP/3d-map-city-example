"use client";
/**
 * Étiquette d'une vanne fermée (« Fermée ») ou du poteau ouvert (« Ouvert ») de l'étape en cours du
 * rinçage, avec son libellé réel. La même étiquette sert de surface face caméra fixe (`drawable`,
 * HTML-in-Canvas) et de marqueur DOM en mode classique. Information seulement : la fiche de l'équipe
 * porte les mêmes vannes et le même poteau, et c'est elle qui se choisit au clavier.
 */
import { SURFACE_SIZE } from "../scene/marks";
import type { FlushTag } from "./live";

export function ValveTag({ tag, drawable }: { tag: FlushTag; drawable?: boolean }) {
  const scene = drawable ? { "data-panel": tag.key, drawable: "", style: { width: SURFACE_SIZE[tag.kind].w, height: SURFACE_SIZE[tag.kind].h } } : {};
  const what = tag.kind === "valve" ? "Vanne" : "Poteau d'incendie";
  return (
    <div className="aq-flush-tag" data-kind={tag.kind} data-flush-tag={tag.key} role="img" aria-label={`${what} ${tag.id} : ${tag.text.toLowerCase()} (rinçage simulé)`} {...scene}>
      <span className="aq-key" aria-hidden="true" />
      <span className="aq-flush-tag-id">{tag.id}</span>
      <b>{tag.text}</b>
    </div>
  );
}
