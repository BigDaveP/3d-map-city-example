/**
 * Alertes de la Collecte (Simulation, spec 5.5) et tournées du jour, lues dans le résumé statique
 * (data/collecte/resume.json), sans les rues ni le parcours : le moteur d'alertes, l'accueil et la
 * cloche s'en servent sans charger l'environnement. Module pur.
 *
 * Tournées du jour de t : le jeu d'ordures du jour (`daySetOf`) et le jeu de recyclage de la parité du
 * compte des semaines (C13), à la case de la rotation de la semaine (`weekSlot`). Chaque tournée part à 7 h.
 * - Fin projetée : la fin de l'exécution aléas compris, avec la neige de la nuit connue à 7 h
 *   (`plannedFor`), plus `returnMin` pour chaque bac oublié dont le visiteur a planifié le retour
 *   (action « retour » déjà posée à t, `actionsUpTo`). Les vidages et passages qui suivent la décision
 *   d'un retour sont décalés d'autant. Un retour décidé avant le passage signalé du camion sur le bac
 *   (à une minute près) ne compte pas, comme dans `simulateRun`.
 * - Panne (C14) : la fin projetée ne la compte qu'à partir de son début ; avant, personne ne la connaît.
 * - En retard (décisions C6, C12) : fin projetée plus de 20 min (`COSTS.lateAlertMinutes`) après la fin
 *   du plan nominal, pause prévue comprise, avec la même neige (`nominalFor`). L'alerte est datée du moment où la tournée devient
 *   en retard (C7) : le départ, le début d'une panne, ou la décision du retour qui fait passer le seuil ;
 *   elle dure jusqu'à la fin projetée.
 * - Bacs oubliés (décision C8) : une seule alerte pour la journée, « 18 bacs oubliés signalés dans 11
 *   tournées (simulé) », du premier passage du camion sur un bac oublié jusqu'à minuit ; elle compte les
 *   bacs passés sans retour planifié et leurs tournées, et disparaît à 0. Focus : la liste des bacs
 *   oubliés de la Collecte (`report`, id « bacs »).
 * - Camion plein : pendant un vidage en cours de tournée (le dernier vidage, celui de fin de tournée,
 *   n'en est pas un).
 * - Neige de la nuit : de 7 h à 11 h, quand une tournée du jour roule dans une zone ralentie.
 */
import type { Alert } from "../territoire/alerts";
import { actionsUpTo, atHour, dayStartOf, DAY_TIMES, type EnvAction, type ZoneId } from "../territoire/day";
import { COSTS, RETURN_PASS_TOLERANCE_MS, type Stream } from "./costs";
import { daySetOf, nominalFor, plannedFor, weekSlot, type ResumeData } from "./resume";

const MIN = 60_000;

/** Équipe d'une tournée : « Équipe 3 » pour lun-ord-3 ou lun-rec-p-3 (numérotée dans sa matière). */
export function crewOf(tourId: string): string {
  return `Équipe ${tourId.slice(tourId.lastIndexOf("-") + 1)}`;
}

/**
 * Minutes de retard affichées : arrondies à la minute supérieure (20,3 min se lit « 21 min », jamais
 * moins que le retard), sans compter le bruit de calcul des minutes au dixième.
 */
export function lateMinutes(min: number): number {
  return Math.ceil(min - 1e-6);
}

/** Écart d'une fin projetée au plan, pour une fiche ou une liste : « +12 min », ou « à l'heure ». */
export function gapLabel(min: number): string {
  const m = lateMinutes(min);
  return m > 0 ? `+${m} min` : "à l'heure";
}

