# Rapports pour les directeurs (lot 3) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the simulated day into four printable reports, one per direction:
- **Direction générale**: a one-page synthesis of the whole city;
- **Travaux publics**: Aqueduc, Déneigement and Collecte;
- **Aménagement et urbanisme**: Zonage;
- **Évaluation et finances**: Évaluation foncière.

Each report covers the simulated day from midnight to the simulated time at opening. It holds key figures, the day's decisions, the open alerts, one figure captured from the scene, tables with a CSV button, and its sources and limits. It prints to US letter through the browser.

**Architecture:**
- Pure modules in `src/lib/rapports/` build a serialisable `Report` from `(t0, actions, …)` with the existing pure functions (`homeSnapshot`, `allAlerts`, `snowPlan`, `toursOn`, `forgottenOpen`, `pastWeeks`, `planSummary`, `aggregate`, `estimateRevenue`, `sectorStats`, `incidentImpact`). No new business calculation. They are tested under Node.
- Static per-quartier aggregates are computed on the server and handed to the client as a small `ReportSeed`, with the 5-unit rule already applied. The client never loads the rôle for a table.
- The Aqueduc model lives on the server only. A dynamic route, `/api/rapports/aqueduc`, returns the sector figures for `(t, isolatedAt)`, and the server render calls the same pure function.
- The pages under `src/app/carte/rapports/` render the report on the server with `actions = []`; the result is readable without JavaScript. A null-rendering client bridge tells the persistent scene which report is open. The scene then draws the live report over its stage, with the app bar and the Timeline kept.
- The figure is captured from the persistent map. A module mounts in a new « mode figure » with its layers only. The report poses its own labels: HTML-in-Canvas surfaces, or in classic mode the same boxes redrawn on the image. The canvas is read during a `render` event, as `src/client/aqueduc/video.ts` does.

**Tech Stack:** Next.js 16 App Router, TypeScript, Zustand 5, MapLibre GL 6.19, the HTML-in-Canvas host (`src/client/hic3d/`), `node:test` + tsx, Playwright smoke, poppler (`pdftotext`, `pdfinfo`, `pdftoppm`) for the proofs.

**Spec:** `docs/superpowers/specs/2027-01-01-rapports-directeurs-design.md`. Its parents are `docs/superpowers/specs/2026-11-25-territoire-design.md` and `docs/superpowers/specs/2026-12-31-zonage-evaluation-rincage-design.md`. Read the spec, plus `RULES.md` and `AGENTS.md`.

## Global Constraints

- **Next.js 16:** read `node_modules/next/dist/docs/` before any Next code: dynamic segments (`01-app/03-api-reference/03-file-conventions/dynamic-routes.md`, `params` is a Promise), `generateStaticParams`, `notFound()`, `Link`, `useSelectedLayoutSegments`, route handlers and `dynamic`.
- **Secrets:** no secret, token or API key, anywhere. Nothing is downloaded at run time.
- **Network:** outbound HTTPS goes through a proxy (CA `/root/.ccr/ca-bundle.crt`, `NODE_EXTRA_CA_CERTS`). Never disable TLS, never unset `HTTPS_PROXY`.
- **Never commit:**
  - the AGENTS.md block that `next dev` re-adds;
  - `.superpowers/`.
- **Git:** do not push. Commits are atomic, in French, in the present tense of the precedent (« Ajoute… »). Each message ends with a blank line, then exactly:
  ```
  Co-authored-by: David Pigeon <90649552+BigDaveP@users.noreply.github.com>
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01BmMCyQF7h5bjj5VhdPN1vs
  ```
- **Model identifiers:** no model identifier anywhere except in those trailers.
- **Two scene modes:** HTML-in-Canvas and classic are functionally equivalent. Classic uses DOM markers and MapLibre labels. Every HIC inscription has a classic counterpart and an e2e check in both modes. For a figure, the classic counterpart is the same box redrawn on the image.
- **HTML-in-Canvas rules** (`RULES.md`), unchanged:
  - at most one capture per element every 2 s;
  - at most 8 uploads per `paint`; the focused card is exempt;
  - hit testing with occlusion;
  - captured HTML never animates by itself.
- **Interface budget:** at most 12 figure labels; one figure at a time.
- **Copy in French,** with the trade's terms. Every figure says its nature: « réel », « estimé », « simulé », « taux de démo » (or « taux saisis »), « indice ».
- **Never block a visitor action.** The report always displays, even with no decision, no scene or no weather, and says what is missing. « Imprimer / PDF » is never disabled, even while the figure is being prepared.
- **Privacy:** the rôle is redacted and its licence forbids re-identification. Keep no owner field. Never list units. Never sort by usage index. A quartier with fewer than 5 units shows « moins de 5 », and its raw numbers never leave the server.
- **No retention:** reports live in memory; nothing is stored or sent anywhere.
- **Measurements:** there is no GPU here (SwiftShader). Any timing says so.

### Pinned constants

« Spec » values are copied from the spec. « Plan's choice » values are this plan's choices where the spec leaves the value to the builder. Each has a one-line reason. Every value below is documented in « À propos ».

