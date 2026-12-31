/** Rôle d'évaluation 2026 (data/evaluation) : unités et index de recherche. Lus une fois, puis mémorisés. */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { EvaluationData, SearchIndex } from "@/lib/evaluation/data";

export interface EvaluationFiles {
  unites: EvaluationData;
  recherche: SearchIndex;
}

const g = globalThis as unknown as { __evaluationData?: EvaluationFiles };

const read = <T>(f: string): T => JSON.parse(readFileSync(path.join(process.cwd(), "data", "evaluation", f), "utf8")) as T;

export function getEvaluationData(): EvaluationFiles {
  return (g.__evaluationData ??= {
    unites: read<EvaluationData>("unites.json"),
    recherche: read<SearchIndex>("recherche.json"),
  });
}
