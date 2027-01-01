/** Modèle d'aqueduc côté serveur : lu une fois, puis actions d'intervention (Simulation). */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CITY, EXTRA_TAGS_MAX } from "@/lib/aqueduc/city";
import { isolate, type Isolation } from "@/lib/aqueduc/graph";
import { decodeNetwork, segmentsInBox, type RawNetwork } from "@/lib/aqueduc/network";
import { flushCampaign, indexRincage, type RincageIndex } from "@/lib/aqueduc/rincage";
import type { RawRincage } from "@/lib/aqueduc/rincageData";
import { buildModel, extraTagNodes, type IncidentInput, type Model } from "@/lib/aqueduc/sim";

/** Longueur des conduites d'un secteur couvertes par sa campagne de rinçage, et celle qui reste non rincée (m). */
export type CampaignLengths = Record<string, { lengthM: number; unflushedM: number }>;

const g = globalThis as unknown as {
  __aqueducModel?: Model;
  __aqueducDemo?: number[];
  __aqueducExtra?: number[];
  __aqueducRincage?: RincageIndex;
  __aqueducLengths?: CampaignLengths;
};

export function getModel(): Model {
  if (!g.__aqueducModel) {
    const raw = JSON.parse(readFileSync(path.join(process.cwd(), "data", "aqueduc", "trois-rivieres.json"), "utf8")) as RawNetwork;
    const m = buildModel(decodeNetwork(raw), CITY);
    // calculés ici, avec le même module que buildModel : chaque route a sa copie de sim.ts, dont
    // l'échantillonneur (WeakMap) ne connaît que les modèles qu'elle a construits
    g.__aqueducExtra = extraTagNodes(m, EXTRA_TAGS_MAX);
    g.__aqueducModel = m;
  }
  return g.__aqueducModel;
}

/** Vannes et poteaux réels de la Ville et adresses par segment (rincage.json), indexés sur le réseau ; lus une fois. */
export function getRincage(): RincageIndex {
  if (!g.__aqueducRincage) {
    const raw = JSON.parse(readFileSync(path.join(process.cwd(), "data", "aqueduc", "rincage.json"), "utf8")) as RawRincage;
    g.__aqueducRincage = indexRincage(getModel().network, raw);
  }
  return g.__aqueducRincage;
}

/**
 * Longueurs des campagnes de rinçage des 10 secteurs, par identifiant de secteur, arrondies au mètre
 * comme la réponse de /api/aqueduc/rincage (`compactCampaign`) : le rapport et le panneau du rinçage
 * disent les mêmes kilomètres. Calculées une fois.
 */
export function getCampaignLengths(): CampaignLengths {
  if (!g.__aqueducLengths) {
    const m = getModel();
    const ri = getRincage();
    const out: CampaignLengths = {};
    for (const s of CITY.sectorSeeds) {
      const c = flushCampaign(m, ri, s.id);
      out[s.id] = { lengthM: Math.round(c.lengthM), unflushedM: Math.round(c.unflushedM) };
    }
    g.__aqueducLengths = out;
  }
  return g.__aqueducLengths;
}

/** Segments de la zone du démo, dans l'ordre des tableaux `p` et `q` du flux. */
export function getDemoSegments(): number[] {
  return (g.__aqueducDemo ??= segmentsInBox(getModel().network, CITY.demoBox));
}

/** Nœuds des points supplémentaires (simulés), dans l'ordre de `extraTags` du réseau et de `x` du flux. */
export function getExtraTagNodes(): number[] {
  getModel();
  return g.__aqueducExtra!;
}

/** Nombre d'un paramètre : null si absent ou vide, undefined s'il est invalide. */
export function numParam(v: string | null): number | null | undefined {
  if (v === null || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : undefined;
}

/**
 * Incident décrit par les paramètres `inc`, `closed` et `restored` (flux et séries) : toujours sur
 * CITY.breakSegment. Renvoie null sans incident, undefined si un paramètre est invalide.
 */
export function incidentFromQuery(q: URLSearchParams): IncidentInput | null | undefined {
  const m = getModel();
  const inc = numParam(q.get("inc"));
  const restored = numParam(q.get("restored"));
  const closed = (q.get("closed") ?? "").split(",").filter(Boolean).map(Number);
  if (inc === undefined || restored === undefined || closed.some((v) => !Number.isInteger(v) || v < 0 || v >= m.network.nodes.length)) return undefined;
  return inc === null ? null : { segment: m.network.byId.get(CITY.breakSegment)!, startedAt: inc, closedValves: closed, restoredAt: restored };
}

export interface Notice {
  sectorId: string;
  kind: "ebullition" | "interruption";
  text: string;
  addresses: number;
}

export type CloseResult = { ok: true; isolation: Isolation } | { ok: false; reason: string };

/**
 * Ferme des vannes : exige exactement l'ensemble des vannes du plan d'isolation de ce tronçon (ordre
 * et doublons indifférents) ; refuse une vanne étrangère, une liste vide ou incomplète. Sans état,
 * donc idempotent.
 */
export function closeValves(segmentId: string, nodes: number[]): CloseResult {
  const m = getModel();
  const seg = m.network.byId.get(segmentId);
  if (seg === undefined) return { ok: false, reason: `Tronçon inconnu : ${segmentId}` };
  const isolation = isolate(m.network, seg, m.valves);
  const allowed = new Set(isolation.valves);
  const foreign = nodes.filter((v) => !allowed.has(v));
  if (foreign.length) return { ok: false, reason: `Vanne étrangère à l'isolement de ${segmentId} : ${foreign.join(", ")}` };
  const asked = new Set(nodes);
  const missing = isolation.valves.filter((v) => !asked.has(v));
  if (missing.length) return { ok: false, reason: `Isolement incomplet de ${segmentId} : il faut fermer aussi ${missing.join(", ")}` };
  return { ok: true, isolation };
}

/** Avis à la population (Simulation) pour un secteur ; sans état, donc idempotent. */
export function publishNotice(sectorId: string, kind: Notice["kind"]): Notice {
  const sector = getModel().sectors.find((s) => s.id === sectorId);
  if (!sector) throw new Error(`Secteur inconnu : ${sectorId}`);
  const what =
    kind === "ebullition"
      ? "Avis d'ébullition préventif : faites bouillir l'eau une minute avant de la consommer."
      : "Interruption du service d'eau pour travaux : prévoyez des réserves d'eau.";
  return {
    sectorId,
    kind,
    addresses: sector.addresses,
    text: `Simulation · ${sector.name} · ${what} ${sector.addresses} adresses visées.`,
  };
}