/** Tournée du jour, projetée à l'heure t avec les retours du visiteur (instants en ms). */
export interface TourToday {
  id: string;
  stream: Stream;
  /** « Équipe 3 » */
  crew: string;
  start: number;
  /** fin projetée : aléas, neige de la nuit et retours planifiés compris */
  end: number;
  /** fin du plan nominal, pause prévue comprise, avec la neige de la nuit (C6, C12) */
  planEnd: number;
  /** écart de la fin projetée au plan (min) */
  lateMin: number;
  /** instant où l'écart a dépassé 20 min (départ, début d'une panne, ou décision d'un retour) ; null : à l'heure */
  lateSince: number | null;
  /** panne (C14) : début et fin de l'arrêt, et minutes ; null sans panne. Connue de tous dès son début. */
  breakdown: { start: number; end: number; minutes: number } | null;
  /** la neige de la nuit retarde son plan (min, 0 sans neige utile) */
  snowMin: number;
  /** vidages [début, fin] ; le dernier est celui de fin de tournée */
  dumps: [number, number][];
  /** bacs oubliés : passage du camion, et instant du retour planifié (null : aucun) */
  bins: { id: string; street: string; pass: number; returnAt: number | null }[];
}

/**
 * La tournée est-elle en retard à t ? Dès `lateSince` seulement : une panne (C14) est dans le résumé
 * avant d'avoir lieu, `lateSince` peut donc être plus tard que t. Vrai encore après la fin de la tournée.
 */
export function lateAt(x: TourToday, t: number): x is TourToday & { lateSince: number } {
  return x.lateSince !== null && t >= x.lateSince;
}

/**
 * Tournées du jour de t (ordures, puis recyclage), dans l'ordre du résumé. `slow` : zones ralenties
 * par la neige de la nuit (`snowSlowZones`). Vide sans résumé.
 */
export function toursOn(t: number, actions: readonly EnvAction[], resume: ResumeData | null, slow: readonly ZoneId[] | null): TourToday[] {
  if (!resume) return [];
  const day = dayStartOf(t);
  const seven = atHour(day, DAY_TIMES.collecteStart);
  const { day: set, parity } = daySetOf(t);
  const slot = weekSlot(t);
  // dans l'ordre des décisions : par bac, le premier retour qui passe la garde (comme `simulateRun`)
  const returns = actionsUpTo(actions, t)
    .filter((a): a is Extract<EnvAction, { kind: "retour" }> => a.kind === "retour")
    .sort((a, b) => a.at - b.at);
  const out: TourToday[] = [];
  for (const ds of resume.daySets) {
    if (ds.day !== set || (ds.parity !== null && ds.parity !== parity)) continue;
    for (const tour of ds.tours) {
      const s = tour.slots[slot];
      if (!s) continue;
      // minutes du résumé : 7 h + temps écoulé depuis le départ (sans saut au changement d'heure)
      const at = (m: number) => seven + (m - s.plannedStartMin) * MIN;
      const plan = plannedFor(s, tour.snowZones, slow);
      const nominal = nominalFor(s, tour.snowZones, slow);
      // retours décidés sur les bacs oubliés de cette tournée (le premier valable par bac), dans l'ordre ; garde
      // (comme `simulateRun`) : seulement après le passage signalé du camion sur le bac, à une minute près
      const decided = s.hazards.bins
        .map((b, i) => ({ bin: b, at: returns.find((r) => r.bin === b.id && r.at >= at(plan.passMin[i]) - RETURN_PASS_TOLERANCE_MS)?.at ?? null }))
        .filter((x): x is { bin: (typeof s.hazards.bins)[number]; at: number } => x.at !== null)
        .sort((a, b) => a.at - b.at);
      /** minutes ajoutées par les retours décidés avant l'instant `ms` */
      const added = (ms: number) => decided.filter((d) => d.at <= ms).reduce((v, d) => v + d.bin.returnMin, 0);
      const shift = (m: number) => at(m) + added(at(m)) * MIN;
      const extra = decided.reduce((v, d) => v + d.bin.returnMin, 0);
      // panne (C14) : comptée dans la fin projetée seulement à partir de son début
      const bd = plan.breakdown ? { start: at(plan.breakdown[0]), end: at(plan.breakdown[1]), minutes: plan.breakdown[1] - plan.breakdown[0] } : null;
      const unknown = bd && t < bd.start ? bd.minutes : 0;
      const lateMin = plan.endMin - unknown + extra - nominal;
      // en retard dès le départ (aléas de la semaine), au début d'une panne, ou à la décision du retour qui
      // fait passer le seuil, dans l'ordre où ils arrivent
      let lateSince: number | null = null;
      let gap = plan.endMin - (bd?.minutes ?? 0) - nominal;
      if (gap > COSTS.lateAlertMinutes) lateSince = at(s.plannedStartMin);
      const events = [...decided.map((d) => ({ at: d.at, min: d.bin.returnMin })), ...(bd ? [{ at: bd.start, min: bd.minutes }] : [])].sort((a, b) => a.at - b.at);
      for (const ev of events) {
        if (lateSince !== null) break;
        gap += ev.min;
        if (gap > COSTS.lateAlertMinutes) lateSince = ev.at;
      }
      out.push({
        id: tour.id,
        stream: ds.stream,
        crew: crewOf(tour.id),
        start: at(s.plannedStartMin),
        end: at(plan.endMin) + (extra - unknown) * MIN,
        planEnd: at(nominal),
        lateMin,
        lateSince,
        breakdown: bd,
        snowMin: nominal - s.nominalEndMin,
        dumps: plan.dumps.map(([a, b]): [number, number] => [shift(a), shift(b)]),
        bins: s.hazards.bins.map((b, i) => ({ id: b.id, street: b.street, pass: shift(plan.passMin[i]), returnAt: decided.find((d) => d.bin.id === b.id)?.at ?? null })),
      });
    }
  }
  return out;
}

