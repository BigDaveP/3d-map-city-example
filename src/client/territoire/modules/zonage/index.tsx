"use client";
/**
 * Environnement Zonage (spec 5.1) : les 1 665 zones réelles du règlement de zonage, remplies par
 * groupe d'usage, leurs codes (au sol en HTML-in-Canvas, étiquettes MapLibre ailleurs), la fiche
 * d'une zone avec « Ce qui est construit ici » et l'indice d'usage, la comparaison de deux zones et
 * le filtre par groupe. Le chargement attend les zones et les agrégats (`/api/zonage/*`, versionnés) ;
 * le montage pose les couches et les abonnements, le démontage les retire tous.
 *
 * Lieu commun (`place`, spec 5.4) : choisir une zone ou une adresse l'écrit ; au montage, la zone du
 * lieu gardé (venu de l'Évaluation, par exemple) est sélectionnée.
 *
 * Pilotage (vérifications de bout en bout) : `window.__territoire.zonage = { selected(), labels(),
 * compare(), filter(), point(code) }` (point : [x, y] du point d'étiquette dans la page, px CSS, pour
 * y cliquer).
 */
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import { addressLabel, type SearchIndex } from "@/lib/evaluation/data";
import { ROLE_ATTRIBUTION, ZONAGE_ATTRIBUTION } from "@/lib/territoire/about";
import { refDataUrl } from "@/lib/territoire/refDataUrl";
import { zoneIndex, type ZonageData } from "@/lib/zonage/data";
import type { ZoneBuiltData } from "@/lib/zonage/usage";
import { loadRefIndex, refIndexNow } from "../../refIndex";
import { setFocus, setPlace, territoireStore, type Focus } from "../../store";
import type { EnvModule, SceneCtx } from "../types";
import { applyZonageLayers, groupPalette, removeZonageLayers, setGroupFilter, setHicLabelled, setSelected } from "./layers";
import { ZonageInspector } from "./Inspector";
import { ZonagePanel } from "./Panel";
import { ZonageScene, type ZonageView } from "./Scene";
import { clickZone, comparedPair, selectZone, setZonePoints, ZONAGE_CAMERA, zonageStore } from "./state";
import "./zonage.css";

/** Zoom minimal quand la caméra est amenée sur une zone ou une adresse (recherche, lieu gardé). */
const FOCUS_ZOOM = 15.5;

/** Emprise de chaque zone (contour extérieur) : minLng, minLat, maxLng, maxLat. */
function zoneBoxes(d: ZonageData): Float64Array {
  const out = new Float64Array(4 * d.zones.length);
  d.zones.forEach((z, i) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const r = z.rings[0];
    for (let k = 0; k < r.length; k += 2) {
      x0 = Math.min(x0, r[k]);
      x1 = Math.max(x1, r[k]);
      y0 = Math.min(y0, r[k + 1]);
      y1 = Math.max(y1, r[k + 1]);
    }
    out.set([x0, y0, x1, y1], 4 * i);
  });
  return out;
}

/** Adresse de l'unité `u` de l'index (sa première adresse au rôle), ou son matricule. */
function unitAddress(idx: SearchIndex, u: number): string {
  for (const [unit, s, num, suf] of idx.addr) if (unit === u) return addressLabel(num, suf, idx.streets[s]);
  return idx.mat[u];
}

