import { ZONAGE_ATTRIBUTION } from "@/lib/territoire/about";
import type { ZonageData } from "@/lib/zonage/data";

const nf = (n: number) => n.toLocaleString("fr-CA");

/**
 * Résumé du zonage lisible sans JavaScript : nombre de zones et de groupes d'usage, tableau des groupes
 * avec leur nombre de zones (du plus grand au plus petit), attribution. Rendu par `ZonageSummary`
 * (serveur) ; séparé pour être rendu dans les tests avec les vraies données.
 */
export function ZonageSummaryView({ data }: { data: ZonageData }) {
  const counts = data.groups.map(() => 0);
  for (const z of data.zones) counts[z.g]++;
  const groups = data.groups.map((g, i) => ({ ...g, zones: counts[i] })).sort((a, b) => b.zones - a.zones || (a.code < b.code ? -1 : 1));
  const used = groups.filter((g) => g.zones > 0).length;

  return (
    <main className="aq-ssr" aria-labelledby="zn-title">
      <h1 id="zn-title">Zonage · Trois-Rivières</h1>
      <p className="aq-lede">
        Les zones du règlement de zonage de la Ville, en vigueur, remplies par groupe d&apos;usage. Données réelles, en consultation : les
        usages permis et les normes sont dans la grille de spécifications du règlement, qui fait foi.
      </p>
      <section aria-labelledby="zn-state">
        <h2 id="zn-state">
          {nf(data.zones.length)} zones · {used} groupes d&apos;usage
        </h2>
        <table className="aq-table">
          <thead>
            <tr>
              <th scope="col">Groupe</th>
              <th scope="col">Libellé</th>
              <th scope="col" className="aq-r">
                Zones
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.code}>
                <th scope="row">{g.code}</th>
                <td>{g.label}</td>
                <td className="aq-num">{nf(g.zones)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="aq-attrib">{ZONAGE_ATTRIBUTION}.</p>
      <noscript>
        <p className="aq-note">La carte 3D interactive demande JavaScript et WebGL2. Ce résumé reste consultable sans eux.</p>
      </noscript>
    </main>
  );
}
