import * as THREE from 'three';

/** A bobbin: what the loom winds while a 3D model is being made. The model itself is unknown until it is finished. */
export function buildBobbin(): { body: THREE.BufferGeometry; legs: THREE.BufferGeometry } {
  const turn = (points: [number, number][], n = 96) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), n).toNonIndexed();
  // wound thread bulges in the middle, and every layer leaves a small ridge
  const wound: [number, number][] = [[0.001, 0.2]]; for (let i = 0; i <= 120; i++) { const t = i / 120; wound.push([0.34 + 0.24 * Math.sin(Math.PI * t) ** 0.7 + 0.012 * Math.sin(t * 190), 0.2 + t * 1.12]); } wound.push([0.001, 1.32]);
  const disc = (y: number): [number, number][] => [[0.001, y], [0.6, y], [0.64, y + 0.03], [0.64, y + 0.11], [0.6, y + 0.14], [0.001, y + 0.14]];
  const a = turn(disc(0.06)), b = turn(disc(1.32)), c = turn([[0.001, 1.46], [0.13, 1.46], [0.13, 1.62], [0.1, 1.65], [0.001, 1.65]], 40), all = [a, b, c], legs = new THREE.BufferGeometry();
  for (const k of ['position', 'normal']) legs.setAttribute(k, new THREE.Float32BufferAttribute(all.flatMap((g) => [...g.getAttribute(k)!.array]), 3));
  all.forEach((g) => g.dispose());
  return { body: turn(wound), legs };
}
