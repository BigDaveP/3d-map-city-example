import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "@/client/territoire/home/home.css";
import { BrandMark, EnvIcon, UiIcon } from "@/client/territoire/shell/EnvIcon";
import {
  ATTRIBUTIONS,
  COLLECTE_ATTRIBUTIONS,
  COLLECTE_CONSTANTS,
  COLLECTE_SIMULATED,
  DEMO_CONSTANTS,
  FLUSH_VALVES_NOTE,
  NON_OFFICIAL,
  QUARTIERS_ATTRIBUTION,
  REALITY,
  REF_ATTRIBUTIONS,
  SOURCES,
  TRY_IT,
} from "@/lib/territoire/about";
import { REPORT_CONSTANTS, REPORT_LIMITS, REPORT_POINTS } from "@/lib/territoire/aboutRapports";
import { COMPATIBLE_TABLE, REF_CONSTANTS, REF_LIMITS, type RefConstant } from "@/lib/territoire/aboutRef";
import { ENV_IDS, ENVS } from "@/lib/territoire/envs";

export const metadata: Metadata = {
  title: "À propos · Territoire · Trois-Rivières (démo non officielle)",
  description:
    "Démo non officielle : sources et licences des données ouvertes, ce qui est réel et ce qui est simulé, constantes de la journée de démo, de la collecte, du zonage, de l'évaluation, du rinçage et des rapports des directions.",
};

export const viewport: Viewport = { themeColor: "#ffffff" };

/** Heure « HH:MM » d'une constante en « 10 h 00 » ; les autres valeurs telles quelles. */
const hour = (v: string) => (/^\d\d:\d\d$/.test(v) ? `${Number(v.slice(0, 2))} h ${v.slice(3)}` : v);

