# Zonage, Évaluation, rinçage (lot 2b) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open the last two environments and the missing Aqueduc operation:
- **Zonage**: the city's real zones, codes laid on the ground, a zone card with « Ce qui est construit ici » and a usage index, comparison of two zones;
- **Évaluation foncière**: the 2026 rôle as coloured units, a unit card, a hand-drawn sector with totals and estimated revenue;
- **Rinçage**: a unidirectional flushing sequence on the real pipes, valves and hydrants, planned and then executed on the shared clock;
- the whole territory searchable by address, zone code and matricule.

**Architecture:**
- One data script (`npm run reference:data`) prepares compact, versioned files from the Ville's zonage, the MAMH rôle GeoPackage, the Ville's valves and hydrants, and the RQA addresses already cached by lot 2a.
- Pure modules hold every computation and are tested under Node: `src/lib/zonage/*`, `src/lib/evaluation/*`, and `src/lib/aqueduc/rincage*.ts`.
- Two new `EnvModule`s, `zonage` and `evaluation`, plug into the persistent scene. The flushing operation extends the existing Aqueduc module.
- A flushing plan is a visitor action (`EnvAction`) that carries its own schedule. Alerts and the home page therefore need no network data.

**Tech Stack:** Next.js 16 App Router, TypeScript, Zustand 5, MapLibre GL 6.19, the HTML-in-Canvas host (`src/client/hic3d/`), `node:sqlite` for the GeoPackage, `node:test` + tsx, Playwright smoke.

**Spec:** `docs/superpowers/specs/2026-12-31-zonage-evaluation-rincage-design.md`, with parent spec `docs/superpowers/specs/2026-11-25-territoire-design.md`. Read both, plus `RULES.md` and `AGENTS.md`.

## Global Constraints

- **Next.js 16:** read `node_modules/next/dist/docs/` before any Next code (route handlers, `force-static`, `generateStaticParams`, `next.config` tracing).
- **Secrets:** no secret, token or API key, anywhere. Nothing is downloaded at run time.
- **Network:** outbound HTTPS goes through a proxy (CA `/root/.ccr/ca-bundle.crt`, `NODE_EXTRA_CA_CERTS`). Never disable TLS, never unset `HTTPS_PROXY`.
- **Big sources stay out of git.** The rôle zip (573 MB, 2.8 GB unzipped), the RQA and the other downloads go to the download cache (`COLLECTE_CACHE`, by default `$TMPDIR/collecte-cache`), as in lot 2a. Only the compact outputs in `data/` are committed.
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
- **Two scene modes:** HTML-in-Canvas and classic are functionally equivalent. Classic uses DOM markers and MapLibre labels. Every HIC inscription has a classic counterpart and an e2e check in both modes.
- **HTML-in-Canvas rules** (`RULES.md`), unchanged:
  - at most one capture per element every 2 s;
  - at most 8 uploads per `paint`; the focused card is exempt;
  - hit testing with occlusion;
  - captured HTML never animates by itself.
- **Interface budget:** one card on selection, two in comparison, one figure per ground mark, at most 12 HTML zone labels.
- **Copy in French,** with the trade's terms (rôle, unité d'évaluation, matricule, CUBF). Everything computed or simulated says so: « estimé », « simulé », « taux de démo », « indice ».
- **Never block a visitor action.** Warn and propose; never disable « Planifier ». David refused « Trop tard pour ce soir ».
- **Privacy:** the rôle is redacted and its licence forbids re-identification. Keep no owner field. Never list units by usage index. The unit card never shows the index.
- **Data:** WGS84, at most 6 decimals. The rôle's NAD83 points are kept as is (under 2 m from WGS84 here); `SOURCE.md` says so.
- **Measurements:** there is no GPU here (SwiftShader). Any timing says so.

### Pinned constants

« Spec » values are copied from the spec. « Plan's choice » values are this plan's choices where the spec leaves the value to the builder. Each has a one-line reason. Every value below is documented in « À propos ».

| Constant | Value | Origin |
|---|---|---|
| Data budgets (gzip) | zonage ≤ 1.5 MB (`zones.json` + `construit.json`); évaluation ≤ 3 MB (`unites.json` + `recherche.json`); rinçage ≤ 0.5 MB (`rincage.json` + the `/api/aqueduc/rincage` response) | Spec 3.3 |
| Zone simplification | Douglas–Peucker, 1.5 m tolerance in MTQ metres (`lngLatToMtq`), at least 4 points per ring | Plan's choice: less than a sidewalk, invisible at street zoom |
| HTML zone labels | at most 12, nearest to the screen centre; a label already shown ranks at 0.8 × its distance (hysteresis); candidate if its label point is on screen with a 40 px margin and the zone's projected box is ≥ 140 px wide; re-chosen on `moveend` and every 500 ms while moving | Spec « une douzaine »; plan's choice for the hysteresis numbers |
| Zone label heading | camera bearing rounded to 45°, updated when the set is re-chosen | Plan's choice: always readable, with no recapture |
| MapLibre zone codes | symbol layer from zoom 13; outlines from zoom 14 | Plan's choice |
| CUBF families (first digit) | 1 Résidentiel · 2–3 Industries manufacturières · 4 Transports, communications et services publics · 5 Commercial · 6 Services · 7 Culturel, récréatif et de loisirs · 8 Production et extraction de richesses naturelles · 9 Immeubles non exploités et étendues d'eau | The MAMH CUBF domain, verified |
| Neutral families in the usage index | 4 and 9 are left out of both the numerator and the denominator | Plan's choice: networks and vacant land occur in every zone |
| Évaluation colours | 7 quantile classes; circles of 1.5 px at z11 to 7 px at z17; grey when the metric is unknown | Plan's choice: a city-zoom contrast and units still told apart at the street |
| Keyboard sector circle | centred on the view; radius 500 m by default, 100–3 000 m in steps of 100 m | Plan's choice |
| Demo tax rates ($ per 100 $ of value) | résiduel 0,75; non résidentiel 2,60; « taux de démo » | Plan's choice (the spec names them but gives no value): typical magnitudes of Québec cities, no source claimed |
| Residential vs non-residential | CUBF family 1 is résiduel; every other family is non résidentiel; no categories, no exemptions | Plan's choice, stated in the result's label (spec 5.2) |
| Flushing target velocity | 1.5 m/s | Plan's choice (the spec asks for a named constant): about 5 ft/s, the minimum often cited for unidirectional flushing; demo value, « à vérifier » |
| Pipe volumes per step | 3 | Plan's choice: 2 to 3 volumes are commonly cited; the plan takes the upper bound |
| Hydrant maximum flow | 60 L/s | Plan's choice: about 950 US gpm for a 2-outlet hydrant |
| Step timing | 15 min of set-up per step, including 5 min of travel; at least 5 min of flushing | Plan's choice |
| Day tranche | the steps of one work day, ≤ 6 h; a whole sector is a multi-day campaign | Plan's choice: a sector has hundreds of steps; FLUSHING_2026 gives each sector two weeks |
| Pressure-drop rule | simulated drop when the step's flow exceeds 2.4 m/s in its feed pipe | Plan's choice: losses grow with v² |
| Valve search past a branch | 150 m | Plan's choice |
| Address snap (touched addresses) | 40 m to the nearest distribution or maîtresse segment; each address counted once | Plan's choice, the same as `SNAP_M` in lot 2a |
| Coloured-water notice | from the start to 2 h after the end | Plan's choice |
| Default start time | the next full hour strictly after now, at least 08:00, at most 23:00; after 23:00, now rounded up to the minute | Spec 5.3; plan's choice for the last case |
| Start time range | now (rounded up to the minute) to 23:00 of the simulated day | Spec 5.3 |
| Season | May to October | Spec 5.3 |
| Break window (conflict) | 14:00 to the restoration step (18:43); proposed start = next quarter hour after it (18:45) | Lot 1 scenario; plan's choice for the rounding |

### Data facts verified on 31 Dec 2026

Implementers rely on these. Items marked « Task 1 must verify » were not fully visible in the probes.

- **Zonage GeoJSON:**
  - 1,665 features (the spec says 1,666: use the data), all `Polygon`, all `STATUT` « En vigueur »;
  - properties `ID, GROUPEUSAGE, STATUT, V_DESCRIPTION, DATEDEBUT, ZONAGEMUNICIPALID, NO_ZONE, MUNICIPALITE`;
  - `V_DESCRIPTION` is the group's label;
  - 25 groups: RES, PEV, COL, AER, PIL, RUR, RSR, CNA, COR, ZTP, CLI, IND, PIR, RSA, NOV, AGF, AGD, REC, EXA, IDF, IRV, EXT, INA, INR, AEP.
