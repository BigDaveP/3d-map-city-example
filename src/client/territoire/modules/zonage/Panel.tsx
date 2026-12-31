"use client";
/**
 * Panneau du Zonage : comment lire la carte et l'état du filtre (opérations), légende repliable des
 * groupes d'usage par famille, avec le nombre de zones de chacun (un clic sur un groupe atténue les
 * autres, un second clic le retire), et les attributions dans le pied fixe.
 */
import { ROLE_ATTRIBUTION, ZONAGE_ATTRIBUTION } from "@/lib/territoire/about";
import { UiIcon } from "../../shell/EnvIcon";
import { EnvPanel } from "../../shell/EnvPanel";
import { GROUP_FAMILIES, familyOfGroup } from "./layers";
import type { ZonageView } from "./Scene";
import { toggleGroup, useZonage, zonageStore } from "./state";

const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });

interface GroupRow {
  code: string;
  label: string;
  count: number;
}

/** Groupes par famille (ordre de GROUP_FAMILIES), chacun avec son nombre de zones, du plus grand au plus petit. */
function legendRows(view: ZonageView): { label: string; groups: GroupRow[] }[] {
  const count = new Map<number, number>();
  for (const z of view.d.zones) count.set(z.g, (count.get(z.g) ?? 0) + 1);
  const rows = view.d.groups.map((g, i) => ({ code: g.code, label: g.label, count: count.get(i) ?? 0 }));
  const fams = [...GROUP_FAMILIES.map((f) => ({ label: f.label as string, groups: [] as GroupRow[] })), { label: "Autres", groups: [] as GroupRow[] }];
  for (const r of rows) {
    const fi = familyOfGroup(r.code);
    fams[fi < 0 ? fams.length - 1 : fi].groups.push(r);
  }
  for (const f of fams) f.groups.sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1));
  return fams.filter((f) => f.groups.length > 0);
}

function Legend({ view }: { view: ZonageView }) {
  const group = useZonage((s) => s.group);
  return (
    <details className="zn-legend" open>
      <summary>
        <span className="zn-h">
          <UiIcon name="chevron-right" />
          Groupes d&apos;usage
        </span>
        <span className="zn-legend-sum">
          <span className="aq-num">{nf0.format(view.d.zones.length)}</span> zones · <span className="aq-num">{view.d.groups.length}</span> groupes
        </span>
      </summary>
      {legendRows(view).map((f) => (
        <section key={f.label} className="zn-fam" aria-label={f.label}>
          <h4 className="zn-fam-h">{f.label}</h4>
          <ul>
            {f.groups.map((g) => (
              <li key={g.code}>
                <button type="button" data-group={g.code} aria-pressed={group === g.code} title={`${g.label} : ${g.count} zones. ${group === g.code ? "Retirer le filtre" : "Atténuer les autres groupes"}`} onClick={() => toggleGroup(g.code)}>
                  <span className="zn-sw" style={{ background: view.palette[g.code] }} aria-hidden="true" />
                  <span className="zn-g-code aq-num">{g.code}</span>
                  <span className="zn-g-label">{g.label}</span>
                  <span className="zn-g-n aq-num">{nf0.format(g.count)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </details>
  );
}

function Status({ view }: { view: ZonageView }) {
  const group = useZonage((s) => s.group);
  const picking = useZonage((s) => s.picking);
  const label = group ? view.d.groups.find((g) => g.code === group)?.label : null;
  return (
    <div className="zn-status">
      <p className="zn-hint" role="status">
        {picking ? "Comparaison : cliquez une deuxième zone sur la carte ou cherchez son code." : "Cliquez une zone pour sa fiche : ce qui y est construit, l'indice d'usage, la comparaison."}
      </p>
      {group && (
        <p className="zn-filter">
          <span>
            Filtre : <b>{group}</b> {label}
          </span>
          <button type="button" className="zn-link" onClick={() => zonageStore.setState({ group: null })}>
            Tout afficher
          </button>
        </p>
      )}
    </div>
  );
}

export function ZonagePanel({ view }: { view: ZonageView }) {
  const group = useZonage((s) => s.group);
  return (
    <EnvPanel
      env="zonage"
      className="zn-panel"
      subtitle="Zones et rôle 2026 réels · indice d'usage à vérifier"
      collapsedHint={group ? ` · filtre ${group}` : null}
      operations={<Status view={view} />}
      footer={
        <div className="zn-foot">
          <p className="zn-credit">{ZONAGE_ATTRIBUTION}</p>
          <p className="zn-credit">{ROLE_ATTRIBUTION}</p>
        </div>
      }
    >
      <Legend view={view} />
    </EnvPanel>
  );
}
