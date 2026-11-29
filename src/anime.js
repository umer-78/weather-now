// The anime layer over the sky: what makes the real sky read like a hand-painted
// background. Towering cumulus drawn in cel bands (lit, mid, shadow) with a bright
// rim where the sun catches their edge and flat bases where they sit on the air,
// boiling slowly and drifting with the real wind; a star-burst sun with lens ghosts;
// petals or glints in the air by day, fireflies on warm nights, the odd shooting
// star; and a line of utility poles against the hills. Every colour follows the
// weather and the hour, so dusk is pink and violet, a storm is slate, night is indigo.
// sky.js owns the scene and calls update() each frame; reduced motion freezes it.
import * as THREE from 'three';

const CLUSTERS = 26;
const PUFFS = 18; // spheres in one cloud
const PETALS = 140;
const MOTES = 90;
const RAD = Math.PI / 180;
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Cloud colours (lit, mid, shadow, rim) for each look, in sRGB.
const PALETTES = {
  day: ['#ffffff', '#e4edff', '#9db3ec', '#fff4c8'],
  golden: ['#ffe3b3', '#ffaf9a', '#8b6fc2', '#fff0a6'],
  night: ['#5b67ad', '#353f7e', '#1b2152', '#b3c0ff'],
  cloudy: ['#f3f6fb', '#c7d1e4', '#7c8bad', '#ffffff'],
  rain: ['#aab3c6', '#7c879c', '#475066', '#d2dbec'],
  storm: ['#6d738c', '#4a5068', '#232737', '#a6b0ff'],
  snow: ['#f6f8fc', '#d6dde9', '#99a6bd', '#ffffff'],
  fog: ['#e8ecf1', '#c9d0da', '#9aa3b2', '#ffffff'],
};

