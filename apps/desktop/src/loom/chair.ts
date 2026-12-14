import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function merge(gs: THREE.BufferGeometry[]) {
  const pos: number[] = [], nor: number[] = [];
  for (const g of gs) {
    const s = g.index ? g.toNonIndexed() : g;
    for (const v of s.getAttribute('position').array) pos.push(v);
    for (const v of s.getAttribute('normal').array) nor.push(v);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** The sample armchair as geometry. `detail` sets how finely its edges are rounded. */
export function buildChair(detail = 5): { body: THREE.BufferGeometry; legs: THREE.BufferGeometry; triangles: number } {
  const parts: THREE.BufferGeometry[] = [];
  const add = (w: number, h: number, d: number, r: number, x: number, y: number, z: number, tilt = 0) => {
    const g = new RoundedBoxGeometry(w * 2, h * 2, d * 2, detail, r);
    if (tilt) g.rotateX(tilt);
    g.translate(x, y, z); parts.push(g);
  };
  add(0.62, 0.17, 0.6, 0.11, 0, 0.52, 0.02);
  add(0.56, 0.12, 0.52, 0.1, 0, 0.74, 0.06);
  add(0.66, 0.58, 0.15, 0.13, 0, 1.08, -0.56, -0.16);
  add(0.13, 0.34, 0.62, 0.12, 0.74, 0.78, -0.02);
  add(0.13, 0.34, 0.62, 0.12, -0.74, 0.78, -0.02);
  const legs: THREE.BufferGeometry[] = [];
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.045, 0.03, 0.4, Math.max(6, detail * 3));
    g.rotateZ(x * 0.14); g.rotateX(-z * 0.14); g.translate(x * 0.62, 0.18, z * 0.5); legs.push(g);
  }
  const body = merge(parts), l = merge(legs);
  return { body, legs: l, triangles: (body.getAttribute('position').count + l.getAttribute('position').count) / 3 };
}
