import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import type { Kind } from '../engine/types';
import { KIND_ORDER, mix, rgb, type RGB } from '../weave/colour';
import { drawdown, REPEAT, type Draft } from '../weave/draft';
import { buildBobbin } from './bobbin';
import { clothFragment, clothVertex, HEIGHT as H, pieceFragment, pieceVertex, pointsFragment, pointsVertex, THREADS as N, warpFragment, warpVertex, WIDTH as W } from './shaders';

/** What the loom should show: plain numbers from job events. The scene only eases between them, it never invents progress. */
export interface LoomState {
  kind: Kind | null;
  phase: 'idle' | 'load' | 'work' | 'done';
  /** share of VRAM in use, 0..1 */ memory: number;
  step: number; steps: number; frac: number;
  /** thread: whole picture refined step by step. frames and tiles: cell by cell. */
  mode: 'thread' | 'frames' | 'tiles';
  /** 0 points, 1 thread, 2 clay, 3 material */ stage3d: number;
  image: HTMLImageElement | null; aspect: number; peaks: number[] | null; playing: boolean;
}

type Uniforms = Record<string, THREE.IUniform>;
const FOV = 27, DIST = 12.4;

export class LoomScene {
  motion: 'full' | 'calm' | 'still' = 'full';
  ambient = true;
  onPluck?: () => void;

