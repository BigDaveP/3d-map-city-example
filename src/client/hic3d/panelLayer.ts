/**
 * Custom layer MapLibre (mode « 3d ») qui dessine les panneaux HTML capturés.
 *
 * Elle partage le contexte GL et le buffer de profondeur de MapLibre : les bâtiments
 * (fill-extrusion) dessinés avant elle masquent les panneaux placés derrière.
 * À chaque image :
 *  1. calcule le placement de chaque panneau (face caméra ou façade, ou placement libre `place`) ;
 *  2. met à jour la géométrie de hit testing (updateElementGeometry, matrice projective, px CSS) ;
 *  3. dessine ombres au sol, panneaux (test de profondeur, brouillard, transition), panneau focalisé
 *     « en rayons X » (sans test de profondeur) ;
 *  4. lance les requêtes d'occlusion : une par panneau (visible ou non) et une sur le pixel sous
 *     le curseur quand on la demande (hit testing avec occlusion).
 *
 * Suivi d'un objet en mouvement (surface `moving` avec `anchorAt`, lue par `spec`) : l'ancre est
 * relue à chaque image (`anchorAt(Date.now())`). Tant qu'une surface montée est `moving`, la couche
 * guette à chaque image d'animation (`requestAnimationFrame`, sans dessiner) la position à l'écran de
 * chaque objet suivi, et ne redemande une image à la carte que lorsque l'un d'eux s'est déplacé d'au
 * moins `MOVE_PX` (0,5 px CSS) depuis son dernier dessin, ou est apparu ou a disparu (RULES.md, règle
 * 6 : rendu à la demande) ; plus de surface mobile (ou couche retirée) : plus de guet ni de redessin.
 * Seul le placement change à chaque image ; le HTML n'est recapturé qu'au plus toutes les 2 s
 * (`recaptureDue`, appliqué par l'hôte).
 */
import type { CustomLayerInterface, Map as MlMap } from "maplibre-gl";
import { metersPerPixel, modelMatrix, mul, PanelProjection, type PanelPlacement, placePanel, viewportMatrix } from "./geometry";

type ML = typeof import("maplibre-gl");

export interface PanelGpu {
  key: string;
  el: HTMLElement | null;
  w: number;
  h: number;
  tex: WebGLTexture | null;
  /** taille allouée de la texture (texels) */
  tw: number;
  th: number;
  /** ouverture du panneau (performance.now) : base de la transition */
  openedAt: number;
  proj: PanelProjection | null;
  model: Float64Array | null;
  /** résultat de la dernière requête d'occlusion du panneau entier */
  visible: boolean | null;
  query: WebGLQuery | null;
  /** latence à émettre au prochain dessin (instant de réception de la donnée) */
  pendingLatency: number;
}

export type LngLat = [number, number];

/** Ce que la couche lit d'une surface pour la suivre (sous-ensemble de `SurfaceSpec`). */
export interface FollowSpec {
  /**
   * La surface bouge seule : tant qu'elle est montée, la carte est redessinée dès que son objet s'est
   * déplacé d'au moins `MOVE_PX` à l'écran, son verdict d'occlusion sous le curseur expire après
   * 400 ms et son HTML n'est pas recapturé plus d'une fois toutes les 2 s.
   */
  moving?: boolean;
  /**
   * Avec `moving` : position [lng, lat] de l'objet suivi à l'instant `now`, en ms de l'horloge murale
   * (`Date.now()`, la même pour toutes les surfaces d'une image) ; l'appelant la convertit dans sa
   * propre horloge (`simNow(now)`, horloge de relecture…). Lue à chaque image ; null = objet absent :
   * surface ni dessinée ni cliquable.
   */
  anchorAt?(now: number): LngLat | null;
}

/** Déplacement minimal à l'écran (px CSS) d'un objet suivi qui justifie une nouvelle image. */
export const MOVE_PX = 0.5;

/** Au plus une capture du HTML d'une surface mobile toutes les 2 s (RULES.md, comme `THROTTLE_MS`). */
export const RECAPTURE_MS = 2000;

/**
 * Ancre [lng, lat] d'une surface à l'instant `now` (`Date.now()`) : `anchorAt(now)` pour une surface
 * qui suit un objet (`moving` et `anchorAt`), l'ancre statique `fixed` sinon.
 */
export function nextAnchor(spec: FollowSpec | undefined, now: number, fixed: LngLat | null = null): LngLat | null {
  return spec?.moving && spec.anchorAt ? spec.anchorAt(now) : fixed;
}

