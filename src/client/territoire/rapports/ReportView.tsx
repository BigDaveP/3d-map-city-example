/**
 * Rapport d'une direction, présenté (spec 5.3) : en-tête, chiffres clés avec leur nature, décisions
 * du jour, alertes ouvertes, figure, tableaux, sources et limites, puis le pied de page imprimé.
 * Partagé par le rendu serveur (lisible sans JavaScript) et le rapport vivant de la scène : ni
 * `"use client"`, ni hook, ni gestionnaire. Ce qui demande JavaScript arrive par `slots` : barre
 * d'actions, image de la figure, bouton CSV de chaque tableau ; sans eux, rien de cliquable que des
 * liens. Classes tenues pour la suite (F17) : `.rp-key`, `.rp-figure` (et son emplacement unique
 * `.rp-figure-slot`), `.rp-actions`, `.rp-table-wrap`.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { withMode } from "@/lib/rapports/directions";
import { cellText, NON_OFFICIAL_LINE } from "@/lib/rapports/format";
import { BY_VISITOR, laterDecisionsNote } from "@/lib/rapports/journal";
import { SEVERITY } from "@/lib/rapports/labels";
import type { Report, ReportTable } from "@/lib/rapports/model";
import { hourLabel } from "@/lib/territoire/day";
import { ENVS } from "@/lib/territoire/envs";
import type { Mode } from "@/lib/territoire/home";

export interface ReportSlots {
  /** barre d'actions (« Imprimer / PDF », « Mettre à jour », « Ouvrir … ») */
  actions?: ReactNode;
  /** contenu de l'emplacement de la figure, rempli par le rapport vivant : l'attente, l'image ou l'échec */
  figure?: ReactNode;
  /** légende de la figure prise (avec la façon dont ses inscriptions sont arrivées sur l'image) ; à défaut, celle du rapport */
  figureCaption?: string;
  /** crédit du fond de carte, sous l'image prise (l'image n'a pas le contrôle d'attribution de la carte) */
  figureCredit?: string;
  /** bouton CSV d'un tableau */
  csv?: (t: ReportTable) => ReactNode;
}

const SSR_DECISIONS = "Les décisions prises pendant la visite apparaissent une fois la page chargée.";
const SSR_FIGURE = "La figure se prépare une fois la page chargée.";
const NO_DECISION = "Aucune décision aujourd'hui.";
const TAB_ONLY = "Les décisions ne sont gardées que dans cet onglet : recharger la page les efface.";
const NO_ALERT = "Aucune alerte ouverte.";

