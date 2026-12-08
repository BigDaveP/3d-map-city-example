import { forgottenLabel, forgottenOpen, gapLabel, toursOn } from "@/lib/collecte/alerts";
import { COSTS } from "@/lib/collecte/costs";
import { snowSlowZones } from "@/lib/collecte/resume";
import { ADDRESSES_ATTRIBUTION, COLLECTE_SIM_CREDIT, ROADS_ATTRIBUTION } from "@/lib/territoire/about";
import { collecteStatus, hourLabel, overviewStamp } from "@/lib/territoire/home";
import { getCollecteData } from "@/server/collecte";

/**
 * Résumé de la collecte rendu par le serveur, lisible sans JavaScript : tournées du jour à l'heure
 * actuelle (sans décision de visiteur), avec leur fin prévue, leur écart au plan et les bacs oubliés, lus
 * dans le résumé statique (data/collecte/resume.json). La scène 3D le recouvre une fois montée.
 */
export function CollecteSummary() {
  const { resume } = getCollecteData();
  const t = Date.now();
  const slow = snowSlowZones(t, []);
  const tours = toursOn(t, [], resume, slow);
  const status = collecteStatus(t, [], resume);
  // mêmes comptes que l'alerte du jour de la cloche et de l'accueil (bacs passés sans retour, tournées)
  const open = forgottenOpen(t, tours);
  const count = (s: string) => tours.filter((x) => x.stream === s).length;

  return (
    <main className="aq-ssr" aria-labelledby="cl-title">
      <h1 id="cl-title">Collecte des ordures et du recyclage · Trois-Rivières</h1>
      <p className="aq-lede">
        Le réseau routier et les adresses réels de la ville, avec des camions, des tournées et des aléas simulés. <strong>Simulation</strong> :
        aucune tournée, aucun camion ni aucun retard affiché ici ne décrit la vraie collecte de la Ville.
      </p>
      <section aria-labelledby="cl-state">
        <h2 id="cl-state">Tournées du jour · {overviewStamp(t)}</h2>
        <dl className="aq-kv">
          <div>
            <dt>Tournées (simulées)</dt>
            <dd className="aq-num">
              {tours.length} : {count("ordures")} d&apos;ordures, {count("recyclage")} de recyclage
            </dd>
          </div>
          <div>
            <dt>État</dt>
            <dd className={status.tone === "attention" ? "aq-warn" : undefined}>{status.text}</dd>
          </div>
          <div>
            <dt>Bacs oubliés signalés</dt>
            <dd className={open.bins ? "aq-warn" : undefined} data-testid="cl-forgotten">
              {open.bins ? `${forgottenLabel(open.bins, open.tours.length)} (simulé)` : "Aucun"}
            </dd>
          </div>
          <div>
            <dt>Neige de la nuit</dt>
            <dd>{slow ? `Collecte ralentie jusqu'à 11 h dans ${slow.length > 1 ? "les zones" : "la zone"} ${slow.join(", ")} (simulé)` : "Aucun ralentissement"}</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="cl-tours">
        <h2 id="cl-tours">Tournées et écart au plan (simulés)</h2>
        <table className="aq-table">
          <thead>
            <tr>
              <th scope="col">Tournée</th>
              <th scope="col">Matière</th>
              <th scope="col" className="aq-r">
                Fin prévue
              </th>
              <th scope="col" className="aq-r">
                Écart au plan
              </th>
            </tr>
          </thead>
          <tbody>
            {tours.map((x) => (
              <tr key={x.id}>
                <th scope="row">
                  {x.id} · {x.crew}
                </th>
                <td>{x.stream}</td>
                <td className="aq-num">{hourLabel(x.end)}</td>
                <td className={`aq-num${x.lateSince !== null ? " aq-warn" : ""}`}>{gapLabel(x.lateMin)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="aq-note">
          Écart au plan : la fin prévue contre le plan nominal de la tournée (sans aléa, pause de {COSTS.pause.seconds / 60} min prévue à {COSTS.pause.plannedAfterH} h 00 de tournée, neige de la nuit comprise) ; en retard au-delà de {COSTS.lateAlertMinutes} min.
        </p>
      </section>
      <p className="aq-attrib">
        {ROADS_ATTRIBUTION}. {ADDRESSES_ATTRIBUTION}. {COLLECTE_SIM_CREDIT}.
      </p>
      <noscript>
        <p className="aq-note">La carte 3D interactive demande JavaScript et WebGL2. Ce résumé reste consultable sans eux.</p>
      </noscript>
    </main>
  );
}
