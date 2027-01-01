/**
 * Index des rapports (`/carte/rapports`) : une carte par direction destinataire, avec ce que son
 * rapport contient. Partagé par le rendu serveur et la scène ; des liens ordinaires, `?mode` gardé.
 * `rates` : les taux du panneau de l'Évaluation (le serveur ne connaît que ceux de la démo).
 */
import Link from "next/link";
import { DIRECTION_IDS, DIRECTIONS, indexBlurb, reportHref, type RatesNature } from "@/lib/rapports/directions";
import type { Mode } from "@/lib/territoire/home";

export function ReportIndexView({ mode = null, rates = "taux de démo" }: { mode?: Mode | null; rates?: RatesNature }) {
  return (
    <article className="rp-index">
      <h1>Rapports</h1>
      <ul className="rp-cards">
        {DIRECTION_IDS.map((d) => (
          <li key={d} className="rp-card" data-direction={d}>
            <h2>
              <Link href={reportHref(d, mode)}>{DIRECTIONS[d].title}</Link>
            </h2>
            <p>{indexBlurb(d, rates)}</p>
          </li>
        ))}
      </ul>
    </article>
  );
}
