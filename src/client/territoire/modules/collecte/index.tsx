"use client";
/**
 * Environnement Collecte (spec 5.3, 5.4, 5.8) : les camions de la journée en direct sur les vraies rues
 * (réseau AQréseau), chacun suivi par sa fiche dans la scène ; les rues du jour par état ; le parcours
 * exécuté de la tournée sélectionnée, semaine par semaine ; le panneau des tournées du jour et la fiche
 * d'une tournée. Tout ce qui roule est simulé. Le chargement attend les rues et les tournées
 * (`/api/collecte/rues`, `/api/collecte/tournees`) ; le montage pose les couches et une seule
 * minuterie (250 ms : points des camions ; chaque seconde : état des rues, parcours tracé), le
 * démontage retire tout (couches, sources, image, minuterie, écouteurs, sélection, pilotage).
 *
 * Pilotage (vérifications de bout en bout) : `window.__territoire.collecte = { trucks(), tours(),
 * route(), camera() }` : camions du jour (position et état), tournées du jour, parcours tracé (tournée,
 * semaine, nombre de tracés), cadrage des secteurs du jour. Avec `?hicTest=moving`, rien n'est monté : la scène ne porte que les surfaces de test.
 */
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import type { RawRues } from "@/lib/collecte/graph";
import { positionAt, type Run, type TourneesData } from "@/lib/collecte/run";
import { COLLECTE_MAP_ATTRIBUTION, COLLECTE_MAP_SIM_CREDIT } from "@/lib/territoire/about";
import { setFocus, simNow, territoireStore, type Focus } from "../../store";
import type { EnvModule, SceneCtx } from "../types";
import { cameraFor, toRun, toTruck } from "./camera";
import { TourInspector } from "./Inspector";
import { applyCollecteLayers, removeCollecteLayers, routeFeatures, setRoute, setStreets, setStreetStates, setTrucks, type TruckDot } from "./layers";
import { buildModel, liveRun, runsToday, sectorBounds, streetStates, streetTimes, todayIds, weekRun, type CollecteModel, type StreetState } from "./live";
import { CollectePanel } from "./Panel";
import { CollecteScene, movingTest } from "./Scene";
import { collecteStore, selectTour, trucksAt } from "./state";
import "./collecte.css";

/** Cadence des points des camions (horloge réelle) ; l'état des rues et le parcours, chaque seconde. */
const TRUCK_MS = 250;
const STREETS_EVERY = 4;

