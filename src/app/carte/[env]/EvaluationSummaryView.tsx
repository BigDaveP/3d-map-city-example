import { aggregate, FAMILY_LABEL, moneyShort } from "@/lib/evaluation/aggregate";
import type { EvaluationData } from "@/lib/evaluation/data";
import { ROLE_ATTRIBUTION } from "@/lib/territoire/about";

const nf = (n: number) => n.toLocaleString("fr-CA");

/**
 * Résumé de l'évaluation foncière lisible sans JavaScript : valeur foncière totale et unités du rôle
 * 2026, répartition de toute la ville par utilisation (famille CUBF), attribution et mention du rôle
 * caviardé. Rendu par `EvaluationSummary` (serveur) ; séparé pour être rendu dans les tests avec les
 * vraies données.
 */
export function EvaluationSummaryView({ data }: { data: EvaluationData }) {
  const a = aggregate(
    data,
    Array.from({ length: data.n }, (_, i) => i),
  );
  // valeur des unités sans code d'utilisation : le reste du total, hors des familles
  const unknownValue = a.totalValue - a.byFamily.reduce((s, f) => s + f.value, 0);

  return (
    <main className="aq-ssr" aria-labelledby="ev-title">
      <h1 id="ev-title">Évaluation foncière · Trois-Rivières</h1>
      <p className="aq-lede">
        Les unités d&apos;évaluation du rôle 2026 de la Ville, tel que publié par le ministère des Affaires municipales et de
        l&apos;Habitation. Données réelles, en consultation. <strong>Rôle caviardé</strong> : aucun propriétaire n&apos;y figure, et la démo
        n&apos;en reconstitue aucun.
      </p>
      <section aria-labelledby="ev-state">
        <h2 id="ev-state">Rôle d&apos;évaluation 2026</h2>
        <dl className="aq-kv">
          <div>
            <dt>Valeur foncière totale</dt>
            <dd className="aq-num">{moneyShort(a.totalValue)}</dd>
          </div>
          <div>
            <dt>Unités d&apos;évaluation</dt>
            <dd className="aq-num">{nf(a.units)} unités</dd>
          </div>
          <div>
            <dt>Logements inscrits au rôle</dt>
            <dd className="aq-num">{nf(a.dwellings)}</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="ev-use">
        <h2 id="ev-use">Répartition par utilisation (famille CUBF)</h2>
        <table className="aq-table">
          <thead>
            <tr>
              <th scope="col">Utilisation</th>
              <th scope="col" className="aq-r">
                Unités
              </th>
              <th scope="col" className="aq-r">
                Valeur
              </th>
            </tr>
          </thead>
          <tbody>
            {a.byFamily.map((f) => (
              <tr key={f.family}>
                <th scope="row">
                  {f.family} · {FAMILY_LABEL[f.family]}
                </th>
                <td className="aq-num">{nf(f.units)}</td>
                <td className="aq-num">{moneyShort(f.value)}</td>
              </tr>
            ))}
            {a.unknownUse > 0 && (
              <tr>
                <th scope="row">Utilisation non inscrite au rôle</th>
                <td className="aq-num">{nf(a.unknownUse)}</td>
                <td className="aq-num">{moneyShort(unknownValue)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
      <p className="aq-attrib">{ROLE_ATTRIBUTION}. Rôle caviardé : aucun champ de propriétaire.</p>
      <noscript>
        <p className="aq-note">La carte 3D interactive demande JavaScript et WebGL2. Ce résumé reste consultable sans eux.</p>
      </noscript>
    </main>
  );
}
