/** GLSL for the hologram. Everything is drawn as added light, so nothing needs sorting. */

/** Position on the globe, height lookup, and whether the globe hides a point from the camera. */
export const COMMON = /* glsl */ `
precision highp float;
uniform sampler2D uHeight;
uniform sampler2D uLift;
uniform float uRelief;
uniform float uRise;
uniform vec3 uCam;
uniform float uTime;
uniform float uNear;
const float PI = 3.141592653589793;
vec3 dir(vec2 uv) {
  float lon = (uv.x * 2.0 - 1.0) * PI;
  float lat = (uv.y - 0.5) * PI;
  float c = cos(lat);
  return vec3(c * sin(lon), sin(lat), c * cos(lon));
}
float radiusAt(vec2 uv) {
  return 1.0 + textureLod(uHeight, uv, 0.0).r * uRelief * (1.0 - 0.6 * smoothstep(0.32, 0.4, abs(uv.y - 0.5))) + textureLod(uLift, uv, 0.0).r * uRise;
}
float seen(vec3 p) {
  vec3 v = p - uCam;
  float a = dot(v, v), b = dot(uCam, v), c = dot(uCam, uCam) - 0.985;
  float d = b * b - a * c;
  if (d <= 0.0) return 1.0;
  float t = (-b - sqrt(d)) / a;
  return t > 0.0 && t < 0.995 ? 0.0 : 1.0;
}
`;

export const GLOBE_VERT = COMMON + /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() {
  vUv = uv;
  vPos = dir(uv) * radiusAt(uv);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vPos, 1.0);
}`;

export const GLOBE_FRAG = COMMON + /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uTintA;
uniform sampler2D uTintB;
uniform float uMix;
uniform float uFill;
uniform vec3 uBase;
uniform vec3 uSun;
uniform float uDay;
uniform float uSweep;
uniform float uLines;
uniform vec2 uGrid;
varying vec2 vUv;
varying vec3 vPos;

float lineAt(float v, float width) {
  float w = max(fwidth(v), 1e-5);
  return (1.0 - smoothstep(width - 0.7, width + 0.7, abs(fract(v - 0.5) - 0.5) / w)) * (1.0 - smoothstep(0.25, 0.7, w));
}
void main() {
  vec3 n = normalize(vPos);
  vec3 v = normalize(uCam - vPos);
  float facing = dot(n, v);
  float front = step(0.0, facing);
  float rim = pow(max(0.0, 1.0 - abs(facing)), 3.0);

  vec3 m = texture2D(uMap, vUv).rgb;
  float land = m.r, border = m.g, state = m.b;
  float lift = texture2D(uLift, vUv).r;
  float h = texture2D(uHeight, vUv).r;

  // Relief: light from the upper left of the picture.
  float cosLat = max(0.15, sqrt(1.0 - n.y * n.y));
  float hx = (texture2D(uHeight, vUv + vec2(uGrid.x, 0.0)).r - texture2D(uHeight, vUv - vec2(uGrid.x, 0.0)).r) / cosLat;
  float hy = texture2D(uHeight, vUv + vec2(0.0, uGrid.y)).r - texture2D(uHeight, vUv - vec2(0.0, uGrid.y)).r;
  float shade = clamp(0.5 + (hx * -0.75 + hy * 0.75) * 0.55, 0.0, 1.6);

  vec4 tint = mix(texture2D(uTintA, vUv), texture2D(uTintB, vUv), uMix);
  vec3 tone = mix(uBase, tint.rgb, tint.a);
  float body = land * mix(0.15, uFill, tint.a);

  vec3 col = tone * body * (0.45 + shade * 1.1);
  float contour = (lineAt(h * 4.0, 0.6) * 0.5 + lineAt(h, 1.0)) * step(0.05, h) * land;
  col += tone * contour * 0.42 * uLines;
  col += tone * smoothstep(2.2, 5.5, h) * 0.45 * land;
  col += mix(tone, vec3(0.75, 0.97, 1.0), 0.45) * border * 0.62;
  col += tone * state * 0.15 * (1.0 - border);

  // Sea: a faint body and a grid of meridians and parallels.
  float gridLine = max(lineAt(vUv.x * 24.0, 0.45) * step(abs(vUv.y - 0.5), 0.45), lineAt(vUv.y * 12.0, 0.45));
  col += vec3(0.05, 0.36, 0.62) * (0.05 + gridLine * 0.26) * (1.0 - land * 0.75);

  // Day and night.
  float sun = dot(n, uSun);
  float day = smoothstep(-0.14, 0.14, sun);
  col *= mix(1.0, mix(0.2, 1.25, day), uDay);
  col += vec3(1.0, 0.55, 0.2) * exp(-sun * sun * 420.0) * 0.38 * uDay;

  // The chosen country glows, brightest along its raised edge.
  float edge = smoothstep(0.02, 0.4, lift) * (1.0 - smoothstep(0.55, 0.98, lift));
  col += vec3(0.65, 1.0, 1.0) * (lift * 0.16 * land + edge * 0.85) * step(0.001, uRise);

  col += vec3(0.12, 0.66, 1.0) * rim * 0.55;
  // Projector lines and a scan that travels up.
  col *= 0.9 + 0.1 * sin(vPos.y * 420.0 + uTime * 2.0);
  col += tone * exp(-pow((n.y - uSweep) * 26.0, 2.0)) * (0.10 + land * 0.32);

  gl_FragColor = vec4(col * mix(0.13 * (1.0 - uNear), 1.0 - uNear * 0.3, front), 1.0);
}`;

