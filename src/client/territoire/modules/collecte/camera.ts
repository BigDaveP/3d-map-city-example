/**
 * Caméra de la Collecte : amener un camion au centre de la zone libre (entre le panneau à gauche, la
 * fiche à droite et la frise en bas), ou cadrer tout le parcours d'une tournée. Types MapLibre seulement.
 */
import type { Map as MlMap } from "maplibre-gl";
import type { Graph } from "@/lib/collecte/graph";
import type { Run } from "@/lib/collecte/run";

/** Marge entre la zone libre et l'interface qui la borde (px). */
const MARGIN = 8;

/**
 * Zone libre de la carte, en px du canvas [x0, y0, x1, y1] : ce que ne couvrent ni le panneau (à gauche,
 * ou en haut sur un écran étroit), ni la fiche (à droite, ou en bas), ni la frise, ni l'attribution, ni
 * le bandeau sans l'API, mesurés sur la page. Les fiches des camions n'existent que dedans.
 */
export function freeArea(map: MlMap): [number, number, number, number] {
  const c = map.getContainer().getBoundingClientRect();
  let [x0, y0, x1, y1] = [MARGIN, MARGIN, c.width - MARGIN, c.height - MARGIN];
  const box = (sel: string) => {
    const e = document.querySelector(sel);
    const r = e?.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? { l: r.left - c.left, t: r.top - c.top, r: r.right - c.left, b: r.bottom - c.top } : null;
  };
  const half = c.width / 2;
  const panel = box(".tr-envpanel");
  if (panel) {
    if (panel.r < half) x0 = Math.max(x0, panel.r + MARGIN);
    else y0 = Math.max(y0, panel.b + MARGIN);
  }
  const card = box(".aq-inspector");
  if (card) {
    if (card.l > half) x1 = Math.min(x1, card.l - MARGIN);
    else y1 = Math.min(y1, card.t - MARGIN);
  }
  for (const sel of [".aq-timeline", ".maplibregl-ctrl-attrib", ".tr-switcher"]) {
    const b = box(sel);
    // sous le panneau à gauche, le sélecteur est déjà hors de la zone ; ailleurs il la borde par le bas
    if (b && b.r > x0 && b.l < x1) y1 = Math.min(y1, b.t - MARGIN);
  }
  const banner = box(".aq-noapi");
  if (banner && banner.t < c.height / 2) y0 = Math.max(y0, banner.b + MARGIN);
  return [x0, y0, Math.max(x0, x1), Math.max(y0, y1)];
}

/** Marges du cadrage d'un parcours sur grand écran : panneau à gauche, fiche à droite, frise en bas (px). */
const FREE = { left: 340, right: 360, top: 48, bottom: 180 };
const narrow = (map: MlMap) => map.getContainer().clientWidth <= 720;

/** Zoom minimal quand la caméra est amenée sur un camion. */
const TRUCK_ZOOM = 14;

/** Image en attente de `toTruck`, par carte. */
const pending = new WeakMap<MlMap, number>();

/** Annule l'animation de `toTruck` en attente sur cette carte (démontage du module, nouvelle demande). */
export function cancelToTruck(map: MlMap) {
  const id = pending.get(map);
  if (id !== undefined) cancelAnimationFrame(id);
  pending.delete(map);
}

/**
 * Amène le camion en `at` au centre de la zone libre (`freeArea`), mesurée deux images plus tard : la
 * fiche de la tournée s'ouvre souvent dans le même geste et réduit la zone. Une seule demande en attente
 * par carte : la dernière l'emporte ; rien si la carte a été retirée entre-temps.
 */
export function toTruck(map: MlMap, at: [number, number]) {
  cancelToTruck(map);
  pending.set(
    map,
    requestAnimationFrame(() =>
      pending.set(
        map,
        requestAnimationFrame(() => {
          pending.delete(map);
          if ((map as unknown as { _removed?: boolean })._removed) return;
          const [x0, y0, x1, y1] = freeArea(map);
          const c = map.getContainer();
          const offset: [number, number] = [(x0 + x1) / 2 - c.clientWidth / 2, (y0 + y1) / 2 - c.clientHeight / 2];
          map.easeTo({ center: at, zoom: Math.max(map.getZoom(), TRUCK_ZOOM), offset, duration: 900 });
        }),
      ),
    ),
  );
}

/** Emprise [ouest, sud, est, nord] des pas roulés d'une exécution (`serving` : seulement ceux qui collectent). */
export function runBounds(g: Graph, run: Run, serving = false): [number, number, number, number] | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const l of run.legs) {
    if (l.halt || (serving && !l.serving)) continue;
    for (const [x, y] of g.edges[l.de.e].geom) {
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    }
  }
  return w <= e ? [w, s, e, n] : null;
}

/** Cadre tout le parcours de l'exécution dans la zone libre (`serving` : seulement le secteur servi). */
export function toRun(map: MlMap, g: Graph, run: Run, serving = false) {
  const b = runBounds(g, run, serving);
  if (!b) return;
  const padding = narrow(map) ? 32 : FREE;
  map.fitBounds([b[0], b[1], b[2], b[3]], { padding, maxZoom: 15.5, duration: 1000 });
}

/**
 * Cadrage de la Collecte pour le jour de t : les secteurs d'un jour couvrent une partie de la ville
 * (cinq jeux, spec 5.8) ; la vue inclinée est centrée sur l'emprise des rues du jour, au zoom qui la
 * fait tenir entre le panneau et la fiche (borné). `bounds` : emprise [ouest, sud, est, nord].
 */
export function cameraFor(bounds: [number, number, number, number] | null): { center: [number, number]; zoom: number; pitch: number; bearing: number } {
  const base = { pitch: 45, bearing: -20 };
  if (!bounds) return { center: [-72.596, 46.336], zoom: 13.4, ...base };
  const [w, s, e, n] = bounds;
  const lat = (s + n) / 2;
  const k = Math.cos((lat * Math.PI) / 180);
  // m par px pour que l'emprise tienne dans ≈ 760 × 420 px de vue libre
  const mpp = Math.max(((e - w) * 111_320 * k) / 760, ((n - s) * 111_320) / 420);
  const zoom = Math.min(13.6, Math.max(11.8, Math.log2((156_543.03 * k) / mpp)));
  return { center: [(w + e) / 2, lat], zoom: Math.round(zoom * 10) / 10, ...base };
}
