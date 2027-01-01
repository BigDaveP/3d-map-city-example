/** Figure des rapports : raison d'un échec, échéance des inscriptions, boîte redessinée sur l'image (mode classique). */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { fitText, drawLabels, lineMax, UI_FONT, type LabelCanvas } from "../src/client/territoire/rapports/drawLabels";
import { figureCaption, figureOutcome, FIGURE_TIMEOUT_MS, labelDeadline } from "../src/client/territoire/rapports/figure";
import { LABEL_W, labelHeight } from "../src/lib/rapports/labels";
import { FIGURE_BASEMAP_CREDIT } from "../src/lib/territoire/about";

describe("figureOutcome", () => {
  const ok = { webgl2: true, map: true, lost: false, elapsedMs: 9_999, dataFailed: false, timeoutMs: FIGURE_TIMEOUT_MS };
  it("tout va bien à 9 999 ms : aucune raison", () => assert.equal(figureOutcome(ok), null));
  it("chaque cause donne sa raison", () => {
    assert.equal(figureOutcome({ ...ok, webgl2: false }), "WebGL 2 indisponible dans ce navigateur");
    assert.equal(figureOutcome({ ...ok, map: false }), "la carte n'a pas démarré");
    assert.equal(figureOutcome({ ...ok, lost: true }), "contexte WebGL perdu");
    assert.equal(figureOutcome({ ...ok, dataFailed: true }), "données de l'environnement indisponibles");
    assert.equal(figureOutcome({ ...ok, elapsedMs: 10_000 }), "délai de 10 s dépassé");
  });
  it("ordre : WebGL 2, carte, contexte, données, délai", () => {
    const all = { webgl2: false, map: false, lost: true, elapsedMs: 20_000, dataFailed: true, timeoutMs: 10_000 };
    assert.equal(figureOutcome(all), "WebGL 2 indisponible dans ce navigateur");
    assert.equal(figureOutcome({ ...all, webgl2: true }), "la carte n'a pas démarré");
    assert.equal(figureOutcome({ ...all, webgl2: true, map: true }), "contexte WebGL perdu");
    assert.equal(figureOutcome({ ...all, webgl2: true, map: true, lost: false }), "données de l'environnement indisponibles");
    assert.equal(figureOutcome({ ...all, webgl2: true, map: true, lost: false, dataFailed: false }), "délai de 10 s dépassé");
  });
  it("le délai suit timeoutMs (pilotage : setTimeoutMs)", () => assert.equal(figureOutcome({ ...ok, elapsedMs: 1, timeoutMs: 1 }), "délai de 10 s dépassé"));
});

describe("labelDeadline", () => {
  it("idle + 4 s", () => assert.equal(labelDeadline(0, 3000), 7000));
  it("au plus tard 9 s après le début", () => assert.equal(labelDeadline(0, 8000), 9000));
});

describe("figureCaption", () => {
  const base = "3 alertes ouvertes situées sur le territoire, à 15 h 00";
  it("suffixe du mode", () => {
    assert.equal(figureCaption(base, "hic", 0), `${base} — inscriptions rendues dans la scène`);
    assert.equal(figureCaption(base, "classic", 0), `${base} — inscriptions redessinées sur l'image`);
  });
  it("inscriptions absentes de l'image", () => {
    assert.equal(figureCaption(base, "hic", 2), `${base} — inscriptions rendues dans la scène ; 2 inscriptions pas prêtes à temps : absentes de l'image`);
    assert.equal(figureCaption(base, "hic", 1), `${base} — inscriptions rendues dans la scène ; 1 inscription pas prête à temps : absente de l'image`);
  });
  it("inscriptions sans place libre : comptées et nommées", () => {
    assert.equal(figureCaption(base, "classic", 0, ["Centre-ville"]), `${base} — inscriptions redessinées sur l'image ; 1 inscription non placée : Centre-ville`);
    assert.equal(
      figureCaption(base, "hic", 1, ["Centre-ville", "Zone B"]),
      `${base} — inscriptions rendues dans la scène ; 1 inscription pas prête à temps : absente de l'image ; 2 inscriptions non placées : Centre-ville, Zone B`,
    );
    assert.equal(figureCaption(base, "hic", 0, []), `${base} — inscriptions rendues dans la scène`);
  });
  it("aucune inscription sur l'image : pas de suffixe du mode", () => {
    const none = "Aucune alerte ouverte située sur le territoire, à 8 h 00";
    assert.equal(figureCaption(none, "hic", 0, [], 0), none);
    assert.equal(figureCaption(none, "classic", 0, [], 0), none);
    assert.equal(figureCaption(base, "hic", 2, [], 0), `${base} ; 2 inscriptions pas prêtes à temps : absentes de l'image`);
  });
});

/** Contexte 2D qui enregistre les appels ; `measureText` : 7 unités par caractère. */
function recorder() {
  const calls: { op: string; args: unknown[]; fillStyle: unknown; strokeStyle: unknown; font: string; lineWidth: number }[] = [];
  const c = {
    fillStyle: "" as unknown,
    strokeStyle: "" as unknown,
    font: "",
    lineWidth: 1,
  } as Record<string, unknown>;
  for (const op of ["fillRect", "strokeRect", "fillText", "save", "restore", "beginPath", "roundRect", "fill", "stroke"])
    c[op] = (...args: unknown[]) => calls.push({ op, args, fillStyle: c.fillStyle, strokeStyle: c.strokeStyle, font: c.font as string, lineWidth: c.lineWidth as number });
  c.measureText = (s: string) => ({ width: s.length * 7 });
  return { c: c as unknown as LabelCanvas, calls };
}

