// Géométrie des scripts de données de référence : simplification d'anneaux, aire, index de polygones.
import { lngLatToMtq } from "../../src/lib/collecte/mtq";
import { pointInPolygon, type Polygon } from "../../src/lib/territoire/geo";
import { r6 } from "./text";

/** Indices gardés par Douglas-Peucker (itératif) sur des points plans ; le premier et le dernier toujours. */
export function douglasPeucker(pts: [number, number][], tol: number): number[] {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [ax, ay] = pts[i];
    const [bx, by] = pts[j];
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let best = -1;
    let bestD = tol;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = pts[k];
      // distance au segment [a, b] (au point a quand a = b : anneau fermé)
      const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      const d = Math.hypot(ax + u * dx - px, ay + u * dy - py);
      if (d > bestD) [best, bestD] = [k, d];
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([i, best], [best, j]);
    }
  }
  return [...keep.keys()].filter((k) => keep[k]);
}

/**
 * Anneau [lng, lat] simplifié à `tolM` mètres MTQ, arrondi à 6 décimales, sans sommets répétés, fermé
 * et d'au moins 4 points : la tolérance est réduite de moitié tant que l'anneau en a moins.
 */
export function simplifyRing(ring: number[][], tolM: number): [number, number][] {
  const mtq = ring.map(([lng, lat]) => lngLatToMtq(lng, lat));
  for (let tol = tolM; ; tol /= 2) {
    const out: [number, number][] = [];
    for (const k of douglasPeucker(mtq, tol)) {
      const p: [number, number] = [r6(ring[k][0]), r6(ring[k][1])];
      const last = out[out.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
    }
    if (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1]) out.push(out[0]);
    if (out.length >= 4 || tol < 1e-3) return out;
  }
}

/** Aire (m²) d'un anneau [lng, lat], par la formule du lacet en mètres MTQ. */
export function ringAreaM2(ring: [number, number][]): number {
  const p = ring.map(([lng, lat]) => lngLatToMtq(lng, lat));
  let s = 0;
  for (let i = 1; i < p.length; i++) s += p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1];
  return Math.abs(s) / 2;
}

/** Polygones avec leur emprise, pour trouver vite celui qui contient un point. */
export class PolygonIndex {
  private boxes: [number, number, number, number][];
  constructor(private polys: Polygon[]) {
    this.boxes = polys.map((p) => {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of p[0]) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      return [x0, y0, x1, y1];
    });
  }
  /** Indice du premier polygone qui contient le point, −1 sinon. */
  find(p: [number, number]): number {
    for (let i = 0; i < this.polys.length; i++) {
      const [x0, y0, x1, y1] = this.boxes[i];
      if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && pointInPolygon(p, this.polys[i])) return i;
    }
    return -1;
  }
}
