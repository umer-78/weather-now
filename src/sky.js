// The world behind the page: the sky over the place on screen, drawn as it really looks,
// over land that rolls away to the mountains (scenery.js). The sky itself is three.js's
// physically based model of sunlight scattering in the air (Preetham), so the blue, the
// haze and a sunset's reds come from the sun's real height there, worked out from the
// latitude, the date and the minute; the sun crosses the view as the day goes on, sinks
// through a long dusk, and the moon rises and sets on its own hours in its real phase.
// Clouds thicken with the measured cover and drift with the real wind, pushed on by its
// gusts. Rain falls at the measured rate and leans with the wind, beading and running down
// the lens; snow drifts and settles on the land; storms throw lightning; poor visibility
// hangs as haze. A hot day hazes the air and shimmers, a freezing one frosts the lens.
// The page is a flight: it opens on a crane shot down to a hillside by a road, and as it
// scrolls the camera climbs through the clouds to the edge of space, where the globe is.
// mood.js decides what to show; this only draws it. Without WebGL the page keeps a still
// gradient in the same mood (index.html).
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { createScenery, groundHeight } from './scenery.js';

const DROPS = 2600;
const FLAKES = 1600;
const STARS = 2400;
const FAR = 300000; // stars and the moon sit just inside the sky box
const RAD = Math.PI / 180;
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glow = (inner, outer) => canvasTexture(128, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, inner);
  r.addColorStop(0.3, inner);
  r.addColorStop(1, outer);
  g.fillStyle = r;
  g.fillRect(0, 0, s, s);
});

/** The moon as it is tonight: lit from the right while waxing, from the left while waning,
 *  with its seas and a few bright craters, and the faint earthshine on its dark side. */
function moonTexture(age) {
  // smooth noise for the seas, the same every night
  const value = Array.from({ length: 64 * 64 }, (_, i) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1);
  const noise = (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = x - xi;
    const v = y - yi;
    const at = (a, b) => value[((yi + b) & 63) * 64 + ((xi + a) & 63)];
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    return lerp(lerp(at(0, 0), at(1, 0), su), lerp(at(0, 1), at(1, 1), su), sv);
  };
  const craters = [[-0.32, -0.58, 0.07], [0.18, 0.62, 0.05], [0.52, 0.12, 0.04], [-0.6, 0.3, 0.05]];
  return canvasTexture(384, (g, s) => {
    const image = g.createImageData(s, s);
    const k = Math.cos(2 * Math.PI * age);
    const waxing = age < 0.5;
    for (let py = 0; py < s; py++) {
      for (let px = 0; px < s; px++) {
        const x = (px + 0.5) / (s / 2) - 1;
        const y = (py + 0.5) / (s / 2) - 1;
        const d = x * x + y * y;
        if (d > 1) continue;
        const edge = Math.sqrt(1 - y * y);
        // a soft terminator, as the real one is
        const lit = clamp01(((waxing ? x - k * edge : -k * edge - x) / edge) * 14 + 0.5);
        const seas = noise(x * 3 + 7, y * 3 + 3) * 0.6 + noise(x * 7, y * 7) * 0.4;
        let tone = 1 - 0.32 * smooth(0.45, 0.75, seas);
        for (const [cx, cy, r] of craters) {
          const c = Math.hypot(x - cx, y - cy) / r;
          if (c < 1.6) tone += 0.16 * Math.max(0, 1 - c) - 0.05 * smooth(1, 1.3, c) * (1 - smooth(1.3, 1.6, c));
        }
        const limb = 0.78 + 0.22 * Math.sqrt(1 - d);
        const shade = Math.min(1, tone * limb);
        const i = (py * s + px) * 4;
        image.data[i] = lerp(18, 236 * shade, lit);
        image.data[i + 1] = lerp(22, 240 * shade, lit);
        image.data[i + 2] = lerp(34, 246 * shade, lit);
        image.data[i + 3] = lerp(70, 255, lit) * Math.min(1, (1 - d) * 60); // earthshine on the dark side
      }
    }
    g.putImageData(image, 0, 0);
  });
}

