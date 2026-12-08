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
 * Relecture et course fantôme (`replay.ts`, `Ghost.tsx`) : une horloge propre à la Collecte, jamais
 * l'horloge commune ; pendant une relecture, les camions en direct sont cachés, le camion rejoué et son
 * fantôme ont leurs points (`cl-replay`), redessinés à chaque image de la relecture. Optimiseur
 * (`useOptimizer`, Web Worker) : le parcours final de la tournée sélectionnée est tracé (`cl-opt`,
 * sélecteur `optimisedRoute`). Une autre tournée sélectionnée (ou aucune) arrête la relecture ; une autre semaine
 * choisie dans la fiche devient la semaine rejouée.
 *
 * Bacs oubliés (spec 5.6, C8) : ceux qui sont signalés sans retour ont un point sur la carte (`cl-bins`) ;
 * un clic sur l'un d'eux, ou le focus de l'alerte du jour, déplie leur liste dans le panneau. Carte des
 * lenteurs (8 semaines, `cl-slow`) : allumée dans la légende, elle remplace l'état des rues.
 *
 * Pilotage (vérifications de bout en bout) : `window.__territoire.collecte = { trucks(), tours(),
 * route(), camera(), replay(), optimised(), bins(), run(id), slow() }` : camions du jour (position et
 * état), tournées du jour, parcours tracé (tournée, semaine, nombre de tracés), cadrage des secteurs du
 * jour, relecture en cours (heure, points tracés, écart au fantôme), parcours optimisé tracé, bacs
 * oubliés marqués, exécution du jour d'une tournée, carte des lenteurs. Avec `?hicTest=moving`, rien n'est monté : la scène ne porte que les surfaces de test.
 */
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import { collecteDataUrl, type CollecteFile } from "@/lib/collecte/dataUrl";
import type { RawRues } from "@/lib/collecte/graph";
import { positionAt, type Run, type TourneesData } from "@/lib/collecte/run";
import { COLLECTE_MAP_ATTRIBUTION, COLLECTE_MAP_SIM_CREDIT } from "@/lib/territoire/about";
import { hourLabel } from "@/lib/territoire/home";
import { setFocus, simNow, territoireStore, type Focus } from "../../store";
import type { EnvModule, SceneCtx } from "../types";
import { cameraFor, cancelToTruck, toRun, toTruck } from "./camera";
import { TourInspector } from "./Inspector";
import { collecteTimeline } from "./Ghost";
import { applyCollecteLayers, optFeatures, removeCollecteLayers, routeFeatures, setBins, setOptRoute, setReplayDots, setRoute, setSlowness, setStreets, setStreetStates, setTrucks, type BinMark, type TruckDot } from "./layers";
import { binPoint, buildModel, departOf, liveRun, runsToday, sectorBounds, slownessOfTour, slownessToday, streetStates, streetTimes, todayIds, weekRun, type CollecteModel, type StreetState } from "./live";
import { CollectePanel } from "./Panel";
import { CollecteScene, movingTest } from "./Scene";
import { boundsOf, gapMinutes, replayLimit, replayRuns, replayStore, stop as stopReplay } from "./replay";
import { collecteStore, openBins, reportedBins, selectTour, trucksAt } from "./state";
import { optimisedRoute, optStore } from "./useOptimizer";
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
  let bins: BinMark[] = [];
  let binsSig = "\u0000";
  let dotsSig = "";
  // signature qu'aucun jeu de points n'a : force le prochain dessin (même vide)
  const FORCE = "\u0000";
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
    const views = trucksAt(m, t, s.actions, s.resume === "chargement" ? null : s.resume);
    lateIds = new Set(views.filter((v) => v.late).map((v) => v.id));
    // bacs oubliés signalés sans retour, comme l'alerte du jour (résumé) : un point et l'heure du signalement
    bins = reportedBins(views, t)
      .filter((b) => b.returnAt === null)
      .map((b) => ({ id: b.id, at: binPoint(m.g, b.id), label: hourLabel(b.pass) }));
    const sig = bins.map((b) => b.id).join();
    if (sig !== binsSig) {
      binsSig = sig;
      setBins(map, bins);
    }
    syncSlow(t);
  };

  // --- carte des lenteurs (8 semaines) : allumée, elle remplace l'état des rues ; calculée tournée par
  // tournée sans bloquer la page (une quinzaine de ms chacune), une fois par jour, puis mémorisée
  let slowShown: Map<number, number> | null = null;
  let slowDay = 0;
  let slowJob: ReturnType<typeof setTimeout> | null = null;
  const syncSlow = (t: number) => {
    if (!collecteStore.getState().slow) {
      if (slowJob) clearTimeout(slowJob);
      slowJob = null;
      if (slowShown) setSlowness(map, m.g, (slowShown = null));
      return;
    }
    // déjà tracée pour ce jour, ou en cours de calcul
    if (slowJob || (slowShown && slowDay === departOf(t))) return;
    const ids = todayIds(m, t);
    const step = (i: number) => {
      slowJob = null;
      if (!collecteStore.getState().slow) return;
      if (i < ids.length) {
        slownessOfTour(m, ids[i], t);
        slowJob = setTimeout(() => step(i + 1), 0);
        return;
      }
      const lost = slownessToday(m, t);
      slowDay = departOf(t);
      if (lost !== slowShown) setSlowness(map, m.g, (slowShown = lost));
    };
    step(0);
  };
  const offSlow = collecteStore.subscribe((c, prev) => c.slow !== prev.slow && syncSlow(simNow()));

  // --- parcours exécuté de la tournée sélectionnée, pour la semaine choisie
  let routeRun: Run | null = null;
  let routeInfo: { tour: string; week: number; features: number } | null = null;
  const syncRoute = () => {
    // pendant une relecture : le jour figé à son lancement
    const rs = replayStore.getState();
    const t = rs.active ? rs.at : simNow();
    const { selection, week } = collecteStore.getState();
    if (selection && !todayIds(m, t).includes(selection)) return selectTour(null);
    const run = selection ? weekRun(m, selection, t, territoireStore.getState().actions, week) : null;
    if (run === routeRun) return;
    routeRun = run;
    setRoute(map, m.g, run);
    routeInfo = run && selection ? { tour: selection, week, features: routeFeatures(m.g, run).length } : null;
  };

  // --- parcours de l'optimiseur : tracé pour la tournée sélectionnée, une fois la recherche terminée
  let optShown: unknown = null;
  let optInfo: { tour: string; features: number } | null = null;
  const syncOpt = () => {
    const o = optStore.getState();
    const sel = collecteStore.getState().selection;
    const route = optimisedRoute(o, sel);
    if (route === optShown) return;
    optShown = route;
    setOptRoute(map, m.g, route);
    optInfo = route && sel ? { tour: sel, features: optFeatures(m.g, route).length } : null;
  };
  const offOpt = optStore.subscribe(syncOpt);

  // --- relecture : camion rejoué et fantôme à l'heure de la relecture, à chaque image
  let replayInfo: { tour: string; week: number; t: number; dots: number; gapMin: number | null } | null = null;
  const syncReplay = () => {
    const s = replayStore.getState();
    const { main, ghost } = replayRuns(m, s, territoireStore.getState().actions, optimisedRoute(optStore.getState(), s.tourId));
    if (!main || !s.tourId) {
      if (replayInfo) setReplayDots(map, []);
      replayInfo = null;
      return;
    }
    const dots = [{ at: positionAt(m.g, main, s.t).at, ghost: false }];
    if (ghost) dots.push({ at: positionAt(m.g, ghost, s.t).at, ghost: true });
    setReplayDots(map, dots);
    replayInfo = { tour: s.tourId, week: s.week, t: s.t, dots: dots.length, gapMin: ghost ? gapMinutes(main, ghost, s.t) : null };
  };
  const offReplay = replayStore.subscribe((s, prev) => {
    syncReplay();
    // entrée ou sortie de relecture : les camions en direct cachés ou rendus tout de suite
    if (s.active !== prev.active) {
      dotsSig = FORCE;
      n = 0;
      tick();
    }
  });

  // --- une minuterie : points des camions (redessinés seulement s'ils ont bougé), rues et parcours
  const tick = () => {
    const t = simNow();
    if (n++ % STREETS_EVERY === 0) {
      syncStreets(t);
      syncRoute();
    }
    const sel = collecteStore.getState().selection;
    const dots: TruckDot[] = [];
    // pendant une relecture, les camions en direct sont cachés
    const live = replayStore.getState().active ? [] : runs;
    for (const r of live) {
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
  const offSel = collecteStore.subscribe((c) => {
    // relecture : une autre tournée (ou aucune) l'arrête ; une autre semaine devient la semaine rejouée
    const rs = replayStore.getState();
    if (rs.active && c.selection !== rs.tourId) stopReplay();
    else if (rs.active && c.week !== rs.week) {
      const ghost = rs.ghost?.kind === "week" && rs.ghost.week === c.week ? null : rs.ghost;
      const next = { ...rs, week: c.week, ghost };
      const r = replayRuns(m, next, territoireStore.getState().actions, optimisedRoute(optStore.getState(), rs.tourId));
      if (r.main) {
        const bounds = boundsOf(r.main, r.ghost, replayLimit(c.week, rs.at));
        replayStore.setState({ week: c.week, ghost, bounds, t: Math.min(Math.max(rs.t, bounds[0]), bounds[1]), wall: Date.now() });
      }
    }
    syncRoute();
    syncOpt();
    dotsSig = FORCE;
    tick();
  });

  // --- clic : le camion sous le pointeur, sinon un bac oublié (sa rangée dans la liste), sinon rien
  // (les fiches ont leur propre clic)
  const onClick = (e: MapMouseEvent) => {
    // pendant une relecture, aucun camion en direct : un clic sur la carte ne l'interrompt pas
    if (replayStore.getState().active) return;
    const f = map.queryRenderedFeatures(e.point, { layers: ["cl-trucks"] })[0];
    const bin = f ? null : map.queryRenderedFeatures(e.point, { layers: ["cl-bins"] })[0];
    if (bin) return openBins(true, String(bin.properties.id));
    selectTour(f ? String(f.properties.id) : null);
  };
  const canvas = map.getCanvas();
  const pointer = () => void (canvas.style.cursor = "pointer");
  const plain = () => void (canvas.style.cursor = "");
  map.on("click", onClick);
  map.on("mouseenter", "cl-trucks", pointer);
  map.on("mouseleave", "cl-trucks", plain);
  map.on("mouseenter", "cl-bins", pointer);
  map.on("mouseleave", "cl-bins", plain);

  // --- élément mis en avant (alerte, recherche) : camion ou tournée sélectionnés, caméra amenée sur le
  // camion en service, sinon sur le parcours ; les bacs oubliés (alerte du jour, C8) déplient leur liste
  // dans le panneau, un bac précis y est mis en avant et la caméra l'amène
  const applyFocus = (f: Focus) => {
    if (!f || f.env !== "collecte") return;
    setFocus(null);
    const t = simNow();
    if (f.kind === "report") {
      const bin = f.id === "bacs" ? null : f.id;
      openBins(true, bin);
      if (bin && m.g.edges[Number(bin.split(":")[1])]) toTruck(map, binPoint(m.g, bin));
      return;
    }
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
    replay: () => (replayStore.getState().active ? { ...replayInfo, active: true, speed: replayStore.getState().speed, playing: replayStore.getState().playing, ghost: replayStore.getState().ghost } : { active: false }),
    optimised: () => optInfo,
    /** bacs oubliés marqués sur la carte (signalés, sans retour) */
    bins: () => bins.map((b) => ({ id: b.id, label: b.label })),
    /** exécution du jour d'une tournée : nombre de pas, fin, bacs ramassés */
    run: (id: string) => {
      if (!todayIds(m, simNow()).includes(id)) return null;
      const r = liveRun(m, id, simNow(), territoireStore.getState().actions);
      return { legs: r.legs.length, end: r.end, bins: r.totals.bins };
    },
    /** carte des lenteurs : allumée, nombre de rues tracées et de rues lentes */
    slow: () => ({ on: slowShown !== null, edges: slowShown?.size ?? 0, slow: slowShown ? [...slowShown.values()].filter((v) => v > 0).length : 0, streets: map.getLayoutProperty("cl-streets", "visibility") ?? "visible" }),
  };
  if (w.__territoire) w.__territoire.collecte = hook;

  return () => {
    clearInterval(timer);
    if (slowJob) clearTimeout(slowJob);
    cancelToTruck(map);
    offSlow();
    stopReplay();
    offReplay();
    offOpt();
    offStore();
    offSel();
    offFocus();
    map.off("click", onClick);
    map.off("mouseenter", "cl-trucks", pointer);
    map.off("mouseleave", "cl-trucks", plain);
    map.off("mouseenter", "cl-bins", pointer);
    map.off("mouseleave", "cl-bins", plain);
    plain();
    removeCollecteLayers(map);
    selectTour(null);
    collecteStore.setState({ slow: false, binsOpen: false, binFocus: null });
    if (w.__territoire?.collecte === hook) delete w.__territoire.collecte;
  };
}

/** Charge les rues et les tournées, puis rend le module (un par page, voir `loadModule`). */
export async function loadCollecte(): Promise<EnvModule> {
  const [rues, tournees] = await Promise.all(
    (["rues", "tournees"] as CollecteFile[]).map(async (f) => {
      const r = await fetch(collecteDataUrl(f));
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
    timeline: collecteTimeline,
  };
}