- **Rôle zip** (byte ranges accepted):
  - entry `Role2026_geopackage/Role_2026_2.gpkg`, 2,806,075,392 bytes unzipped;
  - small domains in `Role2026_geopackage/Domaines de valeurs/`.
- **GeoPackage:**
  - one feature table, `rol_unite_p_2026`: **points** (`MULTIPOINT`, one point per row seen), srs_id 4269, degrees;
  - its columns: `id, geom, objectid, id_provinc, historique, identifiant, code_mun, arrond, rejet, indicatif, description, date_production, date_entree, date_fin, mat18`;
  - attribute tables keyed by `id_provinc` (code_mun + mat18): `b05v_unite_evaln_2026`, `b05v_adr_unite_evaln_2026`, `b05v_lot_cadst_2026`, `b05v_repar_fisc_2026`;
  - there are no polygons.
- **Attribute columns, per the MAMH structure PDF:**
  - unit: `rl0105a` CUBF, `rl0302a` land m², `rl0306a` storeys, `rl0307a` year, `rl0311a` dwellings, `rl0402a` land, `rl0403a` building, `rl0404a` total;
  - address: `no_seq_adr`, `rl0101a` number, `rl0101b` suffix, `rl0101e` generic, `rl0101f` link, `rl0101g` name, `rl0101h` orientation;
  - **Task 1 must verify** the names and their case with `PRAGMA table_info`.
- **Domains:**
  - `CODE_UTILISATION_CUBF_3.xml`: 1,748 `<fme:Code>`/`<fme:Descriptio>` pairs;
  - `CODE_GENERIQUE_ADRESSE.dbf` (UTF-8): fields `CODE, DESCRIPTIO`, for example RU Rue, BO Boulevard, CH Chemin.
- **`RL37067_2026.xml`** (96.6 MB), the fallback only:
  - one `<RLUEx>` per unit;
  - matricule parts `RL0104A/B/C`;
  - `RL0101x/{RL0101Ex, RL0101Fx, RL0101Gx}`;
  - `RL0105A`, `RL0302A`, `RL0306A`, `RL0307A`, `RL0402A`–`RL0404A`;
  - owners redacted.
- **Valves** (12,590 rows, `LABEL, REFERENCED_PIPE, DIAMETER__VALVE_, PROPRIETAIRE, TYPE, PARTIELLEMENT_FERMEE`):
  - 7,614 « Réseau »;
  - `REFERENCED_PIPE` is a segment id of `trois-rivieres.json` for 6,860 of them.
- **Hydrants** (4,947 rows): `ID_POT_INC` is a network node for 4,943 of them, each a degree-1 node at the end of a `branchement` (`61P0223` ← `61F0223`).
- **Quartiers:** 29 polygons (`NOM`, `ID`).
- **Resource URLs:** resolve GeoJSON URLs with the CKAN `package_show?id=<id>` API, taking the resource whose `format` is `GeoJSON`.

## Review Focus

1. **Gaps in the rôle** (no land area, no year, no CUBF, value 0, no address). The card shows « Non inscrit au rôle » for each missing field, the unit is grey for an unknown metric, medians skip the gaps, and no `NaN` or `undefined` reaches the screen. *Tests: Task 2 (`aggregate`, `unitMetric`), Task 6 (`unitRows`).*
2. **Several units at one point** (condominiums share a point). A click opens the first one, and the card offers « N unités à ce point » with a previous/next control. The HIC value follows the shown unit. *Tests: Task 6 (`unitsAtPoint`, smoke).*
3. **A degenerate drawn sector:**
   - fewer than 3 vertices: not closable;
   - a double-click on the last vertex adds no duplicate;
   - a sector with no unit gives « Aucune unité dans ce secteur », with zeros and no `NaN`;
   - Échap or switching environment mid-drawing leaves no layer or listener.
   *Tests: Task 6 (`drawReducer`, smoke).*
4. **Flushing at the day's edges:**
   - planning after 23:00 works and warns;
   - a plan ending after midnight warns;
   - rewinding below the plan hides it, and it comes back going forward;
   - « Annuler le rinçage » mid-step reopens the valves, removes the crew and stops the alerts.
   *Tests: Task 3 (`defaultStart`, `startBounds`, `activeFlush`, `flushAt`), Task 8 (smoke).*
5. **Search input as people type it:** « res1234 », « RES 1234 », « 1234 des forges », « 1234a Forges », a matricule with spaces or dashes, accents and case. Each finds the expected zone, address or unit. *Tests: Task 2 (`refHits`).*

---

## File structure

| File | Responsibility |
|---|---|
| `scripts/download-cache.ts` | `CACHE`, `cached()` (from lot 2a, multi-entry), `download()`, `resolveGeoJson(packageId)` |
| `scripts/reference-data.ts` | Stages `zonage`, `evaluation`, `rincage`, `agregats` |
| `data/zonage/{zones.json,construit.json,SOURCE.md}` | Zones and per-zone « construit » aggregates |
| `data/evaluation/{unites.json,recherche.json,SOURCE.md}` | Rôle units (columnar) and the search index |
| `data/aqueduc/rincage.json`, a section in `data/aqueduc/SOURCE.md` | Real valves and hydrants, touched addresses per segment |
| `src/lib/zonage/{data,usage,labels,fiche}.ts` | Zonage types, CUBF × groupe table, label choice, card and comparison rows |
| `src/lib/evaluation/{data,aggregate,search}.ts` | Rôle types and formats, aggregates and revenue, search hits |
| `src/lib/aqueduc/{rincageData,rincage,rincagePlan,rincageAlerts}.ts` | Flushing data, sequence, schedule, state at t, alerts |
| `src/lib/territoire/{refDataUrl,refTotals}.ts` | Versioned data URLs; home totals |
| `src/server/{zonage,evaluation}.ts`, `src/server/aqueduc.ts` (extended) | Memoised readers |
| `src/app/api/{zonage,evaluation}/*`, `src/app/api/aqueduc/rincage` | Static routes |
| `src/client/territoire/refIndex.ts` | Lazy search index for the app bar |
| `src/client/territoire/modules/zonage/*` | Zonage module |
| `src/client/territoire/modules/evaluation/*` | Évaluation module |
| `src/client/aqueduc/rincage/*` | Flushing panel, layers, crew card and markers |

---

### Task 1: Reference data — zonage, rôle, search index, flushing sources

**Files:**
- Create:
  - `scripts/download-cache.ts`, moving `cached()` out of `scripts/collecte-data.ts`;
  - `scripts/reference-data.ts` and the `package.json` script `"reference:data": "tsx scripts/reference-data.ts"`;
  - `src/lib/zonage/data.ts`, `src/lib/evaluation/data.ts`, `src/lib/aqueduc/rincageData.ts`, `src/lib/territoire/refDataUrl.ts`;
  - `src/server/zonage.ts`, `src/server/evaluation.ts`;
  - `src/app/api/zonage/zones/route.ts`, `src/app/api/evaluation/unites/route.ts`, `src/app/api/evaluation/recherche/route.ts`;
  - the data files and `SOURCE.md` files listed above;
  - `tests/reference-data.test.ts`.
- Modify:
  - `scripts/collecte-data.ts`: import from `download-cache.ts`;
  - `scripts/aqueduc-data.ts`: keep the section `## Vannes et poteaux d'incendie (rinçage)` of `SOURCE.md`, as it keeps `## Seuils affichés`;
  - `next.config.ts`.

**Interfaces:**
- **`download-cache.ts`:**
  - `CACHE` = `process.env.COLLECTE_CACHE ?? join(tmpdir(), "collecte-cache")`, the same cache as lot 2a, so the RQA is reused;
  - `cached(url, name, inner: string | string[]) -> Promise<string[]>` extracts every requested entry into `CACHE/name/`. Today's version wipes the folder on each call; this one must not. Update the two calls in `collecte-data.ts`;
  - `download(url, name) -> Promise<string>` for plain files;
  - `resolveGeoJson(packageId) -> Promise<string>` uses the CKAN `package_show` API.
- **`src/lib/zonage/data.ts`:**
  - `interface ZoneRec { code: string; g: number; no: number; st: string; date: string /* AAAA-MM-JJ */; area: number /* m² */; lp: [number, number]; q: number /* quartier, −1 */; rings: number[][] /* flat lng,lat per ring */ }`;
  - `interface ZonageData { v: 1; extractedAt: string; source: string; groups: { code: string; label: string }[]; quartiers: string[]; zones: ZoneRec[] }`;
  - `zonesGeoJSON(d) -> FeatureCollection<Polygon, { i: number; code: string; g: string }>` with feature `id` = index;
  - `zoneIndex(d) -> Map<string, number>`.
