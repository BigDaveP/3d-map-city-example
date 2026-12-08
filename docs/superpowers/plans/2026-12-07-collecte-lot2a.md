# Collecte (lot 2a) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Collecte environment to the territory tool:
- simulated trucks on Trois-Rivières' real streets, each followed by an HTML-in-Canvas card;
- tournées with 8 weeks of history and comparison;
- an interactive route optimiser that accounts for both sides of the street and the truck type;
- replay and a ghost race;
- forgotten bins with a scheduled return;
- a slowness map;
- fuel and CO₂ estimates;
- the link to the previous night's snow.

**Architecture:**
- Pure modules in `src/lib/collecte/`: the street graph, sectors, costs, the optimiser, run simulation and alerts. They are tested under Node.
- A one-time data script prepares `data/collecte/*` from AQréseau (MRNF, CC-BY 4.0).
- The client module `src/client/territoire/modules/collecte/` plugs into the persistent scene of lot 1.
- Live positions derive from the common clock. Replays use a separate Collecte clock.
- The optimiser runs in a Web Worker.

**Tech Stack:** Next.js 16 App Router, TypeScript, Zustand 5, MapLibre GL 6.19, WebGL2, the HTML-in-Canvas host (`src/client/hic3d/`), Web Workers, `node:test` + tsx, Playwright smoke.

**Spec:** `docs/superpowers/specs/2026-12-07-collecte-design.md`, with parent spec `docs/superpowers/specs/2026-11-25-territoire-design.md`. Read both, plus `RULES.md` and `AGENTS.md`.

## Global Constraints

- **Next.js:** read `node_modules/next/dist/docs/` before any Next code (route handlers, `force-static`, workers in the App Router, `next.config` tracing).
- **French and simulation labels:** interface and docs are in French. Every simulated value carries « Simulation » or « simulé ».
- **Unofficial demo:** no city logo, template or copied text. « Démo non officielle » stays.
- **Attribution:** visible wherever the data appears, including the home thumbnail and videos:
  - « Réseau routier : AQréseau, ministère des Ressources naturelles et des Forêts, CC-BY 4.0 »;
  - basemap OpenFreeMap / OpenMapTiles / OpenStreetMap.
- **HTML-in-Canvas rules** (`RULES.md`), unchanged:
  - captured HTML never animates by itself;
  - at most one capture per element every 2 s;
  - at most 8 uploads per `paint`;
  - hit testing with occlusion;
  - classic fallback when the API is absent.
- **Interface budget:** app bar, environment switcher, panel, common timeline, one card on selection. At most 8 truck cards, the most relevant first. One figure per mark.
- **Workers, not people:** tournées and trucks are tracked, never people. Crews are « Équipe N ». No ranking of people.
- **State:** each visitor has their own state. No database, no API key or secret in the repo. The common clock runs in `America/Toronto`.
- **Optimiser:** runs in a Web Worker, never blocks the main thread, shows a partial result as soon as it has one, and calls itself an « heuristique ».
- **Commits:** clean, atomic, in French. Each message ends with a blank line, then exactly:
  ```
  Co-authored-by: David Pigeon <90649552+BigDaveP@users.noreply.github.com>
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01BmMCyQF7h5bjj5VhdPN1vs
  ```
- **Branch:** `claude/collecte`. The controller pushes.
- **Measurements:** no GPU here (SwiftShader). Any measurement says so.
- **Network:** outbound HTTPS goes through a proxy (CA `/root/.ccr/ca-bundle.crt`, `NODE_EXTRA_CA_CERTS`). Never disable TLS or unset `HTTPS_PROXY`.

### Pinned constants (spec 5.1, 5.6, 5.8)

Single source: `src/lib/collecte/costs.ts`. Document them in « À propos ».

