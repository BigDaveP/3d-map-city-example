/**
 * Recherche de la barre dans les données de référence : codes de zone, adresses du rôle et matricules
 * (spec 5.4). Accents et casse repliés, tirets et apostrophes changés en espaces, des deux côtés (les
 * noms du rôle n'ont pas d'accents) ; le libellé garde l'orthographe du rôle. Module pur.
 */
import type { EnvId } from "../territoire/envs";
import { fold, type SearchHit } from "../territoire/search";
import { addressLabel, formatMatricule, type SearchIndex } from "./data";

const MAX_ZONES = 3;
const MAX_ADDRESSES = 5;
const MAX_MATRICULES = 5;
/** Caractères de rue au moins, après le numéro (un numéro seul ne cherche pas d'adresse). */
const MIN_STREET = 2;

/** Abréviations courantes d'un générique de rue, tapées à la place du mot entier. */
const ABBREV: Record<string, string> = { boul: "boulevard", bd: "boulevard", blvd: "boulevard", av: "avenue", ave: "avenue", ch: "chemin", rte: "route" };

const ZONE_RE = /^([a-z]{3})\s*-?\s*(\d+)$/i;
/** numéro, puis le reste (suffixe éventuel et rue) */
const ADDRESS_RE = /^(\d+)\s*(.*)$/;
/** reste qui commence par une lettre seule : suffixe (« 1234a forges »), ou début de la rue (« 45 l acadie ») */
const SUFFIX_RE = /^([a-z])(?:\s+(.*))?$/;

/**
 * Forme de recherche, pour l'index et la saisie : sans accents ni casse (P28), tirets, apostrophes
 * et ponctuation changés en espaces (P30 : « notre dame » trouve « Notre-Dame », « l'acadie »
 * trouve « l’Acadie »).
 */