/**
 * Le HTML de la surface peut-il être recapturé à `now` (performance.now), sa dernière capture datant
 * de `last` ? Toujours pour une surface fixe (sa cadence est tenue par l'appelant, `useThrottled`) ou
 * jamais capturée ; pour une surface mobile, pas avant 2 s après la précédente.
 */
export function recaptureDue(spec: FollowSpec | undefined, last: number | undefined, now: number): boolean {
  return !spec?.moving || last === undefined || now - last >= RECAPTURE_MS;
}

/** Géométrie de hit testing d'une surface sans placement : loin hors du canvas. */
const PARKED = [1, 0, 0, 1, -1e5, -1e5];

export interface PanelAnchor {
  lng: number;
  lat: number;
  lift: number;
  facade: number;
}

export interface PixelRequest {
  key: string;
  x: number;
  y: number;
  issuedAt: number;
  query?: WebGLQuery;
  resolve(visible: boolean, ms: number): void;
}

/** Caméra de l'image en cours, pour `place`. */
export interface PlaceContext {
  bearing: number;
  pitch: number;
  zoom: number;
  /** position courante d'une surface suivie */
  at?: LngLat;
  /**
   * Point Mercator (x, y, z) -> écran (px CSS du canvas) avec la matrice de cette image ; null derrière
   * la caméra. Pour mesurer à l'écran une surface placée (empilement, recouvrements).
   */
  screen(m: readonly [number, number, number]): [number, number] | null;
}

export interface PanelLayerOptions {
  /** ancre d'un panneau ; sert aussi à l'ombre au sol (sans ancre : pas d'ombre) */
  anchor?(key: string): PanelAnchor | null;
  orientation?(): "billboard" | "facade";
  /**
   * Placement libre (Mercator, par px CSS) : s'il est fourni, il remplace `anchor` + `orientation`
   * pour le placement ; `null` = surface non dessinée à cette image.
   */
  place?(key: string, ctx: PlaceContext): PanelPlacement | null;
  /**
   * Spécification courante d'une surface (suivi d'un objet en mouvement). Pour une surface suivie,
   * `place` reçoit sa position courante dans `at` ; avec `anchor`, la position remplace `lng`/`lat`
   * de l'ancre (hauteur et façade gardées ; 0 sans ancre).
   */
  spec?(key: string): FollowSpec | undefined;
  effects(): { fog: boolean; shadow: boolean; transition: "dissolve" | "sweep" | "none"; transitionMs: number };
  /**
   * Opacité (0..1) des parties d'une surface cachées par des bâtiments : 0 (défaut) = invisibles.
   * Les bâtiments étant translucides, un marquage au sol peut transparaître comme le fond de carte
   * qu'ils laissent voir. Seulement l'image : le hit testing reste bloqué là où la surface est cachée.
   */
  ghost?(key: string): number;
  /** clé du panneau qui a le focus clavier (dessiné au travers des bâtiments) */
  focused?(): string | null;
  setGeometry(el: HTMLElement, m: DOMMatrix): void;
  onRender(ms: number, latencies: { key: string; ms: number }[]): void;
}

const VS = `#version 300 es
layout(location=0) in vec2 a;
uniform mat4 u_mvp; uniform vec2 u_size;           // u_mvp = projection × modèle, calculé en Float64
out vec2 v_uv; out float v_w;
void main() {
  v_uv = a;
  gl_Position = u_mvp * vec4(a * u_size, 0.0, 1.0);
  v_w = gl_Position.w;
}`;
const FS = `#version 300 es
precision highp float;
in vec2 v_uv; in float v_w; out vec4 o;
uniform sampler2D u_tex; uniform vec2 u_uvMax;
uniform float u_t; uniform int u_trans;           // transition : 0 aucune, 1 dissolution, 2 balayage
uniform int u_fogOn; uniform vec2 u_fog; uniform vec3 u_fogColor;
uniform float u_xray; uniform int u_shadow; uniform float u_alpha;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 c = texture(u_tex, v_uv * u_uvMax);
  if (c.a < 0.5) discard;                         // coins arrondis
  if (u_shadow == 1) { o = vec4(0.0, 0.0, 0.0, 0.28); return; }
  float edge = 0.0;
  if (u_trans == 1 && u_t < 1.0) {                // dissolution par cellules
    float n = hash(floor(v_uv * vec2(46.0, 34.0)));
    if (n > u_t) discard;
    edge = smoothstep(u_t - 0.08, u_t, n);
  } else if (u_trans == 2 && u_t < 1.0) {         // balayage de haut en bas
    if (v_uv.y > u_t) discard;
    edge = smoothstep(u_t - 0.04, u_t, v_uv.y);
  }
  vec3 col = c.rgb + edge * vec3(0.2, 0.45, 1.0);
  if (u_fogOn == 1) col = mix(col, u_fogColor, 0.75 * smoothstep(u_fog.x, u_fog.y, v_w));
  if (u_xray > 0.5) {                             // focus au travers des bâtiments : liseré bleu
    vec2 d = min(v_uv, 1.0 - v_uv);
    if (min(d.x, d.y * 0.75) < 0.012) col = vec3(0.11, 0.37, 0.82);
  }
  o = vec4(col, u_alpha);
}`;

