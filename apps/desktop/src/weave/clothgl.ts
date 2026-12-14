import { drawdown, REPEAT, type Draft } from './draft';

/** One small WebGL context draws every piece of cloth in the interface and copies it into 2D canvases.
 *  Browsers limit how many WebGL contexts can exist, and this keeps GPU memory use tiny. */

const VERT = `#version 300 es
out vec2 uv; void main(){ vec2 v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; uv = v * .5 + .5; uv.y = 1. - uv.y; gl_Position = vec4(v, 0., 1.); }`;

export const CLOTH_GLSL = `
uniform sampler2D uImg, uDraft;
uniform vec2 uFit;        // cover scale for the picture
uniform vec4 uWarp, uWeft; // thread colours; alpha = how much they tint the picture
uniform float uFray;
float over(vec2 c){ return texture(uDraft, (mod(c, ${REPEAT}.) + .5) / ${REPEAT}.).r; }
vec3 pic(vec2 p){ return texture(uImg, (p - .5) * uFit + .5).rgb; }
float solid(vec2 p){ return texture(uImg, (p - .5) * uFit + .5).a; }          // 0 where a cut-out is empty
// cloth at a given thread count. rgb = colour, a = coverage
vec4 cloth(vec2 p, vec2 count){
  vec2 g = p * count, c = floor(g), f = fract(g);
  float o = over(c);
  vec2 side = o > .5 ? vec2(f.x, f.y) : vec2(f.y, f.x);          // x: across the thread, y: along it
  vec2 along = o > .5 ? vec2(0., 1.) : vec2(1., 0.);
  float prev = over(c - along), next = over(c + along);
  float dip = (abs(prev - o) > .5 ? smoothstep(.42, 0., side.y) : 0.) + (abs(next - o) > .5 ? smoothstep(.58, 1., side.y) : 0.);
  float d = abs(side.x - .5) * 2.;
  float body = sqrt(max(0., 1. - d * d));
  float ply = .5 + .5 * sin((side.x * 1.1 + (o > .5 ? g.y : g.x)) * 12.566);
  float light = mix(.5, 1.14, body) * mix(1., .62, dip) * mix(.95, 1.05, ply);
  vec3 base = pic((c + .5) / count);
  vec4 t = o > .5 ? uWarp : uWeft;
  return vec4(mix(base, t.rgb, t.a) * light * (o > .5 ? 1.03 : .97), smoothstep(1., .86, d));
}`;

