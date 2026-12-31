import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ENV_IDS, ENVS, isEnvId, type EnvId } from "@/lib/territoire/envs";
import { BrandMark } from "@/client/territoire/shell/EnvIcon";
import { AqueducSummary } from "./AqueducSummary";
import { CollecteSummary } from "./CollecteSummary";
import { EvaluationSummary } from "./EvaluationSummary";
import { ZonageSummary } from "./ZonageSummary";

/**
 * Les cinq environnements, connus d'avance ; aucun ne renvoie ailleurs. La mise en page racine est
 * dynamique (jeton Origin Trial lu à la requête) : la page est rendue à la demande.
 */
export function generateStaticParams() {
  return ENV_IDS.map((env) => ({ env }));
}

type Params = Promise<{ env: string }>;

/** Environnement de l'URL : 404 s'il n'existe pas. */
async function envOf(params: Params): Promise<EnvId> {
  const { env } = await params;
  if (!isEnvId(env)) notFound();
  return env;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { env } = await params;
  if (!isEnvId(env)) return {};
  return { title: `${ENVS[env].title} · Territoire · Trois-Rivières`, description: ENVS[env].blurb };
}

/** Barre du rendu serveur : le nom de l'outil, les environnements, l'accueil et « À propos », en liens ordinaires. */
function SsrBar({ env }: { env: EnvId }) {
  return (
    <header className="aq-bar aq-ssr-bar">
      <Link href="/" className="tr-brand">
        <BrandMark />
        <span className="tr-brand-name">Territoire · Trois-Rivières</span>
        <span className="tr-badge">Démo</span>
      </Link>
      <nav className="tr-ssr-nav" aria-label="Environnements">
        {ENV_IDS.map((id) => (
          <Link key={id} href={`/carte/${id}`} aria-current={id === env ? "page" : undefined}>
            {ENVS[id].title}
          </Link>
        ))}
        <Link href="/">Vue d&apos;ensemble</Link>
        <Link href="/a-propos">À propos</Link>
      </nav>
      <span className="aq-sim">Simulation</span>
    </header>
  );
}

/** Résumé d'un environnement sans résumé propre (encore) : ce qu'il montre, ce qui est simulé. */
function EnvSummary({ env }: { env: EnvId }) {
  return (
    <main className="aq-ssr" aria-labelledby="tr-title">
      <h1 id="tr-title">{ENVS[env].title} · Trois-Rivières</h1>
      <p className="aq-lede">{ENVS[env].blurb}</p>
      {env === "deneigement" && (
        <p className="aq-attrib">
          Zones de stationnement de nuit : Ville de Trois-Rivières, Données Québec, CC-BY 4.0. Feux d&apos;interdiction, ressources et
          avancement : simulation.
        </p>
      )}
      <noscript>
        <p className="aq-note">La carte 3D interactive demande JavaScript et WebGL2. Ce résumé reste consultable sans eux.</p>
      </noscript>
    </main>
  );
}

/** Vue 3D d'un environnement : le résumé rendu par le serveur ; la scène vient de la mise en page. */
export default async function EnvPage({ params }: { params: Params }) {
  const env = await envOf(params);
  return (
    <>
      <SsrBar env={env} />
      {env === "aqueduc" ? <AqueducSummary />
      : env === "collecte" ? <CollecteSummary />
      : env === "zonage" ? <ZonageSummary />
      : env === "evaluation" ? <EvaluationSummary />
      : <EnvSummary env={env} />}
    </>
  );
}