// three.js's sky drifts its clouds one fixed way at one speed; this one carries them
// on the wind (an offset that builds up, so a change of wind never jumps them), and
// under a full deck of cloud turns the whole sky the flat grey it really is
// (overcast), darker still under rain and storm cloud (gloom). Night is a deep blue,
// and high up (space) the sky goes black over a thin blue band on the horizon.
function skyMaterial() {
  const sky = new Sky();
  const shader = sky.material;
  const fragment = Sky.SkyShader.fragmentShader;
  const drift = 'cloudUV += time * cloudSpeed;';
  const out = 'gl_FragColor = vec4( texColor, 1.0 );';
  const gaps = 'float threshold = 1.0 - cov;';
  if (fragment.includes(drift) && fragment.includes(out) && fragment.includes(gaps)) {
    shader.fragmentShader = fragment
      .replace('uniform float time;', 'uniform float time;\n\t\tuniform vec2 cloudOffset;\n\t\tuniform float overcast;\n\t\tuniform float gloom;\n\t\tuniform float indigo;\n\t\tuniform float space;')
      .replace(drift, 'cloudUV += cloudOffset;')
      .replace(gaps, 'float threshold = ( 1.0 - cov ) * ( 1.0 - overcast ) - overcast * 0.4;') // an overcast deck has no gaps
      .replace(out, `float lum = dot( texColor, vec3( 0.2126, 0.7152, 0.0722 ) );
			// graded like film: a little richer than the model, never candy
			texColor = max( mix( vec3( lum ), texColor, 1.1 ), 0.0 );
			// night is a deep blue, darkest overhead, with a faint glow low on the horizon
			float up = clamp( direction.y * 2.5, 0.0, 1.0 );
			texColor += indigo * mix( vec3( 0.05, 0.075, 0.16 ), vec3( 0.006, 0.01, 0.03 ), up ) * ( 1.0 - overcast * 0.6 );
			texColor = mix( texColor, vec3( lum ) * vec3( 0.94, 0.97, 1.0 ), overcast ) * ( 1.0 - gloom );
			// towards space the sky overhead turns black; a thin band of blue light stays on the horizon
			float day = smoothstep( -0.12, 0.1, vSunDirection.y );
			vec3 limb = mix( vec3( 0.01, 0.016, 0.04 ), vec3( 0.16, 0.3, 0.75 ), day );
			vec3 dark = mix( limb, vec3( 0.0012, 0.002, 0.005 ), smoothstep( -0.02, 0.22, direction.y ) );
			dark = mix( dark, limb * 0.3, smoothstep( 0.0, -0.25, direction.y ) );
			texColor = mix( texColor, dark, space ) + space * ( sundiscColor + vec3( 1.0, 0.95, 0.88 ) * pow( max( cosTheta, 0.0 ), 900.0 ) * 3.0 * day );
			${out}`);
    Object.assign(shader.uniforms, { cloudOffset: { value: new THREE.Vector2() }, overcast: { value: 0 }, gloom: { value: 0 }, indigo: { value: 0 }, space: { value: 0 } });
    shader.needsUpdate = true;
  }
  return sky;
}