function compile(gl: WebGL2RenderingContext) {
  const mk = (t: number, s: string) => {
    const sh = gl.createShader(t)!;
    gl.shaderSource(sh, s);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
    return sh;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, mk(gl.VERTEX_SHADER, VS));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
  // les shaders liés suivent le programme (libérés avec lui)
  for (const sh of gl.getAttachedShaders(p) ?? []) gl.deleteShader(sh);
  return p;
}

export const TRANSITION_MS = 700;

/**
 * Matrice élément (px CSS) -> clip : projection × modèle, multipliée en Float64 sur le CPU puis
 * envoyée en Float32. Multipliées dans le shader (Float32), les deux matrices perdaient des mètres
 * de profondeur (modèle en Mercator ~0,3 à ~1 m près, projection en unités du monde) : un
 * marquage au sol passait devant les toits bas.
 */
function clipFrom(mvp: ArrayLike<number>, model: ArrayLike<number>): Float32Array {
  return new Float32Array(mul(mvp, model));
}

export class PanelLayer implements CustomLayerInterface {
  id = "hic-panels";
  type = "custom" as const;
  renderingMode = "3d" as const;
  panels = new Map<string, PanelGpu>();
  pixelRequests: PixelRequest[] = [];
  drawn = 0;
  private map!: MlMap;
  private mvp: ArrayLike<number> = new Float64Array(16);
  private gl!: WebGL2RenderingContext;
  private prog!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private quad!: WebGLBuffer;
  private u = new Map<string, WebGLUniformLocation | null>();
  /** position à l'écran (px CSS) de l'objet suivi de chaque surface mobile à son dernier dessin ; null : absent */
  private drawnAt = new Map<string, [number, number] | null>();
  /** guet en cours (requestAnimationFrame) ; 0 : aucun */
  private watch = 0;
  private removed = false;
  constructor(private ml: ML, private opt: PanelLayerOptions) {
    if (!opt.place && !opt.anchor) throw new Error("PanelLayer : `place` ou `anchor` requis");
  }