| Constant | Value |
|---|---|
| Driving speed | `local` 25 km/h, `collectrice` 35 km/h, `artere` 45 km/h (map AQréseau classes onto these three) |
| Service speed while collecting | 8 km/h |
| Stop time per bin | automated arm 9 s, rear loader 14 s |
| Turn penalties | left turn +20 s, U-turn +45 s (U-turn forbidden except at a dead end) |
| Capacity | ordures 750 bins, recyclage 1 100 bins |
| Unloading | 25 min including the round trip from the sector to the drop site (site location simulated) |
| Fleet per day | ordures 8 trucks (rear loader), recyclage 4 trucks (automated arm) |
| Day sets | 5 (lundi–vendredi); samedi reuses lundi, dimanche reuses mardi |
| Recyclage | every other week, aligned to even ISO week numbers |
| Late alert | +20 min against plan |
| Fuel | 0.55 L/km driving + 3.0 L/h idle or collecting |
| CO₂ | 2.68 kg per litre of diesel |
| Snow slowdown | if the previous night's `snowPlan` had a zone in force, speeds × 0.8 and stop time × 1.15 on streets in that zone until 11:00 |

## Review Focus

1. **A visitor arrives outside 7:00–end of the tournées.** The view is not empty: the day's tournées are listed (done or upcoming), with a prominent « Revoir la tournée ». No truck is shown on the map unless a replay is running.
2. **Switching environment during a replay or an optimisation.** The worker is terminated, the replay clock stops, the moving cards and the per-frame repaint stop, and nothing leaks into Aqueduc or Déneigement.
3. **Rewinding the common clock below a « Planifier un retour ».** The return disappears from the run and from the alerts, and comes back when the clock moves forward again (same rule as `actionsUpTo`).
4. **A heavy optimisation on a large sector.** The interface stays responsive: the worker posts a partial result within 1 s and the final one within the time budget (5 s). The « Annuler » button works.
5. **API absent or classic mode.** The truck cards fall back to DOM markers, positions update, and there are no errors.

---

## File structure

| File | Responsibility |
|---|---|
| `scripts/collecte-data.ts` | Download AQréseau once, keep Trois-Rivières, build the compact graph, sectors, planned routes, history and summary |
| `data/collecte/{rues.json,tournees.json,resume.json,SOURCE.md}` | Versioned data |
| `src/lib/collecte/graph.ts` | Compact graph: decode, adjacency, Dijkstra with turn penalties |
| `src/lib/collecte/costs.ts` | Pinned constants, travel and service time, fuel and CO₂ |
| `src/lib/collecte/sectors.ts` | Partition into day sets × trucks × stream |
| `src/lib/collecte/optimize.ts` | Required arcs by truck type, route construction and improvement (pure, worker-ready) |
| `src/lib/collecte/run.ts` | Week execution with seeded hazards, live position at t, totals |
| `src/lib/collecte/alerts.ts` | Collecte alerts from the summary, the clock, the actions and the snow |
| `src/server/collecte.ts`, `src/app/api/collecte/{rues,tournees,resume}/route.ts` | Static serving |
| `src/client/hic3d/` (modified) | Moving surfaces: anchor re-read every frame, repaint while moving |
| `src/client/territoire/modules/collecte/*` | Layers, trucks, cards, panel, inspector, replay clock, worker client |
| `src/client/territoire/modules/collecte/optimize.worker.ts` | Worker wrapper around `optimize.ts` |

---

### Task 1: Real street network and estimated bins

**Files:**
- Create:
  - `scripts/collecte-data.ts` (`npm run collecte:data`), stage « rues »;
  - `data/collecte/rues.json`;
  - `data/collecte/SOURCE.md`;
  - `src/lib/collecte/graph.ts`;
  - `tests/collecte-graph.test.ts`.
- Source: the AQréseau GPKG, `https://diffusion.mern.gouv.qc.ca/Diffusion/RGQ/Vectoriel/Carte_Topo/Local/AQReseau/OGC(GPKG)/AQreseau_GPKG.zip`. It covers the whole province; download it once into the scratch area, outside the repo. If it is unreachable, use the SHP or FGDB from the same page. Fields and their meaning are in the user guide: `https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Documentation/AdressesQuebec/guide_utilisateurs.pdf`.

**Interfaces:**
- **Produces `rues.json`.** It holds:
  - `nodes: [lng, lat][]`, coordinates at 5 decimals;
  - `edges: { id: string; a: number; b: number; name: string; cls: "local" | "collectrice" | "artere"; oneway: 0 | 1 | -1; lenM: number; geom: [lng, lat][]; bins: [left: number, right: number] }[]`;
  - `extractedAt`.
