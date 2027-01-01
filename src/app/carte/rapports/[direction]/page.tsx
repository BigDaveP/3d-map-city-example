import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReportBridge } from "@/client/territoire/rapports/ReportBridge";
import { ReportView } from "@/client/territoire/rapports/ReportView";
import "@/client/territoire/rapports/rapports.css";
import { SsrBar } from "@/client/territoire/shell/SsrBar";
import { DEMO_RATES } from "@/lib/evaluation/aggregate";
import { aqueducReport } from "@/lib/rapports/aqueduc";
import { DIRECTION_IDS, DIRECTIONS, isDirectionId, type DirectionId } from "@/lib/rapports/directions";
import { buildReport } from "@/lib/rapports/model";
import type { Mode } from "@/lib/territoire/home";
import { getModel } from "@/server/aqueduc";
import { getCollecteData } from "@/server/collecte";
import { reportSeed } from "@/server/rapports";

/**
 * Les quatre directions, connues d'avance ; toute autre valeur donne la page 404. La mise en page
 * racine est dynamique : le rapport est calculé à la demande, à l'heure de la requête.
 */
export function generateStaticParams() {
  return DIRECTION_IDS.map((direction) => ({ direction }));
}

type Params = Promise<{ direction: string }>;
type SearchParams = Promise<{ mode?: string | string[] }>;

/** Direction de l'URL : 404 si elle n'existe pas. */
async function directionOf(params: Params): Promise<DirectionId> {
  const { direction } = await params;
  if (!isDirectionId(direction)) notFound();
  return direction;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { direction } = await params;
  if (!isDirectionId(direction)) return {};
  return { title: `${DIRECTIONS[direction].title} · Rapports · Territoire · Trois-Rivières`, description: DIRECTIONS[direction].blurb };
}

/**
 * Rapport d'une direction rendu par le serveur, lisible sans JavaScript : la journée simulée de
 * minuit à maintenant, sans décision du visiteur (le rapport le dit), neige simulée, taux de démo.
 * La scène de la mise en page le recouvre ensuite du rapport vivant (`ReportBridge`).
 */
export default async function ReportPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const direction = await directionOf(params);
  const { mode } = await searchParams;
  const m: Mode | null = mode === "classic" || mode === "hic" ? mode : null;
  const seed = reportSeed(direction);
  // une seule heure pour tout le rapport (F21)
  const now = Date.now();
  const report = buildReport({
    direction,
    t0: now,
    actions: [],
    forecast: null,
    resume: getCollecteData().resume,
    aqueduc: direction === "travaux-publics" ? aqueducReport(getModel(), now, null, null) : null,
    seed,
    rates: DEMO_RATES,
    sector: null,
    mode: null,
  });
  return (
    <>
      <SsrBar current="rapports" mode={m} />
      <main className="aq-ssr rp-ssr">
        <ReportView report={report} ssr mode={m} />
      </main>
      <ReportBridge direction={direction} seed={seed} />
    </>
  );
}
