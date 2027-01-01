import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  evaluationSector,
  evaluationStore,
  resetEvaluation,
  setSectorValue,
  startDrawing,
  type Sector,
} from "../src/client/territoire/modules/evaluation/state";

const sector: Sector = {
  kind: "polygon",
  poly: [
    [
      [-72.55, 46.34],
      [-72.54, 46.34],
      [-72.54, 46.35],
      [-72.55, 46.34],
    ],
  ],
};

beforeEach(() => {
  setSectorValue(null);
  resetEvaluation();
});

test("resetEvaluation : le secteur tracé reste ; la sélection et le dessin en cours s'effacent", () => {
  setSectorValue(sector);
  evaluationStore.setState({ selection: 3, drawing: true });
  resetEvaluation();
  const s = evaluationStore.getState();
  assert.deepEqual(s.sector, sector);
  assert.deepEqual(evaluationSector(), sector);
  assert.equal(s.selection, null);
  assert.equal(s.drawing, false);
});

test("« Effacer » (setSectorValue(null)) : plus de secteur, même après un démontage", () => {
  setSectorValue(sector);
  setSectorValue(null);
  resetEvaluation();
  assert.equal(evaluationSector(), null);
});

test("« Dessiner un secteur » (startDrawing) : le secteur précédent s'efface", () => {
  setSectorValue(sector);
  startDrawing();
  assert.equal(evaluationSector(), null);
});
