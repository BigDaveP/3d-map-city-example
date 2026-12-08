"use client";
/**
 * Relecture et course fantôme (spec 5.6, 5.8), côté interface :
 *  - `ReplayStart` : dans la section « Tournée », le choix du fantôme et « Rejouer la tournée » ;
 *  - `ReplaySection` : pendant une relecture, à la place de la section « Tournée » : semaine rejouée,
 *    heure de la relecture (« 9 h 42 », jamais une date : les semaines passées sont rejouées à partir
 *    du 7 h d'aujourd'hui), lecture et pause, curseur propre, vitesse, fantôme, écart au fantôme et
 *    « Revenir au direct » ;
 *  - `ReplayCard` : la fiche du camion rejoué dans la scène, avec l'écart au fantôme (le fantôme a son
 *    point translucide sur la carte, couche `cl-replay`) ;
 *  - `collecteTimeline` : la frise commune dit « Relecture · … » et porte le curseur de la relecture
 *    sur l'étendue de la tournée. L'horloge commune n'est jamais déplacée.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import type { Map as MlMap } from "maplibre-gl";
import { positionAt, weekLabel, type Run } from "@/lib/collecte/run";
import { dayStartOf, type EnvAction } from "@/lib/territoire/day";
import { hourLabel } from "@/lib/territoire/home";
import { useThrottled } from "../../../hic3d/useThrottled";
import { simNow } from "../../store";
import { useTerritoire } from "../../useTerritoire";
import type { TimelineParts, TimelineTrack } from "../types";
import { toRun } from "./camera";
import { duration } from "./Inspector";
import { departOf, type CollecteModel } from "./live";
import { boundsOf, cutShort, gapMinutes, gapText, ghostWeeks, REPLAY_SPEEDS, replayLimit, replayNow, replayRuns, replayStore, seek, setGhost, setPlaying, setReplaySpeed, start, stop, type Ghost, type ReplayState } from "./replay";
import { collecteStore, selectTour, truckTitle } from "./state";
import { CARD_SIZE } from "./TruckCard";
import { optimisedRoute, optStore, useOptimisedRoute } from "./useOptimizer";

const MIN = 60_000;

/** État de la relecture sans son heure (ne fait pas rendre à chaque image). */
export function useReplay(): Omit<ReplayState, "t" | "wall"> {
  const active = useStore(replayStore, (s) => s.active);
  const tourId = useStore(replayStore, (s) => s.tourId);
  const week = useStore(replayStore, (s) => s.week);
  const speed = useStore(replayStore, (s) => s.speed);
  const ghost = useStore(replayStore, (s) => s.ghost);
  const playing = useStore(replayStore, (s) => s.playing);
  const bounds = useStore(replayStore, (s) => s.bounds);
  const at = useStore(replayStore, (s) => s.at);
  return { active, tourId, week, speed, ghost, playing, bounds, at };
}

/**
 * Heure de la relecture : en lecture, au plus une dizaine de rendus par seconde (minute de la tournée à
 * 1 min/s) ; en pause, l'heure exacte (curseur posé à la minute).
 */
export function useReplayT(): number {
  const q = useStore(replayStore, (s) => {
    if (!s.playing) return s.t;
    const step = Math.max(MIN, s.speed * 6000);
    return Math.floor(s.t / step) * step;
  });
  return Math.max(q, replayStore.getState().bounds[0]);
}

/** Exécutions de la relecture en cours : camion rejoué et fantôme. */
export function useReplayRuns(m: CollecteModel): { main: Run | null; ghost: Run | null } {
  const r = useReplay();
  const actions = useTerritoire((s) => s.actions);
  const best = useOptimisedRoute(r.tourId);
  return useMemo(() => replayRuns(m, { ...replayStore.getState(), ...r }, actions, best), [m, r.active, r.tourId, r.week, r.at, r.ghost, actions, best]);
}

/** « semaine dernière », « parcours optimisé, mêmes aléas » ; null sans fantôme. */
export function ghostLabel(g: Ghost): string | null {
  if (!g) return null;
  return g.kind === "optimise" ? "parcours optimisé, mêmes aléas" : weekLabel(g.week);
}

const encode = (g: Ghost) => (!g ? "none" : g.kind === "optimise" ? "opt" : `w${g.week}`);
const decode = (v: string): Ghost => (v === "none" ? null : v === "opt" ? { kind: "optimise" } : { kind: "week", week: Number(v.slice(1)) });

