/**
 * Index des rapports (`/carte/rapports`) : une carte par direction destinataire, avec ce que son
 * rapport contient. Partagé par le rendu serveur et la scène ; des liens ordinaires, `?mode` gardé.
 */
import Link from "next/link";
import { DIRECTION_IDS, DIRECTIONS, reportHref } from "@/lib/rapports/directions";
import type { Mode } from "@/lib/territoire/home";

export function ReportIndexView({ mode = null }: { mode?: Mode | null }) {
  return (
    <article className="rp-index">
      <h1>Rapports</h1>
      <ul className="rp-cards">
        {DIRECTION_IDS.map((d) => (
          <li key={d} className="rp-card" data-direction={d}>
            <h2>
              <Link href={reportHref(d, mode)}>{DIRECTIONS[d].title}</Link>
            </h2>
            <p>{DIRECTIONS[d].blurb}</p>
          </li>
        ))}
      </ul>
    </article>
  );
}