- **Scope:** only Trois-Rivières (the municipality code, or `CITY.demoBox` widened to the urban core), and only the largest connected component. Size under 6 MB raw.
- **Bins per side:** estimated from the address ranges on each side. The count is the number of civic numbers (step 2), divided by 1.6 to account for multi-unit buildings, then rounded. Never on an `artere` with no address range.
- **`graph.ts`:**
  - `decodeGraph(json) -> Graph`;
  - `type Graph = { nodes; edges; out: Int32Array[] /* per node: edge-ends */ }`;
  - `shortestPath(g, from: NodeRef, to: NodeRef, opts: { turnPenalty: (prevEdge, nextEdge) => number }) -> { edges: DirEdge[]; seconds: number; meters: number }`, where `DirEdge = { e: number; dir: 1 | -1 }`;
  - `heading(g, de: DirEdge, atEnd: boolean) -> degrees`;
  - `turnKind(inDe, outDe) -> "straight" | "left" | "right" | "uturn"`. Driving is on the right, so a left turn crosses traffic.

- [ ] **Step 1: Write the failing tests** (on the versioned file):
  - every edge references valid nodes;
  - one connected component;
  - `Σ bins` is between 25 000 and 80 000 (Trois-Rivières has about 65 000 dwellings);
  - no `artere` has bins on both sides with no addresses;
  - `shortestPath` on a 3×3 synthetic grid avoids a left turn when it costs 20 s and an equal-length right route exists;
  - a one-way edge is never traversed against its direction.
- [ ] **Step 2:** Run `npm test`. Expect FAIL.
- [ ] **Step 3: Implement** the script stage and `graph.ts`. Write `SOURCE.md` with:
  - provenance and the CC-BY 4.0 licence;
  - the extraction date;
  - the bin-estimation rule, stated as an estimate (simulation).
- [ ] **Step 4:** Run `npm test` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute le réseau routier réel de Trois-Rivières pour la collecte ».

### Task 2: Costs, sectors and the optimiser

**Files:**
- Create:
  - `src/lib/collecte/costs.ts`, `sectors.ts`, `optimize.ts`;
  - `tests/collecte-optimize.test.ts`;
  - `tests/collecte-sectors.test.ts`.
- Extend: `scripts/collecte-data.ts`, stage « secteurs » (writes the sectors into `tournees.json`, Task 3).

**Interfaces:**
- **`costs.ts`:** the pinned constants table, exported as `COSTS`. It also exports:
  - `driveSeconds(cls, meters, slow = 1)`;
  - `serviceSeconds(bins, truck: TruckType, slow = 1)`;
  - `fuelLitres(km, hours)`;
  - `co2Kg(litres)`;
  - `type TruckType = "bras" | "arriere"`;
  - `type Stream = "ordures" | "recyclage"`.
- **`sectors.ts`:**
  - `partition(g, k: number, seed: number) -> number[][]` returns the edge ids per sector. It uses balanced region growing from k far-apart seeds; the balance criterion is the bin count ±15 %.
  - `daySets(g) -> { day: 0..4; stream: Stream; tours: { id: string; edges: number[] }[] }[]`. Tour ids are `"lun-ord-3"`, and so on. The 8 ordures and 4 recyclage counts per day come from `COSTS`.
- **`optimize.ts`:**
  - `requiredArcs(g, edges, truck: TruckType) -> Arc[]`, where `Arc = { e: number; side: "L" | "R" | "LR" }`.
    - Bras: one arc per side that has bins. Each must be traversed in the direction that puts that side on the right.
    - Arrière: on `local`, one `LR` arc, either direction. On `collectrice` and `artere`, one arc per side, as with bras.
  - `optimize(g, arcs, opts: { truck; avoidLeft: boolean; capacity: number; depot: NodeRef; dump: NodeRef }, budgetMs: number, onPartial?: (r: Route) => void) -> Route`.
    - Path-scanning construction: from the current node, go to the nearest unserved arc by `shortestPath` cost; break ties with the fewest left turns.
    - Then 2-opt-style improvement on the order of arcs within the time budget.
    - When the load reaches capacity, insert a trip to the dump.
  - `cityRoute(g, arcs, opts) -> Route` is the « réel planifié » route: nearest unserved arc by distance only, with no turn rules and no improvement.
  - `type Route = { steps: { de: DirEdge; serve: "L" | "R" | "LR" | null }[]; km; deadKm; seconds; dumps; leftTurns; uTurns }`.

