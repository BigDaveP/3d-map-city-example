"use client";
/**
 * Bilan du secteur, posé dans la scène (spec 5.2, 5.5 : une surface créée par le visiteur) : la valeur
 * totale comme seul chiffre, puis en petit les unités, la médiane et les recettes estimées. Surface face
 * caméra `ev-sector` au point d'étiquette du polygone (ou au centre du cercle) en HTML-in-Canvas
 * (`drawable`), marqueur DOM en mode classique. Dans la scène, les recettes changent au plus une fois
 * toutes les 2 s pendant la saisie des taux (une capture par élément toutes les 2 s, RULES.md) ; un
 * nouveau secteur les montre tout de suite (la surface est la même d'un secteur à l'autre). Le
 * marqueur classique n'est pas capturé : il suit la saisie sans délai.
 */
import { moneyShort } from "@/lib/evaluation/aggregate";
import { useThrottled } from "../../../hic3d/useThrottled";
import type { EvaluationView } from "./index";
import { isDemoRates, sectorResult, sectorRevenue, sectorVersion, useEvaluation, type Sector } from "./state";

/** Taille de la surface dans la scène (px CSS). */
export const SECTOR_SIZE = { w: 250, h: 106 } as const;
export const SECTOR_KEY = "ev-sector";

const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });

export function SectorCard({ view, sector, drawable }: { view: EvaluationView; sector: Sector; drawable?: boolean }) {
  const rates = useEvaluation((s) => s.rates);
  const { agg } = sectorResult(view.d, sector);
  const revenue = sectorRevenue(view.d, sector, rates).total;
  const version = sectorVersion(sector);
  const live = `Recettes estimées ${moneyShort(revenue)}/an|${isDemoRates(rates) ? "taux de démo" : "taux saisis"}, sans catégories ni exemptions`;
  // le texte retenu est marqué de son secteur : celui d'un secteur précédent n'est jamais montré
  const [held, heldLine] = useThrottled(`${version}#${live}`).split("#");
  const shown = drawable && Number(held) === version ? heldLine : live;
  const [revenueText, ratesText] = shown.split("|");
  const scene = drawable ? { "data-panel": SECTOR_KEY, drawable: "", style: { width: SECTOR_SIZE.w, height: SECTOR_SIZE.h } } : {};
  const title = sector.kind === "cercle" ? `Cercle de ${nf0.format(sector.radiusM)} m` : "Secteur dessiné";
  return (
    <div className="ev-sector" role="note" aria-label={`Bilan du secteur : ${agg.units ? `${moneyShort(agg.totalValue)}, ${nf0.format(agg.units)} unités` : "aucune unité"}`} {...scene}>
      <span className="ev-tag-t">{title}</span>
      {agg.units > 0 ? (
        <>
          <span className="ev-sector-fig aq-num">{moneyShort(agg.totalValue)}</span>
          <span className="ev-sector-sub ev-tnum">
            {nf0.format(agg.units)} unités · médiane {agg.medianValue === null ? "non inscrite" : moneyShort(agg.medianValue)}
          </span>
          <span className="ev-sector-sub ev-tnum">{revenueText}</span>
          <span className="ev-sector-note">{ratesText}</span>
        </>
      ) : (
        <span className="ev-sector-empty">Aucune unité dans ce secteur</span>
      )}
    </div>
  );
}
