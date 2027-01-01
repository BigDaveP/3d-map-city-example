import type { Metadata } from "next";
import { ReportBridge } from "@/client/territoire/rapports/ReportBridge";
import { ReportIndexView } from "@/client/territoire/rapports/ReportIndexView";
import "@/client/territoire/rapports/rapports.css";
import { SsrBar } from "@/client/territoire/shell/SsrBar";
import type { Mode } from "@/lib/territoire/home";

export const metadata: Metadata = {
  title: "Rapports · Territoire · Trois-Rivières",
  description: "Rapports de la journée simulée pour quatre directions de la Ville : Direction générale, Travaux publics, Aménagement et urbanisme, Évaluation et finances.",
};

/**
 * Index des rapports, rendu par le serveur et lisible sans JavaScript : une carte par direction.
 * `?mode=classic|hic` est gardé dans les liens.
 */
export default async function ReportsIndexPage({ searchParams }: { searchParams: Promise<{ mode?: string | string[] }> }) {
  const { mode } = await searchParams;
  const m: Mode | null = mode === "classic" || mode === "hic" ? mode : null;
  return (
    <>
      <SsrBar current="rapports" mode={m} />
      <main className="aq-ssr rp-ssr">
        <ReportIndexView mode={m} />
      </main>
      <ReportBridge direction="index" seed={null} />
    </>
  );
}
