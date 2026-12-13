// The world under the sky (sky.js draws the sky itself, and moves the camera). Fields and
// woods fall away from a hillside by a road strung with power lines, to hills and hazy
// mountains; clouds stand in the air with real depth, lit by the sun and drifting on the
// real wind, their shadows sweeping over the land; above them lies a sea of cloud. As the
// page scrolls, the camera lifts off and climbs through all of it towards space, where the
// globe waits. Every colour follows the weather and the hour, and everything fades into the
// air with distance, as it does outdoors. Town lights come on at night.
// The land is the same on every visit: it is generated from a fixed seed.
import * as THREE from 'three';

export const CLOUD_BASE = 520;
export const CLOUD_TOP = 1000; // above this lies the sea of cloud
const CLOUDS = 42;
const FAR_CLOUDS = 7; // the towering ones on the horizon
const LIGHTS = 560;
const DUST = 240;
const POLES = 40;
const TREES = 2600;
const BIRDS = 9;
const RAD = Math.PI / 180;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** A repeatable stream of random numbers (mulberry32). */
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise on a plane, 0 to 1. */
function valueNoise(seed) {
  const rnd = random(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  const perm = Uint8Array.from({ length: 512 }, (_, i) => p[i & 255]);
  const value = Float32Array.from({ length: 256 }, rnd);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = x - xi;
    const v = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const a = value[perm[X + perm[Y]]];
    const b = value[perm[X + 1 + perm[Y]]];
    const c = value[perm[X + perm[Y + 1]]];
    const d = value[perm[X + 1 + perm[Y + 1]]];
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
  };
}
const noise = valueNoise(1337);
function fbm(x, y, octaves) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x, y);
    norm += amp;
    x = x * 2.03 + 17.1;
    y = y * 2.03 - 9.7;
    amp *= 0.5;
  }
  return sum / norm;
}
/** Sharp-crested noise for mountain ranges, with the fine detail on the ridges. */
function ridged(x, y, octaves) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise(x, y) * 2 - 1);
    n *= n * weight;
    weight = clamp01(n * 1.6);
    sum += amp * n;
    norm += amp;
    x = x * 2.1 + 5.3;
    y = y * 2.1 + 1.7;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Where the road runs: its x at a distance z along the view (the camera looks towards −z). */
export const roadX = (z) => 120 + 80 * Math.sin(z / 1400 + 0.4) + 30 * Math.sin(z / 530);

/** The height of the land at (x, z): a flat valley along the road, rolling hills either
 *  side, and mountains that rise with distance, all around a low rise where the camera stands. */
export function groundHeight(x, z) {
  const valley = smooth(40, 900, Math.abs(x - roadX(z)));
  const hills = (fbm(x / 2400, z / 2400, 4) - 0.42) * 300;
  const detail = (fbm(x / 520 + 31, z / 520 - 7, 3) - 0.5) * 60;
  const far = smooth(2600, 11500, Math.hypot(x * 0.75, z + 1200));
  const peaks = (ridged(x / 5600 + 2.3, z / 5600 + 7.1, 4) * 0.55 + fbm(x / 3900 - 4, z / 3900 + 2, 4) * 0.45) * 2500 * far * far;
  const rise = 26 * Math.exp(-((x + 20) ** 2 + (z - 60) ** 2) / (2 * 260 ** 2));
  return -96 + hills * (0.2 + 0.8 * valley) + detail * (0.3 + 0.7 * valley) + peaks + rise;
}