/** Tableau des constantes d'un environnement du lot 2b : constante, valeur, statut. */
function RefConstants({ env, id, title }: { env: RefConstant["env"]; id: string; title: string }) {
  return (
    <>
      <h3 id={id}>{title}</h3>
      <div className="tr-table-wrap">
        <table className="tr-table" data-testid={`${env}-constants`} aria-labelledby={id}>
          <thead>
            <tr>
              <th scope="col">Constante</th>
              <th scope="col">Valeur</th>
              <th scope="col">Statut</th>
            </tr>
          </thead>
          <tbody>
            {REF_CONSTANTS.filter((c) => c.env === env).map((c) => (
              <tr key={c.label}>
                <th scope="row">{c.label}</th>
                <td>{c.value}</td>
                <td>{c.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** « À propos » (spec 5.1) : page ordinaire rendue par le serveur, sans JavaScript nécessaire. */
export default function AboutPage() {
  return (
    <div className="tr-home tr-about-page">
      <header className="aq-bar tr-home-bar">
        <Link href="/" className="tr-brand" aria-label="Territoire · Trois-Rivières : vue d'ensemble">
          <BrandMark />
          <span className="tr-brand-name">
            Territoire <span className="tr-brand-city">· Trois-Rivières</span>
          </span>
          <span className="tr-badge">Démo</span>
        </Link>
        <span className="aq-spacer" />
        <Link href="/" className="tr-back">
          <UiIcon name="arrow-left" />
          Vue d&apos;ensemble
        </Link>
      </header>
      <main className="tr-home-main tr-prose">
        <h1>À propos de la démo</h1>
        <p className="tr-home-lede">
          Un outil de gestion du territoire imaginé pour Trois-Rivières, pour montrer ce que permet HTML-in-Canvas : les services de la ville
          sur la même carte 3D, des alertes et une journée simulée. Données ouvertes réelles, complétées par des simulations clairement
          marquées.
        </p>
        <p className="tr-callout" role="note">
          <strong>{NON_OFFICIAL}</strong>
        </p>

        <section aria-labelledby="sources">
          <h2 id="sources">Sources et licences</h2>
          <div className="tr-table-wrap">
            <table className="tr-table">
              <thead>
                <tr>
                  <th scope="col">Jeu de données</th>
                  <th scope="col">Éditeur</th>
                  <th scope="col">Licence</th>
                  <th scope="col">Lien</th>
                </tr>
              </thead>
              <tbody>
                {SOURCES.map((s) => (
                  <tr key={s.dataset}>
                    <th scope="row">
                      {s.dataset}
                      <small>{s.use}</small>
                    </th>
                    <td>{s.publisher}</td>
                    <td>
                      <a href={s.licenceHref} rel="noreferrer">
                        {s.licence}
                      </a>
                    </td>
                    <td>
                      <a href={s.href} rel="noreferrer">
                        {s.linkLabel}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Attributions affichées dans la démo</h3>
          <ul className="tr-attrib-list">
            {[...ATTRIBUTIONS, ...COLLECTE_ATTRIBUTIONS, ...REF_ATTRIBUTIONS, QUARTIERS_ATTRIBUTION].map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
          <p className="tr-muted">
            Les jeux ouverts sont prétraités une fois par script et versionnés (fichiers <code>SOURCE.md</code> du dépôt) ; seule la météo est
            lue en direct, par le serveur, avec un cache de 30 minutes. Les pages sont rendues par le serveur à chaque requête ; les données
            versionnées sont servies par des API statiques, gardées un jour en cache sous une adresse qui change avec elles. Aucun logo, gabarit
            ni texte d&apos;une ville n&apos;est repris.
          </p>
        </section>

        <section aria-labelledby="reel">
          <h2 id="reel">Réel et simulé, environnement par environnement</h2>
          <div className="tr-table-wrap">
            <table className="tr-table">
              <thead>
                <tr>
                  <th scope="col">Environnement</th>
                  <th scope="col">Réel</th>
                  <th scope="col">Simulé</th>
                </tr>
              </thead>
              <tbody>
                {ENV_IDS.map((id) => (
                  <tr key={id} data-env={id}>
                    <th scope="row">
                      <span className="tr-env-name">
                        <EnvIcon env={id} size={15} />
                        {ENVS[id].title}
                      </span>
                    </th>
                    <td>{REALITY[id].real}</td>
                    <td>{REALITY[id].simulated}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="journee">
          <h2 id="journee">La journée simulée et ses constantes</h2>
          <p>
            Une seule horloge simulée pour toute la ville, à l&apos;heure locale de Trois-Rivières. On arrive sur « maintenant » ; la frise de
            24 h des vues 3D permet d&apos;avancer, de reculer et d&apos;accélérer. Si vous ne décidez rien, la direction (simulée) décide à
            l&apos;heure prévue et les équipes de nuit (simulées) font le travail : la ville reste cohérente à toute heure. Ces heures sont des
            constantes de la démo.
          </p>
          <dl className="tr-consts">
            {DEMO_CONSTANTS.map((c) => (
              <div key={c.label}>
                <dt>{hour(c.value)}</dt>
                <dd>{c.label}</dd>
              </div>
            ))}
          </dl>
          <p className="tr-muted">
            Avec la décision par défaut de 10 h, les alertes « critique à midi » et « décision tardive à 15 h » du déneigement ne paraissent
            que si personne n&apos;a décidé ; elles restent dans le modèle. La décision d&apos;interdiction n&apos;est jamais refusée : après
            15 h, la démo prévient que les résidents auront moins de temps pour déplacer leur véhicule, et la nuit, une décision change tout
            de suite les feux de la nuit en cours.
          </p>
        </section>

        <section aria-labelledby="collecte">
          <h2 id="collecte">La collecte simulée</h2>
          <p>
            Les rues et les adresses sont réelles ; tout le reste de la Collecte est simulé, avec des constantes documentées ici. Les durées,
            les retards et les estimations de carburant ne décrivent pas les vraies tournées de la Ville.
          </p>
          <ul>
            {COLLECTE_SIMULATED.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h3 id="collecte-consts">Constantes de la collecte (Simulation)</h3>
          <div className="tr-table-wrap">
            <table className="tr-table" data-testid="collecte-constants" aria-labelledby="collecte-consts">
              <thead>
                <tr>
                  <th scope="col">Constante</th>
                  <th scope="col">Valeur</th>
                </tr>
              </thead>
              <tbody>
                {COLLECTE_CONSTANTS.map((c) => (
                  <tr key={c.label}>
                    <th scope="row">{c.label}</th>
                    <td>{c.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="lot2b">
          <h2 id="lot2b">Zonage, évaluation foncière et rinçage</h2>
          <p>
            Les zones et le rôle sont réels ; ce que la démo en tire est calculé, et dit comme tel : « indice », « estimé », « taux de démo ».
            Le rôle est caviardé et sa licence interdit la réidentification : aucun champ de propriétaire n&apos;est gardé, la fiche
            d&apos;une unité ne montre jamais l&apos;indice d&apos;usage, et aucune liste d&apos;unités par indice n&apos;existe.
          </p>
          <p>
            Le rinçage d&apos;un secteur est une séquence unidirectionnelle calculée sur le vrai réseau, de la source vers les extrémités,
            avec les vannes et les poteaux d&apos;incendie réels de la Ville ; ses durées, volumes, débits et baisses de pression sont estimés
            par les règles de démo ci-dessous, « à vérifier ». {FLUSH_VALVES_NOTE}
          </p>
          <RefConstants env="zonage" id="zonage-consts" title="Constantes du zonage" />
          <h3 id="cubf">Table CUBF × groupe d&apos;usage (approximative)</h3>
          <p className="tr-muted">
            Familles CUBF attendues dans chaque groupe d&apos;usage, pour l&apos;indice d&apos;usage : un choix de la démo, approximatif. Les
            usages permis et les normes sont dans la grille de spécifications du règlement de zonage, qui fait foi.
          </p>
          <div className="tr-table-wrap">
            <table className="tr-table" data-testid="cubf-table" aria-labelledby="cubf">
              <thead>
                <tr>
                  <th scope="col">Groupe d&apos;usage</th>
                  <th scope="col">Familles CUBF attendues (approximatif)</th>
                </tr>
              </thead>
              <tbody>
                {COMPATIBLE_TABLE.map((r) => (
                  <tr key={r.group}>
                    <th scope="row">{r.group}</th>
                    <td>{r.families}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <RefConstants env="evaluation" id="evaluation-consts" title="Constantes de l'évaluation foncière" />
          <RefConstants env="rincage" id="rincage-consts" title="Constantes du rinçage" />
          <h3 id="limites">Limites connues</h3>
          <ul data-testid="ref-limits">
            {REF_LIMITS.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="rapports">
          <h2 id="rapports">Rapports</h2>
          <ul data-testid="rapports-points">
            {REPORT_POINTS.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h3 id="rapports-consts">Constantes des rapports</h3>
          <div className="tr-table-wrap">
            <table className="tr-table" data-testid="rapports-constants" aria-labelledby="rapports-consts">
              <thead>
                <tr>
                  <th scope="col">Constante</th>
                  <th scope="col">Valeur</th>
                  <th scope="col">Origine</th>
                </tr>
              </thead>
              <tbody>
                {REPORT_CONSTANTS.map((c) => (
                  <tr key={c.label}>
                    <th scope="row">{c.label}</th>
                    <td>{c.value}</td>
                    <td>{c.origin}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 id="rapports-limites">Limites des rapports</h3>
          <ul data-testid="rapports-limits">
            {REPORT_LIMITS.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="hic">
          <h2 id="hic">Ce que montre HTML-in-Canvas</h2>
          <p>
            HTML-in-Canvas dessine de vrais éléments HTML (étiquettes de capteurs, marquages de secteurs et de zones, coupe sous la rue,
            fiches des camions de la collecte, codes de zone posés au sol, valeur d&apos;une unité du rôle, bilan d&apos;un secteur dessiné,
            fiche de l&apos;équipe de rinçage et états des vannes et du poteau) dans la scène WebGL : ils suivent la perspective, passent
            derrière les bâtiments et restent cliquables et accessibles. La fiche d&apos;un camion le suit pendant qu&apos;il roule : sa position est relue à chaque image, son
            contenu recapturé au plus toutes les 2 secondes. Sans l&apos;API, la démo passe en mode classique (marqueurs DOM au-dessus de la
            carte) et propose une vidéo de la version HTML-in-Canvas.
          </p>
          <p>
            Les mesures comparées des deux modes (images par seconde, temps JavaScript, captures) sont sur le{" "}
            <Link href="/bench">banc de mesures</Link>. Elles ont été prises sans GPU (SwiftShader).
          </p>
          <h3>À essayer</h3>
          <ul>
            {TRY_IT.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="credits">
          <h2 id="credits">Interface et crédits</h2>
          <p>
            L&apos;interface a été revue avec la méthode{" "}
            <a href="https://github.com/heydamir/unslop" rel="noreferrer">
              unslop
            </a>{" "}
            de Damir Sokolovsky (licence{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" rel="noreferrer">
              CC BY 4.0
            </a>
            ). Les vignettes de l&apos;accueil sont de vraies captures de la scène 3D, produites par un script.
          </p>
          <p>
            Les icônes de la météo reprennent des tracés de{" "}
            <a href="https://lucide.dev" rel="noreferrer">
              Lucide
            </a>{" "}
            (licence{" "}
            <a href="https://github.com/lucide-icons/lucide/blob/main/LICENSE" rel="noreferrer">
              ISC
            </a>
            , © Lucide Contributors, et © Cole Bemis pour les parties issues de Feather). Elles suivent les codes d&apos;icônes publiés par
            Environnement et Changement climatique Canada.
          </p>
        </section>
      </main>
      <footer className="tr-home-foot">
        <p>
          Démo non officielle · données ouvertes CC-BY 4.0 · <Link href="/">Vue d&apos;ensemble</Link>
        </p>
      </footer>
    </div>
  );
}
