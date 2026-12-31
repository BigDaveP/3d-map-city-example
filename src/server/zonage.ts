/** Zonage de la Ville (data/zonage/zones.json). Lu une fois, puis mémorisé. */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ZonageData } from "@/lib/zonage/data";

const g = globalThis as unknown as { __zonageData?: ZonageData };

export function getZonageData(): ZonageData {
  return (g.__zonageData ??= JSON.parse(readFileSync(path.join(process.cwd(), "data", "zonage", "zones.json"), "utf8")) as ZonageData);
}