/** The land as one mesh: fine near the camera's path, coarser with distance. */
function landGeometry() {
  const N = 240;
  const SPAN = 42000;
  const CZ = -700;
  const warp = (u) => Math.sign(u) * Math.abs(u) ** 2.3 * SPAN;
  const positions = new Float32Array((N + 1) * (N + 1) * 3);
  for (let j = 0; j <= N; j++) {
    const z = CZ + warp((j / N) * 2 - 1);
    for (let i = 0; i <= N; i++) {
      const x = warp((i / N) * 2 - 1);
      positions.set([x, groundHeight(x, z), z], (j * (N + 1) + i) * 3);
    }
  }
  const index = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + 1;
      const c = a + N + 1;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The road: a ribbon laid on the land. */
function roadGeometry() {
  const points = [];
  const index = [];
  const half = 7;
  let row = 0;
  for (let z = 420; z >= -9000; z -= 36, row++) {
    const x = roadX(z);
    const dx = (roadX(z - 1) - roadX(z + 1)) / 2; // the way the road heads, to set its width square to it
    const len = Math.hypot(dx, 1);
    const nx = 1 / len;
    const nz = dx / len;
    for (const side of [-1, 1]) {
      const px = x + nx * half * side;
      const pz = z + nz * half * side;
      points.push(px, groundHeight(px, pz) + 1.4, pz);
    }
    if (row) index.push((row - 1) * 2, row * 2, (row - 1) * 2 + 1, (row - 1) * 2 + 1, row * 2, row * 2 + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(points.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setIndex(index);
  return geometry;
}

/** Cumulus clouds as height fields: four shapes in one texture, each a heap of round
 *  puffs with a flat base and billowing edges. R is the cloud's thickness; G and B the
 *  surface's slope, so the clouds can be lit from any side. */
/** A box blur of a square field, `r` pixels each way, in two running-sum passes. */
function boxBlur(src, W, r) {
  const n = 2 * r + 1;
  const tmp = new Float32Array(W * W);
  const out = new Float32Array(W * W);
  const clampI = (i) => Math.min(W - 1, Math.max(0, i));
  for (let y = 0; y < W; y++) {
    const row = y * W;
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += src[row + clampI(x)];
    for (let x = 0; x < W; x++) {
      tmp[row + x] = sum / n;
      sum += src[row + clampI(x + r + 1)] - src[row + clampI(x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += tmp[clampI(y) * W + x];
    for (let y = 0; y < W; y++) {
      out[y * W + x] = sum / n;
      sum += tmp[clampI(y + r + 1) * W + x] - tmp[clampI(y - r) * W + x];
    }
  }
  return out;
}

function cloudAtlas() {
  const W = 1024;
  const S = 512;
  const height = new Float32Array(W * W);
  const rnd = random(7);
  const billow = valueNoise(91);
  for (let cell = 0; cell < 4; cell++) {
    const ox = (cell % 2) * S;
    const oy = Math.floor(cell / 2) * S;
    const tall = [0.55, 0.9, 0.35, 0.72][cell];
    const base = 0.14;
    const puffs = [];
    for (let i = 0; i < 38; i++) {
      const u = (rnd() * 2 - 1) * (0.45 + 0.55 * rnd());
      const hump = 1 - u * u;
      const r = 0.06 + 0.1 * hump * (0.55 + 0.6 * rnd());
      puffs.push([0.5 + u * 0.37, base + r * 0.55 + hump * tall * 0.42 * rnd() ** 0.8, r]);
    }
    for (const [cx, cy, r] of puffs) {
      const x0 = Math.max(0, Math.floor((cx - r) * S));
      const x1 = Math.min(S - 1, Math.ceil((cx + r) * S));
      const y0 = Math.max(0, Math.floor((cy - r) * S));
      const y1 = Math.min(S - 1, Math.ceil((cy + r) * S));
      for (let py = y0; py <= y1; py++) {
        const dy = ((py + 0.5) / S - cy) / r;
        for (let px = x0; px <= x1; px++) {
          const dx = ((px + 0.5) / S - cx) / r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= 1) continue;
          const h = r * Math.sqrt(1 - d2);
          const k = (oy + py) * W + ox + px;
          if (h > height[k]) height[k] = h;
        }
      }
    }
    // billowing detail, a flat base, and nothing touching the cell's edges
    for (let py = 0; py < S; py++) {
      const v = (py + 0.5) / S;
      const flat = smooth(base - 0.012, base + 0.02, v);
      for (let px = 0; px < S; px++) {
        const u = (px + 0.5) / S;
        const k = (oy + py) * W + ox + px;
        let h = height[k];
        if (h <= 0) continue;
        const b = billow(u * 13 + cell * 9, v * 13) * 0.8 + billow(u * 34, v * 34 + cell * 5) * 0.2;
        h = Math.max(0, h + (b - 0.5) * 0.04 * smooth(0, 0.05, h));
        height[k] = h * flat * smooth(0, 0.03, Math.min(u, 1 - u, v, 1 - v));
      }
    }
  }
  // The light follows a smoothed copy of the shape, so it reads as one soft mass rather
  // than a pile of balls; the edges are frayed with fine noise (alpha channel).
  const rounded = boxBlur(boxBlur(height, W, 4), W, 4);
  const fray = valueNoise(37);
  const data = new Uint8Array(W * W * 4);
  const at = (x, y) => rounded[Math.min(W - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const h = height[y * W + x];
      // slope from the neighbours, in the same units as the height (a cell is 1 across)
      const gx = ((at(x + 1, y) - at(x - 1, y)) * S) / 2;
      const gy = ((at(x, y + 1) - at(x, y - 1)) * S) / 2;
      const len = Math.hypot(gx, gy, 1);
      const k = (y * W + x) * 4;
      data[k] = Math.min(255, Math.round((h / 0.2) * 255));
      data[k + 1] = Math.round(((-gx / len) * 0.5 + 0.5) * 255);
      data[k + 2] = Math.round(((-gy / len) * 0.5 + 0.5) * 255);
      const u = x / S;
      const v = y / S;
      data[k + 3] = Math.round((fray(u * 26, v * 26) * 0.6 + fray(u * 61 + 3, v * 61) * 0.4) * 255);
    }
  }
  const texture = new THREE.DataTexture(data, W, W);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const NOISE_GLSL = `
  float hash(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  const mat2 turn = mat2(1.6, 1.2, -1.2, 1.6);
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = turn * p; a *= 0.5; } return v; }`;

// The land, the road and the poles: lit by the sun (or the moon) and the sky, shaded by
// the clouds passing over, and faded into the air with distance.
const LAND = {
  vertexShader: `
    varying vec3 vWorld;
    varying vec3 vNormal;
    #ifdef TREE
      varying vec3 vTint;
      varying float vLocalY;
    #endif
    void main() {
      #ifdef USE_INSTANCING
        mat4 m = modelMatrix * instanceMatrix;
      #else
        mat4 m = modelMatrix;
      #endif
      #ifdef TREE
        vLocalY = position.y;
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #else
          vTint = vec3(1.0);
        #endif
      #endif
      vec4 w = m * vec4(position, 1.0);
      vWorld = w.xyz;
      vNormal = normalize(mat3(m) * normal);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform vec3 sunDir, sunColor, skyColor, fogColor, grass, rock, snowColor, paint;
    uniform float fogDensity, fadeFar, snowLine, shadows, painted, flash, wet;
    uniform vec2 shadowOffset;
    varying vec3 vWorld;
    varying vec3 vNormal;
    #ifdef TREE
      varying vec3 vTint;
      varying float vLocalY;
    #endif
    ${NOISE_GLSL}
    void main() {
      vec3 n = normalize(vNormal);
      float slope = 1.0 - n.y;
      float h = vWorld.y;
      vec3 albedo = paint;
      if (painted < 0.5) {
        // fields and woods in patches, rock on steep and high ground, snow above the snow line
        float a = noise(vWorld.xz / 210.0);
        float b = noise(vWorld.xz / 41.0 + 11.0);
        float fields = noise(vWorld.xz / 950.0 + 3.0);
        float woods = smoothstep(0.55, 0.75, noise(vWorld.xz / 1700.0 - 7.0) * 0.7 + a * 0.3);
        albedo = mix(grass, grass * vec3(1.25, 1.12, 0.78), smoothstep(0.35, 0.8, fields)); // dry grass and fields
        albedo = mix(albedo, grass * vec3(0.55, 0.62, 0.6), woods); // darker woods
        albedo *= (0.78 + 0.34 * a) * (0.92 + 0.14 * b);
        // Close up the grass has texture: tufts, and streaks combed by the wind. Each scale
        // fades out before it is too fine for the pixels to show, so nothing shimmers.
        float px = length(fwidth(vWorld.xz));
        float tufts = noise(vWorld.xz / 2.6) * 0.6 + noise(vWorld.xz / 1.1 + 7.0) * 0.4;
        float combed = noise(vec2(vWorld.x / 1.5, vWorld.z / 8.0) + 3.0);
        albedo *= mix(1.0, 0.78 + 0.44 * tufts * (0.7 + 0.6 * combed), 1.0 - smoothstep(0.3, 1.1, px));
        albedo *= mix(1.0, 0.86 + 0.28 * noise(vWorld.xz / 14.0 - 5.0), 1.0 - smoothstep(2.5, 8.0, px));
        albedo = mix(albedo, rock, smoothstep(0.16, 0.42, slope + (h - 250.0) / 2600.0));
        float snowy = smoothstep(snowLine - 70.0, snowLine + 70.0, h + b * 140.0 - slope * 260.0);
        albedo = mix(albedo, snowColor, snowy);
        albedo *= 1.0 - wet * 0.35 * (1.0 - snowy);
      }
      #ifdef TREE
        // a crown of leaves: each tree its own green, darker inside and underneath, with
        // clumps of foliage, and snow on top when it snows
        float leaf = noise(vWorld.xz * 0.8 + vWorld.y * 0.6);
        albedo *= vTint * mix(0.4, 1.1, smoothstep(-0.1, 1.7, vLocalY)) * mix(1.0, 0.8 + 0.4 * leaf, 1.0 - smoothstep(0.4, 1.4, length(fwidth(vWorld.xz))));
        albedo = mix(albedo, snowColor * 0.92, smoothstep(snowLine - 70.0, snowLine + 70.0, h) * smoothstep(0.3, 0.8, n.y));
      #endif
      // the shadows of the clouds, drifting with them
      float shade = smoothstep(0.45, 0.62, fbm((vWorld.xz + shadowOffset) / 1900.0)) * shadows;
      float sun = max(dot(n, sunDir), 0.0) * (1.0 - shade * 0.75);
      vec3 c = albedo * (sunColor * sun + skyColor * (0.6 + 0.4 * n.y)) * (1.0 + flash * 3.0);
      float dist = length(vWorld - cameraPosition);
      c = mix(c, fogColor, 1.0 - exp(-dist * fogDensity));
      gl_FragColor = vec4(c, 1.0 - smoothstep(fadeFar * 0.55, fadeFar, dist));
      #include <colorspace_fragment>
    }`,
};

// A cumulus: a camera-facing card drawn as a solid cloud, from the height field above.
const CUMULUS = {
  vertexShader: `
    uniform vec2 size;
    uniform float soft;
    varying vec2 vUv;
    varying vec3 vRight, vUp, vBack, vWorld;
    void main() {
      vec3 base = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      // under a grey sky a heap of cloud spreads into a low, ragged layer
      vec2 s = size * vec2(1.0 + soft * 1.6, 1.0 - soft * 0.4);
      // turned to face the camera, standing on its flat base
      vRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vBack = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
      vec3 p = base + vRight * position.x * s.x + vUp * (position.y + 0.5) * s.y;
      vUv = uv;
      vWorld = p;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D atlas;
    uniform vec4 cell;
    uniform float flip, opacity, glow, fogDensity, flash, soft;
    uniform vec3 sunDir, lit, shade, rim, fogColor;
    varying vec2 vUv;
    varying vec3 vRight, vUp, vBack, vWorld;
    void main() {
      vec2 uv = vec2(mix(vUv.x, 1.0 - vUv.x, flip), vUv.y);
      vec4 t = texture2D(atlas, cell.xy + uv * cell.zw);
      // frayed at the edges, never cut out; under a grey sky they melt into it
      float thick = t.r + (t.a - 0.5) * 0.18 * (1.0 - smoothstep(0.04, 0.4, t.r));
      float a = smoothstep(0.02, mix(0.24, 0.5, soft), thick) * opacity;
      if (a < 0.003) discard;
      vec3 nl = vec3((t.g * 2.0 - 1.0) * (1.0 - 2.0 * flip), t.b * 2.0 - 1.0, 0.0);
      nl.z = sqrt(max(0.0, 1.0 - dot(nl.xy, nl.xy)));
      vec3 n = normalize(vRight * nl.x + vUp * nl.y + vBack * nl.z);
      // soft light with a long fall into shadow, brighter tops under the open sky, a darker base
      vec3 light = normalize(mix(sunDir, vec3(0.0, 1.0, 0.0), soft * 0.8));
      vec3 c = mix(shade, lit, smoothstep(-0.5, 0.9, dot(n, light)));
      c *= mix(0.74, 1.1, smoothstep(-0.6, 0.8, n.y));
      c *= mix(0.74, 1.0, smoothstep(0.1, 0.36, uv.y));
      // the sun behind a cloud lights its edges and shines through where it is thin
      vec3 view = normalize(vWorld - cameraPosition);
      float behind = max(0.0, dot(view, sunDir));
      float edge = 1.0 - smoothstep(0.02, 0.4, thick);
      // brightest on the edge that faces the sun across the screen
      vec2 sunOnCard = normalize(vec2(dot(sunDir, vRight), dot(sunDir, vUp)) + vec2(1e-4));
      float facing = smoothstep(-0.1, 0.8, dot(normalize(nl.xy + vec2(1e-4)), sunOnCard));
      c += rim * glow * (1.0 - soft) * (edge * facing * pow(behind, 4.0) * 1.6 + (1.0 - smoothstep(0.0, 0.7, thick)) * pow(behind, 10.0) * 0.6);
      c = mix(c, fogColor, soft * 0.35 * edge);
      c *= 1.0 + flash * 2.5;
      float dist = length(vWorld - cameraPosition);
      c = mix(c, fogColor, 1.0 - exp(-dist * fogDensity));
      gl_FragColor = vec4(c, a);
      #include <colorspace_fragment>
    }`,
};

// The sea of cloud below once the camera is above the cloud layer.
const SEA_SHADER = {
  vertexShader: `
    varying vec3 vWorld;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform vec3 sunDir, lit, shade, fogColor;
    uniform float coverage, opacity, fogDensity, flash;
    uniform vec2 offset;
    varying vec3 vWorld;
    ${NOISE_GLSL}
    void main() {
      vec2 p = (vWorld.xz + offset) / 2300.0;
      float n = fbm(p);
      float edge = mix(0.66, 0.34, coverage);
      float d = smoothstep(edge, edge + 0.13, n);
      if (d < 0.01) discard;
      // lit on the side towards the sun: compare with the cloud a little that way
      vec2 toward = normalize(sunDir.xz + vec2(1e-4)) * 0.03;
      float lightAmt = clamp(0.5 + (n - fbm(p + toward)) * 9.0 + sunDir.y * 0.3, 0.0, 1.0);
      vec3 c = mix(shade, lit, lightAmt) * (0.86 + 0.14 * d) * (1.0 + flash * 2.5);
      float dist = length(vWorld - cameraPosition);
      float fog = 1.0 - exp(-dist * fogDensity);
      c = mix(c, fogColor, fog);
      gl_FragColor = vec4(c, d * opacity * (1.0 - fog * 0.3));
      #include <colorspace_fragment>
    }`,
};

function canvasTexture(size, draw, height = size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height;
  draw(c.getContext('2d'), size, height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const softDot = () => canvasTexture(64, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, s, s);
});
// The sun's glare in the lens: a soft bloom, a long thin streak and faint ghosts.
const bloom = () => canvasTexture(256, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.05, 'rgba(255,250,236,0.9)');
  r.addColorStop(0.18, 'rgba(255,226,180,0.32)');
  r.addColorStop(0.5, 'rgba(255,205,160,0.08)');
  r.addColorStop(1, 'rgba(255,200,160,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, s, s);
});
const streak = () => canvasTexture(512, (g, w, h) => {
  const across = g.createLinearGradient(0, 0, w, 0);
  across.addColorStop(0, 'rgba(255,255,255,0)');
  across.addColorStop(0.5, 'rgba(255,255,255,1)');
  across.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = across;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-in';
  const down = g.createLinearGradient(0, 0, 0, h);
  down.addColorStop(0, 'rgba(0,0,0,0)');
  down.addColorStop(0.5, 'rgba(0,0,0,1)');
  down.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = down;
  g.fillRect(0, 0, w, h);
}, 16);
const ring = () => canvasTexture(128, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,0.5)');
  r.addColorStop(0.7, 'rgba(255,255,255,0.7)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, s, s);
});

// Per look: the clouds (lit, shade, rim), the sunlight and skylight on the land (colour and
// strength), and the land's own colours.
const LOOKS = {
  day: { cloud: ['#ffffff', '#a9b7cc', '#fff6e2'], sun: ['#fff1dc', 2.5], sky: ['#9dbbe2', 0.55], grass: '#58693f', rock: '#6b665f' },
  golden: { cloud: ['#ffd1a0', '#837a98', '#ffe4b0'], sun: ['#ffae66', 2.3], sky: ['#b49ab4', 0.42], grass: '#5d6440', rock: '#6f6058' },
  night: { cloud: ['#8796bd', '#1a2140', '#cdd8f6'], sun: ['#a9bcec', 0.5], sky: ['#1a2547', 0.42], grass: '#3f4a3c', rock: '#4c4b52' },
  cloudy: { cloud: ['#eef1f5', '#8b97ab', '#ffffff'], sun: ['#fff4e4', 1.2], sky: ['#a8b6c8', 0.7], grass: '#56653f', rock: '#68645e' },
  rain: { cloud: ['#c3c9d2', '#868e9b', '#d2d8e2'], sun: ['#e8eef6', 0.35], sky: ['#8d98a8', 0.62], grass: '#4b5a3a', rock: '#5c5a57' },
  storm: { cloud: ['#7f8597', '#3a3f4e', '#a6afc8'], sun: ['#d9e0ee', 0.15], sky: ['#5d6576', 0.5], grass: '#3f4c33', rock: '#4f4e4d' },
  snow: { cloud: ['#f2f4f8', '#a2adc0', '#ffffff'], sun: ['#fff6ea', 0.9], sky: ['#c3cfdd', 0.8], grass: '#5b6648', rock: '#6c6a68' },
  fog: { cloud: ['#e2e6eb', '#a7aeba', '#ffffff'], sun: ['#fff6ea', 0.5], sky: ['#c6ccd3', 0.75], grass: '#56643f', rock: '#68645e' },
};

export function createScenery(scene, camera, renderer) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd = random(2026);
  const range = (lo, hi) => lo + rnd() * (hi - lo);
  const color = (hex) => new THREE.Color(hex);

  // ── The land, the road and the power lines ──
  const landUniforms = {
    sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: color('#ffffff') }, skyColor: { value: color('#9dbbe2') },
    fogColor: { value: color('#a9bccd') }, fogDensity: { value: 1 / 9000 }, fadeFar: { value: 36000 },
    grass: { value: color(LOOKS.day.grass) }, rock: { value: color(LOOKS.day.rock) }, snowColor: { value: color('#eef2f7') },
    snowLine: { value: 1500 }, shadows: { value: 0.5 }, shadowOffset: { value: new THREE.Vector2() }, flash: { value: 0 }, wet: { value: 0 },
    paint: { value: color('#000000') }, painted: { value: 0 },
  };
  const landMaterial = (paint) => new THREE.ShaderMaterial({
    ...LAND,
    uniforms: { ...landUniforms, paint: { value: paint ? color(paint) : color('#000000') }, painted: { value: paint ? 1 : 0 } },
    transparent: !paint,
    depthWrite: true,
  });
  const land = new THREE.Mesh(landGeometry(), landMaterial());
  land.renderOrder = -1;
  land.frustumCulled = false;
  const road = new THREE.Mesh(roadGeometry(), landMaterial('#34363a'));
  road.frustumCulled = false;

  const poleGeometry = new THREE.BoxGeometry(1.1, 1, 1.1);
  poleGeometry.translate(0, 0.5, 0);
  const poles = new THREE.InstancedMesh(poleGeometry, landMaterial('#3b342e'), POLES * 3);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const wirePoints = [];
  let previous = null;
  for (let i = 0; i < POLES; i++) {
    const z = 40 - i * 92;
    const x = roadX(z) + 13;
    const y = groundHeight(x, z) - 2;
    const tall = 40;
    m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, tall, 1));
    poles.setMatrixAt(i * 3, m4);
    m4.compose(new THREE.Vector3(x, y + tall - 3, z), q, new THREE.Vector3(11, 0.7, 0.7));
    poles.setMatrixAt(i * 3 + 1, m4);
    m4.compose(new THREE.Vector3(x, y + tall - 7, z), q, new THREE.Vector3(7, 0.6, 0.6));
    poles.setMatrixAt(i * 3 + 2, m4);
    const ends = [[x - 5, y + tall - 3, z], [x + 5, y + tall - 3, z], [x - 3.2, y + tall - 7, z], [x + 3.2, y + tall - 7, z]];
    if (previous) {
      ends.forEach((end, k) => {
        const from = previous[k];
        for (let s = 0; s < 12; s++) {
          const at = (t) => [lerp(from[0], end[0], t), lerp(from[1], end[1], t) - Math.sin(Math.PI * t) * 5, lerp(from[2], end[2], t)];
          wirePoints.push(...at(s / 12), ...at((s + 1) / 12));
        }
      });
    }
    previous = ends;
  }
  poles.instanceMatrix.needsUpdate = true;
  poles.frustumCulled = false;
  const wires = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x1a1c20, transparent: true, opacity: 0.85, fog: true, toneMapped: false }));
  wires.geometry.setAttribute('position', new THREE.Float32BufferAttribute(wirePoints, 3));
  wires.frustumCulled = false;
  scene.add(land, road, poles, wires);

  // ── Trees: hedgerows along the field edges, woods, and a few standing alone ──
  const treeGeometry = new THREE.IcosahedronGeometry(1, 1);
  treeGeometry.translate(0, 0.7, 0); // the crown's foot just below the ground
  const trees = new THREE.InstancedMesh(treeGeometry, new THREE.ShaderMaterial({
    ...LAND,
    defines: { TREE: '' },
    uniforms: { ...landUniforms, paint: { value: color('#34452b') }, painted: { value: 1 } },
  }), TREES);
  const grow = random(77); // their own random stream, so the clouds keep their places
  const spread = (lo, hi) => lo + grow() * (hi - lo);
  const up = new THREE.Vector3(0, 1, 0);
  const turn = new THREE.Quaternion();
  const tint = new THREE.Color();
  let planted = 0;
  const plant = (x, z, size) => {
    if (planted >= TREES) return;
    if (Math.abs(x - roadX(z)) < 24 || Math.hypot(x + 20, z - 60) < 900) return; // off the road, and far enough off to read as trees
    const y = groundHeight(x, z);
    const slope = Math.hypot(groundHeight(x + 8, z) - groundHeight(x - 8, z), groundHeight(x, z + 8) - groundHeight(x, z - 8)) / 16;
    if (slope > 0.5 || y > 460) return; // not on cliffs or high ground
    const r = size * spread(0.8, 1.25);
    m4.compose(new THREE.Vector3(x, y - 0.4, z), turn.setFromAxisAngle(up, grow() * Math.PI * 2), new THREE.Vector3(r, size * spread(1.1, 1.7), r));
    trees.setMatrixAt(planted, m4);
    trees.setColorAt(planted, tint.setRGB(spread(0.82, 1.15), spread(0.88, 1.15), spread(0.75, 1.05)));
    planted++;
  };
  for (let row = 0; row < 34; row++) {
    const x0 = spread(-2800, 2800);
    const z0 = spread(-6400, -700);
    const angle = (grow() < 0.5 ? 0 : Math.PI / 2) + spread(-0.3, 0.3);
    const length = spread(140, 640);
    for (let s = 0; s < length; s += spread(5, 14)) {
      if (grow() < 0.15) continue; // a gap in the hedge
      plant(x0 + Math.cos(angle) * s + spread(-3, 3), z0 + Math.sin(angle) * s + spread(-3, 3), spread(2.6, 6.4));
    }
  }
  for (let wood = 0; wood < 28; wood++) {
    const cx = spread(-3400, 3400);
    const cz = spread(-7500, -320);
    const radius = spread(60, 240);
    for (let i = 0, n = Math.round(radius * 0.26); i < n; i++) {
      const a = grow() * Math.PI * 2;
      const d = Math.sqrt(grow()) * radius;
      plant(cx + Math.cos(a) * d, cz + Math.sin(a) * d, spread(4, 7.5));
    }
  }
  for (let i = 0; i < 30; i++) plant(spread(-2000, 2000), spread(-2400, -900), spread(4.5, 7.5));
  trees.count = planted;
  trees.instanceMatrix.needsUpdate = true;
  trees.instanceColor.needsUpdate = true;
  trees.frustumCulled = false;
  scene.add(trees);

  // ── A few birds crossing the sky by day, now and then ──
  const birdPositions = new Float32Array(BIRDS * 18 * 3);
  const birdGeometry = new THREE.BufferGeometry();
  birdGeometry.setAttribute('position', new THREE.BufferAttribute(birdPositions, 3));
  const birds = new THREE.Mesh(birdGeometry, new THREE.MeshBasicMaterial({
    color: 0x1f232a, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false, fog: true, toneMapped: false,
  }));
  birds.frustumCulled = false;
  birds.visible = false;
  scene.add(birds);
  const eye = groundHeight(0, 0) + 10; // where the camera stands before it lifts off
  const flightFrom = new THREE.Vector3(-150, eye + 24, -70);
  const flightTo = new THREE.Vector3(400, eye + 120, -760);
  const heading = new THREE.Vector3(flightTo.x - flightFrom.x, 0, flightTo.z - flightFrom.z).normalize();
  const wingward = new THREE.Vector3(-heading.z, 0, heading.x);
  const flock = Array.from({ length: BIRDS }, (_, i) => {
    const rank = Math.ceil(i / 2);
    const side = i % 2 ? 1 : -1;
    return { back: rank * spread(7, 10), across: side * rank * spread(5.5, 8), lift: spread(-2.5, 2.5), phase: grow() * 6.28, rate: spread(6.5, 8.5), span: spread(2.8, 3.4) };
  });
  const bird = new THREE.Vector3();
  const corners = Array.from({ length: 7 }, () => new THREE.Vector3());
  function flyBirds(t, opacity) {
    birds.material.opacity = opacity;
    birds.visible = opacity > 0.01;
    if (!birds.visible) return;
    const p = ((t / 75) % 1) * 1.5 - 0.15; // across in about fifty seconds, then a pause
    let k = 0;
    for (const b of flock) {
      bird.lerpVectors(flightFrom, flightTo, p).addScaledVector(heading, -b.back).addScaledVector(wingward, b.across);
      bird.y += b.lift + Math.sin(t * 0.6 + b.phase) * 0.8;
      const flapping = smooth(-0.3, 0.3, Math.sin(t * 0.45 + b.phase));
      const f = lerp(0.15, Math.sin(t * b.rate + b.phase), flapping);
      const s = b.span;
      const c = 0.24 * s;
      const [s1, s2, e, e2, tip] = corners;
      s1.copy(bird).addScaledVector(heading, c * 0.5);
      s2.copy(bird).addScaledVector(heading, -c * 0.5);
      for (const side of [-1, 1]) {
        e.copy(bird).addScaledVector(wingward, side * 0.26 * s);
        e.y += 0.07 * s + 0.16 * s * f;
        e2.copy(e).addScaledVector(heading, -c * 0.55);
        tip.copy(bird).addScaledVector(wingward, side * 0.52 * s).addScaledVector(heading, -c * 0.35);
        tip.y += -0.02 * s + 0.36 * s * f;
        for (const v of [s1, s2, e2, s1, e2, e, e, e2, tip]) { birdPositions[k++] = v.x; birdPositions[k++] = v.y; birdPositions[k++] = v.z; }
      }
    }
    birdGeometry.attributes.position.needsUpdate = true;
  }

  // Town lights in the low ground, for the night.
  const lightPositions = [];
  const lightColors = [];
  for (let town = 0; town < 22; town++) {
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 30; tries++) {
      x = range(-9000, 9000);
      z = range(-15000, -700);
      if (groundHeight(x, z) < 40) break;
    }
    const count = Math.round(LIGHTS / 22);
    const spread = range(120, 420);
    for (let i = 0; i < count; i++) {
      const lx = x + (rnd() + rnd() + rnd() - 1.5) * spread;
      const lz = z + (rnd() + rnd() + rnd() - 1.5) * spread;
      lightPositions.push(lx, groundHeight(lx, lz) + 3, lz);
      const warm = rnd();
      lightColors.push(1, lerp(0.78, 0.9, warm), lerp(0.5, 0.75, warm));
    }
  }
  const lightGeometry = new THREE.BufferGeometry();
  lightGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lightPositions, 3));
  lightGeometry.setAttribute('color', new THREE.Float32BufferAttribute(lightColors, 3));
  const lights = new THREE.Points(lightGeometry, new THREE.PointsMaterial({
    map: softDot(), size: 3.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: true, toneMapped: false, blending: THREE.AdditiveBlending,
  }));
  lights.frustumCulled = false;
  scene.add(lights);

  // ── Clouds ──
  const atlas = cloudAtlas();
  const cloudShared = {
    atlas: { value: atlas }, sunDir: landUniforms.sunDir, fogColor: landUniforms.fogColor, flash: landUniforms.flash,
    lit: { value: color('#ffffff') }, shade: { value: color('#9fb0c8') }, rim: { value: color('#fff6e2') },
    glow: { value: 1 }, fogDensity: { value: 1 / 14000 }, soft: { value: 0 },
  };
  const card = new THREE.PlaneGeometry(1, 1);
  const clouds = Array.from({ length: CLOUDS }, (_, i) => {
    const far = i < FAR_CLOUDS;
    const w = far ? range(2600, 4200) : range(650, 1700);
    const c = i % 4;
    const uniforms = {
      ...cloudShared,
      size: { value: new THREE.Vector2(w, w * (far ? 1 : 0.9)) },
      cell: { value: new THREE.Vector4((c % 2) * 0.5, Math.floor(c / 2) * 0.5, 0.5, 0.5) },
      flip: { value: rnd() < 0.5 ? 1 : 0 },
      opacity: { value: 0 },
    };
    const mesh = new THREE.Mesh(card, new THREE.ShaderMaterial({ ...CUMULUS, uniforms, transparent: true, depthWrite: false }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.position.set(far ? range(-12000, 12000) : range(-7000, 7000), CLOUD_BASE + range(-30, 110), far ? range(-19000, -12500) : range(-13000, 2500));
    mesh.userData = { far, w, order: rnd() };
    scene.add(mesh);
    return mesh;
  });
  // the near clouds come and go with the cover in a fixed order, so a change of cover never reshuffles them
  const near = clouds.filter((c) => !c.userData.far).sort((a, b) => a.userData.order - b.userData.order);

  const seaUniforms = {
    sunDir: landUniforms.sunDir, fogColor: landUniforms.fogColor, flash: landUniforms.flash, lit: cloudShared.lit, shade: cloudShared.shade,
    coverage: { value: 0.5 }, opacity: { value: 0 }, fogDensity: { value: 1 / 30000 }, offset: { value: new THREE.Vector2() },
  };
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(140000, 140000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    ...SEA_SHADER, uniforms: seaUniforms, transparent: true, depthWrite: false,
  }));
  sea.position.y = CLOUD_TOP - 60;
  sea.frustumCulled = false;
  sea.renderOrder = 0;
  sea.visible = false;
  scene.add(sea);

  // ── Dust in the air near the camera: it drifts past as the camera climbs ──
  const dustPositions = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) dustPositions.set([range(-120, 120), range(-80, 80), range(-160, -10)], i * 3);
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({
    map: softDot(), size: 2.2, sizeAttenuation: false, color: 0xfff6e8, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false,
  }));
  dust.frustumCulled = false;
  dust.renderOrder = 3;
  const dustAnchor = new THREE.Vector3();
  scene.add(dust);

  // ── A rare shooting star ──
  const meteorGeometry = new THREE.BufferGeometry();
  meteorGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
  meteorGeometry.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 0.8, 0.88, 1, 0], 4));
  const meteor = new THREE.Line(meteorGeometry, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  meteor.frustumCulled = false;
  meteor.renderOrder = -2;
  meteor.visible = false;
  scene.add(meteor);
  let shot = null;
  let nextShot = 6;

  // ── Glare, drawn flat over the frame ──
  const overlay = new THREE.Scene();
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const additive = (map, tint) => new THREE.Sprite(new THREE.SpriteMaterial({ map, color: tint, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  const glare = additive(bloom(), 0xffffff);
  const flare = additive(streak(), 0xbcd2ff);
  const ringMap = ring();
  const ghosts = [[0.42, 0.05, 0xffd9a8, 0.05], [0.72, 0.035, 0xa8c8ff, 0.06], [1.2, 0.16, 0xc9b8ff, 0.025], [1.55, 0.06, 0xffe2b8, 0.04]]
    .map(([at, size, tint, strength]) => Object.assign(additive(ringMap, tint), { userData: { at, size, strength } }));
  overlay.add(glare, flare, ...ghosts);

  // ── What to show, eased towards ──
  const want = { cover: 0.2, flare: 1, lights: 0, dust: 0, meteors: 0, birds: 0, snowLine: 1500, wet: 0, glow: 1, sea: 0.4, sun: 2.5, sky: 0.55, soft: 0 };
  const now = { ...want };
  const pal = { lit: color('#fff'), shade: color('#9fb0c8'), rim: color('#fff6e2'), sun: color('#fff1dc'), sky: color('#9dbbe2'), grass: color(LOOKS.day.grass), rock: color(LOOKS.day.rock) };
  const target = { lit: color('#fff'), shade: color('#9fb0c8'), rim: color('#fff6e2'), sun: color('#fff1dc'), sky: color('#9dbbe2'), grass: color(LOOKS.day.grass), rock: color(LOOKS.day.rock) };
  const fogTarget = color('#a9bccd');
  const tmp = color('#000');
  const wind = new THREE.Vector2(1, 0);
  let windSpeed = 8;
  let time = 0;
  const sunNdc = new THREE.Vector3();
  const lightScaled = new THREE.Color();

  function applyLook(look, into) {
    into.lit.set(look.cloud[0]);
    into.shade.set(look.cloud[1]);
    into.rim.set(look.cloud[2]);
    into.sun.set(look.sun[0]);
    into.sky.set(look.sky[0]);
    into.grass.set(look.grass);
    into.rock.set(look.rock);
  }

  return {
    /** The weather to show: `mood` from mood.js, with what the sky made of it. */
    set(mood, { night, golden, dusk, haze }) {
      const key = night && !golden ? 'night' : golden ? 'golden' : mood.mood === 'clear' ? 'day' : mood.mood;
      const look = LOOKS[key] ?? LOOKS.day;
      applyLook(look, target);
      want.sun = look.sun[1];
      want.sky = look.sky[1];
      if (golden && dusk > 0.35) {
        // dusk deepening into night
        const k = (dusk - 0.35) / 0.65;
        const n = LOOKS.night;
        target.lit.lerp(tmp.set(n.cloud[0]), k);
        target.shade.lerp(tmp.set(n.cloud[1]), k);
        target.rim.lerp(tmp.set(n.cloud[2]), k);
        target.sun.lerp(tmp.set(n.sun[0]), k);
        target.sky.lerp(tmp.set(n.sky[0]), k);
        target.grass.lerp(tmp.set(n.grass), k);
        want.sun = lerp(want.sun, n.sun[1], k);
        want.sky = lerp(want.sky, n.sky[1], k);
      }
      if (night && !mood.moon) want.sun *= 0.3; // no moon: only starlight
      const covered = mood.rain || mood.snow || mood.mood === 'fog';
      // under a grey sky (overcast, rain, snow, fog) only a few clouds stand out from it
      const grey = covered || mood.clouds > 0.85;
      want.cover = covered ? 0.25 : grey ? 0.45 : mood.clouds;
      want.soft = covered ? 1 : mood.mood === 'storm' ? 0.7 : grey ? 0.6 : 0;
      want.sea = covered ? 0.95 : Math.max(0.42, mood.clouds);
      const clearish = !covered && mood.mood !== 'storm';
      want.flare = clearish && !night ? clamp01(1 - mood.clouds * 1.25) : 0;
      want.lights = night ? 1 : golden ? clamp01((dusk - 0.2) * 2) : 0;
      want.dust = clearish && !night ? 1 : 0;
      want.birds = clearish && !night && !reduce && (!golden || dusk < 0.5) ? 1 : 0;
      want.meteors = night && clearish && mood.clouds < 0.6 ? 1 : 0;
      want.glow = night ? 0.5 : covered ? 0.35 : 1;
      want.snowLine = mood.snow ? -500 : mood.frost > 0.6 ? 250 : lerp(1500, 900, mood.frost);
      want.wet = mood.rain ? 1 : 0;
      fogTarget.copy(haze);
      const toward = ((mood.wind.direction + 180) % 360) * RAD;
      wind.set(Math.sin(toward), -Math.cos(toward));
      windSpeed = Math.max(3, mood.wind.speed);
    },

    /** Each frame, before the scene is drawn. `light` is the unit vector to the sun (or the
     *  moon); `sunHeight` the sun's height in degrees; `space` how far towards space the
     *  camera has climbed (0 to 1); `fog` the sky's haze, 0 to 1. Returns how deep in cloud
     *  the camera is, 0 to 1, for the sky to mist the view. */
    update(dt, t, { light, sunHeight, space, fog, flash }) {
      const k = reduce ? 1 : 1 - 0.965 ** (dt * 60);
      for (const key of Object.keys(want)) now[key] = lerp(now[key], want[key], k);
      for (const key of Object.keys(pal)) pal[key].lerp(target[key], k);
      landUniforms.fogColor.value.lerp(fogTarget, k);
      if (!reduce) time += dt;
      const camY = camera.position.y;

      // The light: sunlight by day, moonlight by night, both through the weather.
      landUniforms.sunDir.value.copy(light);
      lightScaled.copy(pal.sun).multiplyScalar(now.sun * smooth(-0.08, 0.12, light.y));
      landUniforms.sunColor.value.copy(lightScaled);
      landUniforms.skyColor.value.copy(pal.sky).multiplyScalar(now.sky);
      landUniforms.grass.value.copy(pal.grass);
      landUniforms.rock.value.copy(pal.rock);
      landUniforms.snowLine.value = now.snowLine;
      landUniforms.wet.value = now.wet;
      landUniforms.flash.value = flash;
      landUniforms.shadows.value = clamp01(now.cover * 1.6) * (1 - clamp01(now.cover - 0.8) * 3) * smooth(-0.05, 0.2, light.y);
      // the air: thicker with haze, thinner (and darker) as the camera climbs towards space
      landUniforms.fogDensity.value = lerp(1 / 10000, 1 / 900, fog) * lerp(1, 0.55, space);
      landUniforms.fadeFar.value = lerp(36000, 9000, fog);
      cloudShared.fogDensity.value = lerp(1 / 16000, 1 / 1500, fog) * (1 + now.soft * 2);
      cloudShared.lit.value.copy(pal.lit);
      cloudShared.shade.value.copy(pal.shade);
      cloudShared.rim.value.copy(pal.rim);
      cloudShared.glow.value = now.glow;
      cloudShared.soft.value = now.soft;

      // The clouds drift on the wind; their shadows go with them.
      const drift = reduce ? 0 : windSpeed * 0.9 * dt;
      landUniforms.shadowOffset.value.addScaledVector(wind, -drift);
      seaUniforms.offset.value.addScaledVector(wind, -drift * 0.6);
      const visibleNear = Math.round(now.cover * near.length);
      // Below the cloud layer the clouds stand in the sky; climbing through it they thin
      // away, and from above it they are the sea of cloud.
      const below = 1 - smooth(CLOUD_TOP - 160, CLOUD_TOP + 220, camY);
      for (const cloud of clouds) {
        const { far, w } = cloud.userData;
        const p = cloud.position;
        p.x += wind.x * drift;
        p.z += wind.y * drift;
        if (far) {
          if (p.x > 13000) p.x -= 26000;
          if (p.x < -13000) p.x += 26000;
        } else {
          if (p.x > 7500) p.x -= 15000;
          if (p.x < -7500) p.x += 15000;
          if (p.z > 3000) p.z -= 16000;
          if (p.z < -13000) p.z += 16000;
        }
        const shown = far ? lerp(0.75, 1, now.cover) : clamp01(visibleNear - near.indexOf(cloud));
        const dist = p.distanceTo(camera.position);
        const close = smooth(w * 0.12, w * 0.55, dist); // thin away rather than fill the screen
        cloud.material.uniforms.opacity.value = shown * close * below * (far ? 1 - fog * 0.7 : 1);
        cloud.visible = cloud.material.uniforms.opacity.value > 0.003;
      }
      seaUniforms.coverage.value = now.sea;
      seaUniforms.opacity.value = smooth(CLOUD_TOP - 40, CLOUD_TOP + 380, camY);
      seaUniforms.fogDensity.value = lerp(1 / 34000, 1 / 9000, fog);
      sea.visible = seaUniforms.opacity.value > 0.002;
      sea.position.x = camera.position.x;
      sea.position.z = camera.position.z;

      // Lights at night, and dust in the sun.
      lights.material.opacity = now.lights * (1 - fog * 0.85);
      lights.visible = lights.material.opacity > 0.01;
      dust.material.opacity = now.dust * 0.32 * (1 - space);
      flyBirds(t, now.birds * (1 - smooth(eye + 60, eye + 260, camY)));
      dust.visible = dust.material.opacity > 0.01;
      if (dust.visible) {
        // the specks stay put in the air and are carried round the camera as it moves
        dustAnchor.copy(camera.position);
        const wrap = (v, size) => ((v % size) + size) % size - size / 2;
        for (let i = 0; i < DUST; i++) {
          const o = i * 3;
          if (!reduce) {
            dustPositions[o] += (Math.sin(time * 0.3 + i) * 0.8 + wind.x * 1.5) * dt;
            dustPositions[o + 1] += Math.cos(time * 0.25 + i * 1.3) * 0.5 * dt;
          }
        }
        dust.position.set(0, 0, 0);
        const local = dustGeometry.attributes.position;
        for (let i = 0; i < DUST; i++) {
          const o = i * 3;
          dustPositions[o] = dustAnchor.x + wrap(dustPositions[o] - dustAnchor.x, 240);
          dustPositions[o + 1] = dustAnchor.y + wrap(dustPositions[o + 1] - dustAnchor.y, 160);
          dustPositions[o + 2] = dustAnchor.z - 85 + wrap(dustPositions[o + 2] - dustAnchor.z + 85, 170);
        }
        local.needsUpdate = true;
      }

      // Now and then on a clear night, a shooting star.
      if (!reduce && now.meteors > 0.5 && !shot && t > nextShot) {
        const az = range(-45, 45) * RAD;
        const el = range(16, 42) * RAD;
        const from = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(9000);
        const dir = new THREE.Vector3(rnd() < 0.5 ? 1 : -1, -range(0.25, 0.55), range(-0.2, 0.2)).normalize();
        shot = { from, dir, age: 0, life: range(0.6, 1) };
      }
      meteor.visible = !!shot;
      if (shot) {
        shot.age += dt;
        const a = shot.age / shot.life;
        const head = shot.from.clone().addScaledVector(shot.dir, a * 2600).add(camera.position);
        const tail = head.clone().addScaledVector(shot.dir, -800 * Math.min(1, a * 3));
        meteorGeometry.attributes.position.array.set([head.x, head.y, head.z, tail.x, tail.y, tail.z]);
        meteorGeometry.attributes.position.needsUpdate = true;
        meteorGeometry.attributes.color.array[3] = Math.sin(Math.PI * Math.min(1, a)) * 0.8;
        meteorGeometry.attributes.color.needsUpdate = true;
        if (a >= 1) { shot = null; nextShot = t + range(9, 22); }
      }

      // The glare: on the line from the sun through the middle of the view.
      sunNdc.copy(light).multiplyScalar(10000).add(camera.position).project(camera);
      const onScreen = sunNdc.z < 1 && Math.abs(sunNdc.x) < 1.3 && Math.abs(sunNdc.y) < 1.3;
      const strength = onScreen && sunHeight > -2 ? now.flare * smooth(-2, 3, sunHeight) : 0;
      const aspect = camera.aspect;
      glare.position.set(sunNdc.x, sunNdc.y, 0);
      glare.scale.set(0.44 / aspect, 0.44, 1);
      glare.material.opacity = strength * 0.55;
      flare.position.set(sunNdc.x, sunNdc.y, 0);
      flare.scale.set(1.9, 0.012, 1);
      flare.material.opacity = strength * 0.16;
      for (const g of ghosts) {
        const { at, size, strength: ghost } = g.userData;
        g.position.set(sunNdc.x * (1 - at * 2), sunNdc.y * (1 - at * 2), 0);
        g.scale.set(size / aspect, size, 1);
        g.material.opacity = strength * ghost;
      }

      // How deep in cloud the camera is, climbing through the layer.
      return smooth(CLOUD_BASE + 120, CLOUD_BASE + 380, camY) * (1 - smooth(CLOUD_TOP - 140, CLOUD_TOP + 120, camY)) * lerp(0.3, 0.85, clamp01(now.cover * 1.3));
    },

    /** The colour of the cloud the camera is in. */
    get cloudColor() { return pal.lit; },

    /** Drawn over the finished frame. */
    render() {
      if (glare.material.opacity < 0.01) return;
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(overlay, ortho);
      renderer.autoClear = auto;
    },
  };
}
