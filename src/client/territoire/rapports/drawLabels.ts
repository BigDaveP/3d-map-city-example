/**
 * Inscriptions d'une figure de rapport redessinées sur l'image (mode classique, spec 5.4) : la même
 * boîte que `.rp-flabel` (rapports.css), que le mode HTML-in-Canvas pose dans la scène. Boîte blanche
 * de 184 px (`LABEL_W`), bord de 1 px `#c9d2de`, coins de 4 px, bande de 4 px `#1f3a5f` à gauche ; première ligne
 * en gras de 12 px, les autres en 11 px, sur 14 px de haut ; une ligne trop longue finit par « … ».
 * Les mesures sont en px CSS de l'image (800 × 450) et dessinées à `scale` (2 : 1600 × 900). Sans
 * dépendance au navigateur : le contexte est passé, et se simule sous Node.
 */

/** Police de l'interface (`--tr-font`), pour que l'image et la scène écrivent pareil. */
export const UI_FONT = '"Inter Variable", "Inter", "Segoe UI", system-ui, sans-serif';

/** Couleurs de la boîte (les mêmes dans `.rp-flabel`). */
export const LABEL_COLORS = { fill: "#ffffff", border: "#c9d2de", stripe: "#1f3a5f", ink: "#142133", ink2: "#56647a" } as const;

/** Bande de gauche, rayon des coins, marges du texte (px CSS) : 4 + 6 à gauche, 6 à droite, 6 en haut. */
const STRIPE = 4;
const RADIUS = 4;
const PAD_LEFT = 10;
const PAD_RIGHT = 6;
const PAD_TOP = 6;
const LINE = 14;
/** Ligne de base dans une ligne de 14 px (texte de 11 ou 12 px). */
const BASELINE = 11;

export type LabelBox = [x: number, y: number, w: number, h: number];

export type LabelCanvas = Pick<CanvasRenderingContext2D, "fillRect" | "strokeRect" | "fillText" | "measureText" | "save" | "restore" | "beginPath" | "roundRect" | "fill" | "stroke"> & {
  fillStyle: CanvasRenderingContext2D["fillStyle"];
  strokeStyle: CanvasRenderingContext2D["strokeStyle"];
  font: string;
  lineWidth: number;
};

/** Largeur laissée au texte d'une boîte de `w` px CSS, à l'échelle `scale` : au-delà, la ligne finit par « … ». */
export const lineMax = (w: number, scale: number) => scale * (w - PAD_LEFT - PAD_RIGHT);

/** Police de la ligne `i` à l'échelle `scale`. */
export const labelFont = (i: number, scale: number) => (i === 0 ? `bold ${12 * scale}px ${UI_FONT}` : `${11 * scale}px ${UI_FONT}`);

/** `text` tel qu'il tient dans `max` (unités de `measure`), coupé et terminé par « … » s'il le faut. */
export function fitText(text: string, max: number, measure: (s: string) => number): string {
  if (measure(text) <= max) return text;
  let n = text.length;
  while (n > 0 && measure(`${text.slice(0, n).trimEnd()}…`) > max) n--;
  return n > 0 ? `${text.slice(0, n).trimEnd()}…` : "…";
}

/** Dessine les boîtes `boxes` (px CSS) et leurs lignes `lines`, à l'échelle `scale`. */
export function drawLabels(c: LabelCanvas, boxes: readonly LabelBox[], lines: readonly (readonly string[])[], scale: number) {
  const s = scale;
  boxes.forEach(([x, y, w, h], k) => {
    c.save();
    // fond et bord (le bord de 1 px est à l'intérieur de la boîte, comme `box-sizing: border-box`)
    c.beginPath();
    c.roundRect(s * x, s * y, s * w, s * h, s * RADIUS);
    c.fillStyle = LABEL_COLORS.fill;
    c.fill();
    c.beginPath();
    c.roundRect(s * x + s / 2, s * y + s / 2, s * w - s, s * h - s, s * RADIUS - s / 2);
    c.strokeStyle = LABEL_COLORS.border;
    c.lineWidth = s;
    c.stroke();
    // bande de gauche
    c.fillStyle = LABEL_COLORS.stripe;
    c.fillRect(s * x, s * y, s * STRIPE, s * h);
    // lignes
    const max = lineMax(w, s);
    (lines[k] ?? []).forEach((text, i) => {
      c.font = labelFont(i, s);
      c.fillStyle = i === 0 ? LABEL_COLORS.ink : LABEL_COLORS.ink2;
      c.fillText(
        fitText(text, max, (t) => c.measureText(t).width),
        s * (x + PAD_LEFT),
        s * (y + PAD_TOP + LINE * i + BASELINE),
      );
    });
    c.restore();
  });
}