- **`src/lib/evaluation/data.ts`:**
  - `interface UnitColumns { n: number; mat: string[]; x: number[]; y: number[] /* degrees × 1e6, integers */; cubf: number[]; log: number[]; vt: number[]; vb: number[]; vi: number[]; an: number[]; sup: number[]; et: number[]; zone: number[]; q: number[]; adr: string[] }`. Unknown is `0` (`""` for `adr`); `zone` and `q` are −1 when unknown.
  - `interface EvaluationData extends UnitColumns { v: 1; extractedAt: string; source: string; cubfLabels: Record<string, string>; zones: string[]; quartiers: string[] }`.
  - `interface SearchIndex { v: 1; zones: string[]; streets: string[]; mat: string[]; x: number[]; y: number[]; zone: number[]; addr: [unit: number, street: number, num: number, suffix: string][] }`. `mat`, `x`, `y` and `zone` are in the order of `unites.json`.
  - `unitAt(c, i) -> [number, number]`;
  - `formatMatricule(m18) -> string` (« AAAA-BB-CCCC-D-EEE-FFFF »). **Task 1 must verify** this layout of `mat18` against the structure PDF and a known unit, and fix the format and its test if it differs;
  - `titleCase(s) -> string`;
  - `streetLabel(generic, link, name) -> string`;
  - `addressLabel(num, suffix, street) -> string`.
- **`src/lib/aqueduc/rincageData.ts`:** `interface RawRincage { v: 1; extractedAt: string; valves: [label: string, pipe: string, node: string, diameter: number][]; hydrants: string[]; adr: number[] /* per segment index of trois-rivieres.json */ }`.
- **`refDataUrl(f: "zonage/zones" | "zonage/construit" | "evaluation/unites" | "evaluation/recherche" | "aqueduc/rincage", version = process.env.REF_DATA_VERSION) -> string`.** `next.config.ts` sets `REF_DATA_VERSION`: a sha1 (12 chars) of every `*.json` in `data/zonage` and `data/evaluation`, plus `data/aqueduc/rincage.json` and `trois-rivieres.json`, read with `readdirSync`.
- **`outputFileTracingIncludes["/*"]`** gains `./data/zonage/**/*` and `./data/evaluation/**/*`.
- **Routes:** `force-static`, `cache-control: public, max-age=86400`, memoised readers `getZonageData()` and `getEvaluationData() -> { unites; recherche }`.

**Extraction rules:**
- **Zonage:**
  - simplify (see the constants table);
  - `lp = labelPoint(polygon)` (`src/lib/territoire/geo.ts`);
  - `area` = shoelace in MTQ;
  - `q` = the quartier containing `lp`.
- **Rôle:**
  - download `ROLE2026_GEOPACKAGE.zip` (check `df` first: 3.4 GB needed);
  - extract the gpkg, `CODE_UTILISATION_CUBF_3.xml`, `CODE_GENERIQUE_ADRESSE.dbf`, `CODE_LIEN_ADRESSE.dbf`;
  - open with `DatabaseSync(file, { readOnly: true })`;
  - keep `code_mun = '37067'`, joined on `id_provinc`. **Task 1 must verify** the meaning of `rejet`, `historique` and `date_fin` and drop retired units; the pinned fallback is to keep rows with `date_fin is null`;
  - decode the point: GP header, flags 0x03 → a 32-byte envelope, then WKB `MULTIPOINT`; take the first point;
  - `zone` = the zone containing the point (bbox prefilter); `q` = its quartier;
  - `adr` = the label of address `no_seq_adr = 1`;
  - `recherche.addr` holds every rôle address (`no_seq_adr` 1–4). This is a plan's choice: spec 5.4 says « adresses RQA ». The rôle's own addresses are the same civic addresses and link to the unit by matricule, with no spatial join. The RQA serves only the touched-address count.
  - **Fallback**, only if the attribute tables lack the columns: stream `RL37067_2026.xml` and join on mat18 starting with `RL0104A+B+C`.
- **Rinçage:**
  - valves with TYPE « Réseau », PROPRIETAIRE « Ville » and `REFERENCED_PIPE` in the network; `node` = the end of that pipe nearest the valve's point;
  - hydrants = `ID_POT_INC` values that are network nodes;
  - `adr` = RQA addresses (the lot 2a query: certified, in force, code 37067), each snapped to its nearest distribution or maîtresse segment within 40 m.
- **`SOURCE.md` per dataset:**
  - page, file URL, CC-BY 4.0 attribution text, extraction date;
  - fields kept and dropped, counts kept and dropped;
  - the simplification;
  - the NAD83 note;
  - for the rôle: « caviardé ; réidentification interdite par la licence ».

- [ ] **Step 1: Write the failing tests** in `tests/reference-data.test.ts`:
  - **Zones:**
    - 1,600–1,700 zones, codes unique, 25 groups;
    - every ring is closed with ≥ 4 points, and every coordinate has ≤ 6 decimals;
    - `pointInPolygon(lp, rings)` for every zone; `area > 0`.
  - **Units:**
    - every column has length `n`, and 40,000 ≤ `n` ≤ 90,000 (Task 1 may adjust with a recorded reason);
    - `mat` values are 18 digits and unique;
    - points lie inside the bbox of the zones, widened by 1 km;
    - ≥ 95 % of units have `zone ≥ 0`; `Σ vi > 0`;
    - `Object.keys(unites)` equals exactly the whitelisted keys (no owner field).
  - **Search index:**
    - `recherche.mat` deep-equals `unites.mat`;
    - every `addr[k][0] < n` and every `addr[k][1] < streets.length`.
  - **Rinçage:**
    - ≥ 6,000 valves, each with `pipe` a network segment and `node` one of its ends;
    - ≥ 4,900 hydrants, each a degree-1 node on a `branchement`;
    - `adr.length === segs.length`, and `Σ adr` is between 40,000 and 80,000.
  - **Budgets:** `gzipSync(zones.json) ≤ 1.5e6`; `gzip(unites) + gzip(recherche) ≤ 3e6`; `gzip(rincage.json) ≤ 0.5e6`.
  - **Formats:**
    - `formatMatricule("603077111300000000") === "6030-77-1113-0-000-0000"`;
    - `streetLabel("Rue", "des", "FORGES") === "rue des Forges"`;
    - `titleCase("NOTRE-DAME CENTRE") === "Notre-Dame Centre"`;
    - `addressLabel(1234, "A", "rue des Forges") === "1234A rue des Forges"`, and `addressLabel(0, "", "rue X") === "rue X"`.
  - **URLs:** `refDataUrl("zonage/zones", "abc") === "/api/zonage/zones?v=abc"`, and there is no query without a version.
- [ ] **Step 2:** Run `node --conditions=react-server --import tsx --test tests/reference-data.test.ts`. Expect FAIL (files missing).
- [ ] **Step 3: Implement** the helpers, the three stages and the readers, and write the `SOURCE.md` files. Run `NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt npm run reference:data -- zonage evaluation rincage`. Record the real counts in the `SOURCE.md` files.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, then `npm run build`: the three routes are static. Expect PASS.
- [ ] **Step 5: Commit** « Prépare le zonage, le rôle 2026 et les vannes et poteaux réels ».

### Task 2: Zonage and évaluation computations, zone aggregates, search hits

**Files:**
- Create:
  - `src/lib/evaluation/aggregate.ts`, `src/lib/evaluation/search.ts`;
  - `src/lib/zonage/usage.ts`, `src/lib/zonage/labels.ts`, `src/lib/zonage/fiche.ts`;
  - `src/lib/territoire/refTotals.ts`;
  - `src/app/api/zonage/construit/route.ts`;
  - `tests/evaluation-aggregate.test.ts`, `tests/zonage-usage.test.ts`, `tests/zonage-labels.test.ts`, `tests/ref-search.test.ts`.
- Extend:
  - `scripts/reference-data.ts`: stage `agregats` writes `data/zonage/construit.json`;
  - `src/server/zonage.ts`;
  - `tests/reference-data.test.ts`.