/** Choix du fantôme : semaines −1 à −7 (recyclage : −2, −4, −6), parcours optimisé s'il existe, aucun. */
function GhostPicker({ m, id, week, at, value, onChange }: { m: CollecteModel; id: string; week: number; at: number; value: Ghost; onChange(g: Ghost): void }) {
  const best = useOptimisedRoute(id);
  const weeks = ghostWeeks(m, id, at, week);
  return (
    <label className="cl-ghost-pick">
      <span>Fantôme</span>
      <select value={encode(value)} onChange={(e) => onChange(decode(e.target.value))}>
        {weeks.map((w) => (
          <option key={w.weeksAgo} value={`w${w.weeksAgo}`}>
            {w.label}
          </option>
        ))}
        <option value="opt" disabled={!best}>
          optimisé (heuristique), mêmes aléas{best ? "" : " : lancez l'optimiseur"}
        </option>
        <option value="none">aucun</option>
      </select>
    </label>
  );
}

/** Fantôme proposé : le parcours optimisé s'il existe, sinon le passage précédent. */
function defaultGhost(m: CollecteModel, id: string, week: number, at: number): Ghost {
  if (optimisedRoute(optStore.getState(), id)) return { kind: "optimise" };
  const w = ghostWeeks(m, id, at, week).find((x) => x.weeksAgo > week) ?? ghostWeeks(m, id, at, week)[0];
  return w ? { kind: "week", week: w.weeksAgo } : null;
}

/**
 * Lance la relecture de la tournée `id`, semaine `week`, avec le fantôme `ghost` (par défaut : le parcours
 * optimisé s'il existe, sinon le passage précédent) ; ouvre sa fiche et cadre son secteur.
 */
export function beginReplay(map: MlMap, m: CollecteModel, id: string, week: number, actions: readonly EnvAction[], ghost?: Ghost) {
  const at = simNow();
  const g = ghost === undefined ? defaultGhost(m, id, week, at) : ghost;
  selectTour(id, week);
  const probe: ReplayState = { ...replayStore.getState(), active: true, tourId: id, week, at, ghost: g };
  const { main, ghost: ghostRun } = replayRuns(m, probe, actions, optimisedRoute(optStore.getState(), id));
  // cette semaine : seulement ce qui a déjà eu lieu (jusqu'à l'heure commune)
  if (!main || replayLimit(week, at) <= main.start) return;
  start({ tourId: id, week, ghost: g, at, bounds: boundsOf(main, ghostRun, replayLimit(week, at)) });
  // le secteur servi, où se joue la course (le trajet au site de dépôt l'écraserait)
  toRun(map, m.g, main, true);
}

/** Dans la section « Tournée » : fantôme et « Rejouer la tournée ». */
export function ReplayStart({ map, m, id, week, t }: { map: MlMap; m: CollecteModel; id: string; week: number; t: number }) {
  const actions = useTerritoire((s) => s.actions);
  const [ghost, setG] = useState<Ghost | undefined>(undefined);
  const best = useOptimisedRoute(id);
  // le choix revient au défaut quand la tournée, la semaine ou le résultat de l'optimiseur changent
  useEffect(() => {
    setG(undefined);
  }, [id, week, best]);
  const value = ghost === undefined ? defaultGhost(m, id, week, t) : ghost;
  // cette semaine, avant le départ : rien n'a encore eu lieu
  const notYet = week === 0 && t <= departOf(t);
  return (
    <div className="cl-replay-start">
      <GhostPicker m={m} id={id} week={week} at={t} value={value} onChange={setG} />
      <button type="button" className="aq-btn aq-pri" disabled={notYet} title={notYet ? "La tournée de cette semaine n'a pas encore commencé : choisissez une semaine passée dans la fiche." : undefined} onClick={() => beginReplay(map, m, id, week, actions, value)}>
        Rejouer la tournée
      </button>
    </div>
  );
}

function PlayIcon({ playing }: { playing: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      {playing ? <path d="M3.5 2.5h2.2v9H3.5zM8.3 2.5h2.2v9H8.3z" fill="currentColor" /> : <path d="M4 2.2v9.6L11.5 7z" fill="currentColor" />}
    </svg>
  );
}

