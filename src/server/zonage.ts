/** Zonage de la Ville (data/zonage/zones.json) et ce qui est construit par zone (construit.json). Lus une fois, puis mémorisés. */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ZonageData } from "@/lib/zonage/data";
import type { ZoneBuiltData } from "@/lib/zonage/usage";

const g = globalThis as unknown as { __zonageData?: ZonageData; __zonageBuilt?: ZoneBuiltData };

const read = <T>(f: string): T => JSON.parse(readFileSync(path.join(process.cwd(), "data", "zonage", f), "utf8")) as T;

export function getZonageData(): ZonageData {
  return (g.__zonageData ??= read<ZonageData>("zones.json"));
}

export function getZonageBuilt(): ZoneBuiltData {
  return (g.__zonageBuilt ??= read<ZoneBuiltData>("construit.json"));
}
