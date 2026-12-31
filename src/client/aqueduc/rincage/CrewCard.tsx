"use client";
/**
 * Fiche de l'équipe de rinçage (spec 5.3) : « Équipe de rinçage · étape k sur N », un seul chiffre (le
 * temps restant de l'étape) et, en petit, la phase, les vannes et le poteau, le volume et les vannes
 * de l'étape (P40), « +N » pour les vannes sans étiquette, et le crédit des vannes et poteaux. Le même
 * bouton sert de surface mobile face caméra (`drawable`, HTML-in-Canvas) et de marqueur DOM en mode
 * classique ; il ouvre l'étape dans la section du plan. Son HTML ne change qu'à une minute ou une phase
 * (`CrewView.key`), et au plus une fois toutes les 2 s.
 *
 * Aussi : le rinçage en cours à l'heure de l'horloge commune, relu toutes les secondes, pour la scène
 * des deux modes (`useFlushScene`), et la position de l'équipe à un instant (`crewAnchor`).
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { activeFlush, flushAt } from "@/lib/aqueduc/rincagePlan";
import { RINCAGE_CREDIT } from "@/lib/territoire/about";
import type { EnvAction } from "@/lib/territoire/day";
import { useThrottled } from "../../hic3d/useThrottled";
import { simNow, territoireStore } from "../../territoire/store";
import { useSimNow, useTerritoire } from "../../territoire/useTerritoire";
import { SURFACE_SIZE } from "../scene/marks";
import { onRincageData, rincageData } from "./data";
import { crewView, liveFlush, stepTags, type CrewView, type FlushTag } from "./live";
import { revealFlush } from "./mount";

/** Clé de la surface de la fiche : une seule équipe, la même d'une étape à l'autre. */
export const CREW_KEY = "crew:rincage";

const NO_VALVES: Readonly<Record<string, [number, number]>> = {};
/** Positions des vannes (données du rinçage), dès qu'elles arrivent. */
export function useValveAt(): Readonly<Record<string, [number, number]>> {
  return useSyncExternalStore(
    onRincageData,
    () => rincageData()?.valves ?? NO_VALVES,
    () => NO_VALVES,
  );
}

/**
 * Position [lng, lat] de l'équipe à l'instant `now` (horloge murale) sur l'horloge commune ; null hors
 * d'une étape. Lue à chaque image par la couche (surface mobile) et par le marqueur classique.
 */
export function crewAnchor(now: number): [number, number] | null {
  const t = simNow(now);
  const f = activeFlush(t, territoireStore.getState().actions);
  return f ? flushAt(f, t).crew : null;
}

interface FlushScene {
  crew: boolean;
  tags: FlushTag[];
  /** équipe et clés des étiquettes : les positions ne dépendent que des clés */
  sig: string;
}

function flushScene(t: number, actions: readonly EnvAction[], valveAt: Readonly<Record<string, [number, number]>>): FlushScene {
  const live = liveFlush(t, actions);
  const crew = live?.s.crew != null;
  const tags = live ? stepTags(live.f, live.s, valveAt).tags : [];
  return { crew, tags, sig: `${crew ? 1 : 0}|${tags.map((x) => x.key).join(",")}` };
}

/**
 * Ce que la scène montre du rinçage à l'heure de l'horloge, relu toutes les secondes et à chaque
 * changement d'horloge ou d'action : l'équipe est-elle dehors, et les étiquettes de l'étape en cours.
 * Le composant n'est rendu à nouveau que si l'un des deux change (pas à chaque seconde).
 */
export function useFlushScene(): FlushScene {
  const actions = useTerritoire((s) => s.actions);
  const clock = useTerritoire((s) => s.clock);
  const valveAt = useValveAt();
  const [scene, setScene] = useState(() => flushScene(simNow(), actions, valveAt));
  useEffect(() => {
    const tick = () => {
      const next = flushScene(simNow(), actions, valveAt);
      setScene((prev) => (prev.sig === next.sig ? prev : next));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [actions, clock, valveAt]);
  return scene;
}

/** Fiche de l'équipe à l'heure de l'horloge, relue toutes les secondes ; null hors d'une étape. */
function useCrewView(): CrewView | null {
  const t = useSimNow();
  const actions = useTerritoire((s) => s.actions);
  const valveAt = useValveAt();
  const f = activeFlush(t, actions);
  return f ? crewView(f, t, valveAt) : null;
}

export function CrewCard({ drawable }: { drawable?: boolean }) {
  const live = useCrewView();
  // contenu en une chaîne, comparée par valeur : elle ne change qu'avec `key` (minute, phase, « +N »),
  // et le rendu suit au plus toutes les 2 s
  const shown = useThrottled(live ? JSON.stringify(live) : "");
  if (!shown) return null;
  const v = JSON.parse(shown) as CrewView;
  const scene = drawable ? { "data-panel": CREW_KEY, drawable: "", style: { width: SURFACE_SIZE.crew.w, height: SURFACE_SIZE.crew.h } } : {};
  return (
    <button
      type="button"
      className="aq-crew"
      data-crew=""
      aria-label={`${v.title} : ${v.remaining} restantes, ${v.phase.toLowerCase()} ; ${v.state} ; ${v.volume} (simulé). Ouvrir l'étape dans le plan du rinçage.`}
      onClick={() => revealFlush(v.step)}
      {...scene}
    >
      <span className="aq-crew-t">{v.title}</span>
      <span className="aq-crew-row">
        <span className="aq-crew-fig aq-num">{v.remaining}</span>
        <span className="aq-crew-phase">{v.phase}</span>
      </span>
      <span className="aq-crew-sub">
        {v.state}
        {v.more > 0 && <b className="aq-crew-more"> · +{v.more}</b>}
      </span>
      <span className="aq-crew-sub">{v.volume}</span>
      <span className="aq-crew-credit">{RINCAGE_CREDIT}</span>
    </button>
  );
}