| Constant | Value | Origin |
|---|---|---|
| Routes | `/carte/rapports` (index, 4 cards); `/carte/rapports/[direction]` with `direction-generale`, `travaux-publics`, `amenagement`, `evaluation-finances`; any other slug → the app's 404 | Spec 5.1 |
| Direction titles and scopes | « Direction générale » (all five environments), « Travaux publics » (aqueduc, deneigement, collecte), « Aménagement et urbanisme » (zonage), « Évaluation et finances » (evaluation) | Spec 1 |
| Index card sentences | DG « Synthèse d'une page de la ville entière : alertes, décisions et état des cinq environnements. » · TP « Aqueduc, Déneigement et Collecte : incident, rinçage, stationnement de nuit et tournées. » · AU « Le Zonage par quartier et par groupe d'usage, avec ce qui est construit au rôle. » · EF « La valeur foncière par quartier et le revenu estimé aux taux de démo. » | Plan's choice: one sentence each (spec 5.1) |
| Period | from `dayStartOf(t0)` to `t0`; `t0` = `simNow()` at opening, frozen | Spec 5.2 |
| Title | « Bilan de la journée simulée du mardi 24 novembre 2026, à 14 h 05 » | Spec 5.2; plan's choice for the date form (weekday, day, full month, year, no `Intl` names, like `home.ts`) |
| Period line | « Journée simulée du mardi 24 novembre 2026, de 0 h 00 à 14 h 05 » | Plan's choice |
| Update offer | « Mettre à jour (il est maintenant 14 h 35) » when `|simNow − t0| ≥ 15 min` | Spec 5.2 (15 min); plan's choice to offer it after a rewind too (absolute difference) |
| Who decided | « vous, pendant la visite »; the 10:00 automatic ban decision « direction (simulé) » | Spec 5.3 |
| Empty texts | « Aucune décision aujourd'hui. » when the journal is empty · « Les décisions ne sont gardées que dans cet onglet : recharger la page les efface. » whenever no entry is the visitor's (after 10:00 the direction's entry alone is not « aucune décision ») · « Aucune alerte ouverte. » | Spec 5.3; plan's choice for the tab sentence and its condition |
| SSR notes | « Les décisions prises pendant la visite apparaissent une fois la page chargée. » · figure: « La figure se prépare une fois la page chargée. » | Spec 5.1; plan's choice for the figure |
| Section headings | « Chiffres clés », « Décisions du jour », « Alertes ouvertes à 14 h 05 », « Figure », « Tableaux », « Sources et limites » | Spec 5.3 (order and alert heading); plan's choice for the others |
| Action bar | « Imprimer / PDF », « Mettre à jour (…) », « Ouvrir <titre d'ENVS> » per environment in scope | Spec 5.3 |
| Whole-city bounds | `CITY_BOUNDS = [[-72.774, 46.278], [-72.423, 46.465]]` | Plan's choice: the rôle units' extent (comment of `EVALUATION_CAMERA`) |
| Figure image | 1600 × 900 render pixels = map container 800 × 450 CSS px at `setPixelRatio(2)`; camera `cameraForBounds(CITY_BOUNDS, { padding: 24 })`, pitch 0, bearing 0, `jumpTo` | Spec 5.4 (size, jump); plan's choice for the split: 12 px text prints at about 7.5 pt on a 7-inch-wide image |
| Figure labels | at most 12; box 170 CSS px wide, `12 + 14 × lines` px high (2 or 3 lines); white, 1 px border `#c9d2de`, radius 4 px, left stripe 4 px `#1f3a5f`; first line 12 px bold, others 11 px, ellipsis when too long | Spec 5.4 (12); plan's choice for the box |
| Label lines | DG: alert title, then « Critique · 14 h 02 » (« À surveiller », « Info »); `neige-vigueur` gets « Interdiction en vigueur · Zone A ». TP: sector name, then `sectorStatus(stat, sensorAlerts).label`; the incident sector adds « 312 adresses touchées (simulé) »; the sector of a non-cancelled rinçage adds « rinçage planifié ». AU: quartier, then « 233 zones · 4 512 logements ». EF: quartier, then « 3,4 G$ · 14,2 % de la ville » | Spec 5.4 (content); plan's choice for the wording |
| Label layout | greedy in rank order. Candidates: box above the point (bottom-centre on it), then below, right, left, then the 8 directions at 24, 48 … 168 px. Keep the first candidate inside the image (8 px margin) that clears earlier boxes by 4 px. Otherwise use the first candidate and count an overlap. A leader line is drawn when the box does not hold its point. | Plan's choice: deterministic, identical in both modes |
| Points and leaders | MapLibre layers `rp-points` (circle 4 px `#1f3a5f`, white 1.5 px stroke) and `rp-leaders` (line 1.5 px `#1f3a5f`), in both modes | Plan's choice: drawn in GL, so the same in both modes |
| HIC label placement | `placeGround` at the box centre, heading 0, `ghost: () => 1`, `effects: { fog: false, shadow: false, transition: "none", transitionMs: 0 }`, `focusable: false`, `mipmap: true` | Plan's choice: flat top-down image; no dissolve captured half-way |
| Capture timeout | 10 s from the request → « Figure indisponible : délai de 10 s dépassé » | Spec 5.4 |
| Label deadline | `min(idle + 4 s, start + 9 s)`; missing labels leave the image and the caption says « 2 inscriptions pas prêtes à temps : absentes de l'image » | Spec 5.4 (leave with what is ready); plan's choice for the numbers |
| Failure reasons | « WebGL 2 indisponible dans ce navigateur », « la carte n'a pas démarré », « contexte WebGL perdu », « délai de 10 s dépassé », « données de l'environnement indisponibles », shown as « Figure indisponible : <raison> » | Spec 5.4 (form and causes); plan's choice for the wording |
| Placeholder | « Figure en préparation… » | Spec 5.4 |
| Caption mode suffix | « — inscriptions rendues dans la scène » (HIC) / « — inscriptions redessinées sur l'image » (classic) | Spec 5.4 |
| Captions | DG « Alertes ouvertes situées sur le territoire, à 14 h 05 » · TP « Réseau d'aqueduc et ses 10 secteurs (état simulé), à 14 h 05 » · AU « Zones par groupe d'usage ; les 12 quartiers qui comptent le plus de zones » · EF « Unités d'évaluation par valeur totale ; les 12 quartiers les plus valorisés » (+ « , secteur tracé » when there is one) | Plan's choice: what and when (spec 5.4) |
| 5-unit rule | `INDICE_MIN_UNITES` (5): a quartier with fewer units shows « moins de 5 » in « Unités », « — » in every other unit-derived cell, gets no figure label, and still counts in the city totals | Spec 5.6 (« moins de 5 »); plan's choice for the other cells |
| Quartier label point | median of longitudes and median of latitudes, of the units (Évaluation) or of the zone label points (Aménagement) | Spec 5.4 |
| « Hors quartier » | `q = −1`, last row of quartier tables, never labelled on a figure | Spec 5.6 (29 + « hors quartier »); plan's choice for the figure |
| Alert places (DG) | `aqueduc-*` → the `CITY.sectorSeeds` point of `centre-ville` (sector of `CITY.breakSegment`); `rincage-*` → the seed of the plan's `sectorId`; `neige-vigueur` → one label per zone in force, at `labelPoint` of its `stationnement-nuit.json` polygon; `neige-decision`, `neige-tardive` and every `collecte-*` → no place, listed in the legend « Sans lieu sur la carte : … » | Spec 5.4 (place kinds); plan's choice for each id |
| CSV | `;` separator, UTF-8 with BOM, CRLF, `.` decimal, no thousands separator, quotes doubled when a cell holds `;`, `"` or a line break; first line `# Rapport Travaux publics — Journée simulée du … de 0 h 00 à 14 h 05 — Démo non officielle — données ouvertes et simulations`; hours as `14:05` | Spec 5.7; plan's choice for CRLF, `#` and hours |
| CSV file name | `rapport-<direction>-<aaaa-mm-jj>-<hhmm>-<tableau>.csv`; tables `secteurs-aqueduc`, `zones-stationnement`, `tournees-collecte`, `quartiers`, `groupes-usage` | Spec 5.7; plan's choice for the table slugs |
| Print | `@page { size: letter; margin: 14mm 14mm 18mm }`; a `position: fixed` footer repeated on every page: « Démo non officielle — données ouvertes et simulations · <period line> » | Spec 5.7 (letter, footer text); plan's choice for the mechanism: Chromium repeats fixed elements on each printed page |
| Aqueduc report route | `GET /api/rapports/aqueduc?t=<ms>&isolated=<ms or empty>`, `dynamic = "force-dynamic"`, `cache-control: no-store` | Plan's choice: the model is server-only |

## Review Focus

1. **Empty and first-visit inputs.** Cases: a direct arrival on `/carte/rapports/…` with no map yet; a reload, so no decision; a day with no alert; the Collecte résumé not loaded; a weekend with no tour; ECCC absent. In each case the report displays in full. It says « Aucune décision aujourd'hui. » with the tab sentence, « Aucune alerte ouverte. », « Tournées du jour indisponibles (simulé) » or « Aucune tournée aujourd'hui (simulé). », and gives the precipitation as « simulé ». The scene starts at the whole-city framing with no module. No `NaN`, `undefined` or empty cell reaches the screen or a CSV. *Tests: Task 2 (`buildReport` empties), Task 3 (SSR), Task 5 (`rapportsDirect` smoke).*
2. **A rinçage planned, then cancelled.**
   - The journal shows the plan struck through, followed by « Rinçage annulé — <secteur> ».
   - The key figure says « Aucun rinçage planifié (celui de <secteur> a été annulé à <heure>) ».
   - No figure label says « rinçage planifié ».
   - A second plan after the cancellation shows normally.
   *Tests: Task 1 (`journal`), Task 2 (`travauxPublics`), Task 8 (smoke).*
3. **The clock rewound before `t0`,** even to the previous day. « Mettre à jour » appears when `|now − t0| ≥ 15 min` in both directions. After the update:
   - the period restarts at the new day's midnight;
   - decisions after the new `t0` disappear (`actionsUpTo`);
   - the figure is captured again.
   *Tests: Task 1 (`updateOffer`, `journal`), Task 5 (smoke).*
4. **A failed capture.** Cases: no WebGL2, the map not started, a lost context (`WEBGL_lose_context`), the 10 s timeout, data that fails to load, and HIC labels not captured by the deadline. Each gives its « Figure indisponible : <raison> » or the caption's missing-label note. The rest of the report stays. Cleanup always leaves no `rp-*`, `zn-*`, `ev-*` or `aq-*` layer, the pixel ratio and the container size restored, and no `__hicMap` surface. The next figure works. *Tests: Task 2 (`layoutLabels`), Task 6 (`figureOutcome`, `labelDeadline`, smoke with forced failures).*
5. **Aggregates that could expose a unit or mislead.**
   - A quartier under 5 units shows « moins de 5 », gets no label, and its raw values are absent from the seed JSON.
   - « Hors quartier » is never labelled.
   - An alert with no place goes to the legend.
   - More than 12 placeable alerts keep the 12 most severe and say « Et 3 autres alertes, listées plus haut. »
   *Tests: Task 2 (`quartierSeeds`, `alertPlaces`, `figureLabels`).*

---

## File structure

| File | Responsibility |
|---|---|
| `src/lib/rapports/directions.ts` | Direction ids, titles, scopes, index sentences |
| `src/lib/rapports/format.ts` | Long date, title, period, update offer, file stamp, nature labels |
| `src/lib/rapports/journal.ts` | Decisions of the day, in trade words |
| `src/lib/rapports/csv.ts` | CSV text and file name |
| `src/lib/rapports/quartiers.ts` | Seeds per quartier and per group (server side), 5-unit rule, median points |
| `src/lib/rapports/aqueduc.ts` | `aqueducReport(m, t, isolatedAt, lengths)` for the route and the SSR |
| `src/lib/rapports/model.ts` | `buildReport(input) -> Report`: figures, alerts, figure spec, tables, sources |
| `src/lib/rapports/labels.ts` | Alert places, figure labels, label layout |
| `src/server/rapports.ts` | `reportSeed(direction)` |
| `src/app/api/rapports/aqueduc/route.ts` | Dynamic aqueduc figures |
| `src/app/carte/rapports/{page.tsx,[direction]/page.tsx}` | Index and report pages (SSR, bridge) |
| `src/client/territoire/rapports/ReportView.tsx`, `ReportIndexView.tsx` | Presentational report, shared by the server and the client |
| `src/client/territoire/rapports/{reportStore.ts,ReportBridge.tsx,ReportScreen.tsx,useReportInput.ts}` | Live report over the scene |
| `src/client/territoire/rapports/{figure.ts,FigureLabels.tsx,drawLabels.ts}` | Figure capture, HIC labels, classic redraw |
| `src/client/territoire/rapports/rapports.css` | Screen and print styles |

---

### Task 1: The dimmed zone code's focus ring (P44), then the report foundations

**Files:**
- Modify:
  - `src/client/territoire/modules/zonage/zonage.css` (lines 58–60);
  - `tests/e2e/smoke.ts` (`zonage`);
  - `src/lib/territoire/neige.ts`: export the private `decisions()` as `banDecisions`; `banDecision` keeps calling it.
- Create:
  - `src/lib/rapports/{directions,format,journal,csv}.ts`;
  - `tests/rapports-base.test.ts`.

**Interfaces:**
- **P44:** the three dimmed rules become `.zn-label[drawable][data-dimmed]:not([aria-pressed="true"], :focus-visible)` (and the two child rules). A keyboard-focused dimmed code then keeps the focus rule's border colour, style and width, and its full-colour text.
- **`directions.ts`:**
  - `type DirectionId = "direction-generale" | "travaux-publics" | "amenagement" | "evaluation-finances"`, `DIRECTION_IDS`;
  - `DIRECTIONS: Record<DirectionId, { title: string; envs: readonly EnvId[]; blurb: string }>` (titles, scopes and sentences from the constants table);
  - `isDirectionId(s: string | null | undefined): s is DirectionId`;
  - `directionOfEnv(env: EnvId): Exclude<DirectionId, "direction-generale">`.
- **`format.ts`:**
  - `dateLong(t) -> string`: « mardi 24 novembre 2026 »;
  - `reportTitle(t0) -> string`;
  - `periodOf(t0) -> { start: number; end: number; label: string }`;
  - `UPDATE_AFTER_MS = 15 * 60_000`;
  - `updateOffer(t0, now) -> string | null`;
  - `fileStamp(t0) -> string`: « 2026-11-24-1405 »;
  - `NON_OFFICIAL_LINE = "Démo non officielle — données ouvertes et simulations"`;
  - `type Nature = "réel" | "estimé" | "simulé" | "taux de démo" | "taux saisis" | "indice"`.
- **`journal.ts`:**
  - `interface JournalEntry { at: number; hour: string; operation: string; object: string; by: "vous, pendant la visite" | "direction (simulé)"; env: EnvId; struck: boolean }`;
  - `journal(t0, actions, scope: readonly EnvId[]) -> JournalEntry[]`, in time order.
  - It keeps the actions in `[dayStartOf(t0), t0]`, plus `banDecisions(t0, actions)` entries of the same window (the direction's one included).
  - Operations and objects:
    - `ban`: « Interdiction de stationner la nuit décrétée » / « zones A, B »;
    - `assign`: « Ressource affectée » / « <id> → zone A », or « Ressource retirée de sa zone » / « <id> »;
    - `isolate`: « Tronçon isolé (vannes fermées) » / « conduite 13C1949 »;
    - `retour`: « Retour planifié » / « bac oublié, tournée <tour> »;
    - `rincage`: « Rinçage planifié » / « <secteur>, journée k sur n, de 14 h 00 à 17 h 30 »;
    - `rincage-annule`: « Rinçage annulé » / « <secteur> ». The cancelled `rincage` entry gets `struck: true`.
  - A `ban` action appears once, from `banDecisions`, not twice.
- **`csv.ts`:**
  - `interface CsvTable { slug: string; columns: { label: string; kind: "text" | "int" | "dec1" | "money" | "hour" }[]; rows: (string | number | null)[][] }`;
  - `csvText(head: string, t: CsvTable) -> string`: BOM, `#` line, header, rows, CRLF. `null` is `—`, and hours are `HH:MM` local;
  - `csvName(d: DirectionId, t0, slug) -> string`.

- [ ] **Step 1: Write the failing P44 check** in `zonage(b, mode)`, after the group filter is on:
  - **HIC:** press `Shift`, then focus a `[data-panel^="zn:"]` that has `data-dimmed` and is not pressed. Assert:
    - `el.matches(":focus-visible")`;
    - computed `border-top-style` `double`, `border-top-width` `7px`;
    - `border-top-color` equals the computed `--tr-focus` colour.
  - **Classic:** with the filter on, Tab to a `.zn-flat .zn-label` comparison marker. Assert `:focus-visible` and a `2px solid` outline in `--tr-focus`.
- [ ] **Step 2:** Run `BASE_URL=http://localhost:3300 ONLY=zonage npx tsx tests/e2e/smoke.ts`. Expect the HIC check to FAIL (border colour of the dimmed rule); classic passes.
- [ ] **Step 3:** Fix the three selectors. Run the same command. Expect « Tout est vert. »
- [ ] **Step 4: Commit** « Rend l'anneau de focus aux codes de zone atténués (P44) ».
- [ ] **Step 5: Write the failing tests** in `tests/rapports-base.test.ts`, with `D = SCENARIO_DAY` (Tuesday 24 November 2026, Toronto midnight):
  - **Format:**
    - `reportTitle(atHour(D, "14:05"))` is « Bilan de la journée simulée du mardi 24 novembre 2026, à 14 h 05 »;
    - `periodOf(...).start === D`, and `label` is « Journée simulée du mardi 24 novembre 2026, de 0 h 00 à 14 h 05 »;
    - `fileStamp` is `2026-11-24-1405`.
  - **`updateOffer`:**
    - `null` at +14 min 59 s;
    - « Mettre à jour (il est maintenant 14 h 20) » at +15 min;
    - non-null at −15 min and at the previous day's 23:00.
  - **`journal` empty:** `journal(t, [], all)` holds only the direction's 10:00 entry when `t ≥ 10:00`, `by` « direction (simulé) », and is `[]` at 09:59.
  - **Visitor ban before 10:00:** a `ban` at 09:00 gives one visitor entry and no direction entry.
  - **Actions after `t0`:** they are excluded, so rewinding drops them.
  - **Previous day:** actions of the previous day are excluded. A 23:30 `ban` of the day before does not appear at 08:00.
  - **Cancelled rinçage:** `rincage` at 11:00, `rincage-annule` at 11:30, `rincage` at 12:00 give three entries. Only the first is `struck`; the second reads « Rinçage annulé ».
  - **Scope:** `journal(t, actions, ["zonage"])` is `[]`; `["collecte"]` keeps only `retour`.
  - **CSV:**
    - `csvText` starts with `\uFEFF#`;
    - lines end with `\r\n`;
    - `1234567.5` is written as `1234567.5`;
    - `a;b` is written as `"a;b"`; `null` as `—`;
    - an hour cell at 14:05 is written as `14:05`;
    - `csvName("travaux-publics", t0, "secteurs-aqueduc")` is `rapport-travaux-publics-2026-11-24-1405-secteurs-aqueduc.csv`.
  - **Directions:** `isDirectionId("rapports") === false`; `directionOfEnv("collecte") === "travaux-publics"`; the union of the three non-DG scopes equals `ENV_IDS`.
- [ ] **Step 6:** Run `node --conditions=react-server --import tsx --test tests/rapports-base.test.ts`. Expect FAIL (modules missing).
- [ ] **Step 7: Implement.** Export `banDecisions` without changing `banDecision`'s behaviour.
- [ ] **Step 8:** Run `npm test` and `npm run typecheck`. Expect PASS, with the existing `territoire-neige` tests unchanged.
- [ ] **Step 9: Commit** « Ajoute le socle des rapports : période, journal des décisions et CSV ».

### Task 2: Report models, seeds and the Aqueduc route

**Files:**
- Create:
  - `src/lib/rapports/{quartiers,aqueduc,model,labels}.ts`, `src/server/rapports.ts`;
  - `src/app/api/rapports/aqueduc/route.ts`;
  - `tests/rapports-model.test.ts`, `tests/fixtures/rapports-units.ts` (a small `UnitColumns` with one quartier of 3 units).
- Modify:
  - `src/lib/evaluation/aggregate.ts`: split `estimateRevenue` into `revenueBases(c, idx) -> RevenueBases` and `applyRates(b, rates)`. `estimateRevenue` becomes their composition, with unchanged results;
  - `src/lib/aqueduc/rincagePlan.ts`: receives `PlanSummary` and `planSummary` from `src/client/aqueduc/rincage/state.ts`, which re-exports them;
  - `src/server/aqueduc.ts`: `getCampaignLengths() -> Record<string, { lengthM: number; unflushedM: number }>`, memoised on `globalThis` like `getModel`.

**Interfaces:**
- **`quartiers.ts`:**
  - `interface QuartierRow { q: number; name: string; small: boolean; zones: number; areaHa: number; units: number | null; dwellings: number | null; value: number | null; bases: RevenueBases | null; at: [number, number] | null }`. `units` is `null` exactly when `small`. `name` of `q = −1` is « Hors quartier »;
  - `median(xs: number[]) -> number | null`;
  - `amenagementSeed(z: ZonageData, built: ZoneBuiltData) -> AmenagementSeed`, with:
    - `{ totals: { zones; groups; units; dwellings; indexable }; quartiers: QuartierRow[]; groups: { code; label; zones; areaHa }[] }`;
    - units, dwellings and value summed from `byZone` over the zones of each quartier;
    - `indexable` = zones whose `usage.share !== null`;
    - `at` = the median of the zones' `lp`;
  - `evaluationSeed(d: EvaluationData) -> EvaluationSeed`, with:
    - `{ cityTotal; units; dwellings; bases: RevenueBases; quartiers: QuartierRow[] }`, by unit `q`, through `aggregate` and `revenueBases`;
    - `at` = the median of the units' `x/1e6`, `y/1e6`.
  - Small quartiers: `value`, `dwellings`, `bases` and `at` are `null`.
- **`aqueduc.ts`:**
  - `interface AqueducReportData { t: number; incident: { startedAt: number; restoredAt: number | null; closed: boolean; sectorId: string } | null; impact: { lowPressureAddresses: number; withoutWaterAddresses: number }; sectors: { id: string; name: string; served: number; flowLs: number; nightRatio: number; sensorAlerts: number }[]; lengths: Record<string, { lengthM: number; unflushedM: number }> | null }`;
  - `aqueducReport(m: Model, t: number, isolatedAt: number | null, lengths: AqueducReportData["lengths"]) -> AqueducReportData`, the way `AqueducSummary` builds its incident: `dayIncident(t, isolatedAt, isolate(m.network, seg, m.valves).valves)`.
- **Route:**
  - `t` is required: 400 « Paramètres invalides » through `numParam`;
  - `isolated` is optional;
  - answers `aqueducReport(getModel(), t, isolated, getCampaignLengths())` with `cache-control: no-store`.
- **`labels.ts`:**
  - `interface FigureLabel { key: string; at: [number, number]; lines: string[]; rank: number }`;
  - `alertPlaces(alerts, t, actions, source, zonePoints) -> { placed: FigureLabel[]; unplaced: Alert[] }`;
  - `quartierLabels(rows: QuartierRow[], by: "zones" | "value", cityTotal?) -> FigureLabel[]`: the top 12, skipping small quartiers and `q = −1`, ties broken by name;
  - `layoutLabels(points: [number, number][], heights: number[], size: [number, number]) -> { box: [x: number, y: number, w: number, h: number]; leader: boolean; overlap: boolean }[]`, the pinned algorithm.
- **`model.ts`:**
  - `interface ReportInput { direction: DirectionId; t0: number; actions: readonly EnvAction[]; forecast: Forecast | null; resume: ResumeData | null; aqueduc: AqueducReportData | null | "chargement" | "erreur"; seed: ReportSeed; rates: TaxRates; sector: { units: number; value: number; revenue: number; share: number } | null; mode: "classic" | "hic" | null }` (`mode` null: server render);
  - `interface ReportSeed { zonePoints: Record<ZoneId, [number, number]>; amenagement: AmenagementSeed | null; evaluation: EvaluationSeed | null }`;
  - `interface KeyFigure { label: string; value: string; nature: Nature; href?: string }`;
  - `interface ReportTable extends CsvTable { title: string; note?: string; empty?: string }`;
  - `interface Report { direction; title; recipient: string; period: ReturnType<typeof periodOf>; scene: string; figures: KeyFigure[]; notes: string[]; journal: JournalEntry[]; alertsTitle: string; alerts: Alert[]; figure: { kind: "ville" | "aqueduc" | "zonage" | "evaluation"; caption: string; labels: FigureLabel[]; legend: string[]; sector: boolean }; tables: ReportTable[]; sources: string[]; limits: string[]; open: EnvId[] }`;
  - `buildReport(input) -> Report`, a pure function, with per-direction helpers `directionGenerale`, `travauxPublics`, `amenagement`, `evaluationFinances`.
  - `scene` reads « Scène : HTML-in-Canvas », « Scène : classique », or « Scène : non chargée (rendu serveur) ».
- **Content, per spec 5.5 and 5.6:**
  - **DG:**
    - figures: « Alertes ouvertes » (`summarize` → « 1 critique · 2 à surveiller · 0 info », simulé) and « Décisions prises pendant la visite » (simulé);
    - one figure per environment from `homeSnapshot(...).envs[].status.text`, linked (`href`) to its direction's report;
    - no table.
  - **TP figures:**
    - Aqueduc: « 312 adresses en basse pression, 45 sans eau » (simulé), or « Aucun bris en cours (simulé) »;
    - Rinçage: « 14 étapes, 3,2 km rincés sur 41,0 km du secteur, 540 m³ » (estimé) from `planSummary(plan, lengths[sectorId])`, or the cancelled / none sentence;
    - Déneigement: « Interdiction en vigueur dans 2 zones ; avancement moyen 45 % » (simulé);
    - Précipitations: « Neige attendue d'ici la nuit : 12 cm » (`snowSource`: « réel » when `kind === "eccc"`, else « simulé »);
    - Collecte: « 2 tournées en retard ; 5 bacs oubliés ouverts, 2 retours planifiés » (simulé).
  - **TP tables:**
    - `secteurs-aqueduc`: Secteur, « Adresses desservies (simulé) », « Débit (simulé, L/s) », « Débit de nuit / attendu (simulé) »;
    - `zones-stationnement`: Zone, « Interdiction (simulé) », « Décidée par », « Avancement (simulé, %) »;
    - `tournees-collecte`: Tournée, Équipe, « Fin prévue (simulé) », « Fin projetée (simulé) », « Retard (simulé, min) », « Bacs oubliés (simulé) », « Fin prévue moyenne, semaines passées (simulé) ».
    - The mean planned end is 07:00 + the mean of `plannedEndMin − plannedStartMin` over the `pastWeeks(t0, parity)` slots of that tour, skipping `null` slots; `null` when none. End times only: no distance, no CO₂.
  - **AU:**
    - figures: zones and groups (réel), units and dwellings at the rôle (réel), zones with a computable index (indice, « à vérifier »);
    - note « Le Zonage se consulte ; aucune opération. »;
    - tables `quartiers` (Quartier, « Zones (réel) », « Superficie (réel, ha) », « Unités (réel) », « Logements (réel) », « Valeur (réel, $) ») and `groupes-usage` (Groupe, « Zones (réel) », « Superficie (réel, ha) »).
  - **EF:**
    - figures: total value and units (réel); « Revenu estimé » = `applyRates(seed.bases, rates)` (« taux de démo », or « taux saisis » when `!isDemoRates(rates)`);
    - when `sector` is set: « Secteur tracé : 1,2 G$ (réel), revenu 18 M$ (taux…), 5,1 % de la ville (réel) »;
    - table `quartiers`: Quartier, « Unités (réel) », « Logements (réel) », « Valeur totale (réel, $) », « Part de la ville (réel, %) », « Revenu estimé (taux de démo, $) » (the header follows the rates' nature).
  - **Aqueduc data missing:** `"chargement"` gives « Données de l'aqueduc en chargement » and `"erreur"` or `null` gives « Données de l'aqueduc indisponibles », in the Aqueduc figure and as the `secteurs-aqueduc` table's `empty`. The TP figure labels then carry the sector names only.
  - **Alerts:** `allAlerts(t0, actions, snowSource(forecast), resume)` filtered to the scope's environments.
  - **Sources:** `NON_OFFICIAL`, then the scope's attributions from `about.ts`.
  - **Limits, two or three per direction:**
    - AU includes `INDEX_NOTE` and « Les quartiers regroupent les zones par leur point d'étiquette : leurs totaux diffèrent un peu de ceux de l'Évaluation. »;
    - EF includes « Le revenu est estimé à des taux de démo, sans catégories ni exemptions. » and « Aucune unité n'est listée ; un quartier de moins de 5 unités n'est pas détaillé. »
- **`reportSeed(direction)`:**
  - `zonePoints` from `labelPoint` of `getDeneigementData()` zones;
  - `amenagement` only for `amenagement`;
  - `evaluation` only for `evaluation-finances`.

- [ ] **Step 1: Write the failing tests** in `tests/rapports-model.test.ts`:
  - **`revenueBases` / `applyRates`:** `estimateRevenue(c, idx, r)` deep-equals `applyRates(revenueBases(c, idx), r)` on the fixture and on 1,000 real units.
  - **`median`:** `[3, 1, 2]` → 2; `[1, 2, 3, 4]` → 2.5; `[]` → `null`.
  - **`evaluationSeed(fixture)`:**
    - the 3-unit quartier has `small: true`, `units: null`, `value: null`, `at: null`;
    - `JSON.stringify(seed)` does not contain its value;
    - `cityTotal` still includes it.
  - **`evaluationSeed(real)`:**
    - 30 rows, the last « Hors quartier »;
    - `Σ value === REF_TOTALS.valueTotal` and `Σ units === REF_TOTALS.units`.
  - **`amenagementSeed(real)`:** `Σ zones === 1665`; 25 groups; every `at` lies inside `CITY_BOUNDS`.
  - **`quartierLabels`:** at most 12; no small quartier; no `q = −1`; the ranks follow the metric.
  - **`alertPlaces`:**
    - at 15:00 on `D` with no action: `aqueduc-bris` is placed on the Centre-ville seed;
    - `collecte-*` and `neige-decision` are unplaced;
    - with bans in force in A and C: two `neige-vigueur` labels, at the zone points;
    - with 15 placeable alerts: 12 placed, severity first, and the legend ends with « Et 3 autres alertes, listées plus haut. »
  - **`layoutLabels`:**
    - 12 points on one pixel: every box inside the image, pairwise apart or flagged `overlap`, `leader` true for the moved ones;
    - one isolated point: its box sits above it, with no leader;
    - deterministic (two runs deep-equal).
  - **`buildReport` empties (Review Focus 1), for each direction at 08:00 on `D` with `actions = []`, `forecast = null`, `resume = null`, `aqueduc = null`:**
    - nothing throws;
    - no string in `JSON.stringify(report)` matches `/NaN|undefined|Infinity/`;
    - DG and TP `journal` are `[]`;
    - `alerts` are empty or carry titles;
    - the TP collecte table has `empty` « Tournées du jour indisponibles (simulé) »;
    - the precipitation figure's nature is « simulé ».
    - On Saturday 28 November with the real résumé: `empty` is « Aucune tournée aujourd'hui (simulé). »
  - **`travauxPublics` with a cancelled rinçage (Review Focus 2):** the figure reads « Aucun rinçage planifié (celui de Centre-ville a été annulé à 11 h 30) », and no label line contains « rinçage planifié ».
  - **`aqueducReport` on the real model:**
    - at 15:00 on `D` with no isolation: `incident.closed === false` and `impact.withoutWaterAddresses ≥ 0`;
    - 10 sectors in `CITY` order;
    - at 09:00: `incident === null`.
  - **Natures:** `evaluationFinances` with rates `{ 1, 3 }` labels the revenue « taux saisis », and the table header reads « Revenu estimé (taux saisis, $) ».
- [ ] **Step 2:** Run `node --conditions=react-server --import tsx --test tests/rapports-model.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Moving `planSummary` must keep the Aqueduc panel's import working through the re-export.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck` and `npm run build`. Expect PASS, with `/api/rapports/aqueduc` listed as dynamic (ƒ).
- [ ] **Step 5: Commit** « Calcule les rapports des quatre directions à partir des fonctions existantes ».

### Task 3: Report pages, server render and the 404

**Files:**
- Create:
  - `src/app/carte/rapports/page.tsx`, `src/app/carte/rapports/[direction]/page.tsx`;
  - `src/client/territoire/rapports/ReportView.tsx`, `ReportIndexView.tsx`, `ReportBridge.tsx`, `reportStore.ts` (route only), `rapports.css`;
  - `src/client/territoire/shell/SsrBar.tsx`, moved out of `src/app/carte/[env]/page.tsx` and extended with the « Rapports » link.
- Modify: `src/app/carte/[env]/page.tsx` (imports the shared `SsrBar`), `tests/e2e/smoke.ts`.

**Interfaces:**
- **Pages** (read `dynamic-routes.md`, `generate-static-params.md`, `not-found.md`, `link.md`):
  - `generateStaticParams() -> DIRECTION_IDS.map((direction) => ({ direction }))`;
  - `type Params = Promise<{ direction: string }>`;
  - `notFound()` when `!isDirectionId`;
  - `generateMetadata` gives « <Titre> · Rapports · Territoire · Trois-Rivières »; the index gives « Rapports · Territoire · Trois-Rivières »;
  - `searchParams: Promise<{ mode?: string }>`: `?mode=classic|hic` is kept in every link.
  - Page body:
    ```tsx
    <><SsrBar current="rapports" mode={mode} />
      <main className="aq-ssr rp-ssr"><ReportView report={buildReport({ …, t0: Date.now(), actions: [], forecast: null, resume: getCollecteData().resume, aqueduc: direction === "travaux-publics" ? aqueducReport(getModel(), now, null, null) : null, seed, rates: DEMO_RATES, sector: null, mode: null })} ssr /></main>
      <ReportBridge direction={direction} seed={seed} /></>
    ```
- **`ReportView({ report, ssr, slots? })`:**
  - no `"use client"`, no hooks, no handler;
  - `slots?: { actions?: ReactNode; figure?: ReactNode; csv?: (t: ReportTable) => ReactNode }`; without JS there is no CSV button and no action bar;
  - renders, in order:
    1. header: recipient, period line, `NON_OFFICIAL_LINE`, scene;
    2. figures, each with its nature badge `.rp-nature`;
    3. journal: `<del>` for `struck`, and the empty texts;
    4. alerts;
    5. figure: the `slots.figure` or the SSR note;
    6. tables: `<table>` with `<th scope="col">`; numbers formatted with `num()`;
    7. sources and limits;
  - then the print footer `<div className="rp-print-footer">`;
  - when `ssr`, the note « Les décisions prises pendant la visite apparaissent une fois la page chargée. » under the header.
- **`ReportIndexView({ mode })`:** `<h1>Rapports</h1>` and four `Link` cards with the sentences.
- **`ReportBridge({ direction: DirectionId | "index", seed: ReportSeed | null })`:** `"use client"`; `openReport(direction, seed)` on mount, `closeReport()` on unmount; renders `null`. The store itself comes in Task 5: this task creates `reportStore.ts` with just `openReport`, `closeReport` and the `route` field.
- **`SsrBar({ current: EnvId | "rapports"; mode })`:** the environments, « Rapports », « Vue d'ensemble », « À propos ».

- [ ] **Step 1: Write the failing checks** in a new `rapportsSsr(b)` (JavaScript off) and in `routes()`:
  - **Routes:** `/carte/rapports` and the four directions answer 200. `/carte/rapports/inconnu` and `/carte/rapports/aqueduc` answer 404. `/api/rapports/aqueduc?t=<now>` answers 200 with 10 sectors; `?t=abc` answers 400.
  - **Without JS:**
    - the index shows four links to the reports;
    - each report shows: the title matching `/^Bilan de la journée simulée du \p{L}+ \d+ \p{L}+ \d{4}, à \d+ h \d{2}$/u`; « Démo non officielle — données ouvertes et simulations »; « Scène : non chargée (rendu serveur) »; the SSR decisions note; the tab sentence; « Aucune décision aujourd'hui. » on AU and EF, and on DG and TP either that text or only « direction (simulé) » entries; the figure note; at least one `.rp-nature`; the sources with `NON_OFFICIAL`;
    - the TP report has three tables, with 10 rows in `secteurs-aqueduc`;
    - the AU report has 30 quartier rows ending « Hors quartier » and 25 group rows;
    - the EF report has 30 quartier rows, with « Revenu estimé (taux de démo, $) »;
    - no CSV button, no `NaN`;
    - the SsrBar holds a « Rapports » link.
  - **`?mode=classic`:** the index's card links end with `?mode=classic`.
- [ ] **Step 2:** Run `BASE_URL=http://localhost:3300 ONLY=rapportsSsr,routes npx tsx tests/e2e/smoke.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Screen styles: one column, at most 880 px wide; tables with `font-variant-numeric: tabular-nums`; nature badges as small outlined text.
- [ ] **Step 4:** Run `npm run typecheck`, `npm run build`, then the same smoke plus `ONLY=ssrWithoutJs`. Expect « Tout est vert. »
- [ ] **Step 5: Commit** « Ajoute les pages des rapports, lisibles sans JavaScript ».

### Task 4: The Évaluation's drawn sector survives leaving the environment

**Files:**
- Modify:
  - `src/client/territoire/modules/evaluation/state.ts`: `resetEvaluation()` keeps `colorBy`, `rates` and `sector`; `selection` and `drawing` reset;
  - `src/client/territoire/modules/evaluation/index.tsx`: `mountEvaluation` draws the kept sector (`setSector(map, sectorPolygon(sector))`) and the panel shows its result on return;
  - `tests/e2e/smoke.ts` (`evaluation`).
- Create: `tests/evaluation-state.test.ts`.

**Interfaces:**
- **`evaluationSector(): Sector | null`**, exported for the report.
- The existing « Effacer » button (`setSectorValue(null)`) and `startDrawing()` are the only ways the sector is cleared.

- [ ] **Step 1: Write the failing tests:**
  - **Unit:** after `setSectorValue(s)` and `resetEvaluation()`, `evaluationStore.getState().sector` deep-equals `s`, `selection === null` and `drawing === false`. After `setSectorValue(null)`, the sector is `null`.
  - **Smoke (both modes):** factor the sector-drawing steps of `evaluation()` into `drawSector(p, mode)`, for reuse in Task 6. Draw a sector, switch to Zonage, come back. `__territoire.evaluation.sector()` returns the same numbers, and the `ev-sector` layer is present. « Effacer » removes both.
- [ ] **Step 2:** Run `npm test` and `ONLY=evaluation` smoke. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run them again. Expect PASS.
- [ ] **Step 5: Commit** « Garde le secteur tracé de l'Évaluation d'une visite à l'autre ».

### Task 5: The live report over the scene, its entries and « Mettre à jour »

**Files:**
- Create:
  - `src/client/territoire/rapports/ReportScreen.tsx`, `useReportInput.ts`;
  - the rest of `reportStore.ts`.
- Modify:
  - `src/client/territoire/scene/TerritoireScene.tsx`;
  - `src/client/territoire/shell/AppBar.tsx`;
  - `src/client/territoire/home/Home.tsx`;
  - `src/client/territoire/shell/shell.css`, `rapports.css`;
  - `tests/e2e/smoke.ts`.

**Interfaces:**
- **`reportStore` (Zustand vanilla):**
  - `{ route: { direction: DirectionId | "index"; seed: ReportSeed | null } | null; t0: number | null; aqueduc: AqueducReportData | null | "chargement" | "erreur" }`;
  - `openReport(direction, seed)`: sets `t0 = simNow()` when the direction changes or `t0` is `null`;
  - `refreshReport()`: `t0 = simNow()`;
  - `closeReport()`: clears `route` and `t0`.
- **`useReportInput(): ReportInput | null`:**
  - gathers `t0`, `actions`, `forecast` (`useForecast`), `resume` (`useResumeLoad` + `useResume`), `rates` and `sector` (Évaluation state), and `mode` (`fallback ? "classic" : mode`);
  - for TP only, fetches `/api/rapports/aqueduc?t=<t0>&isolated=<isolatedAt(actions, t0) ?? "">` once per `(t0, isolatedAt)`;
  - a failed fetch gives `"erreur"`: the TP table and figure then say « Données de l'aqueduc indisponibles » and the rest stays;
  - when the drawn sector is set, it computes the sector figures with `loadModule("evaluation")`'s data (`sectorResult`, `sectorRevenue`, `cityShare`).
- **`ReportScreen({ ctx }: { ctx: SceneCtx | null })`:**
  - `<section className="rp-screen" aria-label="Rapport">` over the map;
  - renders `ReportView` with `slots.actions` = « Imprimer / PDF » (`window.print()`), the update button (only when `updateOffer` is non-null), and « Ouvrir … » `Link`s keeping `location.search`;
  - `slots.csv` is a « CSV » button per table. It builds a `Blob` from `csvText`, names the file with `csvName`, and downloads it through an `<a download>`, as `video.ts` does with `download()`;
  - `slots.figure` is supplied in Task 6;
  - on the index route, it renders `ReportIndexView`.
- **`TerritoireScene`:**
  - the first segment may be `"rapports"`. The map is then created with `bounds: CITY_BOUNDS`, `fitBoundsOptions: { padding: 40 }`, pitch 0, and no module;
  - `__territoire.env` stays `null`;
  - on `rapports`, it renders `<ReportScreen ctx={ctx} />` (lazy import) inside `.aq-stage`, no `EnvSwitcher`, and `Timeline` with `track = null`;
  - leaving a report for an environment keeps today's path: unmount, load, fly, mount;
  - on a report, a map that fails to start does not replace the report with `.aq-fatal`. `.aq-app` still renders the app bar, `ReportScreen` with `ctx = null`, and the Timeline; the failure becomes the figure's reason (Task 6).
- **`AppBar`:**
  - a « Rapports » link, `href` `/carte/rapports` + the current `?mode`, with `aria-current="page"` on reports;
  - the crumb reads « Rapports », or « Rapports · <Titre> ».
- **`Home`:** a « Rapports » link in the header, with the home's `mode`.
- **Test hook:** `window.__rapports = { state(): { direction: string | null; t0: number | null; title: string | null } }`.

- [ ] **Step 1: Write the failing checks:**
  - **`rapportsDirect(b)`** (Review Focus 1): open `/carte/rapports/direction-generale` directly at a pinned 08:00. Assert:
    - the `.aq-map` canvas exists;
    - `__territoire.env === null`;
    - the map has no `zn-`, `ev-`, `aq-` or `dn-` layers;
    - `map.getPitch() === 0` and the centre lies inside `CITY_BOUNDS`;
    - the live title equals the SSR title's form;
    - « Aucune décision aujourd'hui. » and the tab sentence;
    - the action bar holds « Imprimer / PDF » and five « Ouvrir … » links;
    - no console error.
  - **`rapportsLive(b, mode)`:**
    - From `/carte/aqueduc`, isolate the break (`toIsolation`, then the isolation click of `scenarioHic`), then click the app bar's « Rapports » link. The URL becomes `/carte/rapports`; assert no full reload (a `window.__marker` survives).
    - Open « Travaux publics ». The journal holds « Tronçon isolé (vannes fermées) », by « vous, pendant la visite », plus the direction's 10:00 entry.
    - Click « CSV » on `secteurs-aqueduc`. The download is named `rapport-travaux-publics-…-secteurs-aqueduc.csv`, starts with the BOM and `#`, and has 11 lines.
    - Advance the clock 20 min (`setClock`). « Mettre à jour (il est maintenant … ) » appears. Clicking it changes the title's hour.
    - Rewind to 09:00 and update (Review Focus 3). The isolate entry disappears.
    - « Ouvrir Aqueduc » leads to `/carte/aqueduc` with the module mounted and no `rp-` layer.
  - **`homeJs`:** the home header holds a « Rapports » link to `/carte/rapports` (with `?mode=classic` when the home has it).
- [ ] **Step 2:** Run `BASE_URL=http://localhost:3300 ONLY=rapportsDirect,rapportsLive,homeJs npx tsx tests/e2e/smoke.ts`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same smoke, then `ONLY=envSwitch,appBar,startupError` (no regression). Expect « Tout est vert. »
- [ ] **Step 5: Commit** « Affiche le rapport par-dessus la scène, avec ses entrées et « Mettre à jour » ».

### Task 6: Figure mode, figure labels and the capture in both modes

**Files:**
- Create:
  - `src/client/territoire/rapports/figure.ts`, `FigureLabels.tsx`, `drawLabels.ts`;
  - `tests/rapports-figure.test.ts`.
- Modify:
  - `src/client/territoire/modules/types.ts`: `EnvModule.figure?(ctx: SceneCtx, opts: { t0: number; incidentActive: boolean }): () => void`;
  - `modules/aqueduc.tsx`: `applyPipeLayers(map, net.data, "pression")` (no stream, so pipes stay `NO_DATA` grey), plus `markSegment(map, "inc", seg)` when `opts.incidentActive` (the report's `incident` is set and `restoredAt === null || t0 < restoredAt`), then `removePipeLayers`;
  - `modules/zonage/index.tsx`: `applyZonageLayers`, with `zn-codes` hidden through `setLayoutProperty("zn-codes", "visibility", "none")`, then `removeZonageLayers`;
  - `modules/evaluation/index.tsx`: `applyEvaluationLayers`, `setColorBy(map, "total", breaks)`, and `setSector` when a sector is kept, then `removeEvaluationLayers`;
  - `ReportScreen.tsx`: `slots.figure`;
  - `tests/e2e/smoke.ts`.
- A module's Scene, Panel and test hooks are not mounted in figure mode.

**Interfaces:**
- **`figure.ts`:**
  - `type FigureState = { status: "idle" } | { status: "preparing" } | { status: "ready"; url: string; caption: string; labels: { key: string; box: [number, number, number, number]; lines: string[] }[]; missing: number } | { status: "failed"; reason: string }`;
  - `requestFigure(ctx: SceneCtx | null, spec: Report["figure"], mode, key: string) -> void`.
  - Only one figure is in flight. A new key aborts the previous one, which runs its cleanup synchronously.
  - States are cached by `key` = `${direction}|${t0}|${mode}|${JSON.stringify(spec.labels)}|${spec.sector}`, so a remount does not capture again.
  - The previous blob URL is revoked when it is replaced.
  - `abortFigure()` is called by `ReportScreen` on unmount.
  - `figureOutcome(e: { webgl2: boolean; map: boolean; lost: boolean; elapsedMs: number; dataFailed: boolean; timeoutMs: number }) -> string | null` returns the pinned reason, or `null`. It is pure and unit-tested.
  - `FIGURE_TIMEOUT_MS = 10_000`, `labelDeadline(start, idle) = Math.min(idle + 4000, start + 9000)`.
- **Procedure** (in order; steps 3–9 are inside `try`, cleanup in `finally`):
  1. No `ctx` → « WebGL 2 indisponible dans ce navigateur » when `canvas.getContext("webgl2")` is null, else « la carte n'a pas démarré ».
  2. Save the camera, the container style and `getPixelRatio()`. Listen for `webglcontextlost`.
  3. Set the container to `800px × 450px` (absolute, top-left), `setPixelRatio(2)`, `resize()`. `jumpTo({ ...cameraForBounds(CITY_BOUNDS, { padding: 24 }), pitch: 0, bearing: 0 })`.
  4. `await loadModule(env)` for a non-DG figure, then `mod.figure(ctx, opts)`. A rejection gives « données de l'environnement indisponibles ».
  5. `layoutLabels(spec.labels.map(l => map.project(l.at)), heights, [800, 450])`. Add `rp-points` and `rp-leaders`. In HIC mode, render `FigureLabels` with the boxes.
  6. `triggerRepaint()`, then wait for `idle`.
  7. HIC: poll every frame until each key has `__hicMap.captures(key) ≥ 1`, or `labelDeadline`. The missing labels' surfaces are removed before the read, and `missing` counts them.
  8. On the next `render` event, `drawImage(map.getCanvas(), 0, 0, 1600, 900)`. Classic: `drawLabels(ctx2d, boxes, lines, 2)`.
  9. `canvas.toBlob("image/png")`.
  10. Cleanup: the module's figure unmount, the `rp-*` layers and sources, `FigureLabels`, container style, `setPixelRatio(saved)`, `resize()`, `jumpTo(saved camera)`, the listeners.
  - The 10 s timer runs from step 1.
- **`FigureLabels({ ctx, boxes, lines })`:**
  - one `HicHost` with surfaces `rp:<key>`, 170 × h, with the pinned layer options;
  - each box's centre is `map.unproject`ed once per box and placed with `placeGround(center, w, h, unit, metersPerPixel(lat, zoom), 0, bearing)`;
  - `onFallback={hicFallback}`: a fallback mid-capture switches the figure to classic and restarts it with the classic key;
  - the HTML is `<div className="rp-flabel"><b>{lines[0]}</b>{rest.map(span)}</div>`.
- **`drawLabels(c: Pick<CanvasRenderingContext2D, "fillRect" | "strokeRect" | "fillText" | "measureText" | "save" | "restore" | "beginPath" | "roundRect" | "fill" | "stroke"> & { fillStyle; strokeStyle; font; lineWidth }, boxes, lines, scale)`:** the same box as `.rp-flabel`, at `scale` × CSS px.
- **Caption:** `spec.caption` + the mode suffix (+ the missing note). In `ReportView`: `<figure><img alt={caption} width=1600 height=900 …/><figcaption/></figure>`, then the legend (DG).
- **Test hook:** `__rapports.figure() -> FigureState & { width?: number; height?: number }`, and `__rapports.setTimeoutMs(ms)` for the timeout test.

- [ ] **Step 1: Write the failing unit tests** in `tests/rapports-figure.test.ts`:
  - **`figureOutcome`:** each pinned reason for its cause; the order is webgl2 → map → lost → data → timeout; `null` when all is well at 9,999 ms.
  - **`labelDeadline(0, 3000) === 7000` and `labelDeadline(0, 8000) === 9000`.**
  - **`drawLabels`** with a recording fake context, scale 2:
    - the stripe `fillRect` is at `(2·x, 2·y, 8, 2·h)` in `#1f3a5f`;
    - the first line's font is `bold 24px` + the UI font;
    - a long line is cut with « … » so that `measureText` is at most `2 × (170 − 16)`.
- [ ] **Step 2: Write the failing smoke** `rapportsFigure(b, mode)` at a pinned 15:00 (break in progress), for each of the four directions:
  - `figure().status` becomes `"ready"` within 12 s, with `width × height` 1600 × 900;
  - the caption ends with the mode's suffix;
  - **pixels:** load the PNG into a canvas. For every label, the pixel at the stripe centre `(2·(x + 2), 2·(y + h/2))` is within ±30 per channel of `#1f3a5f`, and the one at the inner bottom-right `(2·(x + w − 5), 2·(y + h − 5))` is within ±20 of white. This runs in both modes, so the two modes draw at the same projected positions;
  - **HIC:** `__hicMap.placementOf("rp:<key>")` is within 2 px of the box centre, and each key has exactly one capture (the budget);
  - **after capture:** no `rp-`, `zn-`, `ev-` or `aq-` layer; `getPixelRatio()` is restored; `.aq-map` has its previous size; no `[data-panel^="rp:"]`;
  - **DG:** the legend lists « Sans lieu sur la carte : » with the Collecte alerts;
  - **AU:** 12 labels;
  - **EF:** 12 labels; with a drawn sector (Task 4 helper), the caption contains « secteur tracé » and `ev-sector` was drawn (a pixel of the sector outline is checked);
  - **failures (Review Focus 4):**
    - `__rapports.setTimeoutMs(1)` gives « Figure indisponible : délai de 10 s dépassé », and the rest of the report is present;
    - `WEBGL_lose_context.loseContext()` during preparation gives « contexte WebGL perdu »;
    - a context with `/api/aqueduc/network` routed to 500 gives « données de l'environnement indisponibles » for TP;
    - a context whose init script makes `HTMLCanvasElement.prototype.getContext("webgl2")` return `null`: DG still shows the whole report, with « Figure indisponible : WebGL 2 indisponible dans ce navigateur »;
    - after each failure, a following DG figure still becomes `ready`.
- [ ] **Step 3:** Run `npm test` and `BASE_URL=http://localhost:3300 ONLY=rapportsFigure npx tsx tests/e2e/smoke.ts`. Expect FAIL.
- [ ] **Step 4: Implement.** Keep `setPixelRatio`, `resize` and the container changes invisible: the report covers the map.
- [ ] **Step 5:** Run the unit tests, the same smoke, and `ONLY=zonage,evaluation,scenarioHic,scenarioClassic` (figure mode must not disturb the modules). Expect « Tout est vert. »
- [ ] **Step 6: Commit** « Capture la figure du rapport dans la scène, inscriptions comprises, dans les deux modes ».

### Task 7: Print stylesheet and PDF

**Files:**
- Modify: `src/client/territoire/rapports/rapports.css`, `ReportView.tsx`, `tests/e2e/smoke.ts`.

**Interfaces:**
- **`@media print`:**
  - `@page { size: letter; margin: 14mm 14mm 18mm }`;
  - `.aq-app`, `.aq-stage` and `.rp-screen` become static and visible with no overflow. `.aq-bar`, `.aq-timeline`, `.aq-map`, `.rp-actions`, every `button` and `.tr-switcher` are hidden;
  - `.rp-figure img` is kept (`max-width: 100%`);
  - `tr, .rp-figure, .rp-key { break-inside: avoid }`, and `thead { display: table-header-group }` to repeat headers;
  - `.rp-print-footer { position: fixed; bottom: 0; left: 0; right: 0; font-size: 8pt }`, hidden on screen;
  - the last element before the footer gets a 14 mm bottom margin, so the footer never covers text.
- The same rules apply to the SSR report. Without JS, `data-aq` is not set, so `.aq-ssr` prints.

- [ ] **Step 1: Write the failing smoke** `rapportsPrint(b, mode)`:
  - `emulateMedia({ media: "print" })` on the live TP report once its figure is ready. The `.aq-bar`, `.aq-timeline` and `.aq-map` `display` is `none`; the figure image is visible; computed `break-inside` of a `tr` is `avoid`.
  - `page.pdf({ preferCSSPageSize: true })`:
    - the bytes start with `%PDF`;
    - every `/MediaBox` is `[0 0 612 792]`;
    - the page count ≥ 2 for TP.
  - The footer text on every page is checked in Task 9 with `pdftotext`, where poppler is required.
  - The same `pdf` for the no-JS DG report gives one page.
- [ ] **Step 2:** Run `ONLY=rapportsPrint` smoke. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run it again; run `pdftotext` by hand on the TP PDF and check that each page contains « Démo non officielle — données ouvertes et simulations » and the period. Expect PASS.
- [ ] **Step 5: Commit** « Imprime les rapports sur papier lettre avec leur pied de page ».

### Task 8: End-to-end coverage in both modes and across reports

**Files:**
- Modify: `tests/e2e/smoke.ts`.

**Interfaces:**
- **Runs:** `rapportsLive`, `rapportsFigure` and `rapportsPrint` run with `"hic"` and `"classic"`; `rapportsDirect` and `rapportsSsr` run once.
- **New `rapportsRincage(b, mode)`** (Review Focus 2):
  - plan a rinçage at 11:00 (factor the planning steps of `rincagePlan()` into `planFlush(p, at)`) and cancel it at 11:30;
  - open TP: the journal holds a `del` entry and « Rinçage annulé — Centre-ville »; the rinçage figure is the cancelled sentence; no figure label line contains « rinçage planifié »;
  - plan again at 12:00 and update: the figure gives « étapes », « km rincés sur », « m³ » (estimé), and a label of the plan's sector reads « rinçage planifié ».
- **New `rapportsNature(b)`:** on each report, every `.rp-key` has one `.rp-nature` among the six pinned words. Every table header ends with a nature, except the label columns (Quartier, Secteur, Zone, Tournée, Équipe, Groupe).
- **Extended `envSwitch`:** report → Zonage → report → Évaluation leaves no `rp-*` layer and no figure surface, and the module's own surfaces come back.
- **Extended `withoutApi`:** with the HIC API absent, a figure is ready with the classic suffix.
- **Extended `narrow`:** at 390 px the report scrolls, with no horizontal overflow of the page; tables scroll inside `.rp-table-wrap`.

- [ ] **Step 1: Write the failing checks** above.
- [ ] **Step 2:** Run the full smoke: `BASE_URL=http://localhost:3300 npx tsx tests/e2e/smoke.ts`. Expect the new checks to FAIL.
- [ ] **Step 3: Implement** the fixes they reveal.
- [ ] **Step 4:** Run the full smoke. Expect « Tout est vert. »
- [ ] **Step 5: Commit** « Vérifie les rapports dans les deux modes et d'un environnement à l'autre ».

### Task 9: Proofs, « À propos », docs and verification

**Files:**
- Modify:
  - `scripts/territoire-proofs.ts`: a `lot3` section in `proofs.json`, with the clock pinned to 15:00 on the scenario day, after one isolation and one rinçage, at density 2 (`DPR_2B`);
  - `src/lib/territoire/about.ts`, `src/app/a-propos/page.tsx`: section `<h2 id="rapports">Rapports</h2>`;
  - `README.md`, `CAPABILITIES.md`.
- Generate:
  - `docs/territoire/rapport-{direction-generale,travaux-publics,amenagement,evaluation-finances}-{hic,classic}.png`;
  - `docs/territoire/rapport-travaux-publics.pdf` and `rapport-travaux-publics-p1.png` (`pdftoppm -png -r 110 -f 1 -l 1`);
  - `docs/territoire/rapport-travaux-publics-secteurs-aqueduc.csv`.

**Interfaces:**
- **Proofs** record, per report:
  - the figure's status, size and caption;
  - the stripe pixel checks;
  - `pdfinfo` « Page size: 612 x 792 pts (letter) » and the page count;
  - `pdftotext` per page: footer present on each;
  - the CSV's first line and its line count.
- The video is not redone.
- **« À propos » section « Rapports »** covers:
  - the period (midnight to opening, frozen, « Mettre à jour » after 15 min);
  - figures captured from the scene, with the inscriptions rendered in the scene or redrawn on the image;
  - the nature of every figure (the six words);
  - the 5-unit rule;
  - no retention: nothing leaves the tab, and a reload erases the decisions;
  - the pinned constants of this plan, including the alert places and the label layout.
- **`README.md`:** the routes, the `ONLY` names of the new smoke functions, and poppler for the proofs.
- **`CAPABILITIES.md`:** a « Rapports » matrix: four reports × (SSR, live, figure HIC, figure classic, print, CSV).

- [ ] **Step 1: Run** `BASE_URL=http://localhost:3300 ONLY=territoire STEPS=lot3 npm run proofs:territoire`. Look at every image and at page 1 of the PDF. Check the footer with `pdftotext -f 1 -l N`.
- [ ] **Step 2: Write the docs** from the real results. Keep every existing credit.
- [ ] **Step 3: Verify:**
  - `npm test`, `npm run typecheck` and `npm run build`;
  - the full smoke;
  - a Docker build from the local proxy variant (versioned `Dockerfile` unchanged): the container is healthy, and `/carte/rapports`, `/carte/rapports/travaux-publics` and `/api/rapports/aqueduc?t=<now>` answer 200; `/carte/rapports/x` answers 404;
  - `git status`: no AGENTS.md block, no `.superpowers/`, no stray PDF or CSV outside `docs/territoire/`.
- [ ] **Step 4: Commit** « Documente les rapports et ajoute leurs preuves ».