**Interfaces:**
- **`aggregate.ts`:**
  - `type CubfFamily = 1|2|3|4|5|6|7|8|9`, `FAMILY_LABEL`, `familyOf(cubf) -> CubfFamily | null`;
  - `interface Aggregate { units; dwellings; totalValue; medianValue: number | null; medianYear: number | null; byFamily: { family: CubfFamily; units: number; value: number }[] /* units desc, empty families omitted */; unknownUse: number }`;
  - `aggregate(c: UnitColumns, idx: readonly number[]) -> Aggregate`. Medians skip unknown values; an empty `idx` gives zeros and `null` medians;
  - `medianAge(a, year = 2026)`, `cityShare(a, cityTotal) -> number` (0..1);
  - `type ColorBy = "m2" | "total" | "annee"`;
  - `unitMetric(c, i, by) -> number | null`. `m2` = `vt / sup`; `null` when a term is unknown or 0;
  - `quantileBreaks(values, k) -> number[]`: k−1 breaks; break j = the sorted value at `floor(j·n/k)`; `null` values excluded; rounded to the dollar (`m2`), to 1,000 $ (`total`) or to the year;
  - `interface TaxRates { residuel: number; nonResidentiel: number }`, `DEMO_RATES = { residuel: 0.75, nonResidentiel: 2.6 }`;
  - `estimateRevenue(c, idx, rates) -> { residuel; nonResidentiel; total }`;
  - `unitsInPolygon(c, poly: Polygon) -> number[]`, `unitsInCircle(c, center, radiusM) -> number[]`, `unitsAtPoint(c, i) -> number[]` (units at exactly the same point, in `mat` order);
  - `moneyShort(v) -> string`: « 14,2 G$ », « 3,4 M$ », « 312 400 $ ».
