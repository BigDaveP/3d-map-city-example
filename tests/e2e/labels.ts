/**
 * Lignes coupées des étiquettes d'une figure de rapport, vues comme la figure les écrit : chaque
 * ligne mesurée dans la page (canvas 2D, police de l'interface chargée) à l'échelle de l'image (2),
 * contre la largeur laissée au texte (`lineMax`). Plus large : `drawLabels` la finit par « … »
 * (classique) et `.rp-flabel` aussi (`text-overflow: ellipsis`, même largeur, HTML-in-Canvas).
 * Partagé par le smoke (`rapportsFigure`) et le script des preuves (lot 3).
 */
import type { Page } from "playwright";
import { labelFont, lineMax } from "../../src/client/territoire/rapports/drawLabels";

export interface LabelLines {
  key: string;
  box: [number, number, number, number];
  lines: string[];
}

/** Ligne plus large que sa boîte : clé de l'étiquette, rang de la ligne (0 : le titre), texte. */
export interface CutLine {
  key: string;
  line: number;
  text: string;
}

/** Chaque ligne plus large que sa boîte (vide : aucune coupée). */
export async function cutLines(p: Page, labels: readonly LabelLines[], scale = 2): Promise<CutLine[]> {
  const items = labels.flatMap((l) => l.lines.map((text, line) => ({ key: l.key, line, text, font: labelFont(line, scale), max: lineMax(l.box[2], scale) })));
  return p.evaluate(async (items) => {
    await Promise.all([...new Set(items.map((x) => x.font))].map((f) => document.fonts.load(f)));
    const c = document.createElement("canvas").getContext("2d")!;
    return items
      .filter((x) => {
        c.font = x.font;
        return c.measureText(x.text).width > x.max;
      })
      .map(({ key, line, text }) => ({ key, line, text }));
  }, items);
}

/** « clé : texte » d'une ligne coupée, pour les comptes rendus. */
export const cutText = (c: CutLine) => `${c.key}${c.line ? ` (ligne ${c.line + 1})` : ""} : ${c.text}`;

/** Paires de boîtes qui se chevauchent (« a / b »), d'après les boîtes disposées. */
export function boxOverlaps(labels: readonly LabelLines[]): string[] {
  const out: string[] = [];
  labels.forEach((a, i) =>
    labels.slice(i + 1).forEach((b) => {
      const [ax, ay, aw, ah] = a.box;
      const [bx, by, bw, bh] = b.box;
      if (ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah) out.push(`${a.key} / ${b.key}`);
    }),
  );
  return out;
}
