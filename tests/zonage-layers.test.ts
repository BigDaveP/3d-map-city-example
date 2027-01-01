import assert from "node:assert/strict";
import test from "node:test";
import { applyZonageLayers, groupPalette, isDimmed, removeZonageLayers, setGroupFilter, setHicLabelled, setSelected, type ZonageMap } from "../src/client/territoire/modules/zonage/layers";
import type { ZonageData } from "../src/lib/zonage/data";
import { getZonageData } from "../src/server/zonage";

/** Carte factice : sources et couches en mémoire, filtres et peintures enregistrés. */
function fakeMap() {
  const sources = new Map<string, unknown>();
  const layers: { id: string; before?: string; spec: Record<string, unknown> }[] = [];
  const filters = new Map<string, unknown>();
  const paints: { layer: string; prop: string; value: unknown }[] = [];
  const map = {
    addSource: (id: string, spec: unknown) => void sources.set(id, spec),
    getSource: (id: string) => sources.get(id),
    removeSource: (id: string) => void sources.delete(id),
    addLayer: (spec: { id: string; filter?: unknown }, before?: string) => {
      layers.push({ id: spec.id, before, spec });
      if (spec.filter) filters.set(spec.id, spec.filter);
    },
    getLayer: (id: string) => layers.find((l) => l.id === id),
    removeLayer: (id: string) => void layers.splice(layers.findIndex((l) => l.id === id), 1),
    setFilter: (id: string, f: unknown) => void filters.set(id, f),
    setPaintProperty: (layer: string, prop: string, value: unknown) => void paints.push({ layer, prop, value }),
  } as unknown as ZonageMap;
  return { map, sources, layers, filters, paints };
}

const data: ZonageData = getZonageData();

test("applyZonageLayers : seulement des couches et des sources zn-* ; removeZonageLayers n'en laisse aucune", () => {
  const f = fakeMap();
  applyZonageLayers(f.map, data);
  assert.ok(f.layers.length >= 3);
  assert.ok(f.layers.every((l) => l.id.startsWith("zn-")), f.layers.map((l) => l.id).join(" "));
  assert.ok([...f.sources.keys()].every((s) => s.startsWith("zn-")));
  const zones = f.sources.get("zn-zones") as { data: { features: unknown[] } };
  assert.equal(zones.data.features.length, data.zones.length);
  removeZonageLayers(f.map);
  assert.equal(f.layers.length, 0);
  assert.equal(f.sources.size, 0);
});

test("applyZonageLayers : contours dès le zoom 14, codes dès le zoom 13", () => {
  const f = fakeMap();
  applyZonageLayers(f.map, data);
  const spec = (id: string) => f.layers.find((l) => l.id === id)?.spec;
  assert.equal(spec("zn-line")?.minzoom, 14);
  assert.equal(spec("zn-codes")?.minzoom, 13);
  assert.equal(spec("zn-codes")?.type, "symbol");
});

test("setHicLabelled : les codes portés par une inscription HTML sont exclus du calque des codes", () => {
  const f = fakeMap();
  applyZonageLayers(f.map, data);
  setHicLabelled(f.map, ["RES-1"]);
  assert.deepEqual(f.filters.get("zn-codes"), ["!", ["in", ["get", "code"], ["literal", ["RES-1"]]]]);
  setHicLabelled(f.map, []);
  assert.deepEqual(f.filters.get("zn-codes"), ["!", ["in", ["get", "code"], ["literal", []]]]);
});

test("setSelected : contour de sélection filtré sur les codes choisis", () => {
  const f = fakeMap();
  applyZonageLayers(f.map, data);
  setSelected(f.map, ["RES-1", "COR-2"]);
  assert.deepEqual(f.filters.get("zn-sel-line"), ["in", ["get", "code"], ["literal", ["RES-1", "COR-2"]]]);
});

test("setGroupFilter : les autres groupes passent à 0,15 d'opacité ; null rend l'opacité commune", () => {
  const f = fakeMap();
  applyZonageLayers(f.map, data);
  setGroupFilter(f.map, "RES");
  const fill = f.paints.findLast((p) => p.layer === "zn-fill" && p.prop === "fill-opacity");
  assert.deepEqual(fill?.value, ["case", ["==", ["get", "g"], "RES"], 0.5, 0.15]);
  setGroupFilter(f.map, null);
  const back = f.paints.findLast((p) => p.layer === "zn-fill" && p.prop === "fill-opacity");
  assert.equal(typeof back?.value, "number");
});

test("setGroupFilter : le code MapLibre d'une zone sélectionnée reste plein quand son groupe est atténué (comme son code au sol)", () => {
  const f = fakeMap();
  applyZonageLayers(f.map, data);
  const text = () => f.paints.findLast((p) => p.layer === "zn-codes" && p.prop === "text-opacity")?.value;
  setGroupFilter(f.map, "RES");
  assert.deepEqual(text(), ["case", ["any", ["==", ["get", "g"], "RES"], ["in", ["get", "code"], ["literal", []]]], 1, 0.35]);
  setGroupFilter(f.map, "RES", ["COR-2"]);
  assert.deepEqual(text(), ["case", ["any", ["==", ["get", "g"], "RES"], ["in", ["get", "code"], ["literal", ["COR-2"]]]], 1, 0.35]);
  setGroupFilter(f.map, null, ["COR-2"]);
  assert.equal(text(), 1);
});

test("groupPalette : une couleur par groupe des données, toutes en #rrggbb", () => {
  const pal = groupPalette(data.groups.map((g) => g.code));
  assert.equal(Object.keys(pal).length, data.groups.length);
  for (const c of Object.values(pal)) assert.match(c, /^#[0-9a-f]{6}$/);
  // groupes d'une même famille : couleurs distinctes
  assert.notEqual(pal.RES, pal.RSA);
});

test("isDimmed : avec un filtre, les autres groupes sont atténués (codes au sol comme étiquettes MapLibre, P36)", () => {
  assert.equal(isDimmed("RES", null), false);
  assert.equal(isDimmed("RES", "RES"), false);
  assert.equal(isDimmed("COR", "RES"), true);
});
