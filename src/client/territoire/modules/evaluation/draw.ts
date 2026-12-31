/**
 * Secteur dessiné à la main (spec 5.2) : clic, clic, clic, puis double-clic ou Entrée pour fermer,
 * Échap pour annuler.
 *  - `drawReducer`, pur : un clic à moins de 4 px du dernier sommet est ignoré (un vrai double-clic
 *    envoie clic, clic, double-clic au même point : aucun sommet en double, P20) ; double-clic et
 *    Entrée ne ferment qu'avec 3 sommets distincts au moins ; Échap remet à zéro.
 *  - `attachDrawer` : les écouteurs sur la carte et le clavier, le brouillon (`setDraft`), le zoom au
 *    double-clic coupé pendant le dessin ; la fonction rendue retire tout ce qui a été ajouté.
 */
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import type { Polygon } from "@/lib/territoire/geo";
import { setDraft, type EvaluationMap } from "./layers";

type Pt = [number, number];

export type DrawEvent = { kind: "click"; at: Pt } | { kind: "dblclick"; at: Pt } | { kind: "key"; key: "Enter" | "Escape" };

export interface DrawState {
  /** sommets [lng, lat] (ou px, avec la projection identité) */
  vertices: Pt[];
  done: boolean;
}

export const DRAW_START: DrawState = { vertices: [], done: false };

/** Distance (px) sous laquelle un clic tombe sur le dernier sommet. */
export const SAME_VERTEX_PX = 4;

const distinct = (vs: readonly Pt[]) => new Set(vs.map(([x, y]) => `${x},${y}`)).size;

/**
 * État suivant. `toPx` projette un sommet à l'écran (`map.project`) ; par défaut, les sommets sont déjà
 * en px.
 */
export function drawReducer(s: DrawState, e: DrawEvent, toPx: (p: Pt) => Pt = (p) => p): DrawState {
  if (e.kind === "key" && e.key === "Escape") return DRAW_START;
  if (s.done) return s;
  const close = (vertices: Pt[]) => (distinct(vertices) >= 3 ? { vertices, done: true } : vertices === s.vertices ? s : { vertices, done: false });
  if (e.kind === "key") return close(s.vertices);
  const last = s.vertices.at(-1);
  let onLast = false;
  if (last) {
    const [a, b] = [toPx(last), toPx(e.at)];
    onLast = Math.hypot(a[0] - b[0], a[1] - b[1]) < SAME_VERTEX_PX;
  }
  const vertices = onLast ? s.vertices : [...s.vertices, e.at];
  if (e.kind === "dblclick") return close(vertices);
  return vertices === s.vertices ? s : { vertices, done: false };
}

/** Anneau fermé du secteur. */
export const ringOf = (vertices: readonly Pt[]): Polygon => [[...vertices, vertices[0]]];

/**
 * Dessin sur la carte : `onDone(poly)` au secteur fermé, `onCancel()` à Échap. Entrée et Échap sont
 * pris avant tout autre écouteur (fenêtre, capture) : ni bouton activé, ni fiche fermée. Renvoie le
 * retrait complet (écouteurs, brouillon, zoom au double-clic).
 */
export function attachDrawer(map: MlMap, onDone: (poly: Polygon) => void, onCancel: () => void): () => void {
  let s = DRAW_START;
  let cursor: Pt | null = null;
  const toPx = (p: Pt): Pt => {
    const q = map.project(p);
    return [q.x, q.y];
  };
  const draw = () => setDraft(map as unknown as EvaluationMap, cursor && s.vertices.length ? [...s.vertices, cursor] : s.vertices);
  let detached = false;
  const step = (e: DrawEvent) => {
    s = drawReducer(s, e, toPx);
    if (s.done) {
      const poly = ringOf(s.vertices);
      detach();
      onDone(poly);
    } else if (e.kind === "key" && e.key === "Escape") {
      detach();
      onCancel();
    } else draw();
  };
  const at = (e: MapMouseEvent): Pt => [e.lngLat.lng, e.lngLat.lat];
  const onClick = (e: MapMouseEvent) => step({ kind: "click", at: at(e) });
  const onDbl = (e: MapMouseEvent) => {
    e.preventDefault();
    step({ kind: "dblclick", at: at(e) });
  };
  const onMove = (e: MapMouseEvent) => {
    cursor = at(e);
    if (s.vertices.length) draw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    // un champ de saisie garde Entrée (taux) ; Échap annule toujours
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    e.stopPropagation();
    step({ kind: "key", key: e.key });
  };
  const dblZoom = map.doubleClickZoom.isEnabled();
  map.doubleClickZoom.disable();
  const canvas = map.getCanvasContainer();
  const cursorWas = canvas.style.cursor;
  canvas.style.cursor = "crosshair";
  map.on("click", onClick);
  map.on("dblclick", onDbl);
  map.on("mousemove", onMove);
  window.addEventListener("keydown", onKey, true);
  function detach() {
    if (detached) return;
    detached = true;
    map.off("click", onClick);
    map.off("dblclick", onDbl);
    map.off("mousemove", onMove);
    window.removeEventListener("keydown", onKey, true);
    if (dblZoom) map.doubleClickZoom.enable();
    canvas.style.cursor = cursorWas;
    setDraft(map as unknown as EvaluationMap, []);
  }
  return detach;
}
