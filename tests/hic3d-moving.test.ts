import assert from "node:assert/strict";
import { test } from "node:test";
import { MOVE_PX, nextAnchor, PanelLayer, RECAPTURE_MS, recaptureDue, type FollowSpec, type PanelLayerOptions } from "../src/client/hic3d/panelLayer";

const fixed: [number, number] = [-72.55, 46.35];

test("nextAnchor : une surface mobile prend la position de `anchorAt(now)`, à l'instant donné", () => {
  const seen: number[] = [];
  const spec: FollowSpec = { moving: true, anchorAt: (now) => (seen.push(now), [-72.5 + now / 1e6, 46.3]) };
  assert.deepEqual(nextAnchor(spec, 1000, fixed), [-72.499, 46.3]);
  assert.deepEqual(nextAnchor(spec, 2000, fixed), [-72.498, 46.3]);
  assert.deepEqual(seen, [1000, 2000]);
});

test("nextAnchor : une surface fixe garde son ancre statique", () => {
  assert.deepEqual(nextAnchor(undefined, 1000, fixed), fixed);
  assert.deepEqual(nextAnchor({}, 1000, fixed), fixed);
  assert.equal(nextAnchor({}, 1000), null);
  // `anchorAt` sans `moving` : la surface n'est pas suivie
  assert.deepEqual(nextAnchor({ anchorAt: () => [0, 0] }, 1000, fixed), fixed);
  // `moving` sans `anchorAt` : l'ancre bouge seule (lue par la couche), pas de suivi par la surface
  assert.deepEqual(nextAnchor({ moving: true }, 1000, fixed), fixed);
});

test("nextAnchor : un objet suivi absent (null) n'est pas placé, même avec une ancre statique", () => {
  assert.equal(nextAnchor({ moving: true, anchorAt: () => null }, 1000, fixed), null);
});

test("recaptureDue : une surface mobile n'est pas recapturée plus d'une fois toutes les 2 s", () => {
  const moving: FollowSpec = { moving: true, anchorAt: () => fixed };
  assert.equal(RECAPTURE_MS, 2000);
  // première capture : toujours
  assert.equal(recaptureDue(moving, undefined, 5), true);
  assert.equal(recaptureDue(moving, 1000, 1000 + RECAPTURE_MS - 1), false);
  assert.equal(recaptureDue(moving, 1000, 1000 + RECAPTURE_MS), true);
  // surfaces fixes : inchangé (la cadence est tenue par l'appelant, `useThrottled`)
  assert.equal(recaptureDue(undefined, 1000, 1001), true);
  assert.equal(recaptureDue({ focusable: true } as FollowSpec, 1000, 1001), true);
});

/** Couche sans contexte GL : seules les méthodes de placement sont appelées. */
function layer(opts: Partial<PanelLayerOptions>, specs: Record<string, FollowSpec>) {
  const L = new PanelLayer({} as typeof import("maplibre-gl"), {
    effects: () => ({ fog: false, shadow: false, transition: "none", transitionMs: 0 }),
    setGeometry: () => {},
    onRender: () => {},
    spec: (k) => specs[k],
    ...opts,
  });
  for (const key of Object.keys(specs)) L.panels.set(key, { key, el: null, w: 10, h: 10, tex: null, tw: 0, th: 0, openedAt: 0, proj: null, model: null, visible: null, query: null, pendingLatency: 0 });
  return L;
}

test("PanelLayer.anchorOf : position suivie, hauteur et façade de l'ancre de la couche", () => {
  const L = layer(
    { anchor: (k) => (k === "fixe" ? { lng: 1, lat: 2, lift: 5, facade: 30 } : { lng: 0, lat: 0, lift: 12, facade: 0 }) },
    { fixe: {}, camion: { moving: true, anchorAt: (now) => [now, now / 2] }, absent: { moving: true, anchorAt: () => null } },
  );
  assert.deepEqual(L.anchorOf("fixe", 100), { lng: 1, lat: 2, lift: 5, facade: 30 });
  assert.deepEqual(L.anchorOf("camion", 100), { lng: 100, lat: 50, lift: 12, facade: 0 });
  assert.equal(L.anchorOf("absent", 100), null);
});

test("PanelLayer.anchorOf : en placement libre, une surface suivie a une ancre au sol", () => {
  const L = layer({ place: () => null }, { camion: { moving: true, anchorAt: () => [3, 4] }, fixe: {} });
  assert.deepEqual(L.anchorOf("camion", 0), { lng: 3, lat: 4, lift: 0, facade: 0 });
  assert.equal(L.anchorOf("fixe", 0), null);
});

test("PanelLayer.moving : vrai tant qu'une surface montée bouge, faux sans surface mobile", () => {
  assert.equal(layer({ place: () => null }, { a: {}, b: { anchorAt: () => fixed } }).moving(), false);
  assert.equal(layer({ place: () => null }, { a: {}, b: { moving: true, anchorAt: () => null } }).moving(), true);
  const L = layer({ place: () => null }, { a: {}, b: { moving: true } });
  assert.equal(L.moving(), true);
  L.panels.delete("b");
  assert.equal(L.moving(), false);
  // sans spécifications (couche d'un autre hôte) : jamais mobile
  const bare = new PanelLayer({} as typeof import("maplibre-gl"), { place: () => null, effects: () => ({ fog: false, shadow: false, transition: "none", transitionMs: 0 }), setGeometry: () => {}, onRender: () => {} });
  assert.equal(bare.moving(), false);
});

test("PanelLayer.needsFrame : une image de plus seulement quand une surface suivie s'est déplacée d'au moins 0,5 px à l'écran", () => {
  let x = 0;
  let present = true;
  const L = layer({ place: () => null }, { camion: { moving: true, anchorAt: () => (present ? [x, 0] : null) }, fixe: {} });
  // projection factice : 1 unité de longitude = 1 px CSS
  (L as unknown as { map: unknown }).map = { project: ([lng, lat]: [number, number]) => ({ x: lng, y: lat }) };
  assert.equal(MOVE_PX, 0.5);
  assert.equal(L.needsFrame(0), true, "jamais dessinée");
  L.noteDrawn(0);
  assert.equal(L.needsFrame(0), false, "immobile");
  x = 0.3;
  assert.equal(L.needsFrame(0), false, "0,3 px : rien à redessiner");
  x = 0.5;
  assert.equal(L.needsFrame(0), true, "0,5 px");
  L.noteDrawn(0);
  assert.equal(L.needsFrame(0), false);
  present = false;
  assert.equal(L.needsFrame(0), true, "l'objet disparaît : la surface doit être retirée");
  L.noteDrawn(0);
  assert.equal(L.needsFrame(0), false, "absente et toujours absente");
  present = true;
  assert.equal(L.needsFrame(0), true, "l'objet revient");
  // sans surface mobile : jamais
  const still = layer({ place: () => null }, { fixe: {} });
  (still as unknown as { map: unknown }).map = { project: () => ({ x: 0, y: 0 }) };
  assert.equal(still.needsFrame(0), false);
});