const norm = (s: string) =>
  fold(s)
    .replace(/[-'’.,;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

interface Prepared {
  /** rue entière repliée (« rue des forges ») */
  full: string[];
  /** générique replié de chaque rue (« rue »), "" sans générique */
  generic: string[];
  /** rue repliée sans son générique (« des forges ») */
  key: string[];
  /** génériques présents dans l'index */
  generics: Set<string>;
}

const prepared = new WeakMap<SearchIndex, Prepared>();

/** Rues repliées de l'index, une fois par index : le générique est le premier mot en minuscules. */
function prepare(idx: SearchIndex): Prepared {
  let p = prepared.get(idx);
  if (p) return p;
  p = { full: [], generic: [], key: [], generics: new Set() };
  for (const s of idx.streets) {
    const full = norm(s);
    const sp = s.indexOf(" ");
    const head = sp > 0 ? s.slice(0, sp) : "";
    const generic = /^\p{Ll}/u.test(head) ? norm(head) : "";
    p.full.push(full);
    p.generic.push(generic);
    p.key.push(generic ? full.slice(generic.length + 1) : full);
    if (generic) p.generics.add(generic);
  }
  prepared.set(idx, p);
  return p;
}

const zoneText = (idx: SearchIndex, unit: number) => (idx.zone[unit] >= 0 ? `zone ${idx.zones[idx.zone[unit]]}` : "hors zone");

/** Codes de zone qui commencent par la saisie (« res1234 », « RES 1234 », « RES-12 »). */
function zoneHits(idx: SearchIndex, raw: string): SearchHit[] {
  const m = ZONE_RE.exec(raw);
  if (!m) return [];
  const prefix = `${m[1].toUpperCase()}-${m[2]}`;
  return idx.zones
    .filter((z) => z.startsWith(prefix))
    .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_ZONES)
    .map((code) => ({ label: code, kind: "Zone (règlement de zonage)", focus: { env: "zonage", kind: "zone", id: code } }));
}

/**
 * Adresses du rôle : le numéro exact, le suffixe s'il est tapé, la rue en sous-chaîne sans son
 * générique. Le générique tapé (ou son abréviation), s'il est celui de la rue, la fait passer devant.
 * Une lettre seule après le numéro est lue d'abord comme suffixe, puis comme début d'un mot de la
 * rue. Une adresse partagée par plusieurs unités (copropriété) donne un résultat : la première unité.
 */
function addressHits(idx: SearchIndex, q: string, env: EnvId | null): SearchHit[] {
  const m = ADDRESS_RE.exec(q);
  if (!m) return [];
  const num = Number(m[1]);
  const sm = SUFFIX_RE.exec(m[2]);
  const readings: { suffix: string; rest: string }[] = sm ? [{ suffix: sm[1], rest: sm[2] ?? "" }, { suffix: "", rest: m[2] }] : [{ suffix: "", rest: m[2] }];
  const p = prepare(idx);

  const found = new Map<string, { unit: number; s: number; suf: string; rank: number }>();
  readings.forEach(({ suffix, rest }, reading) => {
    const words = rest.split(" ").filter(Boolean);
    const first = words[0] ? (ABBREV[words[0]] ?? words[0]) : "";
    const typedGeneric = p.generics.has(first) ? first : "";
    const street = (typedGeneric ? words.slice(1) : words).join(" ");
    if (street.length < MIN_STREET) return;
    for (const [unit, s, n, suf] of idx.addr) {
      if (n !== num || (suffix && fold(suf) !== suffix) || !p.key[s].includes(street)) continue;
      // relue comme début de rue, la lettre seule doit commencer un mot (« 13129a gabelle » ne trouve
      // pas « de la gabelle ») ; la première lecture garde la sous-chaîne
      if (reading > 0 && !` ${p.key[s]}`.includes(` ${street}`)) continue;
      const k = `${s}|${suf}`;
      if (found.has(k)) continue; // les unités sont dans l'ordre des matricules : la première reste
      // la première lecture d'abord ; dans une lecture, le générique tapé, s'il est celui de la rue
      found.set(k, { unit, s, suf, rank: 2 * reading + (typedGeneric && typedGeneric !== p.generic[s] ? 1 : 0) });
    }
  });
  return [...found.values()]
    .sort((a, b) => a.rank - b.rank || (p.full[a.s] < p.full[b.s] ? -1 : p.full[a.s] > p.full[b.s] ? 1 : 0) || (a.suf < b.suf ? -1 : a.suf > b.suf ? 1 : 0))
    .slice(0, MAX_ADDRESSES)
    .map(({ unit, s, suf }) => {
      const label = addressLabel(num, suf, idx.streets[s]);
      // l'adresse choisie suit le focus : une unité peut en avoir plusieurs au rôle (P37)
      return {
        label,
        kind: `Adresse · ${zoneText(idx, unit)}`,
        focus: env === "zonage" ? { env: "zonage", kind: "address", id: idx.mat[unit], label } : { env: "evaluation", kind: "unit", id: idx.mat[unit], label },
      };
    });
}

/** Matricules qui commencent par les chiffres tapés (4 au moins ; espaces et tirets ignorés). */
function matriculeHits(idx: SearchIndex, raw: string): SearchHit[] {
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^\d{4,}$/.test(digits)) return [];
  const out: SearchHit[] = [];
  for (let u = 0; u < idx.mat.length && out.length < MAX_MATRICULES; u++)
    if (idx.mat[u].startsWith(digits)) out.push({ label: formatMatricule(idx.mat[u]), kind: `Matricule · ${zoneText(idx, u)}`, focus: { env: "evaluation", kind: "unit", id: idx.mat[u] } });
  return out;
}

/**
 * Résultats de la saisie `raw` dans l'environnement courant `env` : au plus 3 zones, 5 adresses et
 * 5 matricules, dans cet ordre. Une adresse mène à sa zone dans le Zonage, à son unité ailleurs.
 */
export function refHits(idx: SearchIndex, raw: string, env: EnvId | null): SearchHit[] {
  const t = raw.trim();
  if (!t) return [];
  return [...zoneHits(idx, t), ...addressHits(idx, norm(t), env), ...matriculeHits(idx, t)];
}