- [ ] **Step 1: Write the failing tests:**
  - **Synthetic 4-edge street.** Bras requires 2 arcs for a 2-sided `local` street; arrière requires 1.
  - **Coverage.** Every required arc is served exactly once, on a 5×5 grid with random bins and a fixed seed.
  - **U-turns.** `optimize` never makes a U-turn outside a dead end.
  - **Avoiding left turns.** With `avoidLeft: true`, `leftTurns` is at most that of `avoidLeft: false` on the same grid.
  - **Optimiser vs city route.** `optimize` returns `seconds` at most `cityRoute.seconds` on 10 random seeds.
  - **Capacity.** With capacity below the total bins, `dumps ≥ 1`.
  - **Partial result.** `onPartial` is called at least once before the result when `budgetMs = 200`.
  - **Sectors.** `partition` covers every residential edge exactly once, and each sector's bin count is within ±15 % of the mean.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test` and the typecheck. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute les secteurs, les coûts et l'optimiseur de parcours de collecte ».

### Task 3: Runs, history, live positions and the summary

**Files:**
- Create:
  - `src/lib/collecte/run.ts`;
  - `src/server/collecte.ts`;
  - `src/app/api/collecte/{rues,tournees,resume}/route.ts` (`force-static`);
  - `tests/collecte-run.test.ts`.
- Extend:
  - `scripts/collecte-data.ts`, stage « tournées »: writes `data/collecte/tournees.json` (day sets, `cityRoute` per tour, 8 weeks of ordures history and 4 passes of recyclage history) and `data/collecte/resume.json`;
  - `next.config.ts` (`outputFileTracingIncludes` adds `data/collecte`).

**Interfaces:**
- **`run.ts`:**
  - `simulateRun(g, route, start: number, seed: number, cond: { slowZones: ZoneId[] | null; returns: { bin: string; at: number }[] }) -> Run`.
  - Hazards are deterministic per seed: 0–2 blocked streets (detour), 0–3 forgotten bins, 5–15 % random slowdowns, one 15-min pause after about 3 h. The forgotten bins have stable ids `"<tourId>:<edgeId>:<side>"`.
  - `type Run = { tourId; start; end; legs: { t0; t1; de: DirEdge; serving: boolean; fill0; fill1 }[]; forgotten: string[]; totals: { km; deadKm; seconds; dumps; bins; litres; co2 } }`.
  - `positionAt(g, run, t) -> { at: [lng, lat]; bearing; fill: number; progress: number; state: "avant" | "route" | "collecte" | "vidage" | "pause" | "fini" }`.
  - `weekSeed(tourId, weekStart: number) -> number`.
  - `snowSlowZones(t, actions) -> ZoneId[] | null`: uses `neige.ts` `snowPlan` for the previous night.
- **`resume.json`:** per day set and tour, `{ plannedStartMin: 420, plannedEndMin, hazards: { forgotten: string[]; blockedEdge: number | null }; dumps: [startMin: number, endMin: number][] }` for the current week's seed. Alerts and the home use it without loading `rues.json`.
- **Routes:** `/api/collecte/rues`, `/api/collecte/tournees` and `/api/collecte/resume` serve the files, with `getCollecteData()` memoised.

- [ ] **Step 1: Write the failing tests:**
  - **Determinism.** The same seed gives the same `Run`, deep-equal.
  - **Positions.** `positionAt` before `start` is `avant`; after `end` it is `fini`; in between, the position lies on the leg's geometry (distance < 2 m).
  - **Fill.** `fill` is monotone between dumps and resets to 0 after a `vidage`.
  - **Snow.** With `slowZones: ["A"]` and a route through zone A, `totals.seconds` exceeds the same run without snow.
  - **Returns.** A return at 10:00 adds a leg after 10:00 that serves that bin, and `seconds` increases.
  - **Snow zones.** `snowSlowZones` at 08:00 the morning after a night with A and B in force gives `["A","B"]`; after a night with no ban, `null`.
  - **Summary consistency.** For one tour, the `resume.json` entry matches `simulateRun` on the same seed (`plannedEndMin` within 1 min).
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement**, then run the script stages and check the file sizes (total compressed under 4 MB).
- [ ] **Step 4:** Run `npm test`, the typecheck and `npm run build` (the three routes must be static). Expect PASS.
- [ ] **Step 5: Commit** « Simule les tournées, l'historique et la position des camions ».