function Table({ t, csv }: { t: ReportTable; csv?: ReportSlots["csv"] }) {
  const num = (kind: ReportTable["columns"][number]["kind"]) => (kind === "text" ? undefined : "rp-num");
  return (
    <section className="rp-tablesec" data-table={t.slug}>
      <div className="rp-table-h">
        <h3>{t.title}</h3>
        {csv?.(t)}
      </div>
      {t.note && <p className="rp-note">{t.note}</p>}
      <div className="rp-table-wrap">
        <table className="aq-table rp-table">
          <thead>
            <tr>
              {t.columns.map((c) => (
                <th key={c.label} scope="col" className={num(c.kind)}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.length ? (
              t.rows.map((r, i) => (
                <tr key={i}>
                  {t.columns.map((c, j) =>
                    j === 0 ? (
                      <th key={j} scope="row">
                        {cellText(r[j], c.kind)}
                      </th>
                    ) : (
                      <td key={j} className={num(c.kind)}>
                        {cellText(r[j], c.kind)}
                      </td>
                    ),
                  )}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={t.columns.length}>{t.empty ?? "—"}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * `ssr` : rendu serveur, sans les décisions du visiteur ni la figure (chacune le dit). `mode` : le
 * `?mode` de la page, gardé dans les renvois vers les autres rapports.
 */
export function ReportView({ report: r, ssr = false, mode = null, slots }: { report: Report; ssr?: boolean; mode?: Mode | null; slots?: ReportSlots }) {
  const mine = r.journal.some((e) => e.by === BY_VISITOR);
  // décisions jouées plus tard que t0 (scénario guidé en avance sur l'horloge, R21) : rapport vivant seul
  const later = ssr ? null : laterDecisionsNote(r.laterDecisions, r.period.end);
  return (
    <article className="rp-report" data-direction={r.direction}>
      {/* cadre de l'impression : une table dont le pied (<tfoot>), que Chromium répète en bas de
          chaque page, réserve la place du pied de page fixe (F19) ; une table CSS ne le répète pas.
          À l'écran, de simples blocs, sans rôle de tableau. */}
      <table className="rp-page" role="presentation">
        <tbody>
          <tr>
            <td>
              {slots?.actions && <div className="rp-actions">{slots.actions}</div>}
              <header className="rp-head">
                <p className="rp-recipient">Destinataire : {r.recipient}</p>
                <h1>{r.title}</h1>
                <p className="rp-period">{r.period.label}</p>
                <p className="rp-meta">
                  <span>{NON_OFFICIAL_LINE}</span>
                  <span>{r.scene}</span>
                </p>
                {ssr && <p className="rp-note">{SSR_DECISIONS}</p>}
              </header>

              <section className="rp-sec">
                <h2>Chiffres clés</h2>
                <dl className="rp-keys">
                  {r.figures.map((f, i) => (
                    <div className="rp-key" key={i}>
                      <dt>{f.href ? <Link href={withMode(f.href, mode)}>{f.label}</Link> : f.label}</dt>
                      <dd>
                        <span className="rp-value">{f.value}</span> <span className="rp-nature">{f.nature}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
                {r.notes.map((n) => (
                  <p key={n} className="rp-note">
                    {n}
                  </p>
                ))}
              </section>

              <section className="rp-sec">
                <h2>Décisions du jour</h2>
                {r.journal.length ? (
                  <ol className="rp-journal">
                    {r.journal.map((e, i) => {
                      const line = (
                        <>
                          <span className="rp-hour">{e.hour}</span> <span className="rp-op">{e.operation}</span> — <span className="rp-obj">{e.object}</span>{" "}
                          <span className="rp-by">· {e.by}</span>
                        </>
                      );
                      return (
                        <li key={i} data-env={e.env} data-by={e.by === BY_VISITOR ? "visiteur" : "direction"}>
                          {e.struck ? <del>{line}</del> : line}
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="rp-empty">{NO_DECISION}</p>
                )}
                {later && <p className="rp-note rp-later">{later}</p>}
                {!mine && <p className="rp-note">{TAB_ONLY}</p>}
              </section>

              <section className="rp-sec">
                <h2>{r.alertsTitle}</h2>
                {r.alerts.length ? (
                  <ul className="rp-alerts">
                    {r.alerts.map((a) => (
                      <li key={a.id} data-sev={a.severity}>
                        <p className="rp-alert-t">{a.title}</p>
                        <p className="rp-alert-m">
                          {SEVERITY[a.severity]} · {hourLabel(a.at)} · {ENVS[a.env].title}
                        </p>
                        <p className="rp-alert-d">{a.detail}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rp-empty">{NO_ALERT}</p>
                )}
              </section>

              <section className="rp-sec rp-figure">
                <h2>Figure</h2>
                <figure>
                  {/* rendu serveur : la note ; rapport vivant : son emplacement (attente, image ou échec) */}
                  <div className="rp-figure-slot">{slots?.figure ?? (ssr && <p className="rp-note">{SSR_FIGURE}</p>)}</div>
                  <figcaption>
                    <p>{slots?.figureCaption ?? r.figure.caption}</p>
                    {r.figure.legend.map((l) => (
                      <p key={l} className="rp-legend">
                        {l}
                      </p>
                    ))}
                    {slots?.figureCredit && <p className="rp-credit">{slots.figureCredit}</p>}
                  </figcaption>
                </figure>
              </section>

              {r.tables.length > 0 && (
                <section className="rp-sec">
                  <h2>Tableaux</h2>
                  {r.tables.map((t) => (
                    <Table key={t.slug} t={t} csv={slots?.csv} />
                  ))}
                </section>
              )}

              <section className="rp-sec">
                <h2>Sources et limites</h2>
                <h3>Sources</h3>
                <ul className="rp-sources">
                  {r.sources.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                <h3>Limites</h3>
                <ul className="rp-limits">
                  {r.limits.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </section>
            </td>
          </tr>
        </tbody>
        <tfoot aria-hidden="true">
          <tr>
            <td className="rp-page-foot" />
          </tr>
        </tfoot>
      </table>

      <div className="rp-print-footer" aria-hidden="true">
        {NON_OFFICIAL_LINE} · {r.period.label}
      </div>
    </article>
  );
}