  onAdd(map: MlMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.gl = gl;
    this.prog = compile(gl);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const b = (this.quad = gl.createBuffer()!);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  onRemove(_map: MlMap, gl: WebGL2RenderingContext) {
    this.removed = true;
    cancelAnimationFrame(this.watch);
    this.watch = 0;
    this.drawnAt.clear();
    for (const p of this.panels.values()) {
      if (p.tex) gl.deleteTexture(p.tex);
      if (p.query) gl.deleteQuery(p.query);
    }
    this.panels.clear();
    // la carte survit à la couche (changement d'environnement ou de mode) : rien ne doit rester
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    gl.deleteProgram(this.prog);
  }

  /** Ancre courante d'une surface (à `now`, `Date.now()`, pour une surface qui suit un objet). */
  anchorOf(key: string, now = Date.now()): PanelAnchor | null {
    const base = this.opt.anchor?.(key) ?? null;
    const spec = this.opt.spec?.(key);
    if (!(spec?.moving && spec.anchorAt)) return base;
    const at = nextAnchor(spec, now);
    return at ? { lng: at[0], lat: at[1], lift: base?.lift ?? 0, facade: base?.facade ?? 0 } : null;
  }

  /** Une surface montée bouge seule : la couche guette ses déplacements (`wake`). */
  moving(): boolean {
    const spec = this.opt.spec;
    if (!spec) return false;
    for (const k of this.panels.keys()) if (spec(k)?.moving) return true;
    return false;
  }

  /**
   * Position à l'écran (px CSS) de l'objet que suit la surface `key` à `wall` ; null : absent ;
   * undefined : inconnue (surface `moving` sans `anchorAt` ni ancre), donc à redessiner à chaque image.
   */
  private screenOf(key: string, spec: FollowSpec, wall: number): [number, number] | null | undefined {
    const at = spec.anchorAt ? nextAnchor(spec, wall) : (() => {
      const a = this.opt.anchor?.(key);
      return a ? ([a.lng, a.lat] as LngLat) : undefined;
    })();
    if (at === undefined) return undefined;
    if (!at) return null;
    const q = this.map.project(at);
    return [q.x, q.y];
  }

  /** Note la position à l'écran des objets suivis, telle qu'elle vient d'être dessinée. */
  noteDrawn(wall: number): void {
    const spec = this.opt.spec;
    this.drawnAt.clear();
    if (!spec) return;
    for (const k of this.panels.keys()) {
      const s = spec(k);
      if (!s?.moving) continue;
      const q = this.screenOf(k, s, wall);
      if (q !== undefined) this.drawnAt.set(k, q);
    }
  }

  /**
   * Faut-il une image de plus ? Oui si un objet suivi s'est déplacé d'au moins `MOVE_PX` à l'écran
   * depuis son dernier dessin, est apparu ou a disparu, ou n'a jamais été dessiné.
   */
  needsFrame(wall = Date.now()): boolean {
    const spec = this.opt.spec;
    if (!spec) return false;
    for (const k of this.panels.keys()) {
      const s = spec(k);
      if (!s?.moving) continue;
      if (!this.drawnAt.has(k)) return true;
      const a = this.drawnAt.get(k)!;
      const b = this.screenOf(k, s, wall);
      if (b === undefined) return true;
      if (!a || !b) {
        if (a !== b) return true;
        continue;
      }
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= MOVE_PX) return true;
    }
    return false;
  }

  /**
   * Guette les objets suivis (une lecture par image d'animation, sans dessiner) tant qu'une surface est
   * mobile ; redemande une image à la carte dès qu'il le faut (`needsFrame`). Le dessin suivant relance
   * le guet. Appelée par la couche après chaque dessin et par l'hôte quand ses surfaces changent.
   */
  wake(): void {
    if (this.watch || this.removed || !this.map) return;
    const tick = () => {
      this.watch = 0;
      if (this.removed || !this.moving()) return;
      if (this.needsFrame()) this.map.triggerRepaint();
      else this.watch = requestAnimationFrame(tick);
    };
    this.watch = requestAnimationFrame(tick);
  }

  private loc(name: string) {
    if (!this.u.has(name)) this.u.set(name, this.gl.getUniformLocation(this.prog, name));
    return this.u.get(name)!;
  }

