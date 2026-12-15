import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** The size of a view, square, like the pictures 3D models are made from. */
const SIDE = 1024;

/**
 * A picture of a 3D model from three-quarters in front, slightly above, evenly lit on a plain light background:
 * what the 3D model maker needs to build it again. Made off screen and thrown away after.
 */
export async function snapshot(src: string): Promise<Blob> {
  const canvas = document.createElement('canvas'); canvas.width = SIDE; canvas.height = SIDE;
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
  try {
    r.setSize(SIDE, SIDE, false); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0xe9e9e9);
    const env = new THREE.PMREMGenerator(r); scene.environment = env.fromScene(new RoomEnvironment(), 0.04).texture;
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-2.5, 4, 3); scene.add(key, new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 0.8));
    const { scene: model } = await new GLTFLoader().loadAsync(src);
    // fit any model into the frame
    const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const scale = 1.6 / Math.max(size.x, size.y, size.z, 1e-6);
    model.position.sub(centre).multiplyScalar(scale); model.scale.setScalar(scale);
    scene.add(model);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50), yaw = 0.62, pitch = 0.22, distance = 3.6;
    cam.position.set(Math.sin(yaw) * Math.cos(pitch) * distance, Math.sin(pitch) * distance, Math.cos(yaw) * Math.cos(pitch) * distance); cam.lookAt(0, 0, 0);
    r.render(scene, cam);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
    env.dispose(); scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []; mats.forEach((x) => x.dispose()); });
    if (!blob) throw new Error('The view could not be made.');
    return blob;
  } finally {
    r.dispose(); r.forceContextLoss();
  }
}