### Task 4: Alerts, store actions, home and the active environment

**Files:**
- Create: `src/lib/collecte/alerts.ts`, `tests/collecte-alerts.test.ts`.
- Modify:
  - `src/lib/territoire/envs.ts`: `collecte.lot = 1` (active). `FocusKinds.collecte = "truck" | "tour" | "report"`.
  - `src/lib/territoire/day.ts`: `EnvAction` gains `{ at: number; kind: "retour"; tour: string; bin: string }`; the collecte event at 7 h becomes a lot-1 event.
  - `src/lib/territoire/alerts.ts`: `allAlerts` includes `collecteAlerts`. A summary argument is added and threaded through its callers: home, bell, `useLiveAlerts`.
  - `src/lib/territoire/home.ts`: `collecteStatus`, and the Collecte card becomes active.
  - `src/lib/territoire/about.ts`: Collecte sources, simulations and constants.
  - `src/app/carte/[env]/page.tsx`: SSR summary for Collecte.
  - `scripts/territoire-thumbs.ts`: a real Collecte thumbnail at 10:00 with trucks on the streets.

**Interfaces:**
- `collecteAlerts(t, actions, resume, slow: ZoneId[] | null) -> Alert[]`:
  - « Tournée lun-ord-3 en retard de 24 min » (attention) when the projected end exceeds the plan by more than 20 min;
  - « Bac oublié signalé · rue X » (attention), from `hazards.forgotten` once the truck has passed, unless a `retour` exists;
  - « Neige de la nuit : collecte ralentie dans les zones A, B » (info) when `slow` is set, until 11:00;
  - « Camion plein : Équipe 3 en route vers le site de dépôt » (info) during a `dumps` window from the summary (spec 5.5).
- Each alert has `focus: { env: "collecte", kind, id }`. Alert ids are stable.
- `collecteStatus(t, actions, resume) -> EnvStatus`, for example « 8 camions en tournée · 1 en retard (simulé) ».

- [ ] **Step 1: Write the failing tests:**
  - **Before 7:00:** no collecte alerts.
  - **Late tour:** at 10:00 on the reference day, with a seeded late tour in `tests/fixtures/collecte-resume.json`, one attention alert with the exact title.
  - **Forgotten bin:** once the truck has passed, a forgotten bin gives an alert; after `act({kind:"retour"})` it is gone; rewinding before the action brings it back.
  - **Snow:** 08:00 after a night with a ban gives the info alert; 11:30 does not.
  - **Home:** the snapshot lists Collecte as active with its status.
  - **Navigation:** in `territoire-nav`, `LOT1_ENVS` contains `collecte`.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`, the typecheck and the build. Expect PASS.
- [ ] **Step 5: Commit** « Branche les alertes et l'accueil sur la collecte ».

### Task 5: Moving HTML-in-Canvas surfaces

**Files:**
- Modify: `src/client/hic3d/HicHost.tsx`, `panelLayer.ts`, `occlusion.ts`.
- Test: `tests/hic3d-moving.test.ts` (pure parts) and `tests/e2e/smoke.ts` (behaviour).

**Interfaces:**
- **New `SurfaceSpec` fields:** `moving: true` plus `anchorAt?: (now: number) => [lng, lat] | null`, which the layer reads every frame.
- **Repaint while moving:** while any surface is moving, the host calls `map.triggerRepaint()` each frame. It stops when none are moving or the host unmounts.
- **Captures:** recapture of the HTML stays at most once every 2 s per element. Only the placement changes per frame.
- **Occlusion:** the existing 400 ms expiry is kept. A hit test on a moving card uses its current placement.
- **Test hook:** `window.__territoire.hic = { placementOf(key): {x, y} | null; captures(key): number }`.

- [ ] **Step 1: Write the failing tests.**
  - **Unit:** a pure `nextAnchor(spec, now)` helper returns `anchorAt(now)` for moving specs and the static anchor otherwise.
  - **Smoke:** a test-only page fixture, or the Collecte stub, mounts one moving surface that travels 200 m over 4 s.
    - Its screen placement changes on at least 3 sampled frames.
    - `captures(key)` is at most 3 over those 4 s.
    - Clicking it at its current position hits it.
    - After unmount, no rAF repaint loop remains (count `triggerRepaint` calls over 1 s and expect 0).
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`, the typecheck, the build and the full smoke. Expect PASS, and the existing Aqueduc and Déneigement checks still pass.
- [ ] **Step 5: Commit** « Fait suivre aux surfaces HTML-in-Canvas des objets en mouvement ».