  private readonly r: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40);
  private readonly root = new THREE.Group();
  private readonly frameMat = new THREE.MeshStandardMaterial({ metalness: 0.55, roughness: 0.42 });
  private readonly amp = new Float32Array(N);
  private readonly phaseAt = new Float32Array(N);
  private readonly wave = new Float32Array(N);
  private readonly lit = new Float32Array(N);
  private warp!: THREE.InstancedMesh; private w!: Uniforms;
  private cloth!: THREE.Mesh; private c!: Uniforms;
  private reed!: THREE.Group; private shuttle!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; private trail!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private piece = new THREE.Group(); private pieceU: Uniforms[] = []; private pointU!: Uniforms;
  private tex: THREE.Texture | null = null;
  private readonly draftTex = new THREE.DataTexture(new Uint8Array(REPEAT * REPEAT * 4).fill(255), REPEAT, REPEAT);
  private readonly ptr = { x: 0, y: 0, sx: 0, sy: 0, inside: false };
  private s: LoomState = { kind: null, phase: 'idle', memory: 0, step: 0, steps: 1, frac: 0, mode: 'thread', stage3d: 0, image: null, aspect: 1, peaks: null, playing: false };
  private readonly e = { real: 0, show: 0, piece: 0, stage: 0 };
  private dyes: RGB[] = [];
  private beat = 0; private fly = 0; private lastStep = -1; private clock = 0; private last = 0; private still = 0; private raf = 0; private woken = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.scene.add(this.root); this.cam.position.set(0, 0, DIST);
    const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(-3, 5, 6);
    this.scene.add(key, new THREE.AmbientLight(0xffffff, 0.9));
    this.buildWarp(); this.buildCloth(); this.buildFrame(); this.buildPiece();
  }

  private buildWarp() {
    const g = new THREE.PlaneGeometry(1, 1, 1, 36);
    for (const [name, data] of [['aAmp', this.amp], ['aPhase', this.phaseAt], ['aWave', this.wave], ['aLit', this.lit]] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(data, 1));
    this.w = { uT: { value: 0 }, uShed: { value: 0 }, uAt: { value: 0 }, uDye: { value: new THREE.Vector3() }, uYarn: { value: new THREE.Vector3(0.6, 0.6, 0.6) }, uWaveOn: { value: 0 }, uHead: { value: 0 }, uPlay: { value: 0 }, uFade: { value: 1 } };
    this.warp = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, uniforms: this.w, vertexShader: warpVertex, fragmentShader: warpFragment }), N);
    this.warp.frustumCulled = false; this.root.add(this.warp);
  }

  private buildCloth() {
    const v2 = () => ({ value: new THREE.Vector2() }), v4 = () => ({ value: new THREE.Vector4() });
    this.c = { uImg: { value: null }, uDraft: { value: this.draftTex }, uFit: { value: new THREE.Vector2(1, 1) }, uWarp: v4(), uWeft: v4(), uA: v2(), uB: v2(), uFront: { value: 0 }, uReal: { value: 0 }, uRow: { value: 0 }, uX: { value: 0 }, uShow: { value: 0 }, uDye: { value: new THREE.Vector3() }, uWind: { value: 0 }, uT: { value: 0 } };
    this.cloth = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 24, 24), new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, glslVersion: THREE.GLSL3, uniforms: this.c, vertexShader: clothVertex, fragmentShader: clothFragment }));
    this.cloth.position.z = 0.03; this.root.add(this.cloth);
  }

  private buildFrame() {
    const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, to: THREE.Object3D = this.root) => { const m = new THREE.Mesh(g, this.frameMat); m.position.set(x, y, z); to.add(m); return m; };
    const beam = new THREE.CylinderGeometry(0.15, 0.15, W + 0.9, 40).rotateZ(Math.PI / 2), cap = new THREE.CylinderGeometry(0.25, 0.25, 0.06, 40).rotateZ(Math.PI / 2);
    for (const y of [H / 2 + 0.06, -H / 2 - 0.06]) { add(beam, 0, y, 0); for (const x of [-1, 1]) add(cap, x * (W / 2 + 0.28), y, 0); }
    const post = new RoundedBoxGeometry(0.12, H + 0.7, 0.2, 3, 0.03);
    for (const x of [-1, 1]) add(post, x * (W / 2 + 0.42), 0, -0.02);

    this.reed = new THREE.Group();
    const rail = new RoundedBoxGeometry(W + 0.5, 0.035, 0.09, 2, 0.012);
    for (const y of [-0.16, 0.16]) add(rail, 0, y, 0.12, this.reed);
    const dents = new THREE.InstancedMesh(new THREE.BoxGeometry(0.006, 0.3, 0.05), this.frameMat, N / 2), m = new THREE.Matrix4();
    for (let i = 0; i < N / 2; i++) { m.setPosition((i + 0.5) * (W / (N / 2)) - W / 2, 0, 0.12); dents.setMatrixAt(i, m); }
    this.reed.add(dents); this.reed.position.y = -H / 2 + 0.42; this.root.add(this.reed);

    const hull = new THREE.SphereGeometry(1, 28, 16); hull.scale(0.34, 0.06, 0.085);
    this.shuttle = new THREE.Mesh(hull, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.05 }));
    this.trail = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.022), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    this.root.add(this.shuttle, this.trail);
  }

  private buildPiece() {
    const g = buildBobbin();
    const make = (base: RGB): Uniforms => ({ uStage: { value: 0 }, uBase: { value: new THREE.Vector3(...base) }, uDye: { value: new THREE.Vector3() }, uYarn: { value: new THREE.Vector3(0.7, 0.7, 0.7) } });
    this.pieceU = [make([0.16, 0.56, 0.49]), make([0.42, 0.25, 0.14])];
    const meshes = [g.body, g.legs].map((geo, i) => new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, uniforms: this.pieceU[i]!, vertexShader: pieceVertex, fragmentShader: pieceFragment })));
    this.piece.add(...meshes);

    const count = 5200, pos = new Float32Array(count * 3), from = new Float32Array(count * 3), v = new THREE.Vector3();
    const samplers = meshes.map((m) => new MeshSurfaceSampler(m).build());
    for (let i = 0; i < count; i++) {
      samplers[i % 12 === 0 ? 1 : 0]!.sample(v); v.toArray(pos, i * 3);
      const lane = (Math.floor(Math.random() * N) + 0.5) * (W / N) - W / 2; // points leave from the threads
      from.set([lane / 1.25, Math.random() * 3.6 - 1, -0.9], i * 3);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('aFrom', new THREE.BufferAttribute(from, 3));
    this.pointU = { uStage: { value: 0 }, uDye: { value: new THREE.Vector3() }, uPx: { value: 2 } };
    const points = new THREE.Points(pg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.pointU, vertexShader: pointsVertex, fragmentShader: pointsFragment }));
    points.frustumCulled = false; this.piece.add(points);
    this.piece.position.set(0, -1.2, 0.5); this.piece.scale.setScalar(1.35); this.piece.visible = false; this.root.add(this.piece);
  }

  theme(dyes: string[], ink: string, ground: string, draft: Draft, dark: boolean) {
    this.dyes = dyes.map(rgb);
    (this.w.uYarn!.value as THREE.Vector3).set(...mix(rgb(ink), rgb(ground), dark ? 0.42 : 0.5));
    this.frameMat.color.set(dark ? 0x3a3d41 : 0x9ea3a4);
    const px = this.draftTex.image.data as Uint8Array;
    drawdown(draft).forEach((v, i) => px.fill(v ? 255 : 0, i * 4, i * 4 + 4));
    this.draftTex.needsUpdate = true; this.wake();
  }

  set(next: Partial<LoomState>) {
    const { s, e } = this, before = s.phase, image = s.image;
    Object.assign(s, next);
    if (s.image && s.image !== image) {
      this.tex?.dispose(); this.tex = new THREE.Texture(s.image); this.tex.flipY = false; this.tex.colorSpace = THREE.NoColorSpace; this.tex.needsUpdate = true;
      this.c.uImg!.value = this.tex;
    } else if (!s.image && image) {
      // nothing to show yet: plain cloth in the colour of its kind, never the last piece
      const [r, g, b] = this.dyes[Math.max(0, KIND_ORDER.indexOf(s.kind ?? 'image'))] ?? [0.8, 0.4, 0.3];
      this.tex?.dispose(); this.tex = new THREE.DataTexture(new Uint8Array([r! * 255, g! * 255, b! * 255, 255]), 1, 1); this.tex.needsUpdate = true; this.c.uImg!.value = this.tex;
    }
    if (s.phase === 'work' && s.step !== this.lastStep) { this.lastStep = s.step; this.beat = 1; }
    if (before !== s.phase) {
      if (s.phase === 'done') this.ring();
      if (s.phase === 'load' || (s.phase === 'work' && before !== 'load')) { e.real = e.show = e.stage = 0; this.lastStep = -1; }
    }
    this.wake();
  }

  /** Pointer position in -1..1. Crossing threads plucks them. */
  pointer(x: number, y: number, inside: boolean) {
    const p = this.ptr, was = p.inside; p.inside = inside;
    if (inside && was && this.motion !== 'still') {
      const a = this.lane(p.x), b = this.lane(x);
      if (a !== b && Math.abs(a - b) < 40) {
        const strength = 0.03 + 0.05 * Math.min(1, Math.abs(x - p.x) * 14);
        for (let i = Math.max(0, Math.min(a, b)); i <= Math.min(N - 1, Math.max(a, b)); i++) this.pluck(i, strength);
        if (Math.max(a, b) >= 0 && Math.min(a, b) < N) this.onPluck?.();
      }
    }
    if (inside) { p.x = x; p.y = y; }
    this.wake();
  }
  private lane(x: number) { const half = Math.tan((FOV * Math.PI) / 360) * this.cam.position.z * this.cam.aspect; return Math.floor(((x * half) / W + 0.5) * N); }
  private pluck(i: number, strength: number) { this.amp[i] = strength; this.phaseAt[i] = -this.clock * 46; }
  private ring() { if (this.motion !== 'still') for (let i = 0; i < N; i++) { this.amp[i] = 0.03 * (0.6 + 0.4 * Math.sin(i * 0.4)); this.phaseAt[i] = i * 0.2; } }

  resize(w: number, h: number) {
    if (!w || !h) return;
    this.r.setPixelRatio(Math.min(devicePixelRatio, 1.75)); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.position.z = Math.max(DIST, (DIST * 0.98) / this.cam.aspect); this.cam.updateProjectionMatrix();
    this.pointU.uPx!.value = 2.2 * this.r.getPixelRatio(); this.wake();
  }
  wake() { this.still = 0; this.woken = performance.now(); if (!this.raf && !document.hidden) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const { s, e, ptr: p, w, c } = this;
    const resting = s.phase === 'idle' || (s.phase === 'done' && e.real > 0.995);
    if (resting && !p.inside && now - this.last < 32) return; // half rate at rest
    const dt = Math.min(0.05, (now - this.last) / 1000), frozen = this.motion === 'still';
    this.last = now; this.clock += dt;
    const ease = (a: number, b: number, k: number) => (frozen ? b : a + (b - a) * (1 - Math.exp(-k * dt)));
    const dye = this.dyes[Math.max(0, KIND_ORDER.indexOf(s.kind ?? 'image'))] ?? [0.8, 0.4, 0.3], yarn = w.uYarn!.value as THREE.Vector3;
    const sound = s.kind === 'audio', solid = s.kind === '3d', text = s.kind === 'language', making = s.phase === 'work' || s.phase === 'done';
    let moving = !resting || s.playing;

    // view leans toward the pointer
    const tx = p.inside && !frozen ? p.x : 0, ty = p.inside && !frozen ? p.y : 0;
    p.sx = ease(p.sx, tx, 5); p.sy = ease(p.sy, ty, 5); this.root.rotation.set(-p.sy * 0.1, p.sx * 0.2 - 0.1, 0);
    if (Math.abs(p.sx - tx) + Math.abs(p.sy - ty) > 0.004) moving = true;

    // memory: the share of dyed threads is the share of VRAM in use
    const want = s.memory * N;
    for (let i = 0; i < N; i++) {
      const on = i < want ? 1 : 0;
      if (Math.abs(this.lit[i]! - on) > 0.004) { if (on && this.lit[i]! < 0.02 && !frozen) this.pluck(i, 0.022); this.lit[i] = ease(this.lit[i]!, on, 9); moving = true; }
      this.amp[i]! *= Math.exp(-2.6 * dt);
      if (this.amp[i]! > 0.0006) moving = true; else this.amp[i] = 0;
      if (sound && s.peaks) this.wave[i] = s.peaks[Math.floor((i / N) * s.peaks.length)] ?? 0;
    }
    const all = Math.min(1, (s.step + s.frac) / Math.max(1, s.steps));
    w.uT!.value = this.clock; (w.uDye!.value as THREE.Vector3).set(...dye);
    w.uWaveOn!.value = ease(w.uWaveOn!.value, sound && making ? 1 : 0, 6); w.uHead!.value = s.phase === 'done' ? 1 : all; w.uPlay!.value = ease(w.uPlay!.value, s.playing ? 1 : 0, 8);
    w.uFade!.value = ease(w.uFade!.value, solid && making ? 0.32 : 1, 5);

    // cloth
    const woven = making && !sound && !solid;
    e.show = ease(e.show, woven ? 1 : 0, woven ? 14 : 5); e.real = ease(e.real, s.phase === 'done' && !text ? 1 : 0, 2.2);
    const room = W * 0.94, cw = Math.min(room, 4 * s.aspect), ch = cw / s.aspect;
    this.cloth.scale.set(cw, ch, 1); this.cloth.visible = e.show > 0.01; c.uShow!.value = e.show;
    const count = (u: THREE.IUniform, n: number) => (u.value as THREE.Vector2).set(n, n ? Math.max(1, Math.round(n / s.aspect)) : 0);
    const finer = (k: number) => Math.round(14 * Math.pow(36, Math.min(1, k / s.steps))); // threads across, after k steps
    let front: number, x: number;
    if (s.mode === 'thread') {
      front = s.phase === 'done' ? 1 : text ? all : s.frac;
      // the shuttle keeps flying while the step runs, however long it takes; only the front shows progress
      if (s.phase === 'work' && !frozen) this.fly += dt * (this.motion === 'calm' ? 0.4 : 0.9);
      const pass = this.fly % 2; x = pass < 1 ? pass : 2 - pass;
      count(c.uA!, text || s.step === 0 ? 0 : finer(s.step)); count(c.uB!, text ? 84 : finer(s.step + 1)); c.uRow!.value = 0;
    } else {
      const cells = 4, at = all * cells, row = Math.min(cells - 1, Math.floor(at));
      front = s.phase === 'done' ? 1 : row / cells; x = at - row;
      count(c.uA!, s.mode === 'tiles' ? 26 : 0); count(c.uB!, 150); c.uRow!.value = s.phase === 'done' ? 0 : 1 / cells;
    }
    const img = s.image?.naturalWidth ? s.image.naturalWidth / s.image.naturalHeight : s.aspect;
    (c.uFit!.value as THREE.Vector2).set(Math.min(1, s.aspect / img), Math.min(1, img / s.aspect));
    c.uFront!.value = front; c.uX!.value = x; c.uReal!.value = e.real; (c.uDye!.value as THREE.Vector3).set(...dye); c.uT!.value = this.clock;
    (c.uWarp!.value as THREE.Vector4).set(...dye, text ? 1 : 0.1); (c.uWeft!.value as THREE.Vector4).set(yarn.x, yarn.y, yarn.z, text ? 1 : 0.06);
    c.uWind!.value = ease(c.uWind!.value, s.phase === 'done' && this.ambient && this.motion === 'full' ? 0.5 : 0, 2);
    if (woven && c.uWind!.value > 0.01) moving = true;
    this.cloth.position.z = ease(this.cloth.position.z, s.phase === 'done' ? 0.28 : 0.03, 3);

    // shuttle, reed, and the gap the shuttle flies through
    const weaving = s.phase === 'work' && woven, y = ch / 2 - front * ch; this.beat *= Math.exp(-9 * dt);
    this.shuttle.visible = this.trail.visible = weaving && s.mode === 'thread';
    this.shuttle.material.color.setRGB(...dye, THREE.SRGBColorSpace); this.trail.material.color.setRGB(...dye, THREE.SRGBColorSpace);
    this.shuttle.position.set((x - 0.5) * (cw + 0.5), y, 0.2); this.trail.position.set(((x - 1) * cw) / 2, y, 0.06); this.trail.scale.x = Math.max(0.001, x * cw);
    this.reed.position.y = ease(this.reed.position.y, weaving ? y - 0.34 + this.beat * 0.2 : -H / 2 + 0.42, weaving ? 16 : 4);
    // loading a model: the threads part and close, and a ripple runs across them, so the loom is seen to be busy
    const loading = s.phase === 'load' && !frozen;
    const breathing = loading || (this.ambient && this.motion === 'full' && s.phase === 'idle'); if (breathing) moving = true;
    if (loading) this.pluck(Math.floor(this.clock * 52) % N, 0.014);
    if (sound && s.phase === 'work' && !frozen && Math.random() < dt * 9) this.pluck(Math.max(0, Math.min(N - 1, Math.floor(all * N) - Math.floor(Math.random() * 4))), 0.022); // the head sounds
    w.uShed!.value = ease(w.uShed!.value, weaving ? 0.85 : breathing ? 0.22 + 0.16 * Math.sin(this.clock * 0.6) : 0, 6); w.uAt!.value = ease(w.uAt!.value, weaving ? y - 0.3 : 0, 12);

    // 3D piece
    e.piece = ease(e.piece, solid && making ? 1 : 0, 6); this.piece.visible = e.piece > 0.02; e.stage = ease(e.stage, s.phase === 'done' ? 3 : s.stage3d, 7);
    for (const u of this.pieceU) { u.uStage!.value = e.stage; (u.uDye!.value as THREE.Vector3).set(...dye); }
    this.pointU.uStage!.value = e.stage; (this.pointU.uDye!.value as THREE.Vector3).set(...dye);
    if (solid) this.piece.rotation.y = !frozen && s.phase === 'work' ? this.piece.rotation.y + dt * 0.5 : ease(this.piece.rotation.y % 6.283, 0.62, 2);

    for (const k of ['aAmp', 'aPhase', 'aWave', 'aLit']) (this.warp.geometry.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    this.r.render(this.scene, this.cam);
    this.still = moving || p.inside ? 0 : this.still + dt;
    if (this.still > 0.8 || document.hidden || (resting && !s.playing && now - this.woken > 40_000)) this.stop(); // nothing moves, or nobody is here: draw nothing
  };

  dispose() {
    this.stop(); this.tex?.dispose(); this.draftTex.dispose();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mat = m.material; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose()); });
    this.r.dispose();
  }
}
