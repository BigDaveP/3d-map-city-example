import assert from "node:assert/strict";
import test from "node:test";
import { STYLE_URL } from "../src/client/territoire/scene/basemap";
import { BASEMAP_HOST, basemapOnly } from "./e2e/console";

const APP = "http://localhost:3300";
const CHUNK = `${APP}/_next/static/chunks/16jphp03sj2rk.js`;
const SPRITE = "https://tiles.openfreemap.org/sprites/ofm_f384/ofm.png";

test("smoke : l'hôte du fond de carte est celui du style de la scène", () => {
  assert.equal(new URL(STYLE_URL).hostname, BASEMAP_HOST);
});

test("smoke : les erreurs du seul fond de carte externe vont sur une ligne NOTE (relevées dans un smoke)", () => {
  assert.ok(basemapOnly(`Access to fetch at '${SPRITE}' from origin '${APP}' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.`, APP));
  assert.ok(basemapOnly("Failed to load resource: net::ERR_FAILED", SPRITE));
  assert.ok(basemapOnly(`t$: AJAXError: Failed to fetch (0): ${SPRITE}\n    at async V (${CHUNK}:2:25422)`, CHUNK));
  assert.ok(basemapOnly("t$", CHUNK, "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf"));
});

test("smoke : une erreur de l'application compte toujours", () => {
  // exception et erreurs de la démo
  assert.ok(!basemapOnly("TypeError: Cannot read properties of undefined (reading 'lines')", CHUNK));
  assert.ok(!basemapOnly("Failed to load resource: the server responded with a status of 500 (Internal Server Error)", `${APP}/api/aqueduc/network`));
  assert.ok(!basemapOnly("t$", CHUNK));
  assert.ok(!basemapOnly("t$", CHUNK, `${APP}/api/rapports/aqueduc?t=now`));
  // une erreur de l'application qui cite le fond de carte dans son texte, sans le viser
  assert.ok(!basemapOnly(`Rapport : figure indisponible (fond ${SPRITE} absent)`, CHUNK));
  // un autre hôte, même proche du nom
  assert.ok(!basemapOnly(`Access to fetch at 'https://tiles.openfreemap.org.example.com/x.png' from origin '${APP}' has been blocked by CORS policy`, APP));
  assert.ok(!basemapOnly("Failed to load resource: net::ERR_FAILED", "https://openfreemap.org/x"));
  assert.ok(!basemapOnly(`Access to fetch at '${APP}/api/x' from origin '${SPRITE}' has been blocked by CORS policy`, APP));
});
