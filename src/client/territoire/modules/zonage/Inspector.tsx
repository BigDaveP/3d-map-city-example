"use client";
/**
 * Fiche de zone, à la sélection : code, groupe d'usage, description, statut, date d'entrée en
 * vigueur, superficie ; « Ce qui est construit ici » (unités du rôle dont le point tombe dans la
 * zone : unités, logements, barres par famille d'utilisation CUBF, valeurs, année médiane) ; « Indice
 * d'usage » en pourcentage avec sa mise en garde ; ce que la fiche ne sait pas (règlement). Les
 * valeurs viennent de `zoneFiche`, déjà formatées (dont « Non calculable (moins de 5 unités
 * comptées) » et « Aucune unité au rôle ») : rendues telles quelles. « Comparer » puis un clic sur une
 * deuxième zone ouvre la comparaison (`Compare.tsx`) à la place de la fiche. Échap referme le choix
 * de la deuxième zone, puis la comparaison, puis la fiche.
 */
import { useEffect, type ReactNode } from "react";
import { ROLE_ATTRIBUTION, ZONAGE_ATTRIBUTION } from "@/lib/territoire/about";
import { FAMILY_LABEL } from "@/lib/evaluation/aggregate";
import { INDEX_NOTE, RULES_NOTE, zoneFiche, type ZoneFiche } from "@/lib/zonage/fiche";
import type { ZoneBuilt, ZoneBuiltData } from "@/lib/zonage/usage";
import { UiIcon } from "../../shell/EnvIcon";
import { useTerritoire } from "../../useTerritoire";
import { ZoneCompare } from "./Compare";
import type { ZonageView } from "./Scene";
import { closeCompare, selectZone, startCompare, useZonage, zonageStore } from "./state";

const NBSP = "\u00a0";
const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });

function KV({ fiche, keys }: { fiche: ZoneFiche; keys: string[] }) {
  const rows = keys.map((k) => fiche.rows.find((r) => r.key === k)).filter((r) => r !== undefined);
  return (
    <dl className="aq-kv">
      {rows.map((r) => (
        <div key={r.key}>
          <dt>{r.label}</dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Répartition des unités par famille d'utilisation (CUBF à un chiffre), en barres. */
function FamilyBars({ b }: { b: ZoneBuilt }) {
  if (b.byFamily.length === 0) return null;
  const max = b.byFamily[0].units;
  return (
    <ul className="zn-bars" aria-label="Unités par utilisation (famille CUBF)">
      {b.byFamily.map((f) => (
        <li key={f.family}>
          <span className="zn-bar-l">
            {f.family} {FAMILY_LABEL[f.family]}
          </span>
          <span className="zn-bar" aria-hidden="true">
            <span style={{ width: `${(100 * f.units) / max}%` }} />
          </span>
          <span className="aq-num zn-bar-n">{nf0.format(f.units)}</span>
        </li>
      ))}
      {b.unknownUse > 0 && (
        <li className="zn-bar-unknown">
          <span className="zn-bar-l">Utilisation non inscrite au rôle</span>
          <span className="zn-bar" aria-hidden="true" />
          <span className="aq-num zn-bar-n">{nf0.format(b.unknownUse)}</span>
        </li>
      )}
    </ul>
  );
}

function ZoneCard({ view, built, i }: { view: ZonageView; built: ZoneBuiltData; i: number }) {
  const b = built.byZone[i] ?? null;
  const fiche = zoneFiche(view.d, b, i);
  const z = view.d.zones[i];
  const g = view.d.groups[z.g];
  const picking = useZonage((s) => s.picking);
  const place = useTerritoire((s) => s.place);
  const indice = fiche.rows.find((r) => r.key === "indice")!;
  const address = place?.mat && place.zone === z.code ? place.label : null;
  return (
    <div className="zn-card">
      <header className="aq-insp-h">
        <span className="aq-insp-id aq-num">{z.code}</span>
        <span className="aq-insp-sub">
          <span className="zn-sw" style={{ background: view.palette[g.code] }} aria-hidden="true" />
          {g.label}
        </span>
      </header>
      {address && <p className="zn-address">Adresse sélectionnée : {address}</p>}
      <KV fiche={fiche} keys={["groupe", "description", "statut", "vigueur", "superficie"]} />
      <h3 className="aq-h3">Ce qui est construit ici</h3>
      <KV fiche={fiche} keys={["unites", "logements"]} />
      {b && <FamilyBars b={b} />}
      <KV fiche={fiche} keys={["valeur", "mediane", "annee", "usage"]} />
      <h3 className="aq-h3">{indice.label}</h3>
      <p className="zn-index">
        <span className="aq-num">{indice.value}</span>
        {b?.usage.share != null && <span className="zn-index-sub"> des unités comptées{NBSP}: famille d&apos;utilisation hors du groupe {g.code}</span>}
      </p>
      <p className="aq-note">{INDEX_NOTE}.</p>
      <p className="aq-note">{RULES_NOTE}.</p>
      <div className="zn-actions">
        {picking ? (
          <>
            <p className="zn-picking" role="status">
              Cliquez une deuxième zone sur la carte ou cherchez son code.
            </p>
            <button type="button" className="aq-btn" onClick={closeCompare}>
              Annuler
            </button>
          </>
        ) : (
          <button type="button" className="aq-btn" onClick={startCompare}>
            Comparer
          </button>
        )}
      </div>
      <p className="aq-note zn-credit">
        {ZONAGE_ATTRIBUTION}. {ROLE_ATTRIBUTION}.
      </p>
    </div>
  );
}

export function ZonageInspector({ view, built }: { view: ZonageView; built: ZoneBuiltData }) {
  const selection = useZonage((s) => s.selection);
  const compare = useZonage((s) => s.compare);
  useEffect(() => {
    if (!selection) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const s = zonageStore.getState();
      if (s.picking || s.compare) closeCompare();
      else selectZone(null);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [selection]);
  const a = selection ? view.index.get(selection) : undefined;
  if (a === undefined) return null;
  const b = compare ? view.index.get(compare) : undefined;
  let body: ReactNode;
  if (b !== undefined) body = <ZoneCompare view={view} built={built} a={a} b={b} />;
  else body = <ZoneCard view={view} built={built} i={a} />;
  return (
    <aside className={`aq-inspector aq-panel zn-inspector${b !== undefined ? " zn-wide" : ""}`} aria-label={b !== undefined ? "Comparaison de deux zones" : "Fiche de la zone sélectionnée"} data-testid="inspector">
      <button type="button" className="aq-close" aria-label="Fermer la fiche" onClick={() => selectZone(null)}>
        <UiIcon name="close" />
      </button>
      {body}
    </aside>
  );
}