  render(gl: WebGL2RenderingContext, o: { defaultProjectionData: { mainMatrix: ArrayLike<number> } }) {
    const t0 = performance.now();
    const ml = this.ml;
    const map = this.map;
    const mvp = o.defaultProjectionData.mainMatrix;
    this.mvp = mvp;
    const canvas = map.getCanvas();
    const vp = viewportMatrix(canvas.clientWidth, canvas.clientHeight);
    const screenFromWorld = mul(vp, mvp);
    const screen = (m: readonly [number, number, number]): [number, number] | null => {
      const M = screenFromWorld;
      const w = M[3] * m[0] + M[7] * m[1] + M[11] * m[2] + M[15];
      if (w <= 1e-9) return null;
      return [(M[0] * m[0] + M[4] * m[1] + M[8] * m[2] + M[12]) / w, (M[1] * m[0] + M[5] * m[1] + M[9] * m[2] + M[13]) / w];
    };
    const center = map.getCenter();
    const mPerPx = 0.8 * metersPerPixel(center.lat, map.getZoom());
    const bearing = map.getBearing();
    const pitch = map.getPitch();
    const zoom = map.getZoom();
    const place = this.opt.place;
    const orientation = this.opt.orientation?.() ?? "billboard";
    const fx = this.opt.effects();
    const focused = this.opt.focused?.() ?? null;
    const now = performance.now();
    // horloge murale des objets suivis : un seul instant pour toutes les surfaces de l'image
    const wall = Date.now();
    const latencies: { key: string; ms: number }[] = [];
    // brouillard : distance (w de clip) du centre de la vue comme référence
    const c = ml.MercatorCoordinate.fromLngLat(center, 0);
    const cw = mvp[3] * c.x + mvp[7] * c.y + mvp[11] * c.z + mvp[15];

    // 1-2. placement et géométrie de hit testing
    const ready: PanelGpu[] = [];
    for (const p of this.panels.values()) {
      const spec = this.opt.spec?.(p.key);
      const follow = !!(spec?.moving && spec.anchorAt);
      let placement: PanelPlacement | null = null;
      if (place) {
        if (p.el && !follow) placement = place(p.key, { bearing, pitch, zoom, screen });
        else if (p.el) {
          const at = nextAnchor(spec, wall);
          placement = at ? place(p.key, { bearing, pitch, zoom, at, screen }) : null;
        }
      } else {
        const a = this.anchorOf(p.key, wall);
        if (a && p.el) {
          const m = ml.MercatorCoordinate.fromLngLat([a.lng, a.lat], 0);
          placement = placePanel(m, p.w, p.h, m.meterInMercatorCoordinateUnits(), mPerPx, a.lift, orientation, bearing, pitch, a.facade);
        }
      }
      // élément déjà retiré du canvas (démontage de l'hôte, avant le nettoyage de la couche) :
      // updateElementGeometry lèverait une exception pendant le rendu
      if (!p.el?.isConnected) continue;
      if (!placement) {
        // objet suivi absent : ni dessinée, ni trouvée sous le curseur, ni cliquable (géométrie de hit
        // testing hors du canvas) jusqu'à son retour
        if (follow) {
          p.proj = null;
          p.model = null;
          this.opt.setGeometry(p.el, new DOMMatrix(PARKED));
        }
        continue;
      }
      p.model = modelMatrix(placement);
      p.proj = new PanelProjection(mul(screenFromWorld, p.model));
      this.opt.setGeometry(p.el, DOMMatrix.fromFloat64Array(p.proj.m as Float64Array<ArrayBuffer>));
      if (p.tex) ready.push(p);
    }

    gl.useProgram(this.prog);
    gl.uniform1i(this.loc("u_tex"), 0);
    gl.uniform1i(this.loc("u_fogOn"), fx.fog ? 1 : 0);
    gl.uniform2f(this.loc("u_fog"), cw * 1.15, cw * 2.6);
    gl.uniform3f(this.loc("u_fogColor"), 0.93, 0.94, 0.95);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    const draw = (p: PanelGpu, model: ArrayLike<number>) => {
      gl.uniformMatrix4fv(this.loc("u_mvp"), false, clipFrom(mvp, model));
      gl.uniform2f(this.loc("u_size"), p.w, p.h);
      gl.uniform2f(this.loc("u_uvMax"), Math.min(1, (p.w * this.scale()) / p.tw), Math.min(1, (p.h * this.scale()) / p.th));
      gl.bindTexture(gl.TEXTURE_2D, p.tex);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    // 3a. ombres au sol (projection oblique du panneau sur le sol, sous l'ancre)
    if (fx.shadow) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniform1i(this.loc("u_shadow"), 1);
      gl.uniform1i(this.loc("u_trans"), 0);
      gl.uniform1f(this.loc("u_xray"), 0);
      for (const p of ready) {
        const a = this.anchorOf(p.key, wall);
        if (!a) continue;
        const g = ml.MercatorCoordinate.fromLngLat([a.lng, a.lat], 0.3).z;
        // ombre : x' = x + 0.45 (z - g), y' = y + 0.3 (z - g), z' = g
        const S = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0.45, 0.3, 0, 0, -0.45 * g, -0.3 * g, g, 1]);
        draw(p, mul(S, p.model!));
      }
    }

    // 3a bis. parties cachées des surfaces « fantômes » : seulement là où un bâtiment est devant
    // (GREATER), en fondu, sans écrire la profondeur ; avant les panneaux, qui les recouvrent
    gl.uniform1i(this.loc("u_shadow"), 0);
    gl.uniform1f(this.loc("u_xray"), 0);
    gl.uniform1f(this.loc("u_alpha"), 1);
    const ghost = this.opt.ghost;
    if (ghost) {
      gl.enable(gl.BLEND);
      // alpha du tampon inchangé : le canvas reste opaque
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.depthMask(false);
      gl.depthFunc(gl.GREATER);
      gl.uniform1i(this.loc("u_trans"), 0);
      for (const p of ready) {
        const a = ghost(p.key);
        if (a <= 0 || now - p.openedAt < fx.transitionMs) continue;
        gl.uniform1f(this.loc("u_alpha"), a);
        draw(p, p.model!);
      }
      gl.uniform1f(this.loc("u_alpha"), 1);
      gl.depthFunc(gl.LEQUAL);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    // 3b. panneaux, avec test de profondeur et requête d'occlusion par panneau
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    let drawn = 0;
    for (const p of ready) {
      const t = Math.min(1, (now - p.openedAt) / fx.transitionMs);
      gl.uniform1i(this.loc("u_trans"), fx.transition === "dissolve" ? 1 : fx.transition === "sweep" ? 2 : 0);
      gl.uniform1f(this.loc("u_t"), t);
      // résultat de la requête précédente (disponible une image plus tard au plus tôt)
      if (p.query && gl.getQueryParameter(p.query, gl.QUERY_RESULT_AVAILABLE)) {
        p.visible = !!gl.getQueryParameter(p.query, gl.QUERY_RESULT);
        gl.deleteQuery(p.query);
        p.query = null;
      }
      const q = p.query ? null : gl.createQuery();
      if (q) gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, q);
      draw(p, p.model!);
      if (q) {
        gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
        p.query = q;
      }
      drawn++;
      if (p.pendingLatency) {
        latencies.push({ key: p.key, ms: now - p.pendingLatency });
        p.pendingLatency = 0;
      }
    }
    this.drawn = drawn;

    // 3c. panneau focalisé au travers des bâtiments (rayons X)
    const f = focused ? this.panels.get(focused) : undefined;
    if (f?.tex && f.model) {
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1i(this.loc("u_trans"), 0);
      gl.uniform1f(this.loc("u_xray"), 1);
      gl.uniform1i(this.loc("u_fogOn"), 0);
      draw(f, f.model);
      gl.enable(gl.DEPTH_TEST);
    }

    // 4. requêtes d'occlusion sur un pixel (hit testing) : un seul pixel, ni couleur ni profondeur écrites
    this.pixelQueries(gl, now);

    gl.bindVertexArray(null);
    // transition ou requête d'occlusion en cours : une image de plus ; surface qui bouge seule : une
    // image de plus seulement quand son objet s'est assez déplacé à l'écran (guet)
    const anim = ready.some((p) => now - p.openedAt < fx.transitionMs) || this.pixelRequests.length > 0;
    this.noteDrawn(wall);
    this.opt.onRender(performance.now() - t0, latencies);
    if (anim) map.triggerRepaint();
    else if (this.moving()) this.wake();
  }

  private scale() {
    const c = this.map.getCanvas();
    return c.clientWidth ? c.width / c.clientWidth : 1;
  }

  private pixelQueries(gl: WebGL2RenderingContext, now: number) {
    if (!this.pixelRequests.length) return;
    const canvas = this.map.getCanvas();
    const s = this.scale();
    const keep: PixelRequest[] = [];
    for (const r of this.pixelRequests) {
      if (r.query) {
        if (gl.getQueryParameter(r.query, gl.QUERY_RESULT_AVAILABLE)) {
          const visible = !!gl.getQueryParameter(r.query, gl.QUERY_RESULT);
          gl.deleteQuery(r.query);
          r.resolve(visible, now - r.issuedAt);
        } else keep.push(r);
        continue;
      }
      const p = this.panels.get(r.key);
      if (!p?.tex || !p.model) {
        r.resolve(false, now - r.issuedAt);
        continue;
      }
      r.query = gl.createQuery()!;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(r.x * s), Math.floor(canvas.height - r.y * s) - 1, 1, 1);
      gl.colorMask(false, false, false, false);
      gl.depthMask(false);
      gl.enable(gl.DEPTH_TEST);
      gl.uniform1i(this.loc("u_trans"), 0);
      gl.uniform1i(this.loc("u_shadow"), 0);
      gl.uniformMatrix4fv(this.loc("u_mvp"), false, clipFrom(this.mvp, p.model));
      gl.uniform2f(this.loc("u_size"), p.w, p.h);
      gl.bindTexture(gl.TEXTURE_2D, p.tex);
      gl.beginQuery(gl.ANY_SAMPLES_PASSED, r.query);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.endQuery(gl.ANY_SAMPLES_PASSED);
      gl.colorMask(true, true, true, true);
      gl.depthMask(true);
      gl.disable(gl.SCISSOR_TEST);
      keep.push(r);
    }
    this.pixelRequests = keep;
  }
}
