import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { usePrefs } from '../engine/prefs';
import { Icon } from '../ui/kit';
import { useTheme } from '../weave/theme';
import { buildChair } from './chair';

export type ViewMode = 'material' | 'clay' | 'wire' | 'normals';

/** Turn a 3D piece: drag, or focus it and use the arrow keys. Plus and minus zoom. */
export function ModelView({ label, mode = 'material', detail = 5, onTriangles }: { label: string; mode?: ViewMode; detail?: number; onTriangles?: (n: number) => void }) {
  const host = useRef<HTMLDivElement>(null), t = useTheme(), ambient = usePrefs((p) => p.ambient), [failed, setFailed] = useState(false), api = useRef<{ look: (m: ViewMode, d: number) => void; dark: (d: boolean) => void } | null>(null), live = useRef({ mode, detail, onTriangles, dark: t.dark });
  live.current = { mode, detail, onTriangles, dark: t.dark };

  useEffect(() => {
    const el = host.current!; let end: (() => void) | undefined;
    const start = () => {
      const canvas = document.createElement('canvas'); canvas.tabIndex = -1; el.prepend(canvas);
      let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' }); } catch { canvas.remove(); setFailed(true); return; }
      const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 30), piece = new THREE.Group(), key = new THREE.DirectionalLight(0xffffff, 2.8), fill = new THREE.HemisphereLight(0xffffff, 0x777777, 1.5);
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; key.position.set(-2.5, 4, 3); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 6; const sc = key.shadow.camera; sc.left = sc.bottom = -2; sc.right = sc.top = 2;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.28 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(piece, key, fill, floor);
      const mats = { body: new THREE.MeshStandardMaterial({ color: 0x2b8f7d, roughness: 0.78 }), legs: new THREE.MeshStandardMaterial({ color: 0x6b4126, roughness: 0.55 }), clay: new THREE.MeshStandardMaterial({ color: 0xb9bbbb, roughness: 0.95 }), wire: new THREE.MeshBasicMaterial({ wireframe: true }), normals: new THREE.MeshNormalMaterial() };
      let raf = 0, yaw = 0.62, pitch = 0.22, vy = 0, vp = 0, zoom = 1, drag: [number, number] | null = null, touched = false, last = 0, quiet = 0;
      const look = (m: ViewMode, d: number) => { piece.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); piece.clear(); const g = buildChair(d); for (const [geo, mat] of [[g.body, mats.body], [g.legs, mats.legs]] as const) { const x = new THREE.Mesh(geo, m === 'material' ? mat : m === 'clay' ? mats.clay : m === 'wire' ? mats.wire : mats.normals); x.castShadow = m !== 'wire'; piece.add(x); } live.current.onTriangles?.(g.triangles); wake(); };
      const dark = (d: boolean) => { mats.wire.color.set(d ? 0xdfe2e2 : 0x24282a); (floor.material as THREE.ShadowMaterial).opacity = d ? 0.5 : 0.26; wake(); };
      const spin = () => !touched && document.documentElement.dataset.motion === 'full' && usePrefs.getState().ambient;
      const frame = (now: number) => { raf = requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000); last = now; if (spin()) yaw += dt * 0.28; else if (!drag) { yaw += vy; pitch += vp; vy *= 0.93; vp *= 0.9; } pitch = Math.max(-0.15, Math.min(1.35, pitch)); const D = 4.7 / zoom; cam.position.set(Math.sin(yaw) * Math.cos(pitch) * D, 0.78 + Math.sin(pitch) * D, Math.cos(yaw) * Math.cos(pitch) * D); cam.lookAt(0, 0.76, 0); r.render(scene, cam); quiet = spin() || drag || Math.abs(vy) + Math.abs(vp) > 0.0004 ? 0 : quiet + dt; if (quiet > 0.3 || document.hidden) { cancelAnimationFrame(raf); raf = 0; } };
      const wake = () => { quiet = 0; if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
      const ro = new ResizeObserver(([e]) => { const { width: w, height: h } = e!.contentRect; if (!w || !h) return; r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); wake(); }); ro.observe(el);
      const down = (e: PointerEvent) => { drag = [e.clientX, e.clientY]; touched = true; el.setPointerCapture(e.pointerId); wake(); }, move = (e: PointerEvent) => { if (!drag) return; vy = -(e.clientX - drag[0]) * 0.008; vp = (e.clientY - drag[1]) * 0.006; yaw += vy; pitch += vp; drag = [e.clientX, e.clientY]; }, up = () => { drag = null; };
      const keys = (e: KeyboardEvent) => { const k = { ArrowLeft: [-0.06, 0], ArrowRight: [0.06, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key]; if (k) { vy = k[0]!; vp = k[1]!; } else if (e.key === '+' || e.key === '=') zoom = Math.min(2.4, zoom * 1.12); else if (e.key === '-') zoom = Math.max(0.6, zoom / 1.12); else if (e.key === '0') { yaw = 0.62; pitch = 0.22; zoom = 1; vy = vp = 0; } else return; e.preventDefault(); touched = true; wake(); };
      const wheel = (e: WheelEvent) => { if (document.activeElement !== el) return; e.preventDefault(); zoom = Math.max(0.6, Math.min(2.4, zoom * (1 - e.deltaY * 0.001))); wake(); };
      el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('keydown', keys); el.addEventListener('wheel', wheel, { passive: false });
      api.current = { look, dark }; look(live.current.mode, live.current.detail); dark(live.current.dark);
      end = () => { cancelAnimationFrame(raf); ro.disconnect(); for (const [n, f] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['keydown', keys], ['wheel', wheel]] as const) el.removeEventListener(n, f as EventListener); piece.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); Object.values(mats).forEach((m) => m.dispose()); floor.geometry.dispose(); (floor.material as THREE.Material).dispose(); r.dispose(); r.forceContextLoss(); canvas.remove(); api.current = null; end = undefined; };
    };
    const io = new IntersectionObserver(([e]) => { if (e!.isIntersecting && !end) start(); else if (!e!.isIntersecting) end?.(); }, { rootMargin: '80px' }); io.observe(el); // only visible models hold a 3D context
    return () => { io.disconnect(); end?.(); };
  }, []);
  useEffect(() => { api.current?.look(mode, detail); }, [mode, detail]);
  useEffect(() => { api.current?.dark(t.dark); }, [t.dark, ambient]);
  return <div ref={host} className="model-view" tabIndex={0} role="application" aria-label={`${label}, 3D. Arrow keys turn it, plus and minus zoom, zero resets.`}>{failed && <p className="soft"><Icon name="cube" /> 3D is not available on this display.</p>}</div>;
}