/** Monte le Zonage sur la carte ; renvoie le démontage complet. */
function mountZonage(map: MlMap, view: ZonageView): () => void {
  const { d, index } = view;
  applyZonageLayers(map, d, view.palette);
  let disposed = false;

  // --- état → carte : codes exclus des étiquettes MapLibre, contours de sélection, filtre
  const selectedCodes = (s: ReturnType<typeof zonageStore.getState>) => comparedPair(s) ?? (s.selection ? [s.selection] : []);
  const syncCodes = () => {
    const s = zonageStore.getState();
    setHicLabelled(map, [...s.labelled, ...(comparedPair(s) ?? [])]);
    setSelected(map, selectedCodes(s));
  };
  const offState = zonageStore.subscribe((s, prev) => {
    if (s.labelled !== prev.labelled || s.selection !== prev.selection || s.compare !== prev.compare) syncCodes();
    if (s.group !== prev.group || s.selection !== prev.selection || s.compare !== prev.compare) setGroupFilter(map, s.group, selectedCodes(s));
  });

  const lp = (code: string) => {
    const i = index.get(code);
    return i === undefined ? undefined : d.zones[i].lp;
  };
  const flyTo = (at: [number, number]) => map.easeTo({ center: at, zoom: Math.max(map.getZoom(), FOCUS_ZOOM), duration: 1200 });

  // --- lieu gardé (adresse ou zone choisie ailleurs) : sa zone est sélectionnée
  const place = territoireStore.getState().place;
  if (place?.zone && index.has(place.zone)) {
    zonageStore.setState({ selection: place.zone, compare: null, picking: false });
    flyTo(place.mat ? place.at : lp(place.zone)!);
  }
  syncCodes();
  setGroupFilter(map, zonageStore.getState().group, selectedCodes(zonageStore.getState()));

  // --- clic sur la carte : la zone sous le pointeur (les codes au sol ont leur propre clic)
  const onClick = (e: MapMouseEvent) => {
    const f = map.queryRenderedFeatures(e.point, { layers: ["zn-fill"] })[0];
    clickZone(f ? String(f.properties.code) : null);
  };
  map.on("click", onClick);

  // --- élément mis en avant (recherche) : zone, ou adresse (lieu commun écrit, zone sélectionnée)
  const showAddress = (idx: SearchIndex, mat: string, label?: string) => {
    const u = idx.mat.indexOf(mat);
    if (u < 0) return;
    const zone = idx.zone[u] >= 0 ? idx.zones[idx.zone[u]] : null;
    const at: [number, number] = [idx.x[u] / 1e6, idx.y[u] / 1e6];
    // l'adresse choisie dans la recherche ; à défaut, la première de l'unité au rôle
    setPlace({ mat, zone, at, label: label ?? unitAddress(idx, u) });
    if (zone && index.has(zone)) selectZone(zone);
    else zonageStore.setState({ selection: null, compare: null, picking: false });
    flyTo(at);
  };
  const applyFocus = (f: Focus) => {
    if (!f || f.env !== "zonage") return;
    setFocus(null);
    if (f.kind === "zone") {
      const at = lp(f.id);
      if (!at) return;
      // « Comparer » en attente : la zone cherchée devient la deuxième (seul chemin au clavier en classique)
      if (zonageStore.getState().picking) clickZone(f.id);
      else {
        selectZone(f.id);
        flyTo(at);
      }
    } else if (f.kind === "address") {
      const idx = refIndexNow();
      if (idx) showAddress(idx, f.id, f.label);
      else void loadRefIndex().then((i) => i && !disposed && showAddress(i, f.id, f.label));
    }
  };
  applyFocus(territoireStore.getState().focus);
  const offFocus = territoireStore.subscribe((s, prev) => s.focus !== prev.focus && applyFocus(s.focus));

  // --- pilotage
  const w = window as unknown as { __territoire?: Record<string, unknown> };
  const api = {
    selected: () => zonageStore.getState().selection,
    labels: () => [...zonageStore.getState().labelled],
    compare: () => comparedPair(zonageStore.getState()),
    filter: () => zonageStore.getState().group,
    point: (code: string): [number, number] | null => {
      const at = lp(code);
      if (!at) return null;
      const p = map.project(at);
      const r = map.getContainer().getBoundingClientRect();
      return [r.left + p.x, r.top + p.y];
    },
  };
  if (w.__territoire) w.__territoire.zonage = api;

  return () => {
    disposed = true;
    offFocus();
    offState();
    map.off("click", onClick);
    removeZonageLayers(map);
    // le lieu commun reste : il suit le visiteur dans l'environnement suivant
    zonageStore.setState({ selection: null, compare: null, picking: false, group: null, labelled: [] });
    if (w.__territoire?.zonage === api) delete w.__territoire.zonage;
  };
}

async function fetchJson<T>(url: string, what: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${what} n'ont pas pu être chargés (HTTP ${r.status}).`);
  return (await r.json()) as T;
}

/** Charge les zones et ce qui y est construit, puis rend le module (un par page, voir `loadModule`). */
export async function loadZonage(): Promise<EnvModule> {
  const [d, built] = await Promise.all([
    fetchJson<ZonageData>(refDataUrl("zonage/zones"), "Les zones du règlement de zonage"),
    fetchJson<ZoneBuiltData>(refDataUrl("zonage/construit"), "Les agrégats du rôle par zone"),
  ]);
  const view: ZonageView = { d, index: zoneIndex(d), palette: groupPalette(d.groups.map((g) => g.code)), boxes: zoneBoxes(d) };
  setZonePoints((code) => {
    const i = view.index.get(code);
    return i === undefined ? null : d.zones[i].lp;
  });

  function Scene({ ctx }: { ctx: SceneCtx }) {
    return <ZonageScene ctx={ctx} view={view} />;
  }
  function Panel() {
    return <ZonagePanel view={view} />;
  }
  function Inspector() {
    return <ZonageInspector view={view} built={built} />;
  }

  return {
    id: "zonage",
    camera: ZONAGE_CAMERA,
    attribution: [ZONAGE_ATTRIBUTION, ROLE_ATTRIBUTION],
    mount: ({ map }) => mountZonage(map, view),
    Scene,
    Panel,
    Inspector,
    // figure d'un rapport : les zones par groupe d'usage, sans leurs codes (les inscriptions de la
    // figure sont celles du rapport)
    figure({ map }) {
      applyZonageLayers(map, d, view.palette);
      map.setLayoutProperty("zn-codes", "visibility", "none");
      return () => removeZonageLayers(map);
    },
  };
}