/**
 * Bacs oubliés signalés à l'heure t (décision C8) : passés par le camion, sans retour planifié, et
 * leurs tournées ; `first` : le premier passage signalé de la journée (null : aucun). Une seule source
 * pour l'alerte du jour et le résumé rendu par le serveur.
 */
export function forgottenOpen(t: number, tours: readonly TourToday[]): { bins: number; tours: { id: string; bins: number }[]; first: number | null } {
  const reported = tours.flatMap((x) => x.bins.filter((bin) => t >= bin.pass).map((bin) => ({ tour: x.id, bin })));
  const byTour = new Map<string, number>();
  for (const { tour, bin } of reported) if (bin.returnAt === null) byTour.set(tour, (byTour.get(tour) ?? 0) + 1);
  const list = [...byTour].map(([id, bins]) => ({ id, bins }));
  return { bins: list.reduce((n, x) => n + x.bins, 0), tours: list, first: reported.length ? Math.min(...reported.map(({ bin }) => bin.pass)) : null };
}

/** « 1 bac oublié signalé dans 1 tournée », « 18 bacs oubliés signalés dans 11 tournées » (sans « (simulé) »). */
export function forgottenLabel(bins: number, tours: number): string {
  return `${bins} ${bins > 1 ? "bacs oubliés signalés" : "bac oublié signalé"} dans ${tours} ${tours > 1 ? "tournées" : "tournée"}`;
}

