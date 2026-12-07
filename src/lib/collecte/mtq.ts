/**
 * Projection conique conforme de Lambert, version MTQ (EPSG:3798, NAD83, GRS80), celle d'Adresses
 * Québec : longitude d'origine -70°, latitude d'origine 44°, parallèles 50° et 46°, X0 800 000 m.
 * Formules de Snyder (USGS PP 1395, 15-1 à 15-11), inverse par itération sur la latitude. Module pur.
 * NAD83 et WGS84 diffèrent de moins de 2 m ici : sans effet à 5 décimales près pour la démo.
 */
const A = 6378137;
const F = 1 / 298.257222101;
const E = Math.sqrt(2 * F - F * F);
const RAD = Math.PI / 180;
const LON0 = -70 * RAD;
const X0 = 800_000;

const m = (phi: number) => Math.cos(phi) / Math.sqrt(1 - (E * Math.sin(phi)) ** 2);
const t = (phi: number) => Math.tan(Math.PI / 4 - phi / 2) / ((1 - E * Math.sin(phi)) / (1 + E * Math.sin(phi))) ** (E / 2);

const P1 = 50 * RAD;
const P2 = 46 * RAD;
const N = (Math.log(m(P1)) - Math.log(m(P2))) / (Math.log(t(P1)) - Math.log(t(P2)));
const AF = (A * m(P1)) / (N * t(P1) ** N);
const R0 = AF * t(44 * RAD) ** N;

/** [lng, lat] en degrés → [x, y] en mètres MTQ Lambert. */
export function lngLatToMtq(lng: number, lat: number): [number, number] {
  const r = AF * t(lat * RAD) ** N;
  const th = N * (lng * RAD - LON0);
  return [X0 + r * Math.sin(th), R0 - r * Math.cos(th)];
}

/** [x, y] en mètres MTQ Lambert → [lng, lat] en degrés. */
export function mtqToLngLat(x: number, y: number): [number, number] {
  const dx = x - X0;
  const dy = R0 - y;
  const r = Math.sign(N) * Math.hypot(dx, dy);
  const ts = (r / AF) ** (1 / N);
  let phi = Math.PI / 2 - 2 * Math.atan(ts);
  for (let i = 0; i < 15; i++) {
    const s = E * Math.sin(phi);
    const next = Math.PI / 2 - 2 * Math.atan(ts * ((1 - s) / (1 + s)) ** (E / 2));
    if (Math.abs(next - phi) < 1e-14) return [(Math.atan2(dx, dy) / N + LON0) / RAD, next / RAD];
    phi = next;
  }
  return [(Math.atan2(dx, dy) / N + LON0) / RAD, phi / RAD];
}
