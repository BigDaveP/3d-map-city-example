/** Données de la collecte (data/collecte) : rues, tournées et résumé. Lues une fois, puis mémorisées. */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { RawRues } from "@/lib/collecte/graph";
import type { ResumeData, TourneesData } from "@/lib/collecte/run";

export interface CollecteData {
  rues: RawRues;
  tournees: TourneesData;
  resume: ResumeData;
}

const g = globalThis as unknown as { __collecteData?: CollecteData };

const read = <T>(f: string): T => JSON.parse(readFileSync(path.join(process.cwd(), "data", "collecte", f), "utf8")) as T;

export function getCollecteData(): CollecteData {
  return (g.__collecteData ??= {
    rues: read<RawRues>("rues.json"),
    tournees: read<TourneesData>("tournees.json"),
    resume: read<ResumeData>("resume.json"),
  });
}