- **`usage.ts`:**
  - `COMPATIBLE: Record<string, readonly CubfFamily[]>`, the approximate CUBF × groupe table (plan's choice, labelled « approximatif » in « À propos »):
    - **Residential and village:** RES {1}; RSA {1,8}; RSR {1,8}; NOV {1,5,6}.
    - **Commercial:** COL {1,5,6}; COR {5,6}; CLI {2,3,5,6}.
    - **Industrial:** IND {2,3}; IDF {2,3}; INA {2,3,8}; INR {2,3,8}; IRV {2,3}.
    - **Public and recreation:** PIL {6,7}; PIR {6,7}; PEV {7}; REC {7}; AER {7}.
    - **Natural and rural:** CNA {7}; ZTP {} (all non-neutral units count as off-group); RUR {1,8}.
    - **Agricultural, extraction, airport:** AGD {1,8}; AGF {1,8}; EXA {8}; EXT {8}; AEP {} (only neutral family 4 expected).
  - `NEUTRAL: readonly CubfFamily[] = [4, 9]`;
  - `usageIndex(group, c, idx) -> { share: number | null; counted: number }`. `share` = off-group units / counted units; `null` when `counted = 0`.
- **`construit.json`:** `{ v: 1; byZone: (ZoneBuilt | null)[] }`, aligned with `zones`, where `ZoneBuilt = Aggregate & { usage: { share: number | null; counted: number } }`. `null` means no unit.
- **`labels.ts`:** `pickLabels(cands: { code: string; dist: number }[], shown: readonly string[], max = 12, bonus = 0.8) -> string[]` ranks by `dist × (shown ? bonus : 1)`, breaks ties by code, and keeps the first `max`.
- **`fiche.ts`:**
  - `zoneFiche(d: ZonageData, b: ZoneBuilt | null, i) -> ZoneFiche` and `type ZoneFiche = { code: string; rows: { key: string; label: string; value: string }[] }`. Row keys: `groupe, description, statut, vigueur, superficie, unites, logements, valeur, mediane, annee, usage, indice`;
  - `compareRows(a, b) -> { key; label; a: string; b: string; differs: boolean }[]`;
  - `INDEX_NOTE` = « Indice, à vérifier : droits acquis, usages complémentaires et exceptions ne sont pas dans les données »;
  - `RULES_NOTE` = « Les usages permis et les normes sont dans la grille de spécifications du règlement de zonage, qui fait foi ».
- **`search.ts`:** `refHits(idx: SearchIndex, raw: string, env: EnvId | null) -> SearchHit[]`, at most 3 zones, 5 addresses and 5 matricules:
  - **Zone codes:** `/^[a-z]{3}\s*-?\s*\d+$/i` prefix-matches → `{ env: "zonage", kind: "zone", id: code }`.
  - **Addresses:** need a leading number. `fold` both sides; the number matches exactly, and an optional letter suffix matches. The street text matches as a substring, ignoring the generic word.
    - In Zonage → `{ env: "zonage", kind: "address", id: mat }`; otherwise → `{ env: "evaluation", kind: "unit", id: mat }`.
    - `kind` text: « Adresse · zone RES-1234 ».
  - **Matricules:** ≥ 4 digits after removing spaces and dashes; prefix → `{ env: "evaluation", kind: "unit", id: mat }`.
- **`refTotals.ts`:** `REF_TOTALS = { zones, groups, units, valueTotal }`, written from the data after the stage runs.

- [ ] **Step 1: Write the failing tests:**
  - **`aggregate` on a 6-unit fixture:**
    - counts, dwellings and `byFamily` order;
    - median of [100, 300, 200] = 200;
    - a unit with `an = 0` is skipped for `medianYear`;
    - an empty `idx` gives `units 0` and `medianValue null`. **(Review Focus 1)**
  - **`unitMetric`:** `sup = 0` → `null`, and `vt = 0` → `null` for `m2`.
  - **`quantileBreaks`:** `quantileBreaks([1..100], 4)` → `[26, 51, 76]`; `null` values ignored.
  - **`estimateRevenue`:** a family-1 unit at 200,000 $ and a family-5 unit at 1,000,000 $ with `DEMO_RATES` → `{ residuel: 1500, nonResidentiel: 26000, total: 27500 }`.
  - **`usageIndex`:**
    - RES with 3 family-1, 1 family-5 and 2 family-9 units → `{ share: 0.25, counted: 4 }`;
    - only family-9 units → `share null`;
    - `COMPATIBLE` has exactly the 25 codes of `zones.json`.
  - **`pickLabels`:**
    - with nothing shown, 20 candidates give the 12 nearest;
    - a shown label at distance 110, with the 12th candidate at 100, stays (88 < 100);
    - a shown label at distance 130 leaves (104 > 100);
    - the output is the same whatever the order of `cands`.
  - **`compareRows`:** identical values → `differs false`; `superficie` different → `true`.
  - **`refHits`** (Review Focus 5) on a small fixture index:
    - « res1234 », « RES 1234 » and « RES-12 » find `RES-1234`;
    - « 1234 des forges » and « 1234a Forges » find « 1234A rue des Forges »;
    - « 6030 77 1113 » and « 6030-77 » find the matricule;
    - in env `zonage`, the address focus is `{ env: "zonage", kind: "address" }`;
    - « 12 » gives no address hit.
  - **Consistency** (in `reference-data.test.ts`):
    - for 20 zones, `construit.byZone[i]` deep-equals `aggregate` and `usageIndex` over the units with `zone === i`;
    - `REF_TOTALS` matches the data;
    - the zonage gzip (zones + construit) is ≤ 1.5 MB.
- [ ] **Step 2:** Run `npm test`. Expect FAIL.
- [ ] **Step 3: Implement.** Run `npm run reference:data -- agregats`, then write `REF_TOTALS`.
- [ ] **Step 4:** Run `npm test`, the typecheck and the build. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute les agrégats du rôle, l'indice d'usage et la recherche par adresse ».

### Task 3: Flushing — sequence on the real graph, schedule, state at t, alerts

**Files:**
- Create:
  - `src/lib/aqueduc/rincage.ts`, `src/lib/aqueduc/rincagePlan.ts`, `src/lib/aqueduc/rincageAlerts.ts`;
  - `src/app/api/aqueduc/rincage/route.ts`;
  - `tests/aqueduc-rincage.test.ts`, `tests/aqueduc-rincage-plan.test.ts`.
- Modify:
  - `src/lib/territoire/day.ts`: `EnvAction` gains two kinds;
  - `src/lib/territoire/envs.ts`: `FocusKinds.aqueduc` gains `"flush"`;
  - `src/server/aqueduc.ts`: `getRincage()`, memoised.

**Interfaces:**
- **`rincage.ts`:**
  - `RINCAGE = { targetVelocity: 1.5, volumes: 3, hydrantMaxLs: 60, setupMin: 15, travelMin: 5, minFlushMin: 5, trancheHours: 6, feedVelocityMax: 2.4, valveSearchM: 150, noticeAfterH: 2 } as const`;
  - `indexRincage(n: Network, raw: RawRincage) -> RincageIndex`, with `{ valvesBySeg: Map<number, { label; node; diameter }[]>; hydrantByMain: Map<number, { id; node; lead: number }[]>; adr: Int32Array }`;
  - `interface FlushStep { hydrant: string; at: [number, number]; segs: number[] /* run + hydrant lead */; valves: string[]; unvalved: number; volumeM3: number; flowLs: number; velocity: number; flushMin: number; drop: boolean; addresses: number }`;
  - `flushSequence(n, dist: Float64Array, segs: readonly number[], ri) -> { steps: FlushStep[]; unflushed: number }`;
  - `tranches(steps, hours = RINCAGE.trancheHours) -> [from: number, to: number][]` (`to` exclusive). Greedy on `setupMin + flushMin`; never empty;
  - `interface FlushCampaign { sectorId; sectorName; steps: FlushStep[]; tranches: [number, number][]; unflushed: number }`;
  - `flushCampaign(m: Model, ri, sectorId) -> FlushCampaign`, which calls `flushSequence(m.network, m.dist, sector.segments, ri)`.
- **Route `/api/aqueduc/rincage`:** `force-static`, returns `{ campaigns: FlushCampaign[] /* the 10 sectors, CITY order */; valves: Record<string, [number, number]> /* only those used */; breakSegs: number[] /* break segment + isolate(...).isolated */ }`.
- **Algorithm** (not determined by the signatures):
  ```
  G = segs with cls ∈ {distribution, maitresse}
  for each connected component of G, in increasing dist of its entry (its node of smallest dist; tie: lowest index):
    Dijkstra by length from entry inside the component → parent segment and depth of each node
    for each hydrant whose main node is in the component, by (depth[main], id):
      run = tree path entry→main, upstream first, minus clean segments; skip the hydrant if run is empty
      for each run node u and each G segment b at u, with b ∉ run, b ∉ clean, b ≠ parent of run[0]:
        close the valve on b at u, else any valve on b, else the nearest valve found by BFS beyond b
        within valveSearchM (not entering run or clean); none → unvalved++
      A = π(maxDiameter(run)/2000)²; Q = min(targetVelocity·A·1000, hydrantMaxLs) L/s; velocity = Q/1000/A
      volumeM3 = Σ π(d/2000)²·len; flushMin = max(minFlushMin, volumes·volumeM3·1000/Q/60)
      feed = parent segment of run[0] (run[0] at the entry); drop = Q/1000/A(feed) > feedVelocityMax
      clean ∪= run
  unflushed = |G \ clean|
  ```
- **`rincagePlan.ts`:**
  - `interface FlushPlanStep { t0; t1; hydrant; at: [number, number]; prev: [number, number]; valves: string[]; segs: number[]; drop: boolean; conflict: boolean; velocity: number }`;
  - `interface FlushPlan { sectorId; sectorName; tranche: number; tranches: number; start; end; addresses; noticeEnd; steps: FlushPlanStep[] }`;
  - `defaultStart(t) -> number`, `startBounds(t) -> { min; max }`;
  - `schedule(c: FlushCampaign, tranche: number, start: number, breakSegs: ReadonlySet<number>) -> FlushPlan`:
    - steps run back to back, each lasting `setupMin + flushMin`;
    - `noticeEnd = end + 2 h`;
    - `conflict` = the step's `segs` meet `breakSegs` and `[t0, t1)` overlaps `[breakAt(day), restoredAt)`, where `restoredAt` is the `at` of the `retablissement` step of `scenarioSteps(day)` (`src/lib/aqueduc/scenario.ts`);
  - `planNotes(p) -> { afterMidnight: string | null; season: string | null; conflict: { text: string; proposeAt: number } | null }`. Exact copy:
    - `afterMidnight` = `Se termine à ${hourLabel(end)} : la journée simulée s'arrête à minuit` when `end > dayEndOf(start)`;
    - `season` = « Hors de la saison habituelle (mai à octobre) : risque de gel des poteaux d'incendie ; à éviter un soir d'opération de déneigement » when the local month of `start` ∉ 5–10;
    - `conflict.text` = `Chevauche le bris de conduite ${CITY.breakSegment} (14 h à 18 h 43) sur ${k} étapes : départ proposé à ${hourLabel(proposeAt)}, après la remise en eau`;
  - `activeFlush(t, actions) -> { plan: FlushPlan; plannedAt: number; cancelledAt: number | null } | null`: the last `rincage` action in `actionsUpTo`; the first later `rincage-annule` is `cancelledAt`;
  - `type FlushPhase = "planifie" | "deplacement" | "manoeuvre" | "rincage" | "fini" | "annule"`;
  - `flushAt(f, t) -> { phase: FlushPhase; step: number | null; crew: [number, number] | null; closed: string[]; open: string | null }`. Within a step: `deplacement` for `travelMin` (crew interpolated linearly from `prev` to `at`), then `manoeuvre` until `setupMin` (valves closed), then `rincage` (valves closed, hydrant open).
- **`day.ts`:** `EnvAction` gains `| { at: number; kind: "rincage"; plan: FlushPlan } | { at: number; kind: "rincage-annule" }`, with a type-only import.
- **`rincageAlerts.ts`:** `rincageAlerts(t, actions) -> Alert[]`, with stable ids and `focus: { env: "aqueduc", kind: "flush", id: String(step) }`:
  - `rincage-avis`, info, « Avis d'eau colorée : N adresses », from `plannedAt` to `noticeEnd`. Detail: the window, then « Aucun avis n'est envoyé (démo). »
  - `rincage-cours`, info, « Rinçage en cours dans le secteur X », during `[start, end)`. Detail: « Étape k sur N · poteau H ouvert (simulé) ».
  - `rincage-pression`, attention, « Baisse de pression simulée · étape k », during a `drop` step.
  - `rincage-conflit`, attention, « Rinçage et bris de conduite sur les mêmes conduites », during the overlap.
  - None after `cancelledAt`.

- [ ] **Step 1: Write the failing tests.**
  - **Synthetic network:** `decodeNetwork` on a hand-built `RawNetwork`: a source, a 200 mm main of 4 segments, two 150 mm branches, 3 hydrants on leads and 5 valves.
    - **Unidirectional:** every step's run starts at the entry or at a node of an earlier step, and its segments form a path ending at the hydrant's main.
    - Steps are ordered by non-decreasing hydrant depth.
    - No distribution segment is in two steps.
    - A closed valve's segment is never in the step's run and always touches a run node.
    - A hydrant whose path is already clean makes no step.
    - A dead end past the last hydrant counts in `unflushed`.
    - `flushMin` equals `3·V·1000/Q/60` to 1e-9 for a 150 mm run.
    - A 300 mm run caps Q at 60 L/s, with `velocity < 1.5`.
    - A 300 mm run fed by a 150 mm pipe gives `drop true`.
    - A branch with no valve within 150 m gives `unvalved 1`.
  - **Tranches:** tranches cover the steps in order, without overlap; each is ≤ 6 h unless it holds a single step.
  - **Real data:** the Centre-ville campaign has ≥ 50 steps. Every `hydrant` is in `rincage.json`, every valve label is a real valve, and the route payload is ≤ 0.5 MB gzip together with `rincage.json`.
  - **Times on `SCENARIO_DAY`** (Review Focus 4):
    - `defaultStart` gives 06:10 → 08:00; 13:20 → 14:00; 14:00 → 15:00; 22:30 → 23:00; 23:10 → 23:10;
    - `startBounds(23:10)` gives `{ min: 23:10, max: 23:10 }`.
  - **Notes:**
    - a tranche scheduled at 22:00 that ends at 00:40 gives `afterMidnight` « Se termine à 0 h 40 : la journée simulée s'arrête à minuit »;
    - `season` is set on 24 Nov and `null` on 15 June;
    - a tranche touching `breakSegs` at 14:00 gives `conflict.proposeAt` = 18:45, and one at 19:00 gives `null`.
  - **`activeFlush` and `flushAt`:**
    - after `rincage` at 13:00 (start 14:00), `flushAt(13:30)` is `planifie`;
    - at `t0 + 2 min` it is `deplacement`, with the crew strictly between `prev` and `at`;
    - at `t0 + 16 min` it is `rincage`, with `closed` equal to the step's valves and `open` its hydrant;
    - after a `rincage-annule` at 14:20, the phase is `annule`, the crew `null` and `closed` empty;
    - seeking to 13:59 hides the cancel and brings back `planifie`;
    - seeking to 12:00 gives `null`.
  - **Alerts:**
    - the notice is present from 13:00;
    - the « en cours » alert appears at 14:00;
    - the pressure alert appears only during the drop step;
    - nothing after the cancel.
- [ ] **Step 2:** Run the two test files. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`, the typecheck and the build (`/api/aqueduc/rincage` static). Expect PASS.
- [ ] **Step 5: Commit** « Calcule la séquence de rinçage unidirectionnel sur les vraies conduites ».

### Task 4: Platform — five active environments, statuses, search, kept selection

**Files:**
- Modify:
  - `src/lib/territoire/envs.ts`: remove `lot` and `LOT1_ENVS`; add `ENV_IDS`; new blurbs; `FocusKinds.zonage = "zone" | "address"` and `FocusKinds.evaluation = "unit"`;
  - `src/lib/territoire/day.ts`: remove `isLot1Event` and its callers (`home.ts`, `Timeline.tsx`);
  - `src/lib/territoire/home.ts`: `zonageStatus()`, `evaluationStatus()`; `HomeEnv.href: string`;
  - `src/lib/territoire/thumbs.ts`: captions from `REF_TOTALS`;
  - `src/client/territoire/store.ts`: `place`;
  - `src/client/territoire/shell/{AppBar,EnvSwitcher}.tsx`, `src/client/territoire/home/EnvCard.tsx`: no « À venir » badge for environments;
  - `src/app/carte/[env]/page.tsx`: every environment is static, with no redirect;
  - `src/app/a-propos/page.tsx`;
  - `src/client/territoire/modules/index.ts`: comment only, in this task.
- Create:
  - `src/client/territoire/refIndex.ts`;
  - `src/app/carte/[env]/{ZonageSummary,ZonageSummaryView,EvaluationSummary,EvaluationSummaryView}.tsx`.
- Test: `tests/territoire-nav.test.ts`, `tests/territoire-store.test.ts`, `tests/territoire-thumbs.test.ts`, `tests/territoire-day.test.ts` (updated).

**Interfaces:**
- `ENV_IDS: EnvId[]`, all five, in `ENVS` order.
- `zonageStatus() -> EnvStatus` = `{ tone: "ok", text: "1 665 zones · 25 groupes d'usage (en vigueur)" }`, formatted from `REF_TOTALS`.
- `evaluationStatus() -> EnvStatus` = `{ tone: "ok", text: "Valeur foncière totale ${moneyShort} · ${units} unités (rôle 2026)" }`.
- **Store:**
  - `interface Place { mat: string | null; zone: string | null; at: [number, number]; label: string }`;
  - `TerritoireState.place: Place | null`;
  - `setPlace(p: Place | null)`.
- **`refIndex.ts`:** `loadRefIndex() -> Promise<SearchIndex | null>` (one request; retry after `FORECAST_RETRY_MS`, like `loadResume`) and `refIndexNow() -> SearchIndex | null`.
- **AppBar:** it starts `loadRefIndex()` on the first keystroke. Once the index is loaded, it appends `refHits(index, raw, env)` after the module hits and `staticHits`, and re-runs the search when the index arrives.
- **SSR summaries**, readable without JS:
  - Zonage: zone and group counts, a table of groups with zone counts, attribution;
  - Évaluation: total value, units, the `byFamily` table of the whole city, attribution, « Rôle caviardé ».

- [ ] **Step 1: Write the failing tests:**
  - `homeEnvs(...)` hrefs are the five `/carte/<id>` links, and no status is « À venir »;
  - `ENV_IDS` deep-equals the five ids;
  - `zonageStatus().text` matches `/^\d[\d\s]* zones · 25 groupes d'usage/`, and `evaluationStatus().text` matches `/G\$ · [\d\s]+ unités/`;
  - `dayEvents(day)` returns all 8 events (no filter);
  - **store:** `setPlace` then `getState().place` deep-equals; `null` clears it;
  - **thumbnails:** every caption is non-null; the zonage caption contains `REF_TOTALS.zones` formatted `fr-CA`.
- [ ] **Step 2:** Run `npm test`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`, the typecheck and the build: `/carte/zonage` and `/carte/evaluation` are prerendered. Expect PASS.
- [ ] **Step 5: Commit** « Ouvre le Zonage et l'Évaluation sur l'accueil et dans la recherche ».

### Task 5: Zonage module — zones, codes on the ground, card, comparison

**Files:**
- Create, in `src/client/territoire/modules/zonage/`:
  - `index.tsx`, `layers.ts`, `state.ts`;
  - `Scene.tsx`, `ZoneLabel.tsx`;
  - `Panel.tsx`, `Inspector.tsx`, `Compare.tsx`;
  - `zonage.css`.
- Modify:
  - `modules/index.ts`: register `zonage`;
  - `src/lib/territoire/about.ts`: `ZONAGE_ATTRIBUTION` = « Zonage : Ville de Trois-Rivières, Données Québec, CC-BY 4.0 »;
  - `tests/e2e/smoke.ts`: an `ONLY` filter (comma list of function names), and `zonage(b, mode)`.
- Test: `tests/zonage-layers.test.ts`, smoke.

**Interfaces:**
- Consumes:
  - `ZonageData` and `construit.json` from `refDataUrl`;
  - `zoneFiche`, `compareRows`, `pickLabels`, `INDEX_NOTE`, `RULES_NOTE`;
  - `refIndexNow()`, `setFocus`, `setPlace`.
- **`layers.ts`** (layer ids start with `zn-`):
  - `applyZonageLayers(map, d)`: a fill by group with a palette from the lot 1 tokens, outlines from z14, codes from z13;
  - `removeZonageLayers(map)`;
  - `setGroupFilter(map, group: string | null)`: other groups dimmed to 0.15 opacity;
  - `setSelected(map, codes: string[])`;
  - `setHicLabelled(map, codes: string[])`: the symbol layer excludes them, so no code appears twice.
- **`state.ts`:** `zonageStore` = `{ selection: string | null; compare: string | null; picking: boolean; group: string | null; labelled: string[] }`.
- **Scene:**
  - **HIC:** ground surfaces `zone:<code>` (180 × 56 px, `mipmap`) placed by `placeGround` at `lp`, showing the code and the group's short label. They are chosen by `pickLabels` with the screen distance to the centre. Comparison surfaces `zcmp:A` and `zcmp:B` (« A · RES-1234 ») replace the labels of the two compared zones.
  - **Classic:** MapLibre codes for every zone, and DOM markers for A and B.
- **Card:**
  - code, group, description, status, « en vigueur depuis », area;
  - « Ce qui est construit ici »: units, dwellings, `byFamily` bars, total value, median value, median year;
  - « Indice d'usage » in % with `INDEX_NOTE`;
  - `RULES_NOTE`, with a link to the Ville's regulation page only if Task 5 finds a stable URL; otherwise no link.
  - « Comparer », then a click on a second zone, shows `Compare.tsx`: two compact columns with the `compareRows` labels, differences underlined, and « Fermer la comparaison ».
- **Focus and place:**
  - `zone` → select it and fly there;
  - `address` → `setPlace({ mat, zone, at, label })` from `refIndexNow()`, select its zone and show a `Pin` at the address;
  - on mount, `place?.zone` is selected;
  - a click on another zone clears `place`.
- **Legend:** groups with zone counts; a click toggles `setGroupFilter`; collapsible; the attribution sits in the panel footer.
- **Keyboard:** legend entries are buttons. HIC labels are `focusable`, and Entrée selects their zone. In classic mode, the comparison markers are buttons.
- **Test hook:** `window.__territoire.zonage = { selected(); labels(): string[]; compare(): [string, string] | null; filter(); point(code): [number, number] }`.

- [ ] **Step 1: Write the failing tests.**
  - **Unit (fake map):**
    - `applyZonageLayers` adds only `zn-*` layers and `removeZonageLayers` leaves none;
    - `setHicLabelled(["RES-1"])` puts `RES-1` in the symbol layer's exclusion filter.
  - **Smoke `zonage(b, "hic")`, at the Centre-ville camera:**
    - 1 to 12 `zone:*` surfaces captured, and none duplicated in the symbol layer;
    - after a 10° rotation, at least 10 of the earlier labels are still shown (hysteresis);
    - clicking a zone opens the card with « Ce qui est construit ici » and « Indice, à vérifier »;
    - « Comparer » plus a second zone gives two columns, `zcmp:A` and `zcmp:B`, and at least one underlined difference;
    - « Fermer la comparaison » returns to one card;
    - a legend group dims the others;
    - switching to Aqueduc leaves no `zn-*` layer and no `zone:*` surface;
    - no page errors.
- [ ] **Step 2:** Run the unit test, then `npm run build && npx next start -p 3300` and `ONLY=zonage BASE_URL=http://localhost:3300 npx tsx tests/e2e/smoke.ts`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`, the typecheck, the build and `ONLY=zonage` smoke. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute l'environnement Zonage : codes au sol, fiche et comparaison ».

### Task 6: Évaluation module — units, unit card, drawn sector, revenue

**Files:**
- Create, in `src/client/territoire/modules/evaluation/`:
  - `index.tsx`, `layers.ts`, `draw.ts`, `state.ts`;
  - `Scene.tsx`, `ValueTag.tsx`, `SectorCard.tsx`;
  - `Panel.tsx`, `Inspector.tsx`, `rows.ts`;
  - `evaluation.css`.
- Modify:
  - `modules/index.ts`;
  - `about.ts`: `ROLE_ATTRIBUTION` = « Rôle d'évaluation foncière 2026 : ministère des Affaires municipales et de l'Habitation, CC-BY 4.0 »;
  - `tests/e2e/smoke.ts`: `evaluation(b, mode)`.
- Test: `tests/evaluation-draw.test.ts`, `tests/evaluation-rows.test.ts`, smoke.

**Interfaces:**
- **`layers.ts`** (`ev-*` ids):
  - `applyEvaluationLayers(map, d)`: a circle layer from the columns, feature `id` = unit index;
  - `setColorBy(map, by, breaks)`;
  - `setSelectedUnit(map, i | null)`;
  - `setSector(map, poly | null)`, `setDraft(map, vertices)`;
  - `removeEvaluationLayers(map)`.
- **`draw.ts`:**
  - `type DrawEvent = { kind: "click"; at } | { kind: "dblclick"; at } | { kind: "key"; key: "Enter" | "Escape" }`;
  - `drawReducer(s: { vertices: [number, number][]; done: boolean }, e) -> same`: `dblclick` and `Enter` close only with ≥ 3 distinct vertices, `Escape` resets, and a `dblclick` at the last vertex adds nothing;
  - `attachDrawer(map, onDone(poly), onCancel) -> () => void` removes every listener it adds.
- **`state.ts`:** `evaluationStore` = `{ selection: number | null; stackPos: number; colorBy: ColorBy; drawing: boolean; sector: { kind: "polygon"; poly: Polygon } | { kind: "cercle"; center; radiusM } | null; rates: TaxRates }`.
- **`rows.ts`:** `unitRows(d, i) -> { label: string; value: string }[]`:
  - Adresse, Matricule (`formatMatricule`), Utilisation (« 1000 · Logement »), Logements;
  - Terrain, Bâtiment, Totale;
  - Année de construction, Superficie du terrain, Étages;
  - « Non inscrit au rôle » for any unknown value;
  - never an index row.
- **Card:** the rows, plus « N unités à ce point » with ‹ › when `unitsAtPoint` has more than 1 unit (Review Focus 2). No external link.
- **Panel:**
  - colouring toggle: « Valeur au m² de terrain », « Valeur totale », « Année de construction »;
  - legend with the quantile bounds in dollars or years;
  - « Dessiner un secteur » (pointer) and « Cercle autour du centre » (keyboard: radius slider and « Calculer »);
  - **sector result:**
    - units and dwellings, total and median value, `byFamily` bars, median age, city share;
    - two rate fields (`DEMO_RATES` by default, labelled « taux de démo »);
    - « Recettes foncières estimées : X $ par an (taux de démo, sans catégories d'immeubles ni exemptions) »;
    - « Aucune unité dans ce secteur » when empty (Review Focus 3).
- **Scene:**
  - **HIC:**
    - `ev-value:<mat>`, a billboard 12 m above the unit, one figure: the total value;
    - `ev-sector`, a card at `labelPoint(poly)` (or the circle's centre): the total value as its figure, plus units, median and revenue in small text.
  - **Classic:** DOM markers with the same content.
- **Focus and place:**
  - `unit` focus → select and fly;
  - selecting a unit calls `setPlace({ mat, zone: zones[zone[i]] ?? null, at, label })`;
  - on mount, `place?.mat` selects that unit.
- **Test hook:** `window.__territoire.evaluation = { selected(): string | null; stacked(): number; sector(): { units: number; total: number; revenue: number } | null; colorBy(); point(mat): [number, number] | null; drawing(): boolean }`.

- [ ] **Step 1: Write the failing tests.**
  - **Unit:**
    - `drawReducer`: two clicks then Enter → not done; three clicks then `dblclick` at the third → done with 3 vertices; Escape → empty.
    - `unitRows` on a unit with `sup 0`, `an 0` and `cubf 0` shows « Non inscrit au rôle » three times, and no value contains `NaN`, `undefined` or « Indice ».
  - **Smoke `evaluation(b, "hic")`:**
    - the units layer has more than 1,000 rendered features at city zoom;
    - a click on a unit opens the card with « Matricule », and `ev-value:*` is captured;
    - on a stacked point, « unités à ce point » and ‹ › change `selected()`;
    - drawing a quadrilateral by four clicks and a double-click gives `sector().units > 0`, the revenue text with « taux de démo », and a captured `ev-sector`;
    - changing the residual rate changes the revenue;
    - a polygon in the river gives « Aucune unité dans ce secteur »;
    - Échap during a drawing leaves no draft layer;
    - the keyboard circle (Tab, slider, Entrée) gives a result;
    - switching to Zonage while drawing leaves `drawing() === false` and no `ev-*` layer.
- [ ] **Step 2:** Run the tests and `ONLY=evaluation` smoke. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`, the typecheck, the build and `ONLY=zonage,evaluation` smoke. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute l'environnement Évaluation : unités, fiche et secteur dessiné ».

### Task 7: Flushing — planning in the Aqueduc panel

**Files:**
- Create, in `src/client/aqueduc/rincage/`:
  - `data.ts`: loads `/api/aqueduc/rincage` once;
  - `state.ts`, `layers.ts`;
  - `PlanPanel.tsx`.
- Modify:
  - `src/client/aqueduc/ui/Layers.tsx`: a « Planifier un rinçage » section under the layers;
  - `src/client/territoire/modules/aqueduc.tsx`: mount and unmount the flushing layers;
  - `about.ts`: `RINCAGE_CREDIT` = « Vannes et poteaux : Ville de Trois-Rivières »;
  - `tests/e2e/smoke.ts`: `rincagePlan(b, mode)`.
- Test: `tests/aqueduc-rincage-layers.test.ts`, smoke.

**Interfaces:**
- Consumes `FlushCampaign`, `breakSegs`, `schedule`, `planNotes`, `defaultStart`, `startBounds`, `act`. Cancelling posts `rincage-annule`; it never removes the plan from history.
- **`state.ts`:** `rincageStore` = `{ open: boolean; sectorId: string; tranche: number; start: number | null }`, `null` meaning `defaultStart(now)`.
- **`layers.ts`** (`aq-flush-*` ids):
  - `setFlushPreview(map, net, plan | null)`: the tranche's pipes numbered by step, plus hydrant and valve points;
  - `setFlushStates(map, s: ReturnType<typeof flushAt> | null)`: feature-state `fermee` and `ouvert`, the current step's pipes highlighted, finished steps dimmed;
  - `removeFlushLayers(map)`.
- **Panel:**
  - **Inputs:** sector (`<select>`, the 10 sectors, with the FLUSHING_2026 period in the label); day tranche (« Journée 3 sur 11 »); start (`<input type="time">` bounded by `startBounds`).
  - **Summary:** steps, total duration, water volume (m³), touched addresses, coloured-water notice window, `RINCAGE_CREDIT`.
  - **Notes:** `afterMidnight`, `season` and `conflict`, the last with a « Partir à 18 h 45 » button that sets `start`. None disables « Planifier ».
  - « Planifier » → `act({ kind: "rincage", plan })`.
  - Once planned: « Annuler le rinçage » → `act({ kind: "rincage-annule" })`.
- **Test hook:** `window.__territoire.rincage = { draft(): FlushPlan | null; active(): ReturnType<typeof flushAt> | null; valves(): { closed: string[]; open: string | null } }` (the last two are completed in Task 8).

- [ ] **Step 1: Write the failing tests.**
  - **Unit (fake map):** `setFlushPreview` writes one line feature per step's pipe with a `step` property, and `removeFlushLayers` leaves no `aq-flush-*` layer.
  - **Smoke `rincagePlan(b, "hic")`, pinned at 13:20:**
    - the default start is 14:00;
    - choosing Centre-ville and the tranche that contains `13C1949` shows the conflict note and « Partir à 18 h 45 »;
    - « Planifier » stays enabled;
    - the season note is visible (24 Nov);
    - « Partir à 18 h 45 » sets the start;
    - a 22:00 start on a tranche of over 2 h 40 shows « s'arrête à minuit »;
    - « Planifier » adds one `rincage` action;
    - the bell gains « Avis d'eau colorée »;
    - no page errors.
- [ ] **Step 2:** Run them. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`, the typecheck, the build and `ONLY=rincagePlan` smoke. Expect PASS.
- [ ] **Step 5: Commit** « Ajoute la planification d'un rinçage de secteur à l'Aqueduc ».

### Task 8: Flushing — execution on the shared clock

**Files:**
- Create, in `src/client/aqueduc/rincage/`:
  - `CrewCard.tsx`, `ValveTag.tsx`;
  - `surfaces.tsx`: the HIC specs;
  - `ClassicMarkers.tsx`;
  - `live.ts`: a 1 s tick from `simNow` → `setFlushStates`.
- Modify:
  - `src/client/aqueduc/scene/Surfaces.tsx`: add `flushSurfaces(...)` to its `surfaces`, with new key kinds `crew`, `valve`, `hydrant`;
  - `src/client/aqueduc/classic/ClassicScene.tsx`;
  - `src/lib/territoire/alerts.ts`: `allAlerts` includes `rincageAlerts`;
  - the Aqueduc module: consume the `flush` focus (camera to the crew);
  - `tests/e2e/smoke.ts`: `rincageRun(b, mode)`.
- Test: `tests/territoire-alerts.test.ts` (extended), smoke.

**Interfaces:**
- **Crew card** (HIC): `moving: true`. `anchorAt(now)`: with `t = simNow(now)` and `f = activeFlush(t, actions)`, return `f ? flushAt(f, t).crew : null`.
  - Title « Équipe de rinçage · étape k sur N »;
  - one figure: the remaining time of the step (« 12 min »);
  - small text: the phase (« Déplacement », « Manœuvre des vannes », « Rinçage · 60 L/s »), « 3 vannes fermées · poteau 61P0223 ouvert », and `RINCAGE_CREDIT`.
  - The HTML changes only at a phase or minute boundary (`version`), within the 2 s capture rule.
- **Valve and hydrant tags** (HIC): static billboards `valve:<label>` « Fermée » and `hydrant:<id>` « Ouvert », for the current step only, at most 8 in all. Beyond that, the nearest to the hydrant win, and the crew card says « +N ».
- **Classic:** DOM markers with the same text.
- **Alerts:** threaded exactly like `collecteAlerts`; ids `rincage-*`.

- [ ] **Step 1: Write the failing tests.**
  - **Unit:** `allAlerts` at the drop step contains `rincage-pression` as attention, and after the cancel contains no `rincage-*`.
  - **Smoke `rincageRun(b, "hic")`:**
    - plan at 13:20, start 14:00, then pin the clock at a step's `t0 + 2 min`: the crew card placement moves on 3 sampled frames, with at most 3 captures in 4 s;
    - at `t0 + 16 min`: `valves().closed` equals the step's valves; `valve:*` and `hydrant:*` are captured; the « Rinçage en cours dans le secteur Centre-ville » alert is present;
    - seek to 13:59: no crew, the plan is `planifie`; seek back: the crew returns (Review Focus 4);
    - « Annuler le rinçage »: no crew, no `valve:*`, no `rincage-cours`;
    - switching to Déneigement stops the repaint loop (0 `triggerRepaint` in 1 s) and leaves no `aq-flush-*` layer.
- [ ] **Step 2:** Run them. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`, the typecheck, the build and `ONLY=rincagePlan,rincageRun` smoke. Expect PASS. The existing Aqueduc scenario checks must also pass: `ONLY=scenarioHic,scenarioClassic`.
- [ ] **Step 5: Commit** « Fait avancer l'équipe de rinçage sur l'horloge commune ».

### Task 9: End-to-end coverage in both scene modes and across environments

**Files:**
- Modify: `tests/e2e/smoke.ts`.

**Interfaces:**
- **Runs:** `zonage`, `evaluation`, `rincagePlan` and `rincageRun` run with `"classic"` too.
- **New `placeAcrossEnvs(b)`:** search « <number> <street> » from the Aqueduc, choose the hit, switch to Zonage, then to Évaluation.
- **Extended `routes()`:** `/carte/zonage`, `/carte/evaluation`, `/api/zonage/{zones,construit}`, `/api/evaluation/{unites,recherche}` and `/api/aqueduc/rincage` answer 200, with `cache-control` including `max-age=86400`.
- **Extended `ssrWithoutJs`:** the Zonage and Évaluation summaries are readable without JS, with their attributions.
- **Extended `envSwitch`:** after Zonage → Évaluation → Aqueduc, no `zn-*` or `ev-*` layers and no surfaces of other environments remain.

- [ ] **Step 1: Write the failing checks:**
  - **Classic:**
    - Zonage shows MapLibre codes and DOM comparison markers;
    - Évaluation shows a DOM value marker and a sector card with the same `sector()` numbers as HIC for the same polygon;
    - the flushing crew is a DOM marker whose position changes over 3 s at ×60.
  - **Kept place:**
    - in Zonage, the selected zone is the address's zone, and a pin is shown;
    - in Évaluation, `selected()` is the address's matricule;
    - back in Zonage, the same zone is still selected.
  - **Routes, SSR and switching:** as above.
  - **Home without JS:** the five environment cards are links.
- [ ] **Step 2:** Run the full smoke: `BASE_URL=http://localhost:3300 npx tsx tests/e2e/smoke.ts`. Expect the new checks to FAIL.
- [ ] **Step 3: Implement** the fixes they reveal.
- [ ] **Step 4:** Run the full smoke. Expect « Tout est vert. »
- [ ] **Step 5: Commit** « Vérifie le Zonage, l'Évaluation et le rinçage dans les deux modes ».

### Task 10: Proofs, video, thumbnails, docs, about page, verification

**Files:**
- Modify:
  - `scripts/territoire-proofs.ts`: a `lot2b` section in `proofs.json`, with the clock pinned as before;
  - the tour video;
  - `scripts/territoire-thumbs.ts`: real Zonage and Évaluation captures, no longer grey;
  - `src/lib/territoire/about.ts` and `src/app/a-propos/page.tsx`;
  - `README.md`, `CAPABILITIES.md`.
- Generate:
  - `public/territoire/mini-{zonage,evaluation}.webp`;
  - `docs/territoire/{zonage-codes-hic,zonage-comparaison-hic,evaluation-unite-hic,evaluation-secteur-hic,rincage-plan,rincage-equipe-hic}.png` and their classic counterparts.

**Interfaces:**
- **Proofs:** one per row of spec table 5.5:
  - codes occluded by a building (a click on the hidden part does not hit);
  - two comparison labels;
  - the unit value anchored on its unit (placement within 4 px of `point(mat)`);
  - the drawn-sector card;
  - the moving crew card with the valve and hydrant states.
- **Video:** about 20 s and under 3 MB, with Zonage codes (about 3 s), an Évaluation drawn sector (about 3 s) and a flushing in progress (about 3 s). Existing passages are shortened as needed.
- **`about.ts`:**
  - `SOURCES` for zonage, rôle, valves, hydrants and quartiers;
  - `REALITY.zonage` and `REALITY.evaluation` with the real counts;
  - `REF_CONSTANTS`: the demo rates, the `COMPATIBLE` table (« approximatif »), every `RINCAGE` constant with its status (« valeur de démo »), the season note « artifice de démo »;
  - the sentence: « Le scénario de bris garde ses vannes simulées ; les vannes et poteaux réels de la Ville servent seulement au rinçage, et le contrôle de chevauchement compare des conduites. »
  - The « À venir » text goes.
- **`CAPABILITIES.md`:** replace « Lot 2b : à venir » with the Zonage, Évaluation and rinçage matrices.
- **`README.md`:**
  - `npm run reference:data` (stages, the cache, the 573 MB download, `?v=` after a regeneration);
  - the five environments;
  - the smoke's `ONLY` filter.

- [ ] **Step 1: Run** `npm run thumbs:territoire` and `ONLY=territoire npm run proofs:territoire` with the clock pinned. Look at every image and at frames of the video. Check the video's size and duration with `ffprobe`.
- [ ] **Step 2: Write the docs** from the real results. Credit the Ville, the MAMH, the MRNF (RQA) and OpenFreeMap. Keep every existing credit.
- [ ] **Step 3: Verify:**
  - `npm test`, `npm run typecheck` and `npm run build`;
  - the full smoke;
  - `npm run bench:aqueduc -- --quick`;
  - a Docker build from the local proxy variant (versioned `Dockerfile` unchanged): the container is healthy, and `/`, `/carte/zonage`, `/carte/evaluation`, `/api/zonage/zones` and `/api/aqueduc/rincage` answer 200;
  - `git status`: no AGENTS.md block, no `.superpowers/`, no cache file.
- [ ] **Step 4: Commit** « Documente le lot 2b et refait les preuves et la vidéo ».