/** Monte la Collecte sur la carte ; renvoie le démontage complet. */
function mountCollecte(map: MlMap, m: CollecteModel): () => void {
  applyCollecteLayers(map);

  // --- rues du jour (posées quand les exécutions du jour changent : jour, neige, retours) et leur état
  let runs: Run[] = [];
  let times = new Map<number, [number, number]>();
  let applied = new Map<number, StreetState>();
  let lateIds = new Set<string>();
  let dotsSig = "";
  let n = 0;
  const syncStreets = (t: number) => {
    const s = territoireStore.getState();
    const next = runsToday(m, t, s.actions);
    if (next.length !== runs.length || next.some((r, i) => r !== runs[i])) {
      runs = next;
      times = streetTimes(runs);
      setStreets(map, [...times.keys()].map((e) => ({ e, geom: m.g.edges[e].geom })));
      applied = new Map();
    }
    applied = setStreetStates(map, streetStates(times, t), applied);
    // en retard : comme la cloche (résumé), relu chaque seconde
    lateIds = new Set(trucksAt(m, t, s.actions, s.resume === "chargement" ? null : s.resume).filter((v) => v.late).map((v) => v.id));
  };

  // --- parcours exécuté de la tournée sélectionnée, pour la semaine choisie
  let routeRun: Run | null = null;
  let routeInfo: { tour: string; week: number; features: number } | null = null;
  const syncRoute = () => {
    const t = simNow();
    const { selection, week } = collecteStore.getState();
    if (selection && !todayIds(m, t).includes(selection)) return selectTour(null);
    const run = selection ? weekRun(m, selection, t, territoireStore.getState().actions, week) : null;
    if (run === routeRun) return;
    routeRun = run;
    setRoute(map, m.g, run);
    routeInfo = run && selection ? { tour: selection, week, features: routeFeatures(m.g, run).length } : null;
  };

  // --- une minuterie : points des camions (redessinés seulement s'ils ont bougé), rues et parcours
  const tick = () => {
    const t = simNow();
    if (n++ % STREETS_EVERY === 0) {
      syncStreets(t);
      syncRoute();
    }
    const sel = collecteStore.getState().selection;
    const dots: TruckDot[] = [];
    for (const r of runs) {
      const p = positionAt(m.g, r, t);
      if (p.state === "avant" || p.state === "fini") continue;
      dots.push({ id: r.tourId, at: p.at, late: lateIds.has(r.tourId), selected: r.tourId === sel });
    }
    const sig = dots.map((d) => `${d.id}${d.at[0].toFixed(6)}${d.at[1].toFixed(6)}${+d.late}${+d.selected}`).join();
    if (sig !== dotsSig) {
      dotsSig = sig;
      setTrucks(map, dots);
    }
  };
  tick();
  const timer = setInterval(tick, TRUCK_MS);
  // une décision (retour) ou un saut de l'horloge : tout de suite, pas au tic suivant
  const offStore = territoireStore.subscribe((s, prev) => {
    if (s.actions !== prev.actions || s.clock !== prev.clock || s.resume !== prev.resume) {
      n = 0;
      tick();
    }
  });
  const offSel = collecteStore.subscribe(() => {
    syncRoute();
    dotsSig = "";
    tick();
  });

  // --- clic : le camion sous le pointeur, sinon rien (les fiches ont leur propre clic)
  const onClick = (e: MapMouseEvent) => {
    const f = map.queryRenderedFeatures(e.point, { layers: ["cl-trucks"] })[0];
    selectTour(f ? String(f.properties.id) : null);
  };
  const canvas = map.getCanvas();
  const pointer = () => void (canvas.style.cursor = "pointer");
  const plain = () => void (canvas.style.cursor = "");
  map.on("click", onClick);
  map.on("mouseenter", "cl-trucks", pointer);
  map.on("mouseleave", "cl-trucks", plain);

  // --- élément mis en avant (alerte, recherche) : camion ou tournée sélectionnés, caméra amenée sur le
  // camion en service, sinon sur le parcours ; les signalements de bacs (lot suivant) sont effacés
  const applyFocus = (f: Focus) => {
    if (!f || f.env !== "collecte") return;
    setFocus(null);
    const t = simNow();
    if ((f.kind !== "truck" && f.kind !== "tour") || !todayIds(m, t).includes(f.id)) return;
    selectTour(f.id);
    const run = liveRun(m, f.id, t, territoireStore.getState().actions);
    const p = positionAt(m.g, run, t);
    if (p.state === "avant" || p.state === "fini") toRun(map, m.g, run);
    else toTruck(map, p.at);
  };
  applyFocus(territoireStore.getState().focus);
  const offFocus = territoireStore.subscribe((s, prev) => s.focus !== prev.focus && applyFocus(s.focus));

  // --- pilotage
  const w = window as unknown as { __territoire?: Record<string, unknown> };
  const hook = {
    trucks: () => {
      const t = simNow();
      return runsToday(m, t, territoireStore.getState().actions).map((r) => {
        const p = positionAt(m.g, r, t);
        return { id: r.tourId, at: p.at, state: p.state };
      });
    },
    tours: () => todayIds(m, simNow()),
    route: () => routeInfo,
    camera: () => cameraFor(sectorBounds(m, simNow())),
  };
  if (w.__territoire) w.__territoire.collecte = hook;

  return () => {
    clearInterval(timer);
    offStore();
    offSel();
    offFocus();
    map.off("click", onClick);
    map.off("mouseenter", "cl-trucks", pointer);
    map.off("mouseleave", "cl-trucks", plain);
    plain();
    removeCollecteLayers(map);
    selectTour(null);
    if (w.__territoire?.collecte === hook) delete w.__territoire.collecte;
  };
}

/** Charge les rues et les tournées, puis rend le module (un par page, voir `loadModule`). */
export async function loadCollecte(): Promise<EnvModule> {
  const [rues, tournees] = await Promise.all(
    ["rues", "tournees"].map(async (f) => {
      const r = await fetch(`/api/collecte/${f}`);
      if (!r.ok) throw new Error(`Les ${f === "rues" ? "rues" : "tournées"} de la collecte n'ont pas pu être chargées (HTTP ${r.status}).`);
      return r.json() as Promise<unknown>;
    }),
  );
  const m = buildModel(rues as RawRues, tournees as TourneesData);

  function Scene({ ctx }: { ctx: SceneCtx }) {
    return <CollecteScene ctx={ctx} m={m} />;
  }
  function Panel({ ctx }: { ctx: SceneCtx }) {
    return <CollectePanel ctx={ctx} m={m} />;
  }
  function Inspector() {
    return <TourInspector m={m} />;
  }

  return {
    id: "collecte",
    // cadrage sur les secteurs du jour simulé (ils changent chaque jour), lu à l'arrivée dans l'environnement
    get camera() {
      return cameraFor(sectorBounds(m, simNow()));
    },
    attribution: [COLLECTE_MAP_ATTRIBUTION, COLLECTE_MAP_SIM_CREDIT],
    // `?hicTest=moving` : seulement les surfaces de test (aucun camion, aucune minuterie)
    mount: ({ map }) => (movingTest() ? () => {} : mountCollecte(map, m)),
    Scene,
    Panel,
    Inspector,
  };
}
