// The real toy train null made with TRELLIS.2, wound like a bobbin (M5): points, thread, clay, material.
// Each stage winds up from the bottom over the one before. Drag, arrow keys or the buttons turn it.
import * as THREE from './three.min.js';
import { theme, reduced } from './weave.js';

export async function mount(fig, onStage) {
  const canvas = fig.querySelector('.viewer-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'default' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.localClippingEnabled = true;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, .01, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6)); const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2, 3, 2.5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, .8); rim.position.set(-3, 1, -2); scene.add(rim);

  const gltf = await new THREE.GLTFLoader().loadAsync('media/train.glb');
  const model = gltf.scene, box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  const s = 1.6 / Math.max(size.x, size.y, size.z); model.position.sub(centre).multiplyScalar(s); model.scale.setScalar(s);
  const turn = new THREE.Group(); scene.add(turn);
  const H = size.y * s, y0 = -H / 2;

  // one geometry, four ways of showing it
  const geos = []; model.traverse((o) => { if (o.isMesh) geos.push(o); });
  const dye = () => new THREE.Color(theme().dyes[3]);
  const planes = [0, 1, 2, 3].map(() => [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0), new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)]);
  const pts = new THREE.PointsMaterial({ color: dye(), size: .012, sizeAttenuation: true, clippingPlanes: planes[0] });
  const lines = new THREE.LineBasicMaterial({ color: dye(), transparent: true, opacity: .75, clippingPlanes: planes[1] });
  const clay = new THREE.MeshStandardMaterial({ color: 0xbfc2c3, roughness: .82, metalness: 0, clippingPlanes: planes[2] });
  model.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.clippingPlanes = planes[3]; } });
  // the model's own matrices are relative to its root; build layers in the root's space
  model.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const local = (m) => new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
  const mk = (make) => { const g = new THREE.Group(); g.position.copy(model.position); g.scale.copy(model.scale); for (const m of geos) { const o = make(m); o.matrixAutoUpdate = false; o.matrix.copy(local(m)); g.add(o); } turn.add(g); return g; };
  mk((m) => { const g = new THREE.BufferGeometry(); const p = m.geometry.attributes.position, keep = []; for (let i = 0; i < p.count; i += 3) keep.push(p.getX(i), p.getY(i), p.getZ(i)); g.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3)); return new THREE.Points(g, pts); });
  mk((m) => new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 14), lines));
  mk((m) => new THREE.Mesh(m.geometry, clay));
  turn.add(model);

  const fit = () => { const r = canvas.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); cam.aspect = r.width / r.height; cam.updateProjectionMatrix(); const d = .98 / Math.tan((cam.fov * Math.PI) / 360) / Math.min(1, cam.aspect * .9); cam.position.set(0, .4, d * .82); cam.lookAt(0, -.04, 0); want = true; };
  let angle = -.5, target = -.5, vel = 0, p = 0, want = true, visible = true, drag = null, stageNow = -1;
  const stage = (v) => {
    p = v; const lines4 = [0, 1, 2, 3].map((i) => y0 - .02 + Math.min(1, Math.max(0, p * 4.2 - i)) * (H + .04));
    planes.forEach(([upper, lower], i) => { upper.constant = lines4[i]; lower.constant = -(i < 3 ? lines4[i + 1] : y0 - 1); });
    const sNow = Math.min(3, Math.floor(p * 4.2)); if (sNow !== stageNow) { stageNow = sNow; onStage(sNow); }
    want = true; loop();
  };
  // planes are in world space; the model turns, the planes stay level, so the winding reads as rising thread
  const spin = () => !reduced() && !drag;
  let raf = 0, last = 0;
  function loop() { if (!raf && visible) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0; const dt = Math.min(.05, (now - (last || now)) / 1000); last = now;
    if (spin()) target += dt * .35;
    vel = (target - angle) * Math.min(1, dt * 7); angle += vel; turn.rotation.y = angle;
    renderer.render(scene, cam); want = false;
    if (spin() || Math.abs(target - angle) > .001) loop();
  }
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, a: target }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (!drag) return; target = drag.a + (e.clientX - drag.x) * .012; loop(); });
  const end = () => { drag = null; loop(); }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { target -= .35; loop(); e.preventDefault(); } if (e.key === 'ArrowRight') { target += .35; loop(); e.preventDefault(); } });
  fig.querySelectorAll('[data-turn]').forEach((b) => b.addEventListener('click', () => { const d = +b.dataset.turn; target = d ? target + d * .6 : -.5; loop(); }));
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) loop(); }).observe(canvas);
  addEventListener('themechange', () => { pts.color = dye(); lines.color = dye(); loop(); });
  fit(); stage(0);
  return { stage };
}