/** Pendant une relecture : ses commandes, à la place de la section « Tournée ». */
export function ReplaySection({ m }: { m: CollecteModel }) {
  const r = useReplay();
  // la relecture commence : ses commandes à l'écran (le panneau a pu défiler)
  const box = useRef<HTMLElement>(null);
  // (accolades : `scrollIntoView` rend une promesse dans les navigateurs récents, pas un nettoyage)
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, [r.tourId]);
  const t = useReplayT();
  const actions = useTerritoire((s) => s.actions);
  const { main, ghost } = useReplayRuns(m);
  if (!r.active || !r.tourId || !main) return null;
  const tour = m.tours.get(r.tourId)!;
  const title = truckTitle(r.tourId, tour.stream);
  const label = weekLabel(r.week);
  const gLabel = ghostLabel(r.ghost);
  const gap = ghost ? gapMinutes(main, ghost, t) : 0;
  const n = Math.round(gap);
  const changeGhost = (g: Ghost) => {
    const runs = replayRuns(m, { ...replayStore.getState(), ghost: g }, actions, optimisedRoute(optStore.getState(), r.tourId));
    setGhost(g, boundsOf(main, runs.ghost, replayLimit(r.week, r.at)));
  };
  const ended = t >= r.bounds[1];
  // cette semaine, tournée en cours : la relecture s'arrête à l'heure commune de son lancement
  const short = cutShort(r, main, ghost);
  return (
    <section ref={box} className="cl-replay" aria-labelledby="cl-replay-h" data-testid="replay">
      <h3 id="cl-replay-h" className="cl-h">
        Relecture · {label}
      </h3>
      <p className="cl-replay-sub">
        {title} · simulation, horloge de la relecture (l&apos;horloge commune continue)
        {short && (
          <>
            {" "}
            · <b data-testid="replay-until">jusqu&apos;à {hourLabel(r.bounds[1])}</b> : la suite de la tournée n&apos;a pas encore eu lieu
          </>
        )}
      </p>
      <div className="cl-replay-clock">
        <button type="button" className="cl-play" aria-label={r.playing ? "Mettre la relecture en pause" : ended ? "Rejouer depuis le départ" : "Reprendre la relecture"} onClick={() => setPlaying(!r.playing)}>
          <PlayIcon playing={r.playing} />
        </button>
        <b className="aq-num cl-replay-time" data-testid="replay-time">
          {hourLabel(t)}
        </b>
        <input
          type="range"
          className="cl-replay-range"
          // en minutes depuis le départ
          min={0}
          max={Math.ceil((r.bounds[1] - r.bounds[0]) / MIN)}
          step={1}
          value={Math.floor((Math.min(r.bounds[1], t) - r.bounds[0]) / MIN)}
          aria-label="Heure de la relecture"
          aria-valuetext={`${hourLabel(t)}, ${label}`}
          onChange={(e) => seek(r.bounds[0] + Number(e.target.value) * MIN)}
        />
      </div>
      <div className="cl-replay-opts">
        <div className="aq-seg" role="group" aria-label="Vitesse de la relecture">
          {REPLAY_SPEEDS.map((s) => (
            <button key={s.speed} type="button" aria-pressed={r.speed === s.speed} onClick={() => setReplaySpeed(s.speed)}>
              {s.label}
            </button>
          ))}
        </div>
        <GhostPicker m={m} id={r.tourId} week={r.week} at={r.at} value={r.ghost} onChange={changeGhost} />
      </div>
      {ghost && gLabel && (
        <p className="cl-replay-gap" data-testid="replay-gap" data-gap={n}>
          <span className="cl-ghost-dot" aria-hidden="true" />
          <span>
            {n === 0 ? (
              <>À égalité avec le fantôme ({gLabel}) à avancement égal</>
            ) : (
              <>
                Fantôme ({gLabel}) en {n > 0 ? "avance" : "retard"} de <b className="aq-num">{Math.abs(n)} min</b> à avancement égal
              </>
            )}
            {!short && (
              <span className="cl-replay-dur">
                {" "}
                · durées {duration(main.totals.seconds)} et {duration(ghost.totals.seconds)}
              </span>
            )}
          </span>
        </p>
      )}
      <ul className="cl-route-legend" aria-label="Légende de la relecture">
        <li>
          <span className="cl-dot" data-replay="" aria-hidden="true" /> {label}
        </li>
        {ghost && (
          <li>
            <span className="cl-dot" data-ghost="" aria-hidden="true" /> Fantôme
          </li>
        )}
      </ul>
      <button type="button" className="aq-btn" onClick={stop}>
        Revenir au direct
      </button>
    </section>
  );
}

/**
 * Fiche du camion rejoué : « Équipe 3 · ordures », l'écart au fantôme mis en avant (« +4 min » : le
 * fantôme est en avance), en petit la semaine rejouée. Texte mis à jour au plus toutes les 2 s.
 */
