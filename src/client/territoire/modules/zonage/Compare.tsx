"use client";
/**
 * Comparaison de deux zones : deux colonnes compactes (A, la zone sélectionnée ; B, la deuxième
 * zone cliquée), les mêmes lignes que la fiche (`compareRows`), les valeurs qui diffèrent soulignées.
 * « Fermer la comparaison » revient à la fiche de A.
 */
import { compareRows, INDEX_NOTE, zoneFiche } from "@/lib/zonage/fiche";
import type { ZoneBuiltData } from "@/lib/zonage/usage";
import type { ZonageView } from "./Scene";
import { closeCompare } from "./state";

export function ZoneCompare({ view, built, a, b }: { view: ZonageView; built: ZoneBuiltData; a: number; b: number }) {
  const fa = zoneFiche(view.d, built.byZone[a] ?? null, a);
  const fb = zoneFiche(view.d, built.byZone[b] ?? null, b);
  const rows = compareRows(fa, fb);
  const differ = rows.filter((r) => r.differs).length;
  return (
    <div className="zn-compare">
      <header className="aq-insp-h">
        <span className="aq-insp-id">Comparaison</span>
        <span className="aq-insp-sub">
          {differ === 0 ? "Aucune différence" : `${differ} ${differ > 1 ? "lignes diffèrent" : "ligne diffère"}, soulignées`}
        </span>
      </header>
      <table className="zn-cmp">
        <thead>
          <tr>
            <th scope="col">
              <span className="zn-sr">Ligne</span>
            </th>
            <th scope="col" data-col="A">
              A · {fa.code}
            </th>
            <th scope="col" data-col="B">
              B · {fb.code}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-differs={r.differs || undefined}>
              <th scope="row">{r.label}</th>
              <td className={r.differs ? "zn-diff" : undefined}>{r.a}</td>
              <td className={r.differs ? "zn-diff" : undefined}>{r.b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="aq-note">{INDEX_NOTE}.</p>
      <button type="button" className="aq-btn zn-close-cmp" onClick={closeCompare}>
        Fermer la comparaison
      </button>
    </div>
  );
}
