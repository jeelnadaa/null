import { CLOTH_GLSL } from '../weave/clothgl';

export const THREADS = 128;
export const WIDTH = 4.2;
export const HEIGHT = 4.7;

/** Warp threads: one instanced ribbon each, shaded as a round two-ply yarn. */
export const warpVertex = `
attribute float aAmp, aPhase, aWave, aLit;
uniform float uT, uShed, uAt, uWaveOn, uPlay;
varying vec2 vUv; varying float vLit, vWave, vI, vZ;
void main() {
  vUv = uv; vLit = aLit; vWave = aWave;
  float i = float(gl_InstanceID); vI = i / ${THREADS}.;
  float y = (uv.y - .5) * ${HEIGHT.toFixed(2)}, arc = sin(uv.y * 3.14159);
  float bend = arc * aAmp * sin(uT * 46. + aPhase);                       // plucked
  float shed = (mod(i, 2.) < .5 ? 1. : -1.) * uShed * exp(-pow((y - uAt) * 1.5, 2.)); // odd and even threads part for the shuttle
  float sing = uPlay * aWave * .05 * sin(uT * 38. + i * 1.7) * arc;       // sounding
  float w = ${(WIDTH / THREADS).toFixed(5)};
  float thick = w * mix(.46, .46 + .34 * step(abs(uv.y - .5) * 2., aWave * .92), uWaveOn);
  vZ = shed;
  vec3 p = vec3((i + .5) * w - ${(WIDTH / 2).toFixed(2)} + (uv.x - .5) * thick + bend + sing, y, shed * .2 - .012);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;
export const warpFragment = `
uniform vec3 uDye, uYarn; uniform float uWaveOn, uHead, uFade;
varying vec2 vUv; varying float vLit, vWave, vI, vZ;
void main() {
  float d = abs(vUv.x - .5) * 2., body = sqrt(max(0., 1. - d * d));
  float ply = .5 + .5 * sin((vUv.x * 1.2 + vUv.y * 120.) * 6.283);
  vec3 c = mix(uYarn, uDye, vLit);
  float on = step(abs(vUv.y - .5) * 2., vWave * .92) * step(vI, uHead);
  c = mix(c, mix(uYarn * .7, uDye, on), uWaveOn);
  c *= mix(.45, 1.1, body) * mix(.88, 1.08, ply) * (1. + vZ * .25);
  float ends = smoothstep(0., .05, vUv.y) * smoothstep(1., .95, vUv.y);
  gl_FragColor = vec4(c, smoothstep(1., .7, d) * mix(.55, 1., ends) * mix(1., mix(.3, 1., on), uWaveOn) * uFade);
}`;

export const clothVertex = `
out vec2 vUv; uniform float uWind, uT;
void main() {
  vUv = vec2(uv.x, 1. - uv.y);
  vec3 p = position; p.z += uWind * .05 * sin(uv.x * 5. + uT * 1.3) * sin(uv.y * 3.1 + uT * .7);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;
export const clothFragment = `precision highp float;
in vec2 vUv; out vec4 o;
uniform vec2 uA, uB; uniform float uFront, uReal, uRow, uX, uShow; uniform vec3 uDye;
${CLOTH_GLSL}
void main() {
  bool woven = vUv.y < uFront || (uRow > 0. && vUv.y < uFront + uRow && vUv.x < uX);
  vec2 n = woven ? uB : uA;
  if (n.x < 1.) discard;
  vec4 c = cloth(vUv, n);
  vec2 px = 1. / (fwidth(vUv) * n);
  float fine = smoothstep(3.6, 1.6, min(px.x, px.y));
  vec3 k = mix(uWarp.rgb * .2, c.rgb, c.a);
  k = mix(k, pic(vUv), max(fine * step(uWarp.a, .9), uReal));
  if (uRow > 0. && vUv.y >= uFront && vUv.y < uFront + uRow && abs(vUv.x - uX) < fwidth(vUv.x) * 1.6) k = uDye;
  o = vec4(k, uShow * solid(vUv));
}`;

export const pieceVertex = `
varying vec3 vN, vP;
void main() { vN = normalize(normalMatrix * normal); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
/** A 3D piece as it is made: wound in thread, then clay, then material. uStage runs 0 to 3. */
export const pieceFragment = `
uniform float uStage; uniform vec3 uBase, uDye, uYarn; varying vec3 vN, vP;
void main() {
  vec3 n = normalize(vN);
  float l = max(dot(n, normalize(vec3(-.5, .8, .6))), 0.), rim = pow(1. - max(n.z, 0.), 3.);
  float turns = mix(26., 90., smoothstep(1., 2., uStage));
  float f = abs(fract(vP.y * turns + vP.x * .6) - .5) * 2., thread = smoothstep(.75, .55, f), solid = smoothstep(1.75, 2.15, uStage);
  if (thread < .1 && solid < .02) discard;
  vec3 yarn = mix(uYarn, uDye, .55) * (.35 + .75 * l) * (.6 + .4 * thread);
  vec3 clay = vec3(.72) * (.34 + .74 * l) + rim * .1;
  vec3 mat = uBase * (.3 + .95 * l) + rim * .12;
  vec3 c = mix(mix(yarn, clay, solid), mat, smoothstep(2.4, 3., uStage));
  gl_FragColor = vec4(c, smoothstep(.85, 1.2, uStage));
}`;

export const pointsVertex = `
attribute vec3 aFrom; uniform float uStage, uPx;
void main() {
  float k = smoothstep(0., 1., clamp(uStage * 1.5 - fract(aFrom.x * 7.13) * .5, 0., 1.));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(aFrom, position, k), 1.);
  gl_PointSize = uPx;
}`;
export const pointsFragment = `
uniform vec3 uDye; uniform float uStage;
void main() {
  if (length(gl_PointCoord - .5) > .5) discard;
  gl_FragColor = vec4(uDye, (1. - smoothstep(1.1, 1.9, uStage)) * smoothstep(0., .08, uStage));
}`;