const FRAG = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 uv; out vec4 o;
uniform vec2 uRes, uA, uB; uniform float uFront, uReal, uBare, uShuttle, uRow; uniform vec3 uDye;
${CLOTH_GLSL}
float hash(float n){ return fract(sin(n * 127.1) * 43758.5453); }
void main(){
  bool woven = uv.y < uFront || (uRow > 0. && uv.y < uFront + uRow && uv.x < uShuttle);
  vec2 count = woven ? uB : uA;
  vec4 c = vec4(0.);
  if (count.x > 0.) {
    c = cloth(uv, count);
    vec2 px = uRes / count;                               // below about 3 px a thread cannot be seen: show the picture
    float fine = smoothstep(4.2, 1.8, min(px.x, px.y));
    c = mix(c, vec4(pic(uv), 1.), max(fine, uReal));
  }
  // bare warp threads where nothing is woven yet
  float lane = uv.x * uBare, d = abs(fract(lane) - .5) * 2.;
  float thread = smoothstep(.34, .2, d) * (.5 + .5 * sqrt(max(0., 1. - d * d * 8.)));
  vec4 bare = vec4(uWarp.rgb * (.75 + .25 * hash(floor(lane))), thread * .8);
  o = mix(bare, c, count.x > 0. ? c.a : 0.);
  if (count.x > 0.) o = vec4(mix(uWarp.rgb * .22, c.rgb, c.a), solid(uv));
  // the row being woven now
  float e = abs(uv.y - uFront) * uRes.y;
  if (uRow > 0. && uShuttle >= 0.) {                       // frame by frame or tile by tile: mark the edge
    if (uv.y >= uFront && uv.y < uFront + uRow && abs(uv.x - uShuttle) * uRes.x < 1.6) o = vec4(uDye, 1.);
  } else if (uShuttle >= 0.) {
    float row = smoothstep(2.2, 1., e), done = step(uv.x, uShuttle);
    o = mix(o, vec4(uDye, 1.), row * done);
    vec2 q = (uv - vec2(uShuttle, uFront)) * uRes; float s = length(q / vec2(13., 3.6));
    o = mix(o, vec4(uDye, 1.), smoothstep(1.1, .9, s));
  }
  o.rgb *= o.a;
}`;

type Src = TexImageSource;
export interface ClothOptions {
  image?: Src | null;
  /** threads across and down, before and after the current row */
  from?: number; to: number;
  /** 0..1 how far the new threads have been woven, top to bottom */
  front?: number;
  /** 0..1 shuttle position on the current row, or -1 for none */
  shuttle?: number;
  /** height of one row of frames or tiles, 0 for thread by thread */
  row?: number;
  /** 0..1 dissolve from cloth to the real picture */
  real?: number;
  warp: [number, number, number, number]; weft: [number, number, number, number]; dye: [number, number, number];
}

class ClothRenderer {
  private c = document.createElement('canvas');
  private gl: WebGL2RenderingContext | null;
  private prog!: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private tex = new WeakMap<object, { t: WebGLTexture; w: number; h: number }>();
  private white!: WebGLTexture;
  private draftTex!: WebGLTexture;
  readonly ok: boolean;

  constructor() {
    this.gl = this.c.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, powerPreference: 'low-power' });
    this.ok = Boolean(this.gl) && this.setup();
    this.c.addEventListener('webglcontextrestored', () => this.setup());
    this.c.addEventListener('webglcontextlost', (e) => e.preventDefault());
  }

  private setup(): boolean {
    const gl = this.gl!;
    const make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); } return s; };
    const p = gl.createProgram()!; gl.attachShader(p, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return false;
    this.prog = p; gl.useProgram(p);
    for (const n of ['uImg', 'uDraft', 'uFit', 'uWarp', 'uWeft', 'uRes', 'uA', 'uB', 'uFront', 'uReal', 'uBare', 'uShuttle', 'uDye', 'uRow']) this.u[n] = gl.getUniformLocation(p, n);
    this.tex = new WeakMap();
    this.white = this.texture(new Uint8Array([200, 200, 200, 255]), 1, 1, gl.LINEAR);
    this.draftTex = this.texture(new Uint8Array(REPEAT * REPEAT * 4).fill(255), REPEAT, REPEAT, gl.NEAREST);
    return true;
  }

  private texture(data: Uint8Array, w: number, h: number, filter: number) {
    const gl = this.gl!, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  setDraft(d: Draft) {
    if (!this.ok) return;
    const gl = this.gl!, g = drawdown(d), px = new Uint8Array(REPEAT * REPEAT * 4);
    g.forEach((v, i) => px.fill(v ? 255 : 0, i * 4, i * 4 + 4));
    gl.bindTexture(gl.TEXTURE_2D, this.draftTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, REPEAT, REPEAT, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }

  private imageTexture(img: Src) {
    const gl = this.gl!, key = img as object, hit = this.tex.get(key), live = img instanceof HTMLVideoElement;
    if (hit && !live) return hit;
    const w = img instanceof HTMLImageElement ? img.naturalWidth : img instanceof HTMLVideoElement ? img.videoWidth : (img as HTMLCanvasElement).width;
    const h = img instanceof HTMLImageElement ? img.naturalHeight : img instanceof HTMLVideoElement ? img.videoHeight : (img as HTMLCanvasElement).height;
    if (!w || !h) return null;
    const t = hit?.t ?? gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const rec = { t, w, h }; this.tex.set(key, rec); return rec;
  }

  draw(target: HTMLCanvasElement, o: ClothOptions) {
    const ctx = target.getContext('2d'); if (!ctx) return;
    const w = target.width, h = target.height; if (!w || !h) return;
    if (!this.ok || this.gl!.isContextLost()) { if (o.image) ctx.drawImage(o.image as CanvasImageSource, 0, 0, w, h); return; }
    const gl = this.gl!, u = this.u;
    if (this.c.width < w || this.c.height < h) { this.c.width = Math.max(this.c.width, w); this.c.height = Math.max(this.c.height, h); }
    gl.viewport(0, 0, w, h); gl.scissor(0, 0, w, h); gl.enable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(this.prog);
    const rec = o.image ? this.imageTexture(o.image) : null, aspect = w / h;
    const ia = rec ? rec.w / rec.h : aspect;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rec?.t ?? this.white); gl.uniform1i(u.uImg!, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.draftTex); gl.uniform1i(u.uDraft!, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(u.uFit!, Math.min(1, aspect / ia), Math.min(1, ia / aspect)); gl.uniform2f(u.uRes!, w, h);
    const n = (c: number): [number, number] => (c > 0 ? [Math.round(c), Math.max(1, Math.round(c / aspect))] : [0, 0]);
    gl.uniform2f(u.uA!, ...n(o.from ?? 0)); gl.uniform2f(u.uB!, ...n(o.to));
    gl.uniform1f(u.uFront!, o.front ?? 1); gl.uniform1f(u.uReal!, o.real ?? 0); gl.uniform1f(u.uShuttle!, o.shuttle ?? -1); gl.uniform1f(u.uRow!, o.row ?? 0);
    gl.uniform1f(u.uBare!, Math.max(8, Math.round(w / (devicePixelRatio || 1) / 9)));
    gl.uniform4f(u.uWarp!, ...o.warp); gl.uniform4f(u.uWeft!, ...o.weft); gl.uniform3f(u.uDye!, ...o.dye);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.clearRect(0, 0, w, h); ctx.drawImage(this.c, 0, this.c.height - h, w, h, 0, 0, w, h);
  }
}

let instance: ClothRenderer | undefined;
export const clothRenderer = () => (instance ??= new ClothRenderer());