describe("drawLabels", () => {
  const box: [number, number, number, number] = [100, 50, LABEL_W, 40];
  it("bande de gauche en #1f3a5f, à (2·x, 2·y, 8, 2·h)", () => {
    const { c, calls } = recorder();
    drawLabels(c, [box], [["Centre-ville", "Normal"]], 2);
    const stripe = calls.find((k) => k.op === "fillRect");
    assert.deepEqual(stripe?.args, [200, 100, 8, 80]);
    assert.equal(stripe?.fillStyle, "#1f3a5f");
  });
  it("fond blanc, bord #c9d2de de 1 px (2 à l'échelle 2), coins de 4 px", () => {
    const { c, calls } = recorder();
    drawLabels(c, [box], [["Centre-ville"]], 2);
    const fill = calls.find((k) => k.op === "fill");
    const stroke = calls.find((k) => k.op === "stroke");
    const rect = calls.find((k) => k.op === "roundRect");
    assert.equal(fill?.fillStyle, "#ffffff");
    assert.equal(stroke?.strokeStyle, "#c9d2de");
    assert.equal(stroke?.lineWidth, 2);
    assert.deepEqual(rect?.args, [200, 100, 368, 80, 8]);
  });
  it("première ligne en gras de 24 px (12 × 2) dans la police de l'interface, les suivantes en 22 px", () => {
    const { c, calls } = recorder();
    drawLabels(c, [box], [["Centre-ville", "Normal"]], 2);
    const texts = calls.filter((k) => k.op === "fillText");
    assert.equal(texts.length, 2);
    assert.equal(texts[0].font, `bold 24px ${UI_FONT}`);
    assert.equal(texts[1].font, `22px ${UI_FONT}`);
    assert.equal(texts[0].args[0], "Centre-ville");
  });
  it("une ligne trop longue est coupée par « … » et tient dans 2 × (184 − 16)", () => {
    const { c, calls } = recorder();
    const long = "Interdiction de stationner en vigueur dans la zone A du déneigement";
    drawLabels(c, [box], [[long, long]], 2);
    for (const t of calls.filter((k) => k.op === "fillText")) {
      const s = t.args[0] as string;
      assert.ok(s.endsWith("…"), s);
      assert.ok(s.length * 7 <= 2 * (184 - 16), `${s} : ${s.length * 7}`);
    }
  });
  it("R24 : 4 lignes dans une boîte de 12 + 14 × 4 = 68 px, chacune entière, à 14 px d'écart, dans la boîte", () => {
    const { c, calls } = recorder();
    const lines = ["Centre-ville", "Bris en cours", "6 adresses touchées (simulé)", "rinçage planifié"];
    const tall: [number, number, number, number] = [100, 50, LABEL_W, labelHeight(4)];
    assert.equal(tall[3], 68);
    // R25 : 184 px, pour que « 31 adresses touchées (simulé) » (157 px à 11 px) tienne
    assert.equal(LABEL_W, 184);
    assert.equal(lineMax(LABEL_W, 2), 336);
    drawLabels(c, [tall], [lines], 2);
    const texts = calls.filter((k) => k.op === "fillText");
    assert.deepEqual(texts.map((t) => t.args[0]), lines);
    const ys = texts.map((t) => t.args[2] as number);
    assert.deepEqual(ys.slice(1).map((y, i) => y - ys[i]), [28, 28, 28]);
    assert.ok(ys[3] < 2 * (tall[1] + tall[3]), String(ys[3]));
  });
  it("fitText garde une ligne qui tient", () => assert.equal(fitText("Normal", 100, (s) => s.length * 7), "Normal"));
});

describe("crédit du fond de carte de la figure", () => {
  it("OpenFreeMap, OpenMapTiles et © OpenStreetMap, comme le contrôle d'attribution de la carte vivante", () => {
    assert.match(FIGURE_BASEMAP_CREDIT, /^Fond de carte : OpenFreeMap.*© OpenMapTiles.*© OpenStreetMap/);
  });
  it("sous l'image prise (légende : écran et impression), jamais sans image", () => {
    const render = (slots: string) =>
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          `
          import { createElement } from "react";
          import { renderToStaticMarkup } from "react-dom/server";
          import { ReportView } from "./src/client/territoire/rapports/ReportView.tsx";
          import { buildReport } from "./src/lib/rapports/model.ts";
          import { DEMO_RATES } from "./src/lib/evaluation/aggregate.ts";
          const report = buildReport({ direction: "direction-generale", t0: Date.UTC(2026, 10, 24, 13), actions: [], forecast: null, resume: null, aqueduc: null, seed: { zonePoints: { A: [-72.6, 46.3], B: [-72.55, 46.35], C: [-72.5, 46.4] }, amenagement: null, evaluation: null }, rates: DEMO_RATES, sector: null, mode: "classic" });
          process.stdout.write(renderToStaticMarkup(createElement(ReportView, { report, slots: ${slots} })));
        `,
        ],
        { encoding: "utf8" },
      );
    const credit = `<p class="rp-credit">${FIGURE_BASEMAP_CREDIT}</p>`;
    const ready = render(`{ figure: "image", figureCaption: "légende", figureCredit: ${JSON.stringify(FIGURE_BASEMAP_CREDIT)} }`);
    assert.ok(/<figcaption>.*<\/figcaption>/s.test(ready) && ready.match(/<figcaption>.*<\/figcaption>/s)![0].includes(credit), ready);
    assert.ok(!render("{}").includes("rp-credit"));
  });
});
