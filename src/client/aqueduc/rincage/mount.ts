/**
 * Rinçage sur la carte de l'aqueduc (sans React) : la tranche montrée (`shownPlan` : planifiée, en
 * préparation, ou terminée pendant son avis) et son état à l'heure de l'horloge commune ; caméra
 * amenée sur la tranche quand on en choisit une ; étape mise en avant par une alerte (`focusFlush`) ;
 * pilotage `window.__territoire.rincage`. `attachRincage` rend un démontage complet.
 */
import type { Map as MlMap } from "maplibre-gl";
import { activeFlush, flushAt, type FlushPlan } from "@/lib/aqueduc/rincagePlan";
import { simNow, territoireStore } from "../../territoire/store";
import type { NetIndex } from "../net";
import { segment } from "../net";
import { loadRincage, onRincageData, rincageData } from "./data";
import { removeFlushLayers, setFlushPreview, setFlushStates } from "./layers";
import { draftPlan, rincageStore, shownPlan } from "./state";

/** Zone libre de la carte : panneau à gauche, frise en bas, fiche éventuelle à droite (px). */
const FREE = { left: 300, right: 60, top: 60, bottom: 160 };
/** Zoom minimal quand la caméra est amenée sur un poteau. */
const STEP_ZOOM = 16.5;

/** Emprise [ouest, sud, est, nord] des conduites et des poteaux d'une tranche. */
export function planBounds(net: NetIndex, plan: FlushPlan): [number, number, number, number] | null {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = ([x, y]: number[]) => {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  };
  for (const st of plan.steps) {
    add(st.at);
    for (const si of st.segs) for (const c of segment(net, si).geometry.coordinates) add(c);
  }
  return w <= e ? [w, s, e, n] : null;
}

function fitPlan(map: MlMap, net: NetIndex, plan: FlushPlan) {
  const b = planBounds(net, plan);
  if (!b) return;
  const narrow = map.getContainer().clientWidth <= 720;
  map.fitBounds(b, { padding: narrow ? 32 : FREE, maxZoom: STEP_ZOOM, duration: 1000 });
}

/**
 * Étape `step` du rinçage planifié mise en avant (alerte de la cloche) : section ouverte sur le plan,
 * étape marquée, caméra sur son poteau. Sans rinçage planifié à cette heure, rien.
 */
export function focusFlush(map: MlMap, step: number) {
  const { actions } = territoireStore.getState();
  const f = activeFlush(simNow(), actions);
  if (!f || f.plan.steps.length === 0) return;
  const k = Number.isInteger(step) && step >= 0 && step < f.plan.steps.length ? step : 0;
  rincageStore.setState({ open: true, step: k });
  map.easeTo({ center: f.plan.steps[k].at, zoom: Math.max(map.getZoom(), STEP_ZOOM), duration: 1200 });
}

export function attachRincage(map: MlMap, net: NetIndex): () => void {
  // tranche montrée : le plan de l'action (même objet tant qu'elle reste) ou la clé du brouillon
  let shownKey: unknown = null;
  // dernière tranche choisie pour laquelle la caméra a été cadrée
  let framed = "";

  const update = () => {
    const t = simNow();
    const s = rincageStore.getState();
    const { actions } = territoireStore.getState();
    const d = rincageData();
    const view = shownPlan(d, s, t, actions);
    // un plan à montrer demande les vannes (positions) : chargées une fois
    if (!d && (view || s.open)) void loadRincage().catch(() => {});
    const key = view ? (view.f ? view.plan : `${view.plan.sectorId}|${view.plan.tranche}|${view.plan.start}|${d ? 1 : 0}`) : null;
    if (key !== shownKey) {
      shownKey = key;
      setFlushPreview(map, net, view?.plan ?? null, d?.valves ?? {});
    }
    setFlushStates(map, view?.f ? flushAt(view.f, t) : null);
    // choisir un secteur ou une journée amène la caméra sur la tranche en préparation
    const pick = s.open && view && !view.f ? `${view.plan.sectorId}|${view.plan.tranche}` : "";
    if (pick && pick !== framed) fitPlan(map, net, view!.plan);
    framed = pick || (s.open ? framed : "");
  };

  update();
  const offStore = rincageStore.subscribe(update);
  const offCity = territoireStore.subscribe((s, prev) => (s.actions !== prev.actions || s.clock !== prev.clock) && update());
  const offData = onRincageData(() => {
    shownKey = null;
    update();
  });
  const tick = setInterval(update, 1000);

  // --- pilotage (vérifications de bout en bout)
  const w = window as unknown as { __territoire?: Record<string, unknown> };
  const active = () => {
    const t = simNow();
    const f = activeFlush(t, territoireStore.getState().actions);
    return f ? flushAt(f, t) : null;
  };
  const api = {
    /** plan en préparation (section « Planifier un rinçage ») ; null sans données */
    draft: () => draftPlan(rincageData(), rincageStore.getState(), simNow()),
    /** état du rinçage planifié à l'heure de l'horloge ; null sans rinçage ce jour-là */
    active,
    /** vannes fermées et poteau ouvert à l'heure de l'horloge */
    valves: () => {
      const s = active();
      return { closed: s?.closed ?? [], open: s?.open ?? null };
    },
    /** tranche montrée sur la carte : nombre d'étapes et de conduites ; null si rien */
    shown: () => {
      const v = shownPlan(rincageData(), rincageStore.getState(), simNow(), territoireStore.getState().actions);
      return v && map.getSource("aq-flush-pipes") ? { steps: v.plan.steps.length, pipes: v.plan.steps.reduce((a, x) => a + x.segs.length, 0), planned: v.f !== null } : null;
    },
  };
  if (w.__territoire) w.__territoire.rincage = api;

  return () => {
    clearInterval(tick);
    offData();
    offCity();
    offStore();
    removeFlushLayers(map);
    rincageStore.setState({ step: null });
    if (w.__territoire?.rincage === api) delete w.__territoire.rincage;
  };
}
