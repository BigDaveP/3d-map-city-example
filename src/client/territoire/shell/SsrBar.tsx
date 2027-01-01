/**
 * Barre du rendu serveur (sans JavaScript) : le nom de l'outil, les environnements, les rapports,
 * l'accueil et « À propos », en liens ordinaires. `mode` : le `?mode` de la page, gardé dans les
 * liens des vues 3D, des rapports et de l'accueil (sans lui, des liens nus, comme les résumés).
 */
import Link from "next/link";
import { reportHref, withMode } from "@/lib/rapports/directions";
import { ENV_IDS, ENVS, type EnvId } from "@/lib/territoire/envs";
import { envHref, type Mode } from "@/lib/territoire/home";
import { BrandMark } from "./EnvIcon";

export function SsrBar({ current, mode = null }: { current: EnvId | "rapports"; mode?: Mode | null }) {
  return (
    <header className="aq-bar aq-ssr-bar">
      <Link href={withMode("/", mode)} className="tr-brand">
        <BrandMark />
        <span className="tr-brand-name">Territoire · Trois-Rivières</span>
        <span className="tr-badge">Démo</span>
      </Link>
      <nav className="tr-ssr-nav" aria-label="Environnements">
        {ENV_IDS.map((id) => (
          <Link key={id} href={envHref(id, mode)} aria-current={id === current ? "page" : undefined}>
            {ENVS[id].title}
          </Link>
        ))}
        <Link href={reportHref("index", mode)} aria-current={current === "rapports" ? "page" : undefined}>
          Rapports
        </Link>
        <Link href={withMode("/", mode)}>Vue d&apos;ensemble</Link>
        <Link href="/a-propos">À propos</Link>
      </nav>
      <span className="aq-sim">Simulation</span>
    </header>
  );
}
