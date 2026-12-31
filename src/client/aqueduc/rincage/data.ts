/**
 * Campagnes de rinçage des 10 secteurs (`/api/aqueduc/rincage`, statique et versionnée), demandées une
 * seule fois par page, à la première ouverture de « Planifier un rinçage » ou dès qu'un plan est à
 * montrer. Après un échec, un nouvel essai est possible 30 s plus tard ; le message est en français,
 * même quand le réseau échoue avant toute réponse. Sans React : le hook est dans `PlanPanel.tsx`.
 */
import type { FlushCampaign } from "@/lib/aqueduc/rincage";
import { refDataUrl } from "@/lib/territoire/refDataUrl";

export interface RincageData {
  /** une par secteur, dans l'ordre de CITY */
  campaigns: FlushCampaign[];
  /** position [lng, lat] de chaque vanne utilisée */
  valves: Record<string, [number, number]>;
  /** tronçons du bris du scénario (le tronçon et sa zone isolée) */
  breakSegs: ReadonlySet<number>;
}

let data: RincageData | null = null;
let pending: Promise<RincageData> | null = null;
/** dernier échec (horloge réelle) : pas de nouvel essai avant `RETRY_MS` */
let failedAt = -Infinity;
let failure: Error | null = null;
const RETRY_MS = 30_000;
/** Message d'échec, le même pour les trois causes : la cause, puis le nouvel essai (`RETRY_MS`). */
const failed = (cause: string) => `Les campagnes de rinçage n'ont pas pu être chargées (${cause}). Nouvel essai possible dans ${RETRY_MS / 1000} s.`;
/** Échec avant toute réponse (réseau coupé, hors ligne) : pas de « Failed to fetch » à l'écran. */
const NETWORK_ERROR = failed("réseau indisponible");
const UNREADABLE = failed("réponse illisible");
const listeners = new Set<() => void>();

/** Données déjà chargées, ou null. */
export const rincageData = (): RincageData | null => data;

export function loadRincage(): Promise<RincageData> {
  if (data) return Promise.resolve(data);
  if (!pending && failure && Date.now() - failedAt < RETRY_MS) return Promise.reject(failure);
  pending ??= fetch(refDataUrl("aqueduc/rincage"))
    .catch(() => {
      throw new Error(NETWORK_ERROR);
    })
    .then(async (r) => {
      if (!r.ok) throw new Error(failed(`HTTP ${r.status}`));
      const body = (await r.json().catch(() => {
        throw new Error(UNREADABLE);
      })) as { campaigns: FlushCampaign[]; valves: Record<string, [number, number]>; breakSegs: number[] };
      data = { campaigns: body.campaigns, valves: body.valves, breakSegs: new Set(body.breakSegs) };
      for (const f of listeners) f();
      return data;
    })
    .catch((e: unknown) => {
      failedAt = Date.now();
      failure = e instanceof Error ? e : new Error(String(e));
      throw failure;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Appelé quand les données arrivent ; renvoie le désabonnement. */
export function onRincageData(f: () => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}