export function ReplayCard({ m, main, ghost, drawable, cardKey }: { m: CollecteModel; main: Run; ghost: Run | null; drawable?: boolean; cardKey: string }) {
  const r = useReplay();
  const t = useReplayT();
  const tour = m.tours.get(main.tourId)!;
  const title = truckTitle(main.tourId, tour.stream);
  const gap = ghost ? gapText(gapMinutes(main, ghost, t)) : "Relecture";
  const sub = ghost ? "écart au fantôme" : weekLabel(r.week);
  const shown = useThrottled(`${gap}|${sub}`);
  const [fig, line] = shown.split("|");
  const scene = drawable ? { "data-panel": cardKey, drawable: "", style: { width: CARD_SIZE.w, height: CARD_SIZE.h } } : {};
  const spoken = ghost ? (fig === "à égalité" ? "à égalité avec le fantôme" : `${fig} sur le fantôme à avancement égal (${fig.startsWith("+") ? "le fantôme est en avance" : "le fantôme est en retard"})`) : "relecture";
  return (
    <button type="button" className="cl-card" data-replay="" aria-pressed aria-label={`${title}, relecture ${weekLabel(r.week)} : ${spoken} (simulé). Ouvrir la fiche de la tournée.`} onClick={() => selectTour(main.tourId, collecteStore.getState().week)} {...scene}>
      <span className="cl-card-t">{title}</span>
      <span className="cl-card-fig aq-num">{fig}</span>
      <span className="cl-card-sub aq-num">{line}</span>
    </button>
  );
}

/** Position du camion rejoué à l'instant mural `now` (horloge de la relecture) ; ne lève jamais. */
export function followReplay(m: CollecteModel, run: Run): (now: number) => [number, number] | null {
  return (now) => {
    try {
      return positionAt(m.g, run, replayNow(now)).at;
    } catch {
      return null;
    }
  };
}

/**
 * Marqueur DOM du camion rejoué (mode classique) : replacé à chaque image pendant la lecture ; en pause,
 * seulement quand le curseur bouge (aucune boucle d'animation).
 */
export function ReplayPin({ ml, map, m, main, ghost }: { ml: typeof import("maplibre-gl"); map: MlMap; m: CollecteModel; main: Run; ghost: Run | null }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const div = document.createElement("div");
    div.className = "cl-pin";
    div.addEventListener("click", (e) => e.stopPropagation());
    const follow = followReplay(m, main);
    const marker = new ml.Marker({ element: div, anchor: "bottom", offset: [0, -12] }).setLngLat(follow(Date.now()) ?? map.getCenter()).addTo(map);
    const place = () => {
      const at = follow(Date.now());
      if (at) marker.setLngLat(at);
    };
    let raf = 0;
    const tick = () => {
      place();
      raf = requestAnimationFrame(tick);
    };
    const sync = (s: ReplayState, prev?: ReplayState) => {
      if (s.playing) {
        if (!raf) raf = requestAnimationFrame(tick);
        return;
      }
      cancelAnimationFrame(raf);
      raf = 0;
      if (!prev || prev.playing || prev.t !== s.t) place();
    };
    sync(replayStore.getState());
    const unsub = replayStore.subscribe(sync);
    setEl(div);
    return () => {
      unsub();
      cancelAnimationFrame(raf);
      marker.remove();
    };
  }, [ml, map, m, main]);
  return el ? createPortal(<ReplayCard m={m} main={main} ghost={ghost} cardKey="" />, el) : null;
}

// --- frise commune : « Relecture · semaine dernière », curseur propre sur l'étendue de la tournée

const PLAIN_CAPTION = (
  <>
    <span className="aq-tl-title">Journée simulée</span>
    <span className="aq-tl-sub">Heure locale de Trois-Rivières</span>
  </>
);

function Track({ day, dayEnd, children }: { day: number; dayEnd: number; now: number; children(parts: TimelineParts): ReactNode }) {
  const r = useReplay();
  const t = useReplayT();
  if (!r.active) return <>{children({ driven: null, caption: PLAIN_CAPTION, curve: null })}</>;
  // la relecture se déroule sur la journée d'aujourd'hui : placée par l'heure du jour sur la frise affichée
  const base = dayStartOf(r.bounds[0]);
  const pct = (x: number) => `${Math.min(1, Math.max(0, (x - base) / (dayEnd - day))) * 100}%`;
  const caption = (
    <>
      <span className="aq-tl-title cl-tl-replay">Relecture · {weekLabel(r.week)}</span>
      <span className="aq-tl-sub">
        <b className="aq-num">{hourLabel(t)}</b> · horloge de la relecture
        {r.week === 0 && r.bounds[1] === r.at ? ` · jusqu'à ${hourLabel(r.bounds[1])}` : ""}
      </span>
    </>
  );
  const curve = (
    <div className="cl-tl-band" aria-hidden="true" style={{ left: pct(r.bounds[0]), width: `calc(${pct(r.bounds[1])} - ${pct(r.bounds[0])})` }}>
      <span className="cl-tl-cursor" style={{ left: `${((Math.min(t, r.bounds[1]) - r.bounds[0]) / Math.max(1, r.bounds[1] - r.bounds[0])) * 100}%` }} />
    </div>
  );
  return <>{children({ driven: null, caption, curve })}</>;
}

export const collecteTimeline: TimelineTrack = { Track };
