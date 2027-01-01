"use client";
/**
 * Panneau de l'Évaluation (spec 5.2) :
 *  - opérations : « Dessiner un secteur » (pointeur : clic, clic, clic, double-clic ou Entrée, Échap)
 *    et son repli au clavier, « Cercle autour du centre » de la zone libre de la carte (rayon de 100 à
 *    3 000 m, « Calculer ») ; puis
 *    le bilan du secteur : unités et logements, valeur totale et médiane, répartition par utilisation,
 *    âge médian, part de la valeur foncière de la ville, deux taux (taux de démo par défaut) et les
 *    recettes foncières estimées ; « Aucune unité dans ce secteur » quand il est vide ;
 *  - corps : la bascule de coloration et la légende des quantiles, bornes en dollars ou en années ;
 *  - pied fixe : l'attribution du rôle.
 */
import { useId, useMemo, useState } from "react";
import { cityShare, DEMO_RATES, FAMILY_LABEL, medianAge, moneyShort, unitMetric, type ColorBy, type TaxRates } from "@/lib/evaluation/aggregate";
import { ROLE_ATTRIBUTION } from "@/lib/territoire/about";
import { EnvPanel } from "../../shell/EnvPanel";
import { freeArea } from "../collecte/camera";
import type { SceneCtx } from "../types";
import type { EvaluationView } from "./index";
import { colorClasses, UNKNOWN_COLOR } from "./layers";
import { money, NON_INSCRIT, parseRate, rateFieldText, rateText } from "./rows";
import { CIRCLE, evaluationStore, isDemoRates, sectorResult, sectorRevenue, setSectorValue, startDrawing, stopDrawing, useEvaluation, type Sector } from "./state";

const NBSP = "\u00a0";
const nf0 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat("fr-CA", { style: "percent", maximumFractionDigits: 2 });

export const COLOR_BY_LABEL: Record<ColorBy, string> = {
  m2: "Valeur au m² de terrain",
  total: "Valeur totale",
  annee: "Année de construction",
};

/** Borne de légende selon la mesure. */
function bound(by: ColorBy, v: number): string {
  if (by === "m2") return `${nf0.format(v)}${NBSP}$/m²`;
  if (by === "total") return moneyShort(v);
  return String(v);
}

function Legend({ view }: { view: EvaluationView }) {
  const by = useEvaluation((s) => s.colorBy);
  const unknown = useMemo(() => {
    const out = {} as Record<ColorBy, number>;
    for (const m of ["m2", "total", "annee"] as const) {
      let n = 0;
      for (let i = 0; i < view.d.n; i++) if (unitMetric(view.d, i, m) === null) n++;
      out[m] = n;
    }
    return out;
  }, [view]);
  const classes = colorClasses(view.breaks[by]);
  return (
    <section className="ev-legend" aria-label="Coloration des unités">
      <h3 className="ev-h">Coloration des unités</h3>
      <div className="ev-seg" role="radiogroup" aria-label="Colorer les unités par">
        {(["m2", "total", "annee"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={by === k} data-by={k} onClick={() => evaluationStore.setState({ colorBy: k })}>
            {COLOR_BY_LABEL[k]}
          </button>
        ))}
      </div>
      <p className="ev-hint">7 quantiles : autant d&apos;unités dans chaque classe.</p>
      <ul className="ev-classes">
        {classes.map((c, j) => (
          <li key={j}>
            <span className="ev-sw" style={{ background: c.color }} aria-hidden="true" />
            <span className="ev-tnum">
              {c.from === null && c.to === null ? "toutes" : c.from === null ? `moins de ${bound(by, c.to!)}` : c.to === null ? `${bound(by, c.from)} et plus` : `${bound(by, c.from)} à ${bound(by, c.to)}`}
            </span>
          </li>
        ))}
        {unknown[by] > 0 && (
          <li>
            <span className="ev-sw" style={{ background: UNKNOWN_COLOR }} aria-hidden="true" />
            <span>
              {NON_INSCRIT} (<span className="aq-num">{nf0.format(unknown[by])}</span> unités)
            </span>
          </li>
        )}
      </ul>
    </section>
  );
}