// The window the sky is seen through. Drawn over the finished picture, it bends it:
// rain beads on the glass and runs down it in trails while the view behind mists
// over, hot air shimmers low over the land, and frost grows in from the edges.
const GLASS = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D frame;
    uniform vec2 texel;
    uniform float aspect, time, wet, heat, frost;
    varying vec2 vUv;

    float hash(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    // layered noise, each layer turned so no grid shows; ridged, it draws ice feathers
    const mat2 turn = mat2(1.6, 1.2, -1.2, 1.6);
    float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = turn * p; a *= 0.5; } return v; }
    float ridged(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * (1.0 - abs(noise(p) * 2.0 - 1.0)); p = turn * p; a *= 0.5; } return v; }
    // how much of a drop of radius r covers a point d from its centre
    float disc(float r, float d) { return r <= 0.0 ? 0.0 : 1.0 - smoothstep(r * 0.7, r, d); }

    // A bead of water in each cell of a grid, forming and drying at its own pace;
    // fewer of them in light rain. Gives the bead's outward direction and its cover.
    vec3 beads(vec2 p, float scale, float t) {
      vec2 g = p * scale;
      vec2 id = floor(g);
      float n = hash(id);
      if (n > wet * 0.85 + 0.08) return vec3(0.0);
      vec2 c = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.5;
      float life = fract(t * (0.025 + 0.05 * hash(id + 5.3)) + n);
      float r = mix(0.1, 0.28, hash(id + 1.3)) * smoothstep(0.0, 0.06, life) * (1.0 - smoothstep(0.75, 1.0, life));
      vec2 d = fract(g) - 0.5 - c;
      d.y *= 1.2; // water sits a little flattened on glass
      float m = disc(r, length(d));
      return vec3(d / max(r, 1e-3) * m, m);
    }

    // Drops heavy enough to run: one down each column of the glass, wandering a little,
    // leaving a trail of small beads and a clearer streak behind it.
    vec4 runs(vec2 p, float t) {
      float w = 0.085;
      float col = floor(p.x / w);
      float n = hash(vec2(col, 4.2));
      if (n > wet * 0.8) return vec4(0.0);
      float speed = 0.05 + 0.12 * hash(vec2(col, 9.1));
      float head = 1.25 - fract(t * speed + n) * 1.6;
      float path = sin(p.y * 21.0 + n * 6.28) * 0.012 + sin(p.y * 7.0 + n * 3.0) * 0.008;
      float x = (fract(p.x / w) - 0.5) * w - path;
      float r = 0.012 + 0.008 * hash(vec2(col, 2.7));
      vec2 d = vec2(x, (p.y - head) * 0.72);
      float m = disc(r, length(d));
      vec2 bend = d / r * m;
      float above = p.y - head;
      float fade = step(0.0, above) * exp(-above * 4.0);
      float ty = (fract(above / 0.028) - 0.5) * 0.028;
      float rt = 0.0045 * fade * step(0.4, hash(vec2(col, floor(above / 0.028))));
      float mt = disc(rt, length(vec2(x, ty)));
      bend += vec2(x, ty) / max(rt, 1e-3) * mt;
      float streak = smoothstep(r, 0.0, abs(x)) * step(0.0, above) * exp(-above * 1.2);
      return vec4(bend, max(m, mt), streak);
    }

    void main() {
      vec2 uv = vUv;
      vec2 p = vec2(uv.x * aspect, uv.y);
      vec2 bend = vec2(0.0);
      float cover = 0.0;
      float clear = 0.0;
      float lip = 0.0;
      if (wet > 0.0) {
        vec3 a = beads(p, 30.0, time);
        vec3 b = beads(p + 7.3, 16.0, time * 0.8);
        vec4 c = runs(p, time);
        // a drop is a tiny lens: it shows the world beyond it upside down
        bend -= (a.xy / 30.0 * 2.6 + b.xy / 16.0 * 2.6) * vec2(1.0 / aspect, 1.0);
        bend -= c.xy * 0.03 * vec2(1.0 / aspect, 1.0);
        cover = max(max(a.z, b.z), c.z);
        lip = -(a.y + b.y + c.y * 0.6);
        clear = c.w;
      }
      if (heat > 0.0) {
        float low = 1.0 - smoothstep(0.05, 0.7, uv.y);
        bend += vec2(sin(uv.y * 140.0 + time * 4.0 + sin(uv.x * 26.0 + time) * 1.5), cos(uv.x * 80.0 - time * 3.2 + uv.y * 30.0)) * 0.0018 * heat * low;
      }
      // Frost grows in from the corners and edges, further the colder it is, in feathers.
      float ice = 0.0;
      float rimed = 0.0;
      if (frost > 0.0) {
        vec2 e = abs(uv - 0.5) * 2.0;
        float edge = pow(pow(e.x, 4.0) + pow(e.y, 4.0), 0.25);
        float reach = 1.08 - frost * 0.4;
        rimed = smoothstep(reach, reach + 0.18, edge + (fbm(p * 5.0) - 0.5) * 0.45);
        float feathers = ridged(p * 16.0 + fbm(p * 3.0) * 2.5);
        ice = rimed * (0.35 + 0.65 * smoothstep(0.5, 0.82, feathers));
        bend += (vec2(fbm(p * 40.0), fbm(p * 40.0 + 9.0)) - 0.5) * 0.014 * rimed;
      }
      vec3 color = texture2D(frame, uv + bend).rgb;
      if (wet > 0.0 || rimed > 0.0) {
        vec2 s = texel * 3.5;
        vec3 soft = (texture2D(frame, uv + bend + vec2(s.x, s.y)).rgb + texture2D(frame, uv + bend + vec2(-s.x, s.y)).rgb
          + texture2D(frame, uv + bend + vec2(s.x, -s.y)).rgb + texture2D(frame, uv + bend - s).rgb) * 0.25;
        color = mix(color, soft * 0.97, max(wet * 0.75 * (1.0 - cover) * (1.0 - clear * 0.8), rimed));
      }
      if (wet > 0.0) {
        // light gathers in the bottom of each drop; its rim is darker
        color += cover * 0.025 + max(lip, 0.0) * 0.05;
        color *= 1.0 - cover * (1.0 - cover) * 0.5;
      }
      if (ice > 0.0) {
        float glint = hash(floor(p * 300.0));
        float sparkle = step(0.994, glint) * (0.5 + 0.5 * sin(time * 2.0 + glint * 40.0));
        vec3 rime = vec3(0.86, 0.91, 0.96) * (0.8 + 0.2 * fbm(p * 30.0)) + sparkle * 0.4;
        color = mix(color, rime, ice * 0.7);
      }
      gl_FragColor = vec4(color, 1.0);
    }`,
};

// How each kind of weather looks: the air's clarity, the cloud layer, and how bright it all is.
const LOOKS = {
  clear: { turbidity: 2, rayleigh: 1.2, mie: 0.003, g: 0.86, density: 0.35, elevation: 0.5, exposure: 0.3, overcast: 0, gloom: 0 },
  cloudy: { turbidity: 6, rayleigh: 1, mie: 0.004, g: 0.8, density: 0.55, elevation: 0.55, exposure: 0.3, overcast: 0, gloom: 0.1 },
  rain: { turbidity: 10, rayleigh: 0.6, mie: 0.003, g: 0.6, density: 0.95, elevation: 0.8, exposure: 0.3, overcast: 0.9, gloom: 0.35 },
  storm: { turbidity: 14, rayleigh: 0.4, mie: 0.003, g: 0.55, density: 1, elevation: 0.9, exposure: 0.3, overcast: 0.95, gloom: 0.7 },
  snow: { turbidity: 8, rayleigh: 0.9, mie: 0.004, g: 0.65, density: 0.75, elevation: 0.7, exposure: 0.36, overcast: 0.85, gloom: 0.05 },
  fog: { turbidity: 18, rayleigh: 0.8, mie: 0.01, g: 0.72, density: 0.6, elevation: 0.6, exposure: 0.36, overcast: 0.8, gloom: 0.05 },
};
const GOLDEN = { turbidity: 5, rayleigh: 2.6, mie: 0.005, g: 0.86 };
// Colour of the far air: what the land fades into and the haze is made of.
const HAZE = { day: '#a9bccd', golden: '#9a7f86', night: '#0c121c', storm: '#3b414a', rain: '#5a646e', snow: '#c3cbd3', fog: '#a7adb2', hot: '#cdb89a' };
// Below the horizon, the sky model goes dark within two degrees; dusk really lasts
// until the sun is twelve or more down, so its depth is eased into that range.
const DUSK = 0.125;

// The flight, as the page scrolls from the top (0) to the globe (1): where the camera is
// (across, up, along the land) and how far it looks up (radians). It drifts away from the
// road as it climbs, so the power lines run off to the side.
const PATH = [
  [0, 0, -40, 0, 0.13],
  [0.25, -260, 60, -420, 0.1],
  [0.5, -520, 400, -1000, 0.04],
  [0.66, -640, 960, -1480, -0.05],
  [0.8, -720, 2000, -1950, -0.11],
  [1, -760, 6200, -2500, -0.05],
];
/** The camera on the flight at `f`: a smooth curve through the keyframes. */
function along(f) {
  const i = Math.min(PATH.length - 2, Math.max(0, PATH.findIndex((p) => p[0] > f) - 1));
  const [a, b] = [PATH[i], PATH[i + 1]];
  const s = clamp01((f - a[0]) / (b[0] - a[0]));
  const slope = (j, c) => {
    if (j <= 0 || j >= PATH.length - 1) return 0;
    return (PATH[j + 1][c] - PATH[j - 1][c]) / (PATH[j + 1][0] - PATH[j - 1][0]);
  };
  const span = b[0] - a[0];
  const h00 = 2 * s ** 3 - 3 * s ** 2 + 1;
  const h10 = s ** 3 - 2 * s ** 2 + s;
  const h01 = -2 * s ** 3 + 3 * s ** 2;
  const h11 = s ** 3 - s ** 2;
  return [1, 2, 3, 4].map((c) => h00 * a[c] + h10 * span * slope(i, c) + h01 * b[c] + h11 * span * slope(i + 1, c));
}
// The opening shot starts high over the land behind the hillside and comes down to it.
const START = { x: -170, y: 470, z: 2700, pitch: -0.08, yaw: 0.14 };

export function createSky(canvas, { flightEnd } = {}) {
  // alpha keeps the drawing buffer RGBA, so the glass can copy it on any GPU; the sky is opaque.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.3;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 500000);
  camera.rotation.order = 'YXZ';
  scene.fog = new THREE.Fog(0xa9bccd, 400, 16000);

  const sky = skyMaterial();
  sky.scale.setScalar(450000);
  sky.renderOrder = -3;
  scene.add(sky);
  const u = sky.material.uniforms;

  // Stars of different brightness, and the moon with a soft halo; they keep their place
  // in the sky however far the camera travels.
  const heavens = new THREE.Group();
  const starPositions = new Float32Array(STARS * 3);
  const starColors = new Float32Array(STARS * 3);
  for (let i = 0; i < STARS; i++) {
    const a = Math.random() * Math.PI * 2;
    const y = -0.15 + Math.random() ** 0.85 * 1.15;
    const r = Math.sqrt(1 - y * y);
    starPositions.set([Math.cos(a) * r * FAR, y * FAR, Math.sin(a) * r * FAR], i * 3);
    const b = 0.25 + Math.random() ** 3 * 0.75;
    const warm = Math.random();
    starColors.set([b, b * lerp(0.94, 1, warm), b * lerp(0.86, 1.05, 1 - warm)], i * 3);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
    size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, fog: false, depthWrite: false, toneMapped: false,
  }));
  stars.renderOrder = -2;
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ fog: false, depthWrite: false, transparent: true, toneMapped: false }));
  moon.scale.setScalar(FAR * Math.tan(1.35 * RAD)); // a little larger than life, as a long lens shows it
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow('rgba(220,232,255,0.28)', 'rgba(160,180,230,0)'), fog: false, depthWrite: false, transparent: true, toneMapped: false }));
  halo.scale.setScalar(FAR * Math.tan(7 * RAD));
  moon.renderOrder = halo.renderOrder = -2;
  heavens.add(stars, halo, moon);
  scene.add(heavens);
  let moonAge = -1;

  // Haze over the whole view, thickest low down where the air is longest; inside a
  // cloud, the white of the cloud.
  const hazeUniforms = { color: { value: new THREE.Color(HAZE.day) }, amount: { value: 0 } };
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: hazeUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform vec3 color; uniform float amount; varying vec2 vUv;
      void main() {
        float a = amount * mix(1.0, 0.45, smoothstep(0.0, 1.0, vUv.y));
        gl_FragColor = vec4(color, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  haze.frustumCulled = false;
  haze.renderOrder = 4;
  scene.add(haze);

  // Rain, snow and lightning travel with the camera.
  const weather = new THREE.Group();
  // Rain: fine streaks leaning with the wind.
  const dropPositions = new Float32Array(DROPS * 6);
  const drops = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
    color: 0xc4cfdc, transparent: true, opacity: 0.32, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  }));
  drops.geometry.setAttribute('position', new THREE.BufferAttribute(dropPositions, 3));
  for (let i = 0; i < DROPS; i++) dropPositions.set([rand(-140, 140), rand(-40, 180), rand(-180, -8)], i * 6);
  drops.frustumCulled = false;
  drops.renderOrder = 5;
  // Snow: soft flakes of a few sizes that sway as they fall.
  const flakePositions = new Float32Array(FLAKES * 3);
  for (let i = 0; i < FLAKES; i++) flakePositions.set([rand(-140, 140), rand(-40, 180), rand(-180, -8)], i * 3);
  const flakes = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
    map: glow('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), size: 2.6, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  }));
  flakes.geometry.setAttribute('position', new THREE.BufferAttribute(flakePositions, 3));
  flakes.frustumCulled = false;
  flakes.renderOrder = 5;
  // Lightning: a forked bolt from the cloud base, for a moment.
  const bolt = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xeef2ff, transparent: true, opacity: 0, depthTest: false, fog: false, toneMapped: false }));
  bolt.frustumCulled = false;
  bolt.renderOrder = 5;
  weather.add(drops, flakes, bolt);
  scene.add(weather);
  const scenery = createScenery(scene, camera, renderer);
  const moonVector = new THREE.Vector3();
  function strike() {
    const points = [];
    const fork = (x, y, len, depth) => {
      let px = x;
      let py = y;
      const steps = 10 + Math.floor(Math.random() * 6);
      for (let i = 0; i < steps; i++) {
        const nx = px + rand(-len, len) * 0.5;
        const ny = py - len * rand(0.6, 1.1);
        points.push(px, py, -1800, nx, ny, -1800);
        if (depth < 2 && Math.random() < 0.18) fork(nx, ny, len * 0.6, depth + 1);
        px = nx;
        py = ny;
      }
    };
    fork(rand(-900, 900), 900, 70, 0);
    bolt.geometry.dispose();
    bolt.geometry = new THREE.BufferGeometry();
    bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  }

  // The lens: the finished picture, copied and redrawn through the glass.
  const glassUniforms = {
    frame: { value: null }, texel: { value: new THREE.Vector2() }, aspect: { value: 1 }, time: { value: 0 }, wet: { value: 0 }, heat: { value: 0 }, frost: { value: 0 },
  };
  const glassScene = new THREE.Scene();
  const glassCamera = new THREE.Camera();
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...GLASS, uniforms: glassUniforms, depthTest: false, depthWrite: false, toneMapped: false }));
  pane.frustumCulled = false;
  glassScene.add(pane);
  const bufferSize = new THREE.Vector2();
  let frameTexture = null;

  // What the sky shows, and what it is easing towards. `across` is how far across the
  // view (east, on the left, to west) the sun and the moon are.
  const want = {
    turbidity: 2, rayleigh: 1.2, mie: 0.003, g: 0.86, coverage: 0.2, density: 0.35, cloudElevation: 0.5, exposure: 0.3, overcast: 0, gloom: 0,
    elevation: 30, across: 0.5, stars: 0, moon: 0, moonAcross: 0.7, moonElevation: 25, rain: 0, snow: 0, haze: 0,
    wet: 0, heat: 0, frost: 0, indigo: 0, hazeColor: new THREE.Color(HAZE.day),
  };
  const now = { ...want, hazeColor: new THREE.Color(HAZE.day) };
  let wind = { direction: new THREE.Vector2(1, 0), speed: 3, gusts: 3 };
  let lightning = false;
  let nextFlash = 0;
  let flash = 0;
  let time = 0;
  let mist = 0;

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let opening = reduce ? 1 : 0;
  let flight = 0;
  let flightTarget = 0;
  let raf = 0;
  let last = 0;
  let slow = 0;
  let frames = 0;
  const pointer = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => { pointer.x = e.clientX / innerWidth - 0.5; pointer.y = e.clientY / innerHeight - 0.5; }, { passive: true });

  // How far through the flight the page is scrolled: all the way once the globe is in view.
  function measure() {
    if (reduce) return;
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const end = flightEnd?.();
    const stop = end == null ? max : Math.min(max, Math.max(innerHeight * 0.5, end));
    flightTarget = clamp01(scrollY / stop);
  }
  addEventListener('scroll', measure, { passive: true });

  /** The compass bearing, from straight ahead, of a point `across` (0 to 1) the view. */
  const bearing = (across) => Math.atan((across * 2 - 1) * Math.tan(Math.atan(Math.tan((camera.fov / 2) * RAD) * camera.aspect)));
  const sunVector = new THREE.Vector3();
  const tint = new THREE.Color();
  const cloudy = new THREE.Color();
  function step(dt, t) {
    const k = reduce ? 1 : 1 - 0.965 ** (dt * 60);
    for (const key of Object.keys(want)) if (key !== 'hazeColor') now[key] = lerp(now[key], want[key], k);
    now.hazeColor.lerp(want.hazeColor, k);
    if (!reduce) time += dt;

    // ── The camera: the opening crane shot, then the flight with the scroll ──
    if (!reduce && opening < 1) opening = Math.min(1, opening + dt / 7.5);
    const ease = opening < 0.5 ? 4 * opening ** 3 : 1 - (-2 * opening + 2) ** 3 / 2;
    flight += (flightTarget - flight) * Math.min(1, dt * 2.2);
    const [fx, fy, fz, fpitch] = along(flight);
    const sway = reduce ? 0 : Math.sin(t * 0.11) * 0.008;
    const wander = reduce ? 0 : Math.sin(t * 0.045) * 0.02;
    const x = lerp(START.x, fx, ease) + (reduce ? 0 : pointer.x * 14);
    const z = lerp(START.z, fz, ease);
    const y = Math.max(lerp(START.y, fy, ease) - (reduce ? 0 : pointer.y * 6), groundHeight(x, z) + 10);
    camera.position.set(x, y, z);
    const pitch = lerp(START.pitch, fpitch, ease) + sway - (reduce ? 0 : pointer.y * 0.02);
    const yaw = lerp(START.yaw, 0, ease) + wander - (reduce ? 0 : pointer.x * 0.035);
    const follow = reduce ? 1 : Math.min(1, dt * 3);
    camera.rotation.x += (pitch - camera.rotation.x) * follow;
    camera.rotation.y += (yaw - camera.rotation.y) * follow;
    camera.rotation.z = reduce ? 0 : (1 - ease) * -0.03 + Math.sin(t * 0.07) * 0.003;
    camera.updateMatrixWorld();
    heavens.position.copy(camera.position);
    weather.position.copy(camera.position);
    // high enough, the air thins to space
    const space = smooth(1800, 5600, y);

    // The sun: its real height (eased below the horizon into a long dusk), and across
    // the view from east (left) in the morning to west (right) in the evening.
    const height = now.elevation >= 0 ? now.elevation : now.elevation * DUSK;
    sunVector.setFromSphericalCoords(1, (90 - height) * RAD, Math.PI - bearing(now.across));
    u.sunPosition.value.copy(sunVector);
    u.turbidity.value = now.turbidity;
    u.rayleigh.value = now.rayleigh;
    u.mieCoefficient.value = now.mie;
    u.mieDirectionalG.value = now.g;
    // The sky's own cloud layer is the far sky; the near clouds are scenery.js's. Above
    // the clouds, it is gone.
    u.cloudCoverage.value = now.coverage * lerp(0.5, 1, now.overcast) * (1 - smooth(500, 1100, y));
    u.cloudDensity.value = now.density;
    u.cloudElevation.value = now.cloudElevation;
    if (u.overcast) {
      const above = smooth(700, 1200, y); // above the deck, the sky is clear again
      u.overcast.value = now.overcast * (1 - above);
      u.gloom.value = now.gloom * (1 - above);
      u.indigo.value = now.indigo;
      u.space.value = space;
    }
    u.showSunDisc.value = Math.max(0, 1 - now.overcast * 1.6 * (1 - smooth(700, 1200, y))) * (now.elevation > -1 ? 1 : 0);
    u.cloudScale.value = 0.00022;
    u.cloudSpeed.value = 0.00002; // how fast the clouds change shape

    // The wind comes in gusts: it rises towards their strength now and then, and the
    // clouds and the rain go with it.
    const gust = reduce ? 0 : Math.max(0, Math.sin(t * 0.9) * Math.sin(t * 0.37 + 2));
    const speed = wind.speed + (wind.gusts - wind.speed) * gust;
    if (u.cloudOffset) u.cloudOffset.value.addScaledVector(wind.direction, (0.000004 + speed * 0.0000012) * (reduce ? 0 : dt));
    u.time.value = time;
    const sideways = -wind.direction.x * Math.min(1.5, speed / 15); // −x is east on screen

    // Lightning: a flash that lights the whole sky, a bolt, and a flicker after.
    if (lightning && !reduce && t > nextFlash) { flash = 1; nextFlash = t + rand(3, 8); strike(); }
    flash = Math.max(0, flash - dt * (flash > 0.5 ? 5 : 2.5));
    const flicker = flash * (0.75 + 0.25 * Math.sin(t * 80));
    renderer.toneMappingExposure = now.exposure * (1 + flicker * 3.5);
    bolt.material.opacity = flash > 0.35 ? flicker : 0;

    stars.material.opacity = Math.max(now.stars, space * 0.95);
    moon.material.opacity = now.moon;
    halo.material.opacity = now.moon * 0.8;
    moon.position.setFromSphericalCoords(FAR, (90 - now.moonElevation) * RAD, Math.PI - bearing(now.moonAcross));
    halo.position.copy(moon.position);

    // The land and the clouds, lit by the sun by day and the moon by night.
    const light = now.elevation > -4 || now.moon < 0.05 ? sunVector : moonVector.copy(moon.position).normalize();
    const inCloud = scenery.update(dt, t, { light, sunHeight: height, space, fog: now.haze, flash: flicker * 0.6 });
    mist += (inCloud - mist) * Math.min(1, dt * 4);
    // Haze in the air, or the white of a cloud the camera is climbing through.
    hazeUniforms.amount.value = Math.max(now.haze * (1 - space), mist);
    cloudy.copy(scenery.cloudColor).multiplyScalar(3.2);
    hazeUniforms.color.value.copy(now.hazeColor).lerp(cloudy, clamp01(mist * 2.5));
    scene.fog.color.copy(now.hazeColor);
    scene.fog.far = lerp(18000, 2500, now.haze);

    // Rain falls fast; the streaks lean with the wind. Above the clouds there is none.
    const dry = 1 - smooth(700, 1100, y);
    const rainCount = Math.round(now.rain * DROPS * dry);
    drops.geometry.setDrawRange(0, rainCount * 2);
    drops.visible = rainCount > 0;
    if (drops.visible) {
      const lean = sideways * 0.9;
      for (let i = 0; i < rainCount; i++) {
        const o = i * 6;
        dropPositions[o + 1] -= (110 + (i % 7) * 10) * dt;
        dropPositions[o] += lean * dt * 6;
        if (dropPositions[o + 1] < -40) { dropPositions[o + 1] = rand(160, 190); dropPositions[o] = rand(-140, 140); }
        if (dropPositions[o] > 150) dropPositions[o] -= 290;
        if (dropPositions[o] < -150) dropPositions[o] += 290;
        const length = 3 + (i % 3);
        dropPositions[o + 3] = dropPositions[o] - lean * length * 0.25;
        dropPositions[o + 4] = dropPositions[o + 1] + length;
        dropPositions[o + 5] = dropPositions[o + 2];
      }
      drops.geometry.attributes.position.needsUpdate = true;
    }
    const snowCount = Math.round(now.snow * FLAKES * dry);
    flakes.geometry.setDrawRange(0, snowCount);
    flakes.visible = snowCount > 0;
    if (flakes.visible) {
      for (let i = 0; i < snowCount; i++) {
        const o = i * 3;
        flakePositions[o + 1] -= (7 + (i % 5) * 1.5) * dt;
        flakePositions[o] += (Math.sin(t * 0.7 + i) * 2.4 + sideways * 1.5) * dt;
        if (flakePositions[o + 1] < -40) { flakePositions[o + 1] = rand(160, 190); flakePositions[o] = rand(-140, 140); }
        if (flakePositions[o] > 150) flakePositions[o] -= 290;
        if (flakePositions[o] < -150) flakePositions[o] += 290;
      }
      flakes.geometry.attributes.position.needsUpdate = true;
    }

    glassUniforms.time.value = time;
    glassUniforms.wet.value = now.wet * dry;
    glassUniforms.heat.value = now.heat * (1 - space);
    glassUniforms.frost.value = now.frost;
  }

  function frame(stamp) {
    raf = 0;
    if (document.hidden) return;
    const t = stamp / 1000;
    const dt = last ? Math.min(0.1, t - last) : 1 / 60;
    last = t;
    // Steps down in resolution on a device that cannot keep up.
    slow = dt > 0.045 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && ratio > 0.6) { ratio = Math.max(0.6, ratio - 0.25); renderer.setPixelRatio(ratio); fit(); slow = 0; }
    if (++frames % 30 === 0) measure(); // the page grows as the forecast arrives
    step(dt, t);
    renderer.render(scene, camera);
    scenery.render();
    // Through the glass only when there is something on it.
    if (frameTexture && (glassUniforms.wet.value > 0.01 || glassUniforms.heat.value > 0.01 || now.frost > 0.01)) {
      renderer.copyFramebufferToTexture(frameTexture);
      renderer.render(glassScene, glassCamera);
    }
    if (!reduce) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }

  function fit() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    // a wider lens on a tall phone screen, so the land and the sky both fit
    camera.fov = camera.aspect < 0.8 ? 62 : 50;
    camera.updateProjectionMatrix();
    renderer.getDrawingBufferSize(bufferSize);
    frameTexture?.dispose();
    frameTexture = new THREE.FramebufferTexture(bufferSize.x, bufferSize.y);
    glassUniforms.frame.value = frameTexture;
    glassUniforms.texel.value.set(1 / bufferSize.x, 1 / bufferSize.y);
    glassUniforms.aspect.value = camera.aspect;
    measure();
    wake();
  }
  addEventListener('resize', fit);
  document.addEventListener('visibilitychange', wake);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; });
  canvas.addEventListener('webglcontextrestored', wake);
  fit();

  return {
    /** Show a mood from mood.js; `moonPhase` is moonPhase() from weather.js. */
    set(mood, moonPhase) {
      const look = LOOKS[mood.mood] ?? LOOKS.clear;
      Object.assign(want, {
        turbidity: look.turbidity, rayleigh: look.rayleigh, mie: look.mie, g: look.g, density: look.density, cloudElevation: look.elevation, gloom: look.gloom,
      });
      // A sky more than about two-thirds covered reads as overcast: grey, not blue.
      want.overcast = Math.max(look.overcast, clamp01((mood.clouds - 0.65) / 0.3) * 0.85);
      // Thin wisps even on a clear day; a full deck when it is overcast or wet.
      want.coverage = Math.min(1, Math.max(mood.clouds * 0.92, mood.rain || mood.snow ? 0.9 : 0.04));
      want.exposure = look.exposure;

      // The sun: by day as high as it stands; at night as far below as it has sunk.
      const elevation = mood.elevation ?? (mood.night ? -18 : 25);
      const dusk = mood.night ? clamp01(-elevation / 12) : 0; // 0 at sunset, 1 once it is dark
      want.elevation = mood.night ? Math.min(-0.5, elevation) : Math.max(1.5, elevation);
      want.across = mood.night ? (mood.east ? 0.1 : 0.9) : 0.1 + (mood.sun ?? 0.5) * 0.8;
      const clearish = !mood.rain && !mood.snow && mood.mood !== 'fog';
      const golden = clearish && (mood.golden || (mood.night && dusk < 0.75));
      if (golden) Object.assign(want, GOLDEN, { exposure: lerp(0.4, 0.32, dusk) });
      else if (mood.night) want.exposure = 0.32;

      // The temperature: a hot day is hazy and glaring, a freezing one crisp and clear,
      // and damp air is a little hazier than dry.
      if (!mood.night && clearish) {
        want.turbidity = Math.max(1.6, want.turbidity * (1 - mood.frost * 0.3) + mood.heat * 2 + (mood.humidity - 0.5) * 1.5);
        want.mie *= 1 + mood.heat * 0.6;
      }
      want.heat = mood.night || !clearish ? 0 : mood.heat;
      want.frost = mood.frost;
      want.wet = mood.rain ? clamp01(0.35 + mood.rain * 0.65) : 0;

      // Stars come out as the dusk deepens; the moon shows when it is up.
      const open = Math.max(0, 1 - mood.clouds * 1.1);
      want.indigo = mood.night ? 0.3 + 0.7 * dusk : 0;
      want.stars = mood.night ? clamp01((-elevation - 6) / 8) * open : 0;
      const moonUp = mood.night && moonPhase && mood.moon;
      want.moon = moonUp ? Math.max(0.15, 1 - mood.clouds * 0.9) * clamp01((-elevation - 2) / 4) : 0;
      if (mood.moon) {
        want.moonAcross = 0.12 + mood.moon.progress * 0.76;
        want.moonElevation = Math.max(6, Math.min(34, mood.moon.elevation ?? 25)); // kept in the view
      }
      if (moonPhase && Math.abs(moonPhase.age - moonAge) > 0.2) {
        moonAge = moonPhase.age;
        moon.material.map?.dispose();
        moon.material.map = moonTexture(moonPhase.age / 29.530588853);
        moon.material.needsUpdate = true;
      }

      want.rain = mood.rain;
      want.snow = mood.snow;
      want.haze = Math.min(0.85, mood.fog * 0.95 + (mood.rain ? 0.12 : 0) + (want.heat ? mood.heat * 0.15 : 0));
      const air = HAZE[mood.mood] ?? HAZE.day;
      want.hazeColor.set(golden ? HAZE.golden : air);
      if (want.heat) want.hazeColor.lerp(tint.set(HAZE.hot), mood.heat * 0.5);
      if (mood.night) want.hazeColor.lerp(tint.set(HAZE.night), golden ? dusk : 1);

      // The wind is named for where it comes from; clouds and rain go the other way.
      // Facing south: east is to the left (−x), north behind (+z).
      const toward = ((mood.wind.direction + 180) % 360) * RAD;
      wind = {
        direction: new THREE.Vector2(Math.sin(toward), -Math.cos(toward)),
        speed: Math.max(3, mood.wind.speed),
        gusts: Math.max(3, mood.wind.gusts ?? mood.wind.speed),
      };
      lightning = mood.lightning;
      scenery.set(mood, { night: mood.night, golden, dusk, haze: want.hazeColor });
      wake();
    },
  };
}
