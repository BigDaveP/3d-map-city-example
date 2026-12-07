"use client";
/**
 * Environnement Collecte, version minimale (en attendant ses camions en direct, son panneau des
 * tournées et sa fiche) : cadrage sur les quartiers résidentiels, panneau à son nom avec l'état des
 * tournées du jour (lu dans le résumé de la collecte, comme l'accueil), mention de simulation et
 * attributions. Rien à monter, donc rien à démonter ; un focus de la cloche qui le vise est effacé
 * (rien encore à sélectionner). Scène vide, sauf les surfaces de test de `?hicTest=moving`.
 */
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { ADDRESSES_ATTRIBUTION, COLLECTE_MAP_ATTRIBUTION, ROADS_ATTRIBUTION } from "@/lib/territoire/about";
import { collecteStatus, ENV_REALITY } from "@/lib/territoire/home";
import { EnvPanel } from "../../shell/EnvPanel";
import { hicFallback, setFocus } from "../../store";
import { useResume, useSimNow, useTerritoire } from "../../useTerritoire";
import type { EnvModule, SceneCtx } from "../types";
import "./collecte.css";

/** Surfaces de test (vérifications de bout en bout) : chargées seulement avec `?hicTest=moving`. */
const MovingFixture = dynamic(() => import("../../../hic3d/MovingFixture"), { ssr: false });

/**
 * Rien encore dans la scène (les camions arrivent) ; avec `?hicTest=moving`, en mode HTML-in-Canvas,
 * les surfaces de test qui suivent un objet en mouvement.
 */
function CollecteScene({ ctx }: { ctx: SceneCtx }) {
  const mode = useTerritoire((s) => s.mode);
  const [test] = useState(() => new URLSearchParams(location.search).get("hicTest"));
  if (test !== "moving" || mode !== "hic") return null;
  return <MovingFixture ml={ctx.ml} map={ctx.map} metrics={ctx.metrics} onFallback={hicFallback} />;
}

function CollectePanel() {
  const t = useSimNow();
  const actions = useTerritoire((s) => s.actions);
  const resume = useResume();
  const focus = useTerritoire((s) => s.focus);
  useEffect(() => {
    if (focus?.env === "collecte") setFocus(null);
  }, [focus]);
  const status = collecteStatus(t, actions, resume);
  return (
    <EnvPanel
      env="collecte"
      className="cl-panel"
      subtitle={ENV_REALITY.collecte}
      operations={
        <p className="cl-status" data-tone={status.tone}>
          <span className="cl-dot" aria-hidden="true" />
          {status.text}
        </p>
      }
      footer={
        <div className="cl-legend">
          <p className="cl-sim-note">Simulation : camions, tournées, aléas et bacs par côté de rue</p>
          <p className="cl-credit">{ROADS_ATTRIBUTION}</p>
          <p className="cl-credit">{ADDRESSES_ATTRIBUTION}</p>
        </div>
      }
    >
      <p className="cl-note">Les camions en direct et la fiche de chaque tournée arrivent bientôt dans cette vue.</p>
    </EnvPanel>
  );
}

export const collecte: EnvModule = {
  id: "collecte",
  // quartiers résidentiels de Trois-Rivières-Ouest, vue inclinée
  camera: { center: [-72.596, 46.336], zoom: 13.4, pitch: 45, bearing: -20 },
  // la version minimale ne dessine encore rien de simulé sur la carte : la mention de simulation est
  // dans le panneau ; les attributions complètes aussi
  attribution: [COLLECTE_MAP_ATTRIBUTION],
  mount: () => () => {},
  Scene: CollecteScene,
  Panel: CollectePanel,
};