/**
 * Champ d'un taux, en $ par 100 $ d'évaluation : texte (`inputMode="decimal"`), virgule ou point
 * décimal. Le texte tapé reste affiché (vide, « , », « 2. ») ; seul un texte lisible change le taux.
 * En sortie du champ, ou quand le taux change d'ailleurs (retour aux taux de démo), le texte repart
 * du taux. Un champ `type="number"` lirait « 2,5 » comme 25 dans certains navigateurs.
 */
function RateField({ label, k }: { label: string; k: keyof TaxRates }) {
  const id = useId();
  const rate = useEvaluation((s) => s.rates[k]);
  const [text, setText] = useState(() => rateText(rate));
  const [seen, setSeen] = useState(rate);
  if (seen !== rate) {
    setSeen(rate);
    setText(rateFieldText(text, rate));
  }
  return (
    <div className="ev-rate">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        data-rate={k}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseRate(e.target.value);
          if (v !== null) evaluationStore.setState((s) => ({ rates: { ...s.rates, [k]: v } }));
        }}
        onBlur={() => setText(rateText(rate))}
      />
      <span className="ev-rate-u">$ par 100{NBSP}$</span>
    </div>
  );
}

function SectorBilan({ view, sector }: { view: EvaluationView; sector: Sector }) {
  const rates = useEvaluation((s) => s.rates);
  const { agg } = sectorResult(view.d, sector);
  const rev = sectorRevenue(view.d, sector, rates);
  const age = medianAge(agg);
  const demo = isDemoRates(rates);
  const max = agg.byFamily[0]?.units ?? 1;
  // secteur vide : médiane et âge sans objet (« — »), pas « Non inscrit au rôle »
  const empty = agg.units === 0;
  return (
    <section className="ev-result" aria-label="Bilan du secteur">
      <header className="ev-result-h">
        <h3 className="ev-h">{sector.kind === "cercle" ? `Cercle de ${nf0.format(sector.radiusM)} m autour du centre` : "Secteur dessiné"}</h3>
        <button type="button" className="ev-link" onClick={() => setSectorValue(null)}>
          Effacer
        </button>
      </header>
      {empty && (
        <p className="ev-empty" role="status">
          Aucune unité dans ce secteur
        </p>
      )}
      <dl className="aq-kv">
        <div>
          <dt>Unités</dt>
          <dd className="aq-num">{nf0.format(agg.units)}</dd>
        </div>
        <div>
          <dt>Logements inscrits</dt>
          <dd className="aq-num">{nf0.format(agg.dwellings)}</dd>
        </div>
        <div>
          <dt>Valeur totale</dt>
          <dd className="aq-num">{money(agg.totalValue)}</dd>
        </div>
        <div>
          <dt>Valeur médiane</dt>
          <dd className={agg.medianValue === null ? undefined : "aq-num"}>{empty ? "—" : agg.medianValue === null ? NON_INSCRIT : money(agg.medianValue)}</dd>
        </div>
        <div>
          <dt>Âge médian</dt>
          <dd className={age === null ? undefined : "aq-num"}>{empty ? "—" : age === null ? NON_INSCRIT : `${nf0.format(age)} ans`}</dd>
        </div>
        <div>
          <dt>Part de la valeur de la ville</dt>
          <dd className="aq-num">{pct.format(cityShare(agg, view.cityTotal))}</dd>
        </div>
      </dl>
      {agg.byFamily.length > 0 && (
        <ul className="ev-bars" aria-label="Unités par utilisation (famille CUBF)">
          {agg.byFamily.map((f) => (
            <li key={f.family}>
              <span className="ev-bar-l">
                {f.family} {FAMILY_LABEL[f.family]}
              </span>
              <span className="ev-bar" aria-hidden="true">
                <span style={{ width: `${(100 * f.units) / max}%` }} />
              </span>
              <span className="aq-num ev-bar-n">{nf0.format(f.units)}</span>
            </li>
          ))}
        </ul>
      )}
      <h4 className="ev-h4">Recettes estimées {demo ? "(taux de démo)" : "(taux saisis)"}</h4>
      <RateField label="Taux résiduel (résidentiel)" k="residuel" />
      <RateField label="Taux non résidentiel" k="nonResidentiel" />
      {!demo && (
        <button type="button" className="ev-link" onClick={() => evaluationStore.setState({ rates: DEMO_RATES })}>
          Revenir aux taux de démo ({nf2.format(DEMO_RATES.residuel)} et {nf2.format(DEMO_RATES.nonResidentiel)})
        </button>
      )}
      <p className="ev-revenue" data-testid="ev-revenue">
        Recettes foncières estimées : <span className="aq-num">{money(rev.total)}</span> par an ({demo ? "taux de démo" : "taux saisis"}, sans catégories d&apos;immeubles ni exemptions)
      </p>
      <p className="aq-note">
        Résiduel : famille CUBF 1 (<span className="aq-num">{money(rev.residuel)}</span>) ; non résidentiel : toute autre utilisation (<span className="aq-num">{money(rev.nonResidentiel)}</span>). Les taux de démo sont des ordres
        de grandeur des villes du Québec, pas ceux de Trois-Rivières.
      </p>
    </section>
  );
}