/** Grains of light on the land, one per climate cell. */
export const DOT_VERT = COMMON + /* glsl */ `
attribute vec3 aCell;
uniform sampler2D uMap;
uniform sampler2D uTintA;
uniform sampler2D uTintB;
uniform float uMix;
uniform vec3 uBase;
uniform float uSize;
uniform float uDay;
uniform vec3 uSun;
varying vec3 vCol;
void main() {
  vec3 d = dir(aCell.xy);
  vec3 p = d * (radiusAt(aCell.xy) + 0.0015);
  vec4 tint = mix(textureLod(uTintA, aCell.xy, 0.0), textureLod(uTintB, aCell.xy, 0.0), uMix);
  float facing = dot(d, normalize(uCam - p));
  float twinkle = 0.65 + 0.35 * sin(uTime * (0.6 + aCell.z * 2.2) + aCell.z * 60.0);
  vCol = mix(uBase, tint.rgb, tint.a) * twinkle * (facing > 0.0 ? 0.5 : 0.07 * (1.0 - uNear)) * mix(1.0, mix(0.15, 1.2, smoothstep(-0.1, 0.12, dot(d, uSun))), uDay);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  // Cells whose middle is at sea would blur the coastline.
  vCol *= smoothstep(0.3, 0.6, textureLod(uMap, aCell.xy, 0.0).r);
  gl_PointSize = clamp(uSize / gl_Position.w, 1.0, 9.0);
}`;
export const DOT_FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - 0.5);
  gl_FragColor = vec4(vCol * (1.0 - smoothstep(0.18, 0.5, d)), 1.0);
}`;

/** City lights on the night side. */
export const CITY_VERT = COMMON + /* glsl */ `
attribute vec3 aCell;
uniform float uSize;
uniform vec3 uSun;
varying vec3 vCol;
void main() {
  vec3 d = dir(aCell.xy);
  vec3 p = d * (radiusAt(aCell.xy) + 0.003);
  float night = 1.0 - smoothstep(-0.12, 0.05, dot(d, uSun));
  vCol = vec3(1.0, 0.78, 0.42) * night * (0.25 + aCell.z) * (dot(d, normalize(uCam - p)) > 0.0 ? 1.0 : 0.06 * (1.0 - uNear));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(uSize * (0.7 + aCell.z * 2.0) / gl_Position.w, 1.0, 16.0);
}`;

/** A beam of light standing on a place: two crossed quads. */
export const BEAM_VERT = COMMON + /* glsl */ `
attribute vec4 aSpot;
attribute vec3 aTone;
varying vec2 vAt;
varying vec3 vCol;
void main() {
  vec3 d = dir(aSpot.xy);
  vec3 side = normalize(cross(abs(d.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), d));
  vec3 other = cross(d, side);
  vec3 across = position.z > 0.5 ? side : other;
  float grow = 0.86 + 0.14 * sin(uTime * 1.7 + aSpot.w * 40.0);
  vec3 p = d * (radiusAt(aSpot.xy) + position.y * aSpot.z * grow) + across * position.x * 0.0105;
  vAt = position.xy;
  vCol = aTone * mix(0.05, 1.0, seen(p));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const BEAM_FRAG = /* glsl */ `
precision highp float;
varying vec2 vAt;
varying vec3 vCol;
void main() {
  float core = pow(max(0.0, 1.0 - abs(vAt.x)), 2.5);
  float tip = exp(-pow((vAt.y - 1.0) * 14.0, 2.0)) * 1.2;
  gl_FragColor = vec4(vCol * core * (pow(max(0.0, 1.0 - vAt.y), 1.3) + tip), 1.0);
}`;

/** Trips: tubes of light with a pulse that travels along them. */
export const ARC_VERT = COMMON + /* glsl */ `
attribute vec2 aAlong;
varying vec2 vAlong;
varying float vSeen;
void main() {
  vAlong = aAlong;
  vSeen = mix(0.08, 1.0, seen(position));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const ARC_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vAlong;
varying float vSeen;
void main() {
  float at = fract(uTime * 0.16 + vAlong.y);
  float behind = at - vAlong.x;
  float pulse = behind > 0.0 ? exp(-behind * 9.0) : exp(behind * 120.0);
  gl_FragColor = vec4((vec3(0.35, 0.85, 1.0) * 0.32 + vec3(0.9, 1.0, 1.0) * pulse) * vSeen, 1.0);
}`;

/** The projector: rings and ticks on the plate, and the cone of light above it. */
export const PLATE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uFade;
varying vec2 vUv;
float past(float at, float x) { float w = max(fwidth(x), 1e-5); return smoothstep(at - w, at + w, x); }
// Dashes round the plate; the seam of the angle is kept out of the derivative.
float dash(float a, float n, float turn, float on, float r) { float w = n * fwidth(r) / max(6.2831853 * r, 0.05) * 1.6; float x = fract(a * n + turn); return smoothstep(on - w, on + w, x) * (1.0 - smoothstep(1.0 - w, 1.0, x)); }
float ring(float r, float at, float w) { return 1.0 - smoothstep(w, w + max(fwidth(r) * 1.5, 0.002), abs(r - at)); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x) / 6.2831853 + 0.5;
  float v = ring(r, 0.36, 0.004) + ring(r, 0.52, 0.002) * 0.6 + ring(r, 0.80, 0.003) * 0.5;
  v += past(0.56, r) * (1.0 - past(0.60, r)) * dash(a, 72.0, uTime * 0.25, 0.72, r) * 0.65;
  v += past(0.64, r) * (1.0 - past(0.675, r)) * dash(a, 3.0, -uTime * 0.05, 0.35, r) * 0.5;
  v += past(0.83, r) * (1.0 - past(0.85, r)) * dash(a, 180.0, 0.0, 0.86, r) * 0.7;
  v += exp(-r * r * 14.0) * 0.36;
  v += pow(max(0.0, 1.0 - r), 2.0) * 0.12;
  gl_FragColor = vec4(vec3(0.16, 0.72, 1.0) * v * uFade * (1.0 - smoothstep(0.75, 1.0, r)), 1.0);
}`;
export const PLATE_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const CONE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uFade;
varying vec2 vUv;
void main() {
  float streak = 0.6 + 0.4 * sin(vUv.x * 160.0 + sin(vUv.x * 37.0) * 6.0 + uTime * 0.5);
  float fine = 0.85 + 0.15 * sin(vUv.y * 90.0 - uTime * 5.0);
  gl_FragColor = vec4(vec3(0.12, 0.62, 1.0) * pow(max(0.0, 1.0 - vUv.y), 2.2) * 0.17 * streak * fine * uFade * smoothstep(0.0, 0.16, vUv.y), 1.0);
}`;
export const DUST_VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uSize;
varying float vA;
void main() {
  vec3 p = position;
  p.y = mod(p.y + uTime * (0.02 + aSeed * 0.05), 3.0) - 1.5;
  p.xz *= 0.6 + 0.25 * (p.y + 1.5);
  vA = smoothstep(-1.5, -1.1, p.y) * (1.0 - smoothstep(0.6, 1.5, p.y)) * (0.4 + 0.6 * sin(uTime * (0.5 + aSeed) + aSeed * 50.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(uSize / gl_Position.w, 1.0, 6.0);
}`;
export const DUST_FRAG = /* glsl */ `
precision highp float;
varying float vA;
uniform float uFade;
void main() { gl_FragColor = vec4(vec3(0.35, 0.8, 1.0) * max(vA, 0.0) * 0.55 * uFade * (1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5))), 1.0); }`;

/** Last pass: slight colour fringe towards the edges, scan lines, and a soft shoulder so bright spots keep their colour. */
export const FINISH = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGlitch: { value: 0 }, uFringe: { value: 1 } },
  vertexShader: PLATE_VERT,
  fragmentShader: /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uGlitch;
uniform float uFringe;
varying vec2 vUv;
float hash(float x) { return fract(sin(x * 91.17) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  float band = floor(uv.y * 46.0);
  uv.x += (hash(band + floor(uTime * 24.0)) - 0.5) * 0.045 * uGlitch * step(0.55, hash(band * 3.1 + floor(uTime * 18.0)));
  vec2 off = (uv - 0.5) * dot(uv - 0.5, uv - 0.5) * 0.007 * uFringe + vec2(0.004 * uGlitch, 0.0);
  vec3 c = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
  c = max(c, vec3(0.0));
  float top = max(c.r, max(c.g, c.b));
  c = mix(1.0 - exp(-c * 1.45), c * (1.0 - exp(-top * 1.45)) / max(top, 1e-4), 0.72);
  vec2 q = vUv - vec2(0.5, 0.46);
  vec3 room = vec3(0.012, 0.030, 0.052) + vec3(0.010, 0.050, 0.085) * exp(-dot(q, q) * 5.0);
  c *= mix(1.0 - smoothstep(0.43, 0.5, length(vUv - 0.5)), 1.0, uFringe);
  gl_FragColor = vec4(c + room * (1.0 - c) * uFringe, 1.0);
}`,
};
