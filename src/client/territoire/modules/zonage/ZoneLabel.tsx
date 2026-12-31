"use client";
/**
 * Inscription d'une zone : son code et le libellé court de son groupe d'usage. Posée au sol dans la
 * scène (`drawable`, surface HTML-in-Canvas `zn:<code>`, ou `zcmp:A` / `zcmp:B` en comparaison, où le
 * code est précédé de la lettre) ; marqueur plat en mode classique, pour les deux zones comparées.
 * Bouton : focusable au clavier, Entrée sélectionne la zone (ou la choisit comme deuxième zone).
 * Atténué (`dimmed`) quand le filtre de la légende retient un autre groupe, comme les étiquettes
 * MapLibre : couleurs pâlies dans le HTML capturé (la couche dessine les surfaces opaques).
 */
import { clickZone } from "./state";

/** Taille de la surface au sol (px CSS). */
export const LABEL_SIZE = { w: 180, h: 56 } as const;
export const labelKey = (code: string) => `zn:${code}`;
export const compareKey = (side: "A" | "B") => `zcmp:${side}`;

/** Libellés de groupe trop longs pour l'inscription (180 px) : forme courte. */
const SHORT: Record<string, string> = {
  AER: "Aire écologique",
  CLI: "Commerciale lourde",
  PIL: "Publique locale",
  PIR: "Publique régionale",
  EXA: "Extraction agricole",
  IRV: "Revalorisation",
};
export const shortGroup = (code: string, label: string) => SHORT[code] ?? label;

export function ZoneLabel({
  code,
  group,
  groupLabel,
  color,
  side,
  selected,
  dimmed,
  drawable,
}: {
  code: string;
  group: string;
  groupLabel: string;
  color: string;
  side?: "A" | "B";
  selected?: boolean;
  /** groupe atténué par le filtre de la légende */
  dimmed?: boolean;
  drawable?: boolean;
}) {
  const key = side ? compareKey(side) : labelKey(code);
  const scene = drawable ? { "data-panel": key, drawable: "", style: { width: LABEL_SIZE.w, height: LABEL_SIZE.h, ["--zn-c" as string]: color } } : { style: { ["--zn-c" as string]: color } };
  return (
    <button
      type="button"
      className="zn-label"
      data-side={side}
      data-dimmed={dimmed || undefined}
      aria-pressed={selected}
      aria-label={`${side ? `Zone ${side} de la comparaison, ` : "Zone "}${code}, ${groupLabel}. Ouvrir la fiche.`}
      onClick={() => clickZone(code)}
      {...scene}
    >
      <span className="zn-label-code">{side ? `${side} · ${code}` : code}</span>
      <span className="zn-label-group">
        <span className="zn-label-sw" aria-hidden="true" />
        {shortGroup(group, groupLabel)}
      </span>
    </button>
  );
}
