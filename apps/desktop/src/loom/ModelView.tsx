import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { usePrefs } from '../engine/prefs';
import { Icon } from '../ui/kit';
import { useTheme } from '../weave/theme';

export type ViewMode = 'material' | 'clay' | 'wire' | 'normals';

/** Turn a 3D piece: drag, or focus it and use the arrow keys. Plus and minus zoom. */
export function ModelView({ label, src, mode = 'material', onTriangles }: { label: string; src: string; mode?: ViewMode; onTriangles?: (n: number) => void }) {
  const host = useRef<HTMLDivElement>(null), t = useTheme(), ambient = usePrefs((p) => p.ambient), [failed, setFailed] = useState(''), [busy, setBusy] = useState(true), api = useRef<{ look: (m: ViewMode) => void; dark: (d: boolean) => void } | null>(null), live = useRef({ mode, onTriangles, dark: t.dark });
  live.current = { mode, onTriangles, dark: t.dark };

  useEffect(() => {
    const el = host.current!; let end: (() => void) | undefined;
    const start = () => {
      const canvas = document.createElement('canvas'); canvas.tabIndex = -1; el.prepend(canvas);
      let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' }); } catch { canvas.remove(); setFailed('3D is not available on this display.'); return; }
      const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 30), piece = new THREE.Group(), key = new THREE.DirectionalLight(0xffffff, 1.9), fill = new THREE.HemisphereLight(0xffffff, 0x777777, 0.35), air = new THREE.PMREMGenerator(r), room = air.fromScene(new RoomEnvironment(), 0.04).texture; scene.environment = room; scene.environmentIntensity = 0.75; r.toneMapping = THREE.NeutralToneMapping;
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; key.position.set(-2.5, 4, 3); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 6; const sc = key.shadow.camera; sc.left = sc.bottom = -2; sc.right = sc.top = 2;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.28 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(piece, key, fill, floor);
      const mats = { clay: new THREE.MeshStandardMaterial({ color: 0xb9bbbb, roughness: 0.95 }), wire: new THREE.MeshBasicMaterial({ wireframe: true }), normals: new THREE.MeshNormalMaterial() };
      let raf = 0, yaw = 0.62, pitch = 0.22, vy = 0, vp = 0, zoom = 1, drag: [number, number] | null = null, touched = false, last = 0, quiet = 0, high = 0.76;
      const own = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>(); let gone = false;
      const look = (m: ViewMode) => { for (const [x, mat] of own) { x.material = m === 'material' ? mat : mats[m]; x.castShadow = m !== 'wire'; } wake(); };
      new GLTFLoader().loadAsync(src).then(({ scene: model }) => {
        if (gone) return;
        // any model fits the frame and stands on the floor
        const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), k = 1.62 / Math.max(size.x, size.y, size.z, 1e-6), mid = box.getCenter(new THREE.Vector3()); let n = 0;
        model.scale.setScalar(k); model.position.set(-mid.x * k, -box.min.y * k, -mid.z * k); high = Math.max(0.3, (size.y * k) / 2);
        model.traverse((o) => { const x = o as THREE.Mesh; if (!x.isMesh) return; own.set(x, x.material); n += (x.geometry.index?.count ?? x.geometry.getAttribute('position').count) / 3; });
        piece.add(model); live.current.onTriangles?.(Math.round(n)); look(live.current.mode); setBusy(false);
      }).catch(() => { if (!gone) { setBusy(false); setFailed('This model could not be opened.'); } });
      const dark = (d: boolean) => { mats.wire.color.set(d ? 0xdfe2e2 : 0x24282a); (floor.material as THREE.ShadowMaterial).opacity = d ? 0.5 : 0.26; wake(); };
      const spin = () => !touched && document.documentElement.dataset.motion === 'full' && usePrefs.getState().ambient;
      const frame = (now: number) => { raf = requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000); last = now; if (spin()) yaw += dt * 0.28; else if (!drag) { yaw += vy; pitch += vp; vy *= 0.93; vp *= 0.9; } pitch = Math.max(-0.15, Math.min(1.35, pitch)); const D = 4.7 / zoom; cam.position.set(Math.sin(yaw) * Math.cos(pitch) * D, high + Math.sin(pitch) * D, Math.cos(yaw) * Math.cos(pitch) * D); cam.lookAt(0, high, 0); r.render(scene, cam); quiet = spin() || drag || Math.abs(vy) + Math.abs(vp) > 0.0004 ? 0 : quiet + dt; if (quiet > 0.3 || document.hidden) { cancelAnimationFrame(raf); raf = 0; } };
      const wake = () => { quiet = 0; if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
      const ro = new ResizeObserver(([e]) => { const { width: w, height: h } = e!.contentRect; if (!w || !h) return; r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); wake(); }); ro.observe(el);
      const down = (e: PointerEvent) => { drag = [e.clientX, e.clientY]; touched = true; el.setPointerCapture(e.pointerId); wake(); }, move = (e: PointerEvent) => { if (!drag) return; vy = -(e.clientX - drag[0]) * 0.008; vp = (e.clientY - drag[1]) * 0.006; yaw += vy; pitch += vp; drag = [e.clientX, e.clientY]; }, up = () => { drag = null; };
      const keys = (e: KeyboardEvent) => { const k = { ArrowLeft: [-0.06, 0], ArrowRight: [0.06, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key]; if (k) { vy = k[0]!; vp = k[1]!; } else if (e.key === '+' || e.key === '=') zoom = Math.min(2.4, zoom * 1.12); else if (e.key === '-') zoom = Math.max(0.6, zoom / 1.12); else if (e.key === '0') { yaw = 0.62; pitch = 0.22; zoom = 1; vy = vp = 0; } else return; e.preventDefault(); touched = true; wake(); };
      const wheel = (e: WheelEvent) => { if (document.activeElement !== el) return; e.preventDefault(); zoom = Math.max(0.6, Math.min(2.4, zoom * (1 - e.deltaY * 0.001))); wake(); };
      el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('keydown', keys); el.addEventListener('wheel', wheel, { passive: false });
      api.current = { look, dark }; dark(live.current.dark);
      end = () => { gone = true; cancelAnimationFrame(raf); for (const m of [...own.values()].flat()) { for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose(); m.dispose(); } room.dispose(); air.dispose(); ro.disconnect(); for (const [n, f] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['keydown', keys], ['wheel', wheel]] as const) el.removeEventListener(n, f as EventListener); piece.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); Object.values(mats).forEach((m) => m.dispose()); floor.geometry.dispose(); (floor.material as THREE.Material).dispose(); r.dispose(); r.forceContextLoss(); canvas.remove(); api.current = null; end = undefined; };
    };
    const io = new IntersectionObserver(([e]) => { if (e!.isIntersecting && !end) start(); else if (!e!.isIntersecting) end?.(); }, { rootMargin: '80px' }); io.observe(el); // only visible models hold a 3D context
    return () => { io.disconnect(); end?.(); };
  }, [src]);
  useEffect(() => { api.current?.look(mode); }, [mode]);
  useEffect(() => { api.current?.dark(t.dark); }, [t.dark, ambient]);
  return <div ref={host} className="model-view" tabIndex={0} role="application" aria-label={`${label}, 3D. Arrow keys turn it, plus and minus zoom, zero resets.`}>{failed ? <p className="soft"><Icon name="cube" /> {failed}</p> : busy && <p className="soft" role="status">Opening the model</p>}</div>;
}