/** « 14 h 05 » d'un instant de la journée de `day` (heure locale, sans Intl : serveur et navigateur pareils). */
function clock(day: number, ms: number): string {
  // minutes depuis 7 h, ajoutées à 7 h : exact même un jour de changement d'heure (à 2 h)
  const m = Math.round((ms - atHour(day, DAY_TIMES.collecteStart)) / MIN) + 7 * 60;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/**
 * Neige de la nuit qui ralentit la collecte à l'heure t : les zones ralenties et le nombre de tournées
 * du jour qui y roulent, de 7 h à 11 h seulement ; null sinon (pas de neige, aucune tournée du jour
 * dans ces zones, hors de la plage, ou résumé pas encore chargé). L'alerte et la note du panneau
 * s'en servent toutes deux.
 */
export function snowSlowed(t: number, actions: readonly EnvAction[], resume: ResumeData | null, slow: readonly ZoneId[] | null): { zones: ZoneId[]; tours: number } | null {
  const day = dayStartOf(t);
  if (!resume || !slow?.length || t < atHour(day, DAY_TIMES.collecteStart) || t >= atHour(day, `${COSTS.snow.untilHour}:00`)) return null;
  const n = toursOn(t, actions, resume, slow).filter((x) => x.snowMin > 0).length;
  return n ? { zones: [...slow], tours: n } : null;
}

/** Alertes de la Collecte à l'heure t (voir l'en-tête) ; aucune avant 7 h ni sans résumé. */
export function collecteAlerts(t: number, actions: readonly EnvAction[], resume: ResumeData | null, slow: readonly ZoneId[] | null): Alert[] {
  const day = dayStartOf(t);
  const seven = atHour(day, DAY_TIMES.collecteStart);
  if (!resume || t < seven) return [];
  const tours = toursOn(t, actions, resume, slow);
  const out: Alert[] = [];

  if (slow?.length && t < atHour(day, `${COSTS.snow.untilHour}:00`)) {
    // la tournée la plus ralentie par la neige est mise en avant
    const slowed = tours.filter((x) => x.snowMin > 0).sort((a, b) => b.snowMin - a.snowMin);
    if (slowed.length) {
      const zones = slow.length > 1 ? `les zones ${slow.join(", ")}` : `la zone ${slow[0]}`;
      out.push({
        id: "collecte-neige",
        env: "collecte",
        severity: "info",
        title: `Neige de la nuit : collecte ralentie dans ${zones}`,
        detail: `Vitesses × 0,8 et arrêts × 1,15 jusqu'à 11 h ; ${slowed.length} ${slowed.length > 1 ? "tournées ralenties" : "tournée ralentie"}, plans ajustés (Simulation).`,
        at: seven,
        focus: { env: "collecte", kind: "tour", id: slowed[0].id },
      });
    }
  }

  for (const x of tours) {
    if (lateAt(x, t) && t < x.end) {
      out.push({
        id: `collecte-retard-${x.id}`,
        env: "collecte",
        severity: "attention",
        title: `Tournée ${x.id} en retard de ${lateMinutes(x.lateMin)} min`,
        detail: `${x.crew} · ${x.stream} : ${x.breakdown && t >= x.breakdown.start ? `panne de ${Math.round(x.breakdown.minutes)} min à ${clock(day, Math.floor(x.breakdown.start / MIN) * MIN)} ; ` : ""}fin prévue vers ${clock(day, x.end)}, plan ${clock(day, x.planEnd)} (Simulation).`,
        at: x.lateSince,
        focus: { env: "collecte", kind: "tour", id: x.id },
      });
    }
    x.dumps.slice(0, -1).forEach(([a, b], i) => {
      if (t < a || t >= b) return;
      out.push({
        id: `collecte-plein-${x.id}-${i + 1}`,
        env: "collecte",
        severity: "info",
        title: `Camion plein : ${x.crew} en route vers le site de dépôt`,
        detail: `Tournée ${x.id} (${x.stream}) : vidage jusque vers ${clock(day, b)}, puis reprise de la tournée (Simulation).`,
        at: a,
        focus: { env: "collecte", kind: "truck", id: x.id },
      });
    });
  }

  // bacs oubliés (décision C8) : une seule alerte pour la journée, du premier passage signalé à minuit ;
  // les deux comptes baissent avec les retours planifiés, l'alerte disparaît à 0 et revient si
  // l'horloge recule avant eux
  const open = forgottenOpen(t, tours);
  if (open.bins > 0) {
    const k = open.tours.length;
    const list = open.tours.slice(0, 3).map((x) => `${x.id} (${x.bins})`).join(", ") + (k > 3 ? "…" : "");
    out.push({
      id: "collecte-bacs",
      env: "collecte",
      severity: "attention",
      title: `${forgottenLabel(open.bins, k)} (simulé)`,
      detail: `${k > 1 ? "Tournées" : "Tournée"} ${list} ; signalements citoyens, retour à planifier depuis la Collecte (Simulation).`,
      at: open.first!,
      focus: { env: "collecte", kind: "report", id: "bacs" },
    });
  }
  return out;
}