### Task 6: Collecte module — live trucks, cards, panel and tour card

**Files:**
- Create in `src/client/territoire/modules/collecte/`:
  - `index.tsx`, the module;
  - `layers.ts`: streets of the day by state; trucks; selected route with arrows;
  - `Scene.tsx` and `TruckCard.tsx`: HIC moving cards, or DOM markers in classic mode;
  - `Panel.tsx`, with the « Aujourd'hui » and « Tournée » sections;
  - `Inspector.tsx`, the tour card with its 8-week chart;
  - `state.ts`;
  - `collecte.css`.
- Modify: `modules/index.ts` (register).
- Test: `tests/collecte-layers.test.ts`, `tests/e2e/smoke.ts`.

**Interfaces:**
- Consumes `run.ts`, `optimize.ts` (`cityRoute` data from `tournees.json`), `costs.ts`, `alerts.ts`, the common store (`simNow`, `act`, `focus`) and moving surfaces from Task 5.
- **Truck card:** title « Équipe 3 · ordures »; one figure (the gap to plan: « +12 min » or « à l'heure »); small text with progress % and fill %. At most 8 cards, nearest to the view centre first; the selected truck is always shown.
- **Panel « Aujourd'hui »:** for each tour, its stream, progress, planned end and gap. The out-of-hours state shows « Revoir la tournée » (Review Focus 1).
- **Tour card:**
  - this week's duration against the 8 previous weeks, as one sober bar or line chart with one accent;
  - km, empty km, dumps, bins, returns, litres and CO₂;
  - a week selector that draws that week's route.
- **Focus:** consumes `truck` and `tour` focus.
- **Test hook:** `window.__territoire.collecte = { trucks(): {id, at, state}[]; tours(): string[] }`.

- [ ] **Step 1: Write the failing tests.**
  - **Unit:** `setStreetStates` sets the feature-state for done, current and todo edges (fake map).
  - **Smoke at 10:00 (pinned):**
    - in HIC mode, 8 trucks report `state ≠ avant`;
    - at least one card's placement moves over 3 s;
    - clicking a card opens the tour card with « Équipe »;
    - the week selector changes the drawn route (feature count differs).
  - **Smoke at 20:00:** no truck on the map, and « Revoir la tournée » is visible.
  - **Smoke in classic mode:** DOM markers, the same truck count, no page errors.
  - **Smoke on switch:** switching to Aqueduc leaves no `cl-*` layers and no moving repaint.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the full suite and the smoke. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute l'environnement Collecte : camions en direct et tournées ».

### Task 7: Optimiser in a worker, comparison, replay and ghost race

**Files:**
- Create in `modules/collecte/`: `optimize.worker.ts`, `useOptimizer.ts`, `replay.ts` (the Collecte replay clock), `Optimize.tsx` (panel section), `Ghost.tsx`.
- Test: `tests/collecte-replay.test.ts`, `tests/e2e/smoke.ts`.

**Interfaces:**
- **Worker messages:**
  - in: `{ type: "run", tourId, truck, avoidLeft, budgetMs: 5000 }` and `{ type: "cancel" }`;
  - out: `{ type: "partial" | "done", route: Route }` and `{ type: "error", message }`.
- **The worker** loads `rues.json` once.
- **`useOptimizer`** returns `{ state: "idle" | "running" | "done" | "error"; best: Route | null; run(params); cancel() }`.
- **Comparison table:** réel (this week) / planifié / optimisé (heuristique), with km, empty km, duration, dumps, left turns and CO₂. Gains are shown as differences, not as a score.
- **`replay.ts`:** `replayStore` holds `{ active: boolean; tourId; week; t; speed: 1 | 10 | 60; ghost: null | { kind: "week"; week } | { kind: "optimise" } }` and exposes `start`, `seek`, `stop`. Its own rAF loop runs only while active. Spec 5.8 applies: the common clock is untouched and live trucks are hidden.
- **Ghost:** a translucent second truck on the same replay clock; the gap in minutes shows in the panel and on the main truck's card.

- [ ] **Step 1: Write the failing tests.**
  - **Unit:**
    - `replayStore.seek` clamps to the run bounds;
    - `stop()` restores `active: false`;
    - the common store's clock is unchanged after a replay (deep-equal before and after).
  - **Smoke:**
    - run the optimiser on one tour: a partial result appears within 1 s, the final within 6 s, and the page responds during the run (a click on the bell opens it within 300 ms);
    - « Annuler » stops it;
    - start the replay with a ghost of week −1: two trucks, a gap in min shown, « Revenir au direct » restores live trucks;
    - switching environment during an optimisation terminates the worker (no `done` message arrives after the switch).
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement.** Use `new Worker(new URL("./optimize.worker.ts", import.meta.url))` as the Next 16 docs allow; confirm the pattern in the docs.
- [ ] **Step 4:** Run the full suite and the smoke. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute l'optimiseur de parcours, la relecture et la course fantôme ».

### Task 8: Forgotten bins, returns, slowness map, fuel and CO₂, snow

**Files:**
- Modify: `modules/collecte/*` (panel sections, layers, inspector), `src/lib/collecte/run.ts` (aggregate slowness).
- Test: `tests/collecte-slow.test.ts`, `tests/e2e/smoke.ts`.

**Interfaces:**
- **`slownessByEdge(g, runs: Run[]) -> Map<number, seconds lost vs nominal>`**, aggregated over 8 weeks. It is a layer toggle, « Carte des lenteurs (8 semaines) », with a colour ramp from the theme tokens.
- **Forgotten bins:** shown on the map with a ground mark that carries one figure. The action « Planifier un retour » calls `act({kind:"retour", tour, bin})`; the run, the card and the alerts update.
- **Snow:** when `snowSlowZones` is set, the panel shows « Neige de la nuit : collecte ralentie (zones A, B) », linked to Déneigement.
- **Fuel and CO₂:** on the tour card and in the comparison, with « estimation » and the factors in « À propos ».

- [ ] **Step 1: Write the failing tests.**
  - **Unit:** `slownessByEdge` gives an edge with an injected slowdown in 4 of 8 weeks a positive value; an untouched edge gives 0.
  - **Smoke at 10:30:**
    - a forgotten bin is visible;
    - « Planifier un retour » makes its alert disappear and adds a leg to the truck's run;
    - seeking to 09:00, before the action, brings the alert back (Review Focus 3).
  - **Smoke with snow:** the night before has A and B in force, and the snow note shows at 08:00.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the full suite and the smoke. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute les bacs oubliés, la carte des lenteurs et les estimations de carburant ».

### Task 9: Proofs, video, docs and verification

**Files:**
- Modify:
  - `scripts/territoire-proofs.ts`: Collecte captures and a `proofs.json` section;
  - the tour video: add about 5 s of Collecte with trucks and cards;
  - `README.md`;
  - `CAPABILITIES.md`: a Collecte matrix, with moving HTML surfaces occluded by buildings;
  - `/a-propos`: sources, simulations and constants.
- Generate: `public/territoire/mini-collecte.webp` with real trucks; `docs/territoire/collecte-*.png`.

- [ ] **Step 1: Run proofs, thumbnails and video**, with the clock pinned. Look at every image and video frame.
- [ ] **Step 2: Write the docs** from real results. Credit AQréseau and keep every other credit.
- [ ] **Step 3: Verify:**
  - `npm test`, `npm run typecheck` and `npm run build`;
  - the full smoke;
  - `npm run bench:aqueduc -- --quick`;
  - a Docker build from the local proxy variant (versioned `Dockerfile` unchanged): the container is healthy, and `/`, `/carte/collecte` and `/api/collecte/*` answer 200.
- [ ] **Step 4: Commit** « Documente la collecte et refait les preuves ».