const CLOUD = {
  vertexShader: `
    uniform float time;
    attribute float aBase;
    attribute vec3 aCenter;
    varying vec3 vN;
    varying vec3 vC;
    varying vec3 vW;
    void main() {
      vec3 p = position;
      // a slow boil on the surface
      float w = sin(p.x * 3.1 + time * 0.5) * sin(p.y * 2.7 + time * 0.4) * sin(p.z * 3.3 + time * 0.35);
      p += normal * w * 0.07;
      mat4 m = modelMatrix * instanceMatrix;
      vec4 wp = m * vec4(p, 1.0);
      wp.y = max(wp.y, aBase); // flat bases, as cumulus have
      vW = wp.xyz;
      vN = normalize(mat3(m) * normal);
      vC = aCenter;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: `
    uniform vec3 sunDir, lit, mid, shade, rim, fogColor;
    uniform float fogAmount, glow;
    uniform float unify;
    varying vec3 vN;
    varying vec3 vW;
    varying vec3 vC;
    void main() {
      // shaded as one cloud, not as a heap of balls: the puff's normal leans to the cloud's
      vec3 n = normalize(mix(normalize(vN), normalize((vW - vC) * vec3(0.8, 1.3, 0.8)), unify));
      // lit from the sun and from the bright sky above, so tops are white and bellies blue
      float d = dot(n, sunDir) * 0.55 + n.y * 0.65;
      // cel bands with a soft brush edge
      vec3 c = mix(shade, mid, smoothstep(-0.32, -0.24, d));
      c = mix(c, lit, smoothstep(0.08, 0.16, d));
      vec3 v = normalize(cameraPosition - vW);
      float fr = 1.0 - max(dot(n, v), 0.0);
      float behind = max(0.0, dot(-v, sunDir));
      c += rim * smoothstep(0.7, 0.92, fr) * smoothstep(-0.2, 0.3, n.y) * (0.15 + behind * 0.8) * glow;
      // the underside darker, as light passes through less cloud above
      c *= mix(0.86, 1.0, smoothstep(-0.6, 0.2, n.y));
      float dist = length(vW - cameraPosition);
      c = mix(c, fogColor, fogAmount * smoothstep(900.0, 4200.0, dist));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
};

const SPECKS = {
  vertexShader: `
    uniform float size, pixel;
    attribute float aSeed;
    varying float vSeed;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = size * pixel * (260.0 / -mv.z) * (0.55 + 0.9 * fract(aSeed * 7.13));
      gl_Position = projectionMatrix * mv;
      vSeed = aSeed;
    }`,
  fragmentShader: `
    uniform float time, opacity, kind;
    uniform vec3 colorA, colorB;
    varying float vSeed;
    void main() {
      vec2 p = gl_PointCoord - 0.5;
      vec3 col;
      float a;
      if (kind < 0.5) {
        // a petal: turning and fluttering as it falls, with a notch at its tip
        float r = time * (0.5 + vSeed) + vSeed * 6.28;
        p = mat2(cos(r), -sin(r), sin(r), cos(r)) * p;
        p.x *= 1.0 + 0.7 * abs(sin(time * 1.8 + vSeed * 10.0));
        float e = length(p * vec2(1.7, 1.0));
        float notch = 1.0 - smoothstep(0.0, 0.07, length(p - vec2(0.0, 0.43)));
        a = (1.0 - smoothstep(0.36, 0.42, e)) * (1.0 - notch);
        col = mix(colorA, colorB, clamp(p.y + 0.6, 0.0, 1.0));
      } else {
        // a glint or a firefly: a soft glow and a four-point star, twinkling
        float d = length(p);
        float star = max(0.0, 1.0 - abs(p.x) * 16.0) * max(0.0, 1.0 - abs(p.y) * 2.2)
                   + max(0.0, 1.0 - abs(p.y) * 16.0) * max(0.0, 1.0 - abs(p.x) * 2.2);
        float tw = 0.45 + 0.55 * sin(time * (1.5 + vSeed * 2.0) + vSeed * 40.0);
        a = (exp(-d * d * 60.0) * 0.9 + star * 0.7) * tw;
        col = mix(colorA, colorB, exp(-d * d * 120.0));
      }
      if (a < 0.01) discard;
      gl_FragColor = vec4(col, a * opacity);
      #include <colorspace_fragment>
    }`,
};

function texture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// The sun as an anime background paints it: a white core, a warm bloom and long thin rays.
const burst = () => texture(512, (g, s) => {
  const h = s / 2;
  g.translate(h, h);
  const bloom = g.createRadialGradient(0, 0, 0, 0, 0, h);
  bloom.addColorStop(0, 'rgba(255,255,255,1)');
  bloom.addColorStop(0.06, 'rgba(255,253,240,1)');
  bloom.addColorStop(0.16, 'rgba(255,232,170,0.55)');
  bloom.addColorStop(0.45, 'rgba(255,190,150,0.12)');
  bloom.addColorStop(1, 'rgba(255,180,150,0)');
  g.fillStyle = bloom;
  g.fillRect(-h, -h, s, s);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + (i % 2) * 0.09;
    const len = h * (i % 3 === 0 ? 0.98 : i % 2 ? 0.55 : 0.75);
    const ray = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    ray.addColorStop(0, 'rgba(255,250,225,0.5)');
    ray.addColorStop(1, 'rgba(255,250,225,0)');
    g.fillStyle = ray;
    g.beginPath();
    g.moveTo(Math.cos(a - 0.012) * h * 0.05, Math.sin(a - 0.012) * h * 0.05);
    g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    g.lineTo(Math.cos(a + 0.012) * h * 0.05, Math.sin(a + 0.012) * h * 0.05);
    g.fill();
  }
});
// A lens ghost: a soft hexagon, or a thin ring.
const ghost = (ring) => texture(128, (g, s) => {
  const h = s / 2;
  g.translate(h, h);
  if (ring) {
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 3;
    g.filter = 'blur(1.5px)';
    g.beginPath();
    g.arc(0, 0, h * 0.8, 0, Math.PI * 2);
    g.stroke();
    return;
  }
  const r = g.createRadialGradient(0, 0, 0, 0, 0, h);
  r.addColorStop(0, 'rgba(255,255,255,0.35)');
  r.addColorStop(0.8, 'rgba(255,255,255,0.6)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.beginPath();
  for (let i = 0; i < 6; i++) g.lineTo(Math.cos((i / 6) * Math.PI * 2) * h * 0.92, Math.sin((i / 6) * Math.PI * 2) * h * 0.92);
  g.fill();
});

export function createAnime(scene, camera, renderer) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const color = (hex) => new THREE.Color(hex);

  // ── Clouds: one instanced draw for every puff of every cloud ──
  const cloudUniforms = {
    time: { value: 0 }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, glow: { value: 1 },
    lit: { value: color(PALETTES.day[0]) }, mid: { value: color(PALETTES.day[1]) }, shade: { value: color(PALETTES.day[2]) }, rim: { value: color(PALETTES.day[3]) },
    fogColor: { value: color('#a9bccd') }, fogAmount: { value: 0.35 }, unify: { value: 0.55 },
  };
  const puff = new THREE.IcosahedronGeometry(1, 3);
  const clouds = new THREE.InstancedMesh(puff, new THREE.ShaderMaterial({ ...CLOUD, uniforms: cloudUniforms, depthWrite: true }), CLUSTERS * PUFFS);
  const bases = new Float32Array(CLUSTERS * PUFFS);
  const centers = new Float32Array(CLUSTERS * PUFFS * 3);
  puff.setAttribute('aBase', new THREE.InstancedBufferAttribute(bases, 1));
  puff.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
  clouds.frustumCulled = false;
  clouds.renderOrder = -1;
  // Each cloud: a bearing and height in the view, a distance, a size, and its puffs.
  const layout = [];
  for (let c = 0; c < CLUSTERS; c++) {
    const big = c < 7; // the towering ones, low on the horizon
    const dist = big ? rand(2800, 3800) : rand(1900, 3600);
    layout.push({
      az: rand(-62, 62) * RAD,
      el: (big ? rand(1.5, 5) : rand(6, 26)) * RAD,
      dist,
      size: big ? rand(200, 300) : rand(60, 130),
      tall: big ? rand(1.3, 1.9) : rand(0.6, 1),
      puffs: Array.from({ length: PUFFS }, (_, i) => {
        const t = i / PUFFS;
        return {
          x: rand(-1.1, 1.1) * (1 - t * 0.6),
          y: (big ? t * 1.5 : t * 0.45) + rand(-0.05, 0.15),
          z: rand(-0.4, 0.4),
          r: rand(0.5, 0.85) * (1 - t * 0.3),
        };
      }),
    });
  }
  scene.add(clouds);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sv = new THREE.Vector3();
  const pv = new THREE.Vector3();
  let drift = 0;
  function placeClouds(count) {
    for (let c = 0; c < CLUSTERS; c++) {
      const L = layout[c];
      // drift: each cloud slides across the view with the wind and wraps round
      let az = L.az + drift * (2200 / L.dist);
      az = ((az + 70 * RAD) % (140 * RAD) + 140 * RAD) % (140 * RAD) - 70 * RAD;
      const cx = Math.sin(az) * Math.cos(L.el) * L.dist;
      const cy = Math.sin(L.el) * L.dist;
      const cz = -Math.cos(az) * Math.cos(L.el) * L.dist;
      const base = cy - L.size * 0.35;
      for (let p = 0; p < PUFFS; p++) {
        const P = L.puffs[p];
        const i = c * PUFFS + p;
        const visible = c < count;
        const r = visible ? L.size * P.r : 0;
        pv.set(cx + P.x * L.size, cy + P.y * L.size * L.tall, cz + P.z * L.size);
        sv.set(r * 1.15, r, r);
        m4.compose(pv, q, sv);
        clouds.setMatrixAt(i, m4);
        bases[i] = base;
        centers.set([cx, cy + L.size * L.tall * 0.25, cz], i * 3);
      }
    }
    clouds.instanceMatrix.needsUpdate = true;
    puff.attributes.aBase.needsUpdate = true;
    puff.attributes.aCenter.needsUpdate = true;
  }

  // ── Sun burst and lens ghosts, drawn flat over the frame ──
  const overlay = new THREE.Scene();
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const additive = (map, tint) => new THREE.Sprite(new THREE.SpriteMaterial({ map, color: tint, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  const sunBurst = additive(burst(), 0xffffff);
  const hex = ghost(false);
  const ring = ghost(true);
  const ghosts = [
    [0.35, 0.09, hex, 0xff9ad5], [0.55, 0.05, hex, 0x9fe6ff], [0.8, 0.14, ring, 0xc6b6ff],
    [1.1, 0.06, hex, 0xffd27a], [1.35, 0.11, hex, 0x8fd8ff], [1.6, 0.22, ring, 0xff9ad5],
  ].map(([at, size, map, tint]) => Object.assign(additive(map, tint), { userData: { at, size } }));
  overlay.add(sunBurst, ...ghosts);

  // ── Specks in the air: petals, and glints or fireflies ──
  const pixel = Math.min(devicePixelRatio, 1.5);
  function specks(count, kind) {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) { pos.set([rand(-130, 130), rand(-30, 130), rand(-170, -25)], i * 3); seed[i] = Math.random(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const uniforms = { time: { value: 0 }, opacity: { value: 0 }, kind: { value: kind }, size: { value: kind ? 9 : 7 }, pixel: { value: pixel }, colorA: { value: color('#ffb3d6') }, colorB: { value: color('#ff7fb8') } };
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({ ...SPECKS, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: kind ? THREE.AdditiveBlending : THREE.NormalBlending }));
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    scene.add(pts);
    return { pts, pos, uniforms, count };
  }
  const petals = specks(PETALS, 0);
  const motes = specks(MOTES, 1);
  petals.uniforms.colorA.value.set('#ffe1ee');
  petals.uniforms.colorB.value.set('#ff8cc0');

  // ── Shooting stars ──
  const meteorGeo = new THREE.BufferGeometry();
  meteorGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
  meteorGeo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 0.75, 0.85, 1, 0], 4));
  const meteor = new THREE.Line(meteorGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  meteor.frustumCulled = false;
  meteor.renderOrder = -1;
  scene.add(meteor);
  let shot = null;
  let nextShot = 3;

  // ── Utility poles and their wires along the near hill ──
  const poleMat = new THREE.MeshBasicMaterial({ color: 0x0b0f22, fog: false, toneMapped: false });
  const wireMat = new THREE.LineBasicMaterial({ color: 0x0b0f22, fog: false, toneMapped: false });
  const poles = new THREE.Group();
  const tops = [];
  [[70, -360, 34], [190, -420, 36], [330, -470, 38], [480, -500, 38]].forEach(([x, z, h]) => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.BoxGeometry(1.3, h + 80, 1.3), poleMat);
    pole.position.y = (h + 80) / 2 - 80;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(12, 0.8, 0.8), poleMat);
    arm.position.y = h - 3;
    const arm2 = arm.clone();
    arm2.position.y = h - 7;
    arm2.scale.x = 0.7;
    const box = new THREE.Mesh(new THREE.BoxGeometry(3.4, 4.2, 3), poleMat);
    box.position.set(1.8, h - 15, 0);
    g.add(pole, arm, arm2, box);
    g.position.set(x, -60, z);
    poles.add(g);
    tops.push([x, -60 + h - 3, z], [x, -60 + h - 7, z]);
  });
  const wirePoints = [];
  for (let i = 0; i + 2 < tops.length; i += 2) {
    for (const [k, off] of [[0, -5.5], [0, 5.5], [1, -3.8], [1, 3.8], [0, 0]]) {
      const a = tops[i + k];
      const b = tops[i + 2 + k];
      for (let s = 0; s < 16; s++) {
        const t0 = s / 16;
        const t1 = (s + 1) / 16;
        const at = (t) => [lerp(a[0], b[0], t) + off, lerp(a[1], b[1], t) - Math.sin(Math.PI * t) * 7, lerp(a[2], b[2], t)];
        wirePoints.push(...at(t0), ...at(t1));
      }
    }
  }
  const wires = new THREE.LineSegments(new THREE.BufferGeometry(), wireMat);
  wires.geometry.setAttribute('position', new THREE.Float32BufferAttribute(wirePoints, 3));
  poles.add(wires);
  poles.renderOrder = 2;
  scene.add(poles);

  // What the layer shows, eased towards like the sky is.
  const want = { count: 8, petals: 0, motes: 0, flare: 1, fireflies: 0, glow: 1, meteors: 0, fog: 0.35 };
  const now = { ...want };
  const palette = PALETTES.day.map(color);
  const target = PALETTES.day.map(color);
  const fogTarget = color('#a9bccd');
  const silhouette = color('#0b0f22');
  const silTarget = color('#0b0f22');
  let wind = 0.5;
  let time = 0;
  const sunNdc = new THREE.Vector3();
  const tmp = new THREE.Color();

  placeClouds(now.count);

  return {
    /** The weather to show: `mood` from mood.js, with the haze colour the sky chose. */
    set(mood, { night, golden, dusk, haze }) {
      const key = night && !golden ? 'night' : golden ? 'golden' : mood.mood === 'clear' ? 'day' : mood.mood;
      const pal = PALETTES[key] ?? PALETTES.day;
      pal.forEach((hexValue, i) => target[i].set(hexValue));
      if (golden && dusk > 0.4) target.forEach((c, i) => c.lerp(tmp.set(PALETTES.night[i]), (dusk - 0.4) / 0.6));
      const covered = mood.rain || mood.snow || mood.mood === 'fog';
      want.count = Math.round(lerp(5, CLUSTERS, Math.max(mood.clouds, covered ? 0.8 : 0)) * (night && !covered ? 0.6 : 1));
      const clearish = !covered && mood.mood !== 'storm';
      want.flare = clearish && !night ? clamp01(1 - mood.clouds * 1.2) : 0;
      want.petals = clearish && !night && mood.heat < 0.5 && mood.frost < 0.3 ? 1 : 0;
      want.motes = clearish ? 1 : 0;
      want.fireflies = night ? 1 : 0;
      want.meteors = night && clearish && mood.clouds < 0.6 ? 1 : 0;
      want.glow = night ? 0.6 : covered ? 0.4 : 1;
      want.fog = covered ? 0.75 : 0.35;
      fogTarget.copy(haze);
      silTarget.set(night ? '#05060f' : golden ? '#2a1838' : covered ? '#1c2230' : '#14213f');
      wind = Math.max(0.4, Math.min(3, mood.wind.speed / 10)) * (Math.sin(mood.wind.direction * RAD) > 0 ? 1 : -1);
    },
    /** Each frame, after the sky: `sun` is the unit vector to the sun (or the moon by night). */
    update(dt, t, sun, sunHeight) {
      const k = reduce ? 1 : 1 - 0.965 ** (dt * 60);
      for (const key of Object.keys(want)) now[key] = lerp(now[key], want[key], k);
      palette.forEach((c, i) => c.lerp(target[i], k));
      if (!reduce) { time += dt; drift += wind * dt * 0.0016; }
      cloudUniforms.time.value = time;
      cloudUniforms.sunDir.value.copy(sun);
      cloudUniforms.lit.value.copy(palette[0]);
      cloudUniforms.mid.value.copy(palette[1]);
      cloudUniforms.shade.value.copy(palette[2]);
      cloudUniforms.rim.value.copy(palette[3]);
      cloudUniforms.glow.value = now.glow;
      cloudUniforms.fogAmount.value = now.fog;
      cloudUniforms.fogColor.value.lerp(fogTarget, k);
      placeClouds(Math.round(now.count));
      silhouette.lerp(silTarget, k);
      poleMat.color.copy(silhouette);
      wireMat.color.copy(silhouette);

      // The sun burst and its ghosts, on the line from the sun through the middle.
      sunNdc.copy(sun).multiplyScalar(10000).add(camera.position).project(camera);
      const onScreen = sunNdc.z < 1 && Math.abs(sunNdc.x) < 1.4 && Math.abs(sunNdc.y) < 1.4;
      const strength = onScreen ? now.flare * clamp01(sunHeight / 4 + 0.6) : 0;
      const aspect = camera.aspect;
      const s = 0.9 * (1 + (reduce ? 0 : Math.sin(t * 0.8) * 0.03));
      sunBurst.position.set(sunNdc.x, sunNdc.y, 0);
      sunBurst.scale.set(s / aspect, s, 1);
      sunBurst.material.opacity = strength;
      sunBurst.material.rotation = reduce ? 0 : t * 0.02;
      for (const g of ghosts) {
        const { at, size } = g.userData;
        g.position.set(sunNdc.x * (1 - at * 2), sunNdc.y * (1 - at * 2), 0);
        g.scale.set(size / aspect, size, 1);
        g.material.opacity = strength * 0.22;
      }

      // Petals fall and drift on the wind; glints and fireflies wander.
      const move = (set, fall, sway) => {
        const { pos, count, uniforms } = set;
        uniforms.time.value = time;
        if (reduce) return;
        for (let i = 0; i < count; i++) {
          const o = i * 3;
          pos[o] += (Math.sin(time * 0.6 + i) * sway + wind * 4) * dt;
          pos[o + 1] -= fall * (0.6 + (i % 5) * 0.12) * dt - Math.cos(time * 0.5 + i * 1.7) * sway * 0.4 * dt;
          if (pos[o + 1] < -35) { pos[o + 1] = 130; pos[o] = rand(-130, 130); }
          if (pos[o + 1] > 135) pos[o + 1] = -30;
          if (pos[o] > 140) pos[o] -= 280;
          if (pos[o] < -140) pos[o] += 280;
        }
        set.pts.geometry.attributes.position.needsUpdate = true;
      };
      petals.uniforms.opacity.value = now.petals * 0.95;
      petals.pts.visible = now.petals > 0.01;
      if (petals.pts.visible) move(petals, 9, 5);
      const fire = now.fireflies;
      motes.uniforms.opacity.value = Math.max(now.motes * 0.55, fire * 0.9) * (fire > 0.5 ? 1 : 0.8);
      motes.uniforms.colorA.value.set(fire > 0.5 ? '#d8ff8a' : '#bfe9ff');
      motes.uniforms.colorB.value.set(fire > 0.5 ? '#fffbe0' : '#ffffff');
      motes.uniforms.size.value = fire > 0.5 ? 6 : 8;
      motes.pts.visible = motes.uniforms.opacity.value > 0.01;
      if (motes.pts.visible) move(motes, fire > 0.5 ? 0 : 1.5, 3);

      // Now and then on a clear night, a shooting star.
      if (!reduce && now.meteors > 0.5 && !shot && t > nextShot) {
        const az = rand(-40, 40) * RAD;
        const el = rand(18, 40) * RAD;
        const from = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(8000);
        const dir = new THREE.Vector3(rand(-1, 1) > 0 ? 1 : -1, -rand(0.3, 0.6), 0).normalize();
        shot = { from, dir, age: 0, life: rand(0.7, 1.1) };
      }
      meteor.visible = !!shot;
      if (shot) {
        shot.age += dt;
        const a = shot.age / shot.life;
        const head = shot.from.clone().addScaledVector(shot.dir, a * 2400);
        const tail = head.clone().addScaledVector(shot.dir, -700 * Math.min(1, a * 3));
        meteorGeo.attributes.position.array.set([head.x, head.y, head.z, tail.x, tail.y, tail.z]);
        meteorGeo.attributes.position.needsUpdate = true;
        meteorGeo.attributes.color.array[3] = Math.sin(Math.PI * Math.min(1, a));
        meteorGeo.attributes.color.needsUpdate = true;
        if (a >= 1) { shot = null; nextShot = t + rand(4, 10); }
      }
    },
    /** Drawn over the finished frame. */
    render() {
      if (sunBurst.material.opacity < 0.01) return;
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(overlay, ortho);
      renderer.autoClear = auto;
    },
  };
}