function Operations({ ctx, view }: { ctx: SceneCtx; view: EvaluationView }) {
  const drawing = useEvaluation((s) => s.drawing);
  const sector = useEvaluation((s) => s.sector);
  const [circle, setCircle] = useState(false);
  const [radius, setRadius] = useState<number>(CIRCLE.radiusM);
  const radiusId = useId();
  // centre de ce que le visiteur voit : la zone libre (hors panneau, fiche et frise), pas celui du canvas
  const calc = () => {
    const [x0, y0, x1, y1] = freeArea(ctx.map);
    const c = ctx.map.unproject([(x0 + x1) / 2, (y0 + y1) / 2]);
    setSectorValue({ kind: "cercle", center: [c.lng, c.lat], radiusM: radius });
  };
  return (
    <div className="ev-ops">
      <div className="ev-tools">
        <button type="button" className="aq-btn" aria-pressed={drawing} data-ev-draw="" onClick={drawing ? stopDrawing : startDrawing}>
          {drawing ? "Annuler le dessin" : "Dessiner un secteur"}
        </button>
        <button type="button" className="aq-btn" aria-expanded={circle} onClick={() => setCircle(!circle)}>
          Cercle autour du centre
        </button>
      </div>
      <p className="ev-hint" role="status">
        {drawing ? "Cliquez les sommets du secteur sur la carte ; double-clic ou Entrée pour fermer, Échap pour annuler." : "Cliquez une unité pour sa fiche, ou dessinez un secteur pour son bilan."}
      </p>
      {circle && (
        <div className="ev-circle">
          <label htmlFor={radiusId}>
            Rayon : <output className="aq-num">{nf0.format(radius)} m</output>
          </label>
          <input id={radiusId} type="range" min={CIRCLE.min} max={CIRCLE.max} step={CIRCLE.step} value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
          <button type="button" className="aq-btn" onClick={calc}>
            Calculer
          </button>
        </div>
      )}
      {sector && <SectorBilan view={view} sector={sector} />}
    </div>
  );
}

export function EvaluationPanel({ ctx, view }: { ctx: SceneCtx; view: EvaluationView }) {
  const by = useEvaluation((s) => s.colorBy);
  return (
    <EnvPanel
      env="evaluation"
      className="ev-panel"
      subtitle="Rôle 2026 réel · recettes estimées aux taux de démo"
      collapsedHint={` · ${COLOR_BY_LABEL[by].toLowerCase()}`}
      operations={<Operations ctx={ctx} view={view} />}
      footer={
        <div className="ev-foot">
          <p className="ev-credit">{ROLE_ATTRIBUTION}</p>
        </div>
      }
    >
      <Legend view={view} />
    </EnvPanel>
  );
}
