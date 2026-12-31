import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import { THUMBS_CREDIT } from "../src/lib/territoire/about";
import { ENVS, type EnvId } from "../src/lib/territoire/envs";
import { REF_TOTALS } from "../src/lib/territoire/refTotals";
import { LIGHTS_TOTAL, SEGMENTS_TOTAL, THUMBS } from "../src/lib/territoire/thumbs";

test("vignettes : une par environnement, fichier WebP de public/territoire sous 120 Ko, texte de remplacement", () => {
  for (const id of Object.keys(ENVS) as EnvId[]) {
    const t = THUMBS[id];
    assert.match(t.src, /^\/territoire\/mini-[a-z]+\.webp$/);
    const file = new URL(`../public${t.src}`, import.meta.url);
    const bytes = readFileSync(file);
    assert.equal(bytes.subarray(0, 4).toString("latin1"), "RIFF", `${id} : pas un fichier RIFF`);
    assert.equal(bytes.subarray(8, 12).toString("latin1"), "WEBP", `${id} : pas du WebP`);
    assert.ok(statSync(file).size < 120 * 1024, `${id} : ${statSync(file).size} octets`);
    assert.ok(t.alt.length > 10);
    // chaque environnement est actif : une légende d'un chiffre
    assert.ok(t.caption, id);
  }
});

test("vignettes : les chiffres des légendes sont ceux des données", () => {
  const lights = (JSON.parse(readFileSync("data/territoire/feux.json", "utf8")) as { lights: unknown[] }).lights.length;
  const segs = (JSON.parse(readFileSync("data/aqueduc/trois-rivieres.json", "utf8")) as { segs: unknown[] }).segs.length;
  assert.equal(LIGHTS_TOTAL, lights);
  assert.equal(SEGMENTS_TOTAL, segs);
  assert.match(THUMBS.deneigement.caption!, /427 feux allumés/);
  assert.match(THUMBS.aqueduc.caption!, /24 137 tronçons|24 137 tronçons/);
  // collecte : tournées d'un jour du résumé (ordures + recyclage d'une parité), toutes en route à 10 h
  const resume = JSON.parse(readFileSync("data/collecte/resume.json", "utf8")) as { daySets: { day: number; parity: number | null; tours: unknown[] }[] };
  const monday = resume.daySets.filter((s) => s.day === 0 && s.parity !== 1).reduce((n, s) => n + s.tours.length, 0);
  assert.equal(THUMBS.collecte.caption, `${monday} camions en tournée à 10 h (simulé)`);
});

test("vignettes : le Zonage et l'Évaluation sont de vraies captures (plus de fond de carte « en gris »), crédit des données", () => {
  for (const id of ["zonage", "evaluation"] as const) assert.doesNotMatch(THUMBS[id].alt, /gris/, id);
  assert.match(THUMBS.zonage.alt, /codes de zone/);
  assert.match(THUMBS.evaluation.alt, /unités/);
  assert.ok(THUMBS_CREDIT.includes("Zonage : Ville de Trois-Rivières") && THUMBS_CREDIT.includes("rôle d'évaluation foncière 2026"), THUMBS_CREDIT);
});

test("vignettes : les légendes du Zonage et de l'Évaluation viennent des totaux des données de référence", () => {
  assert.ok(THUMBS.zonage.caption!.includes(REF_TOTALS.zones.toLocaleString("fr-CA")), THUMBS.zonage.caption!);
  assert.ok(THUMBS.evaluation.caption!.includes(REF_TOTALS.units.toLocaleString("fr-CA")), THUMBS.evaluation.caption!);
});
