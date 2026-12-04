import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ATMO_F, BODY_V, DUST_F, DUST_V, PLANET_F, RING_F, RING_V, SKY_F, STAR_F, STAR_V, SUN_F, TRAIL_F, TRAIL_V } from './universe-shaders';
import { BODY_COLOR, BODY_LABEL, PLANETS, PLANET_KEYS, adaptQuality, initialQuality, qualitySettings, universeLayout, type BodyKey, type PlanetKey, type UniverseLayout, type UniverseSceneData } from './universe-model';
import type { MuscleZone } from '../services/muscle-zones';

/**
 * Scena WebGL del Coach «Orbita»: porting di `build3D` del riferimento approvato
 * (docs/anteprime-immersivo/orbita-coach-riferimento.html) senza GSAP. Gira fuori da Angular,
 * si ferma con la pagina nascosta e con «Riduci movimento», e `dispose()` libera tutto.
 */
export interface UniverseOptions {
  mobile: boolean;
  reducedMotion: boolean;
  data: UniverseSceneData;
  /** Testo del cartellino al passaggio del mouse. */
  tipFor(key: BodyKey, moon: number): [string, string];
  onPick(key: BodyKey, moon: number): void;
  /** Contesto WebGL perso senza ripristino (entro 4 s, o alla terza perdita): il chiamante torna alla stella 2D. */
  onLost(): void;
  /** Ogni perdita del contesto, anche se poi ripristinato: dettagli per il registro. */
  onContextLost?(details: string): void;
  panelWidth(): number;
}
export interface UniverseScene {
  update(data: UniverseSceneData): void;
  fly(key: BodyKey, onMid?: () => void): void;
  leave(): void;
  focus(): BodyKey | null;
  moon(i: number): void;
  talk(on: boolean): void;
  pulse(key: BodyKey, n?: number): void;
  resize(): void;
  pause(): void;
  resume(): void;
  fps(): number;
  quality(): number;
  dispose(): { geometries: number; textures: number; programs: number };
}

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mulberry = (a: number) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* ---------- interpolazioni (al posto di GSAP) ---------- */
type Ease = (t: number) => number;
const E = {
  lin: (t: number) => t,
  p2out: (t: number) => 1 - Math.pow(1 - t, 3), p2in: (t: number) => t * t * t,
  p2io: (t: number) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  p3out: (t: number) => 1 - Math.pow(1 - t, 4),
  p3io: (t: number) => t < .5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2,
  back: (c: number) => (t: number) => 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2),
};
interface Tween { o: Record<string, number>; to: Record<string, number>; from: Record<string, number> | null; d: number; t: number; delay: number; ease: Ease; up?: () => void; done?: () => void; }

/* ---------- geometrie rocciose (dal riferimento) ---------- */
function hash3(x: number, y: number, z: number) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi, s = (t: number) => t * t * (3 - 2 * t), u = s(xf), v = s(yf), w = s(zf), L = lerp;
  return L(L(L(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), L(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v), L(L(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), L(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v), w);
}
function rockGeo(seed: number, detail = 3, amp = .3) {
  const g = new THREE.IcosahedronGeometry(1, detail), pos = g.attributes['position'] as THREE.BufferAttribute, rnd = mulberry(seed), cr: { d: THREE.Vector3; r: number; dep: number }[] = [];
  for (let i = 0; i < 6; i++) cr.push({ d: new THREE.Vector3(rnd() - .5, rnd() - .5, rnd() - .5).normalize(), r: .28 + rnd() * .35, dep: .07 + rnd() * .13 });
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let h = 1 + (vnoise(v.x * 2 + seed, v.y * 2, v.z * 2) - .5) * amp + (vnoise(v.x * 5 + seed, v.y * 5, v.z * 5) - .5) * amp * .35;
    for (const c of cr) { const a = Math.acos(clamp(v.dot(c.d), -1, 1)); if (a < c.r) { const k = a / c.r; h -= c.dep * Math.pow(1 - k * k, 1.5); if (k > .85) h += c.dep * .25 * Math.sin((k - .85) / .15 * Math.PI); } }
    pos.setXYZ(i, v.x * h, v.y * h, v.z * h);
  }
  g.computeVertexNormals(); return g;
}

const HOTDIR: Record<MuscleZone, [number, number, number]> = { petto: [.3, .5, .8], schiena: [-.3, .5, -.8], spalle: [.9, .4, .1], braccia: [.8, 0, .6], core: [.1, -.1, 1], gambe: [.4, -.5, .75], glutei: [-.2, -.9, -.4], polpacci: [0, -.95, .3] };

export function createUniverseScene(canvas: HTMLCanvasElement, overlay: HTMLElement, opt: UniverseOptions): UniverseScene {
  const RM = opt.reducedMotion, mobile = opt.mobile, dur = (x: number) => RM ? x * .25 : x;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const gpu = (() => { try { const gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { return '?'; } })();
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, .1, 4000);
  const PX = { value: 1 }, TIME = { value: 0 };
  let lost = false, losses = 0, lostTimer = 0;
  const S = { W: 1, H: 1, t: 0, q: initialQuality(mobile), slow: 0, fps: 0, mode: 'free' as 'free' | 'in' | 'focus' | 'out', focus: null as BodyKey | null, hover: null as BodyKey | null, hoverMoon: -1, moon: -1, vo: { x: 0, y: 0 }, introing: true, nx: 0, ny: 0, px: 0, py: 0 };
  let L: UniverseLayout = universeLayout(1, 1);
  const home = { pos: new THREE.Vector3(), tgt: new THREE.Vector3() };
  const tweens: Tween[] = [];
  const tween = (o: object, to: Record<string, number>, d: number, ease: Ease = E.p2out, extra: { delay?: number; from?: Record<string, number>; up?: () => void; done?: () => void } = {}) => {
    const obj = o as Record<string, number>;
    for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].o === obj) { for (const k in to) delete tweens[i].to[k]; if (!Object.keys(tweens[i].to).length) tweens.splice(i, 1); }
    if (extra.from) Object.assign(obj, extra.from);
    tweens.push({ o: obj, to: { ...to }, from: null, d: Math.max(.001, d), t: 0, delay: extra.delay ?? 0, ease, up: extra.up, done: extra.done }); wake();
  };
  const runTweens = (dt: number) => {
    for (let i = 0; i < tweens.length; i++) {
      const w = tweens[i];
      if (w.delay > 0) { w.delay -= dt; continue; }
      if (!w.from) { w.from = {}; for (const k in w.to) w.from[k] = w.o[k]; }
      w.t = Math.min(1, w.t + dt / w.d); const e = w.ease(w.t);
      for (const k in w.to) w.o[k] = w.from[k] + (w.to[k] - w.from[k]) * e;
      w.up?.();
      if (w.t >= 1) { tweens.splice(i--, 1); w.done?.(); }
    }
  };

  /* ---------- renderer e post-processing ---------- */
  renderer.setClearColor(0x000000, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .92;
  renderer.shadowMap.enabled = !mobile; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .48, .4, .9);
  composer.addPass(bloom);
  const output = new OutputPass(); composer.addPass(output);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: .06, minDistance: 22, maxDistance: 190, enablePan: false, rotateSpeed: .5, zoomSpeed: .7, autoRotate: !RM, autoRotateSpeed: .22, minPolarAngle: .2, maxPolarAngle: Math.PI - .4 });
  // Su touch: in verticale scorre la pagina, in orizzontale si orbita.
  if (mobile) canvas.style.touchAction = 'pan-y';
  let arTimer = 0, controlsActive = false;
  const onStart = () => { controls.autoRotate = false; controlsActive = true; clearTimeout(arTimer); wake(); };
  const onEnd = () => { controlsActive = false; clearTimeout(arTimer); arTimer = window.setTimeout(() => { if (S.mode === 'free' && !RM) controls.autoRotate = true; }, 3500); };
  const onChange = () => wake();
  controls.addEventListener('start', onStart); controls.addEventListener('end', onEnd); controls.addEventListener('change', onChange);

  scene.add(new THREE.AmbientLight(0xffffff, .55));
  const sunLight = new THREE.PointLight(0xfff0dc, 3.3, 0, 0);
  sunLight.castShadow = !mobile; sunLight.shadow.mapSize.set(1024, 1024); sunLight.shadow.camera.near = 6; sunLight.shadow.camera.far = 150; sunLight.shadow.bias = -.002; sunLight.shadow.normalBias = .05;
  scene.add(sunLight);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x857a6c, roughness: 1, metalness: 0, flatShading: true });
  const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
  const mkTrail = (n: number, col: number, size: number, k = 1.8) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(n).fill(size), 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n), 1));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color(col).multiplyScalar(k) }, uPx: PX }, vertexShader: TRAIL_V, fragmentShader: TRAIL_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    p.frustumCulled = false; return p;
  };
  const orbitLine = (R: number, col: number, op = .07, seg = 200) => {
    const pts: THREE.Vector3[] = []; for (let i = 0; i < seg; i++) { const a = i / seg * TAU; pts.push(new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R)); }
    return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false }));
  };
  const starPoints = (pos: Float32Array, sz: Float32Array, col: Float32Array, ph: Float32Array, sp: Float32Array) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 3)); g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1)); g.setAttribute('aSpd', new THREE.BufferAttribute(sp, 1));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uTime: TIME, uPx: PX }, vertexShader: STAR_V, fragmentShader: STAR_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    p.frustumCulled = false; return p;
  };
  const HITS: THREE.Mesh[] = [];
  const mkHit = (parent: THREE.Object3D, r: number, key: BodyKey, extra: { moon?: number } = {}) => { const h = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), hitMat); h.userData = { key, ...extra }; parent.add(h); HITS.push(h); return h; };

  /* ---------- cielo, stelle, polvere ---------- */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 24), new THREE.ShaderMaterial({ uniforms: { uTime: TIME, uLow: { value: 0 } }, vertexShader: 'varying vec3 vObj;void main(){vObj=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false, depthTest: false }));
  sky.renderOrder = -100; sky.frustumCulled = false; scene.add(sky);
  const skyU = (sky.material as THREE.ShaderMaterial).uniforms;
  const layers: THREE.Points[] = [];
  ([[mobile ? 700 : 1500, 400, 2.4, 4.4, 11], [mobile ? 600 : 1300, 650, 1.6, 3, 22], [mobile ? 500 : 1000, 950, 1, 2.1, 33]] as const).forEach(([n, rad, a, b, seed], li) => {
    const rnd = mulberry(seed), pos = new Float32Array(n * 3), sz = new Float32Array(n), col = new Float32Array(n * 3), ph = new Float32Array(n), sp = new Float32Array(n);
    const tints = [[1, .97, .92], [1, .78, .58], [.72, .86, 1]];
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, an = rnd() * TAU, s = Math.sqrt(1 - u * u);
      pos.set([s * Math.cos(an) * rad, u * rad, s * Math.sin(an) * rad], i * 3);
      sz[i] = a + Math.pow(rnd(), 3) * (b - a);
      const r = rnd(), t = tints[r < .62 ? 0 : r < .82 ? 1 : 2]; let br = .4 + rnd() * .5; if (rnd() < .035) br = 1.8;
      col.set([t[0] * br, t[1] * br, t[2] * br], i * 3); ph[i] = rnd() * TAU; sp[i] = .4 + rnd() * 2.2 * (1 + li * .3);
    }
    const p = starPoints(pos, sz, col, ph, sp); p.userData['k'] = [14, 7, 3][li]; scene.add(p); layers.push(p);
  });
  const dustN = mobile ? 700 : 1400;
  const dg = new THREE.BufferGeometry(), dp = new Float32Array(dustN * 3), dph = new Float32Array(dustN), drn = mulberry(5);
  for (let i = 0; i < dustN; i++) { dp.set([(drn() - .5) * 170, (drn() - .5) * 60, (drn() - .5) * 170], i * 3); dph[i] = drn() * 20; }
  dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('aPh', new THREE.BufferAttribute(dph, 1));
  const dustU = { uTime: TIME, uPx: PX, uM: { value: new THREE.Vector3(0, 999, 0) } };
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({ uniforms: dustU, vertexShader: DUST_V, fragmentShader: DUST_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  dust.frustumCulled = false; scene.add(dust);

  /* ---------- sole (Coach) ---------- */
  const sunU = { uTime: TIME, uPulse: { value: 0 } };
  const sun = new THREE.Group(); scene.add(sun);
  const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(5, 64, 48), new THREE.ShaderMaterial({ uniforms: sunU, vertexShader: BODY_V, fragmentShader: SUN_F }));
  sun.add(sunMesh);
  type AtmoU = { uCol: { value: THREE.Color }; uInt: { value: number }; uPow: { value: number }; uOpen: { value: number }; uLit: { value: number }; uBands: { value: number }; uTime: { value: number }; uFill: { value: number } };
  const mkAtmo = (r: number, col: number, o: { int?: number; pow?: number; open?: number; lit?: number; bands?: number; fill?: number } = {}) => {
    const u: AtmoU = { uCol: { value: new THREE.Color(col) }, uInt: { value: o.int ?? 1.2 }, uPow: { value: o.pow ?? 2 }, uOpen: { value: o.open ?? 1 }, uLit: { value: o.lit ?? 0 }, uBands: { value: o.bands ?? 0 }, uTime: TIME, uFill: { value: o.fill ?? 1 } };
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), new THREE.ShaderMaterial({ uniforms: u, vertexShader: BODY_V, fragmentShader: ATMO_F, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.userData['u'] = u; return { m, u };
  };
  const corona1 = mkAtmo(6.3, 0xffb066, { int: 1.25, pow: 2.2 }), corona2 = mkAtmo(8.2, 0xff7a2a, { int: .45, pow: 3.2 });
  sun.add(corona1.m, corona2.m);
  mkHit(sun, 6.8, 'coach');

  /* ---------- pianeti ---------- */
  interface Planet { key: PlanetKey; R: number; r: number; spd: number; rot: number; og: THREE.Group; ring: THREE.LineLoop; root: THREE.Group; body: THREE.Mesh; atmo: ReturnType<typeof mkAtmo>; world: THREE.Group; th: number; hv: number; sc: { v: number }; uni: Record<string, THREE.IUniform>; wp: THREE.Vector3; }
  const P = {} as Record<PlanetKey, Planet>;
  const hotVec = Array.from({ length: 10 }, () => new THREE.Vector4(0, 1, 0, 0));
  const hotZero = Array.from({ length: 10 }, () => new THREE.Vector4(0, 1, 0, 0));
  for (const k of PLANET_KEYS) {
    const c = PLANETS[k], og = new THREE.Group(); og.rotation.x = c.tilt; scene.add(og);
    const ring = orbitLine(c.R, BODY_COLOR[k]); og.add(ring);
    const root = new THREE.Group(); og.add(root);
    const uni: Record<string, THREE.IUniform> = { uA: { value: new THREE.Color(c.A) }, uB: { value: new THREE.Color(c.B) }, uC: { value: new THREE.Color(c.C) }, uType: { value: c.ty }, uLow: { value: 0 }, uHotCol: { value: new THREE.Color(0xff4a1e) }, uRim: { value: new THREE.Color(c.A) }, uBand: { value: c.band }, uScale: { value: c.sc }, uGlow: { value: c.glow }, uTime: TIME, uRough: { value: c.rough }, uSeed: { value: c.ph * 3 }, uRimK: { value: .22 }, uHot: { value: k === 'recupero' ? hotVec : hotZero } };
    const body = new THREE.Mesh(new THREE.SphereGeometry(c.r, 64, 48), new THREE.ShaderMaterial({ uniforms: uni, vertexShader: BODY_V, fragmentShader: PLANET_F }));
    body.rotation.z = .25; root.add(body);
    const atmo = mkAtmo(c.r * 1.12, c.atmo, { int: c.atmoInt, pow: 3.2, open: .55, lit: 1 });
    root.add(atmo.m);
    const world = new THREE.Group(); world.visible = false; root.add(world);
    mkHit(root, Math.max(c.r * 2.1, 3.3), k);
    P[k] = { key: k, R: c.R, r: c.r, spd: c.spd, rot: c.rot, og, ring, root, body, atmo, world, th: c.ph, hv: 0, sc: { v: 1 }, uni, wp: new THREE.Vector3() };
  }
  /* Forza: lune = giorni della scheda attiva */
  const moonGeo = rockGeo(3, 4, .34);
  const moons: { piv: THREE.Group; mesh: THREE.Mesh; hit: THREE.Mesh; line: THREE.LineLoop; spd: number; mat: THREE.MeshStandardMaterial }[] = [];
  const buildMoons = (n: number) => {
    for (const m of moons) {
      P.forza.root.remove(m.piv); P.forza.world.remove(m.line); m.mat.dispose(); m.line.geometry.dispose(); (m.line.material as THREE.Material).dispose(); m.hit.geometry.dispose();
      const i = HITS.indexOf(m.hit); if (i >= 0) HITS.splice(i, 1);
    }
    moons.length = 0;
    for (let i = 0; i < n; i++) {
      const rad = 3.7 + i * .95, piv = new THREE.Group(); piv.rotation.y = i * 1.7; P.forza.root.add(piv);
      const mat = new THREE.MeshStandardMaterial({ color: 0x8c8274, roughness: 1, flatShading: true, emissive: 0xffb020, emissiveIntensity: 0 });
      const mesh = new THREE.Mesh(moonGeo, mat); mesh.scale.setScalar(.34 + (i % 3) * .06); mesh.position.x = rad; mesh.castShadow = mesh.receiveShadow = true; piv.add(mesh);
      const hit = mkHit(mesh, 2.6, 'forza', { moon: i });
      const line = orbitLine(rad, 0xffb020, .22, 96); P.forza.world.add(line);
      moons.push({ piv, mesh, hit, line, spd: .5 / (1 + i * .35), mat });
    }
  };
  /* Sessione: anelli di avanzamento */
  const ringU: { uCol: { value: THREE.Color }; uFill: { value: number }; uFlash: { value: number } }[] = [];
  ([[1.55, 1.64], [1.82, 1.88], [2.08, 2.12]] as const).forEach(([a, b], i) => {
    const u = { uCol: { value: new THREE.Color(0xb8ff2a) }, uFill: { value: 0 }, uFlash: { value: 0 } };
    const m = new THREE.Mesh(new THREE.RingGeometry(PLANETS.sessione.r * a, PLANETS.sessione.r * b, 128, 1), new THREE.ShaderMaterial({ uniforms: u, vertexShader: RING_V, fragmentShader: RING_F, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2 + .42; m.rotation.y = .12 * i; P.sessione.root.add(m); ringU.push(u);
  });
  /* Progressi: elica del volume settimanale + satelliti dei record */
  const progG = new THREE.Group(); P.progressi.world.add(progG);
  const progSats: { s: THREE.Mesh; R: number; eu: THREE.Euler; th: number; spd: number }[] = [];
  const buildProg = (weekly: number[], sats: number[]) => {
    while (progG.children.length) { const c = progG.children.pop() as THREE.Mesh; c.geometry?.dispose(); (c.material as THREE.Material)?.dispose(); }
    progSats.length = 0;
    const r = PLANETS.progressi.r, wv = weekly.length > 1 ? weekly : [0, 0], mx = Math.max(...wv, 1), nodes: THREE.Vector3[] = [];
    wv.forEach((v, i) => { const a = i / wv.length * TAU * 2.2, rr = r * (1.7 + v / mx * 1.0), y = (i / (wv.length - 1) - .5) * r * 2.6; nodes.push(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr)); });
    const pts = new THREE.CatmullRomCurve3(nodes).getPoints(160);
    progG.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: new THREE.Color(0x5fe6ff).multiplyScalar(2.2), transparent: true, opacity: .9 })));
    const ng = new THREE.BufferGeometry().setFromPoints(nodes); ng.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(nodes.length).fill(9), 1)); ng.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(nodes.length).fill(1), 1));
    progG.add(new THREE.Points(ng, new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color(0x5fe6ff).multiplyScalar(2) }, uPx: PX }, vertexShader: TRAIL_V, fragmentShader: TRAIL_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    sats.forEach((prog, i) => {
      const R = r * (2.7 + i * .55), tr = orbitLine(R, 0x5fe6ff, .28, 120); tr.rotation.x = .5 + i * .35; tr.rotation.z = i * .6; progG.add(tr);
      const s = new THREE.Mesh(new THREE.SphereGeometry(.14 + prog * .08, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdffaff).multiplyScalar(3) }));
      progG.add(s); progSats.push({ s, R, eu: new THREE.Euler(tr.rotation.x, 0, tr.rotation.z), th: i * 2 + prog * 3, spd: .5 + prog * .5 });
    });
  };
  /* Nutrizione: strati d'atmosfera */
  const shells = ([[1.28, 0xff2e93, 5], [1.5, 0xff5fb0, 3], [1.75, 0xff9fcf, 2], [2.05, 0xffd0e6, 0]] as const).map(([k, c, b]) => {
    const s = mkAtmo(PLANETS.nutrizione.r * k, c, { int: .26, pow: 1.9, bands: b * 3, open: 0, fill: .5 }); P.nutrizione.world.add(s.m); return s;
  });
  /* Recupero: zone calde + notti di sonno */
  const nights: THREE.Mesh[] = []; for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.06, 10, 8), new THREE.MeshBasicMaterial({ color: 0xcfc7b4 })); P.recupero.world.add(m); nights.push(m); }
  nights.forEach((m, i) => { const a = i / 7 * TAU; m.position.set(Math.cos(a) * PLANETS.recupero.r * 2.4, Math.sin(a * 2) * .3, Math.sin(a) * PLANETS.recupero.r * 2.4); });

  /* ---------- fascia di asteroidi (decorativa) ---------- */
  const belt = new THREE.Group(); scene.add(belt);
  const decN = mobile ? 450 : 1000, brn = mulberry(77), dec = new THREE.InstancedMesh(rockGeo(9, 1, .45), rockMat, decN), dm = new THREE.Object3D();
  for (let i = 0; i < decN; i++) {
    const a = brn() * TAU, R = 31.5 + (brn() + brn() + brn() - 1.5) * 2.6;
    dm.position.set(Math.cos(a) * R, (brn() - .5) * 1.8, Math.sin(a) * R); dm.rotation.set(brn() * 6, brn() * 6, brn() * 6);
    dm.scale.set(.1 + brn() * .3, .1 + brn() * .3, .1 + brn() * .3).multiplyScalar(.8 + brn() * .6); dm.updateMatrix(); dec.setMatrixAt(i, dm.matrix);
    dec.setColorAt(i, new THREE.Color().setScalar(.45 + brn() * .75));
  }
  dec.frustumCulled = false; belt.add(dec);
  const exN = mobile ? 14 : 26, exMesh = new THREE.InstancedMesh(rockGeo(7, 3, .34), rockMat, exN); exMesh.frustumCulled = false; exMesh.castShadow = exMesh.receiveShadow = true; scene.add(exMesh);
  const ern = mulberry(123), EX = Array.from({ length: exN }, (_, i) => ({ th: i / exN * TAU + ern() * .2, R: 31 + (ern() - .5) * 3.2, y: (ern() - .5) * 1.6, sc: .75 + ern() * .55, ax: new THREE.Vector3(ern() - .5, ern() - .5, ern() - .5).normalize(), sp: .15 + ern() * .35, q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(ern(), ern(), ern()).normalize(), ern() * 6) }));
  EX.forEach((_, i) => exMesh.setColorAt(i, new THREE.Color(1, .96, .9)));

  /* ---------- comete (record personali reali) ---------- */
  const CM: { g: THREE.Group; head: THREE.Mesh; tail: THREE.Points; a: number; e: number; eu: THREE.Euler; th: number; k: number }[] = [];
  const cometPos = (c: { a: number; e: number; eu: THREE.Euler }, th: number, out: THREE.Vector3) => { const r = c.a * (1 - c.e * c.e) / (1 + c.e * Math.cos(th)); out.set(Math.cos(th) * r, 0, Math.sin(th) * r).applyEuler(c.eu).multiplyScalar(L.rs); return r; };
  const buildComets = (n: number) => {
    for (const c of CM) { scene.remove(c.g, c.tail); c.head.geometry.dispose(); (c.head.material as THREE.Material).dispose(); c.tail.geometry.dispose(); (c.tail.material as THREE.Material).dispose(); }
    CM.length = 0;
    for (let i = 0; i < n; i++) {
      const rn = mulberry(31 + i * 17), g = new THREE.Group(); scene.add(g);
      const head = new THREE.Mesh(new THREE.SphereGeometry(.4, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffeccc).multiplyScalar(1.15) })); g.add(head);
      const tail = mkTrail(64, 0xbfe8ff, 6, 1.6); scene.add(tail);
      CM.push({ g, head, tail, a: 36 + rn() * 12, e: .66 + rn() * .12, eu: new THREE.Euler(rn() * 1.1 - .55, rn() * TAU, rn() * .6 - .3), th: rn() * TAU, k: 190 + rn() * 40 });
    }
  };

  /* ---------- flussi dati, spirale d'ingresso, meteore ---------- */
  const FL = {} as Record<PlanetKey, { pts: THREE.Points; n: number; ph: number[]; sp: number[]; boost: number }>;
  for (const k of PLANET_KEYS) { const n = 46, t = mkTrail(n, BODY_COLOR[k], 2.4, 1.8); scene.add(t); FL[k] = { pts: t, n, ph: Array.from({ length: n }, (_, i) => i / n), sp: Array.from({ length: n }, (_, i) => .07 + (i % 7) * .012), boost: 0 }; }
  const SW = { u: 0, active: false, n: 520, pts: mkTrail(520, 0xffffff, 3, 2), a: [] as number[], r: [] as number[], h: [] as number[], s: [] as number[], c: new THREE.Vector3(), rad: 3, tg: 'coach' as BodyKey }; SW.pts.visible = false; scene.add(SW.pts);
  const swr = mulberry(8); for (let i = 0; i < SW.n; i++) { SW.a.push(swr() * TAU); SW.r.push(.9 + swr() * 1.4); SW.h.push(swr() * 2 - 1); SW.s.push(swr()); }
  const MT = Array.from({ length: mobile ? 3 : 5 }, () => { const t = mkTrail(18, 0xffffff, 4.5, 2.2); t.visible = false; scene.add(t); return { pts: t, life: 0, max: 1, p: new THREE.Vector3(), d: new THREE.Vector3(), sp: 80 }; });
  let mtNext = 2.5, talking = 0, talkT = 0;

  /* ---------- dati ---------- */
  let moonCount = -1, cometCount = -1;
  const shellFill = shells.map((s) => s.u.uFill);
  const apply = (d: UniverseSceneData, animate: boolean) => {
    if (d.moons.length !== moonCount) { moonCount = d.moons.length; buildMoons(moonCount); }
    if (d.comets !== cometCount) { cometCount = d.comets; buildComets(cometCount); }
    buildProg(d.weekly, d.sats);
    d.shells.forEach((f, i) => tween(shellFill[i], { value: clamp(f, .08, 1) }, animate ? 1.1 : .001));
    d.rings.forEach((v, i) => tween(ringU[i].uFill, { value: clamp(v, 0, 1) }, animate ? .8 : .001));
    hotVec.forEach((v) => v.set(0, 1, 0, 0));
    d.hot.slice(0, 10).forEach((h, i) => { const dir = new THREE.Vector3(...HOTDIR[h.zone]).normalize(); hotVec[i].set(dir.x, dir.y, dir.z, clamp(h.load, 0, 1)); });
    nights.forEach((m, i) => { const h = d.sleep[i]; m.visible = h !== undefined; (m.material as THREE.MeshBasicMaterial).color.setRGB(1, .95, .85).multiplyScalar(.15 + clamp(((h ?? 0) - 4.5) / 4, 0, 1) * .9); m.scale.setScalar(.7 + clamp((h ?? 0) / 9, 0, 1) * 1.2); });
    wake();
  };

  /* ---------- bersagli e voli ---------- */
  const TG: Record<BodyKey, { pos: (o: THREE.Vector3) => THREE.Vector3; dist: number; rad: number; noPs?: boolean }> = {
    coach: { pos: (o) => o.set(0, 0, 0), dist: 36, rad: 5.5, noPs: true },
    forza: { pos: (o) => P.forza.root.getWorldPosition(o), dist: 12.5, rad: 2.4 },
    sessione: { pos: (o) => P.sessione.root.getWorldPosition(o), dist: 10.5, rad: 1.9 },
    progressi: { pos: (o) => P.progressi.root.getWorldPosition(o), dist: 12, rad: 2.1 },
    nutrizione: { pos: (o) => P.nutrizione.root.getWorldPosition(o), dist: 15, rad: 2.7 },
    recupero: { pos: (o) => P.recupero.root.getWorldPosition(o), dist: 10.5, rad: 1.8 },
  };
  const destPose = (key: BodyKey, t: number) => {
    const T = TG[key], c = T.pos(new THREE.Vector3()), d = T.dist * (T.noPs ? 1 : L.ps) * L.fd;
    const dir = tmpV.copy(c); dir.y = 0; if (dir.lengthSq() < 1e-3) dir.set(0, 0, 1); dir.normalize();
    const tan = tmpV2.set(-dir.z, 0, dir.x), ang = RM ? 0 : Math.sin(t * .12) * .4;
    const off = new THREE.Vector3().addScaledVector(tan, Math.cos(ang) * .9).addScaledVector(dir, .38 + Math.sin(ang) * .55).multiplyScalar(d); off.y = d * .25;
    return { pos: c.clone().add(off), tgt: c };
  };
  const CAM = { p: 0, mode: 'free' as 'free' | 'in' | 'focus' | 'out', from: { pos: new THREE.Vector3(), tgt: new THREE.Vector3() } };
  const camFov = { fov: 50 }, upFov = () => { camera.fov = camFov.fov; camera.updateProjectionMatrix(); };
  let enterToken = 0;
  const fly = (key: BodyKey, onMid?: () => void) => {
    const prev = S.mode === 'focus' ? S.focus : null;
    if (CAM.mode === 'free') { home.pos.copy(camera.position); home.tgt.copy(controls.target); }
    CAM.from.pos.copy(camera.position); CAM.from.tgt.copy(controls.target);
    if (prev && prev !== 'coach') { const p = P[prev]; tween(p.atmo.u.uOpen, { value: .55 }, .6); p.world.visible = false; if (prev === 'nutrizione') shells.forEach((s) => tween(s.u.uOpen, { value: 0 }, .3)); }
    controls.enabled = false; controls.autoRotate = false;
    const token = ++enterToken, T = TG[key];
    for (const k of PLANET_KEYS) tween(P[k].sc, { v: k === key ? 0 : 1 }, k === key ? .5 : .8);
    CAM.mode = 'in'; CAM.p = 0; S.mode = 'in'; S.focus = key;
    SW.rad = T.rad * (T.noPs ? 1 : L.ps); (SW.pts.material as THREE.ShaderMaterial).uniforms['uCol'].value.set(BODY_COLOR[key]).multiplyScalar(2); SW.pts.visible = !RM; SW.active = !RM; SW.u = 0; SW.tg = key;
    tween(SW, { u: 1 }, dur(1.7), E.p2io, { done: () => { SW.active = false; SW.pts.visible = false; } });
    const P0 = key === 'coach' ? null : P[key];
    if (P0) tween(P0.atmo.u.uOpen, { value: 1.5 }, dur(1.3), E.p2out, { from: { value: .4 }, done: () => tween(P0.atmo.u.uOpen, { value: 1 }, 1) });
    tween(camFov, { fov: 38 }, dur(1.4), E.p3io, { up: upFov });
    const vo = L.focusVO; tween(S.vo, { x: vo.x, y: vo.y }, dur(1.4), E.p3io);
    let fired = false;
    tween(CAM, { p: 1 }, dur(1.4), E.p3io, {
      up: () => {
        if (fired || CAM.p <= .72) return; fired = true; if (token !== enterToken) return;
        if (P0) { P0.world.visible = true; P0.world.scale.setScalar(.01); tween(P0.world.scale, { x: 1, y: 1, z: 1 }, dur(1.1), E.back(1.6)); if (key === 'nutrizione') shells.forEach((s, i) => tween(s.u.uOpen, { value: 1 }, 1.2, E.p2out, { delay: i * .18 })); }
        onMid?.();
      },
      done: () => { if (token === enterToken) { CAM.mode = 'focus'; S.mode = 'focus'; } },
    });
  };
  const leave = () => {
    const key = S.focus; if (!key) return; ++enterToken;
    CAM.from.pos.copy(camera.position); CAM.from.tgt.copy(controls.target);
    CAM.mode = 'out'; CAM.p = 0; S.mode = 'out';
    const P0 = key === 'coach' ? null : P[key];
    if (P0) { tween(P0.world.scale, { x: .01, y: .01, z: .01 }, dur(.5), E.p2in, { done: () => { P0.world.visible = false; } }); tween(P0.atmo.u.uOpen, { value: .55 }, 1); if (key === 'nutrizione') shells.forEach((s) => tween(s.u.uOpen, { value: 0 }, .5)); }
    for (const k of PLANET_KEYS) tween(P[k].sc, { v: 1 }, 1.2);
    tween(camFov, { fov: 50 }, dur(1.2), E.p3io, { up: upFov });
    const vo = L.baseVO; tween(S.vo, { x: vo.x, y: vo.y }, dur(1.2), E.p3io);
    tween(CAM, { p: 1 }, dur(1.2), E.p3io, {
      done: () => {
        CAM.mode = 'free'; S.mode = 'free'; S.focus = null; S.moon = -1; camera.position.copy(home.pos); controls.target.copy(home.tgt); controls.enabled = true; controls.update();
        if (!RM) window.setTimeout(() => { if (S.mode === 'free') controls.autoRotate = true; }, 2500);
      },
    });
  };

  /* ---------- puntamento ---------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pick = (cx: number, cy: number) => {
    ndc.set(cx / S.W * 2 - 1, -(cy / S.H) * 2 + 1); ray.setFromCamera(ndc, camera);
    const list = S.focus === 'forza' && S.mode === 'focus' ? HITS.filter((h) => h.userData['moon'] != null) : HITS;
    const hit = ray.intersectObjects(list, false)[0];
    return hit ? hit.object.userData as { key: BodyKey; moon?: number } : null;
  };
  let down: { x: number; y: number; t: number } | null = null, pend: { x: number; y: number } | null = null;
  const local = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const onDown = (e: PointerEvent) => { down = { ...local(e), t: performance.now() }; wake(); };
  const onUp = (e: PointerEvent) => {
    if (!down) return; const p = local(e), dx = p.x - down.x, dy = p.y - down.y, dt = performance.now() - down.t; down = null;
    if (Math.hypot(dx, dy) < 9 && dt < 650 && S.mode !== 'in' && S.mode !== 'out') { const h = pick(p.x, p.y); if (h) opt.onPick(h.key, h.moon ?? -1); }
  };
  const onMove = (e: PointerEvent) => { const p = local(e); S.px = p.x; S.py = p.y; S.nx = p.x / S.W * 2 - 1; S.ny = -(p.y / S.H) * 2 + 1; if (e.pointerType === 'mouse' && !down) { pend = p; wake(); } };
  const onLeave = () => { pend = null; S.hover = null; S.hoverMoon = -1; };
  const onCancel = () => { down = null; };
  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerleave', onLeave); canvas.addEventListener('pointercancel', onCancel);

  /* ---------- nomi sotto i corpi e cartellino ---------- */
  const lbEl = {} as Record<BodyKey, HTMLSpanElement>;
  for (const k of Object.keys(BODY_LABEL) as BodyKey[]) { const e = document.createElement('span'); e.className = 'u-lbl'; e.textContent = BODY_LABEL[k]; overlay.appendChild(e); lbEl[k] = e; }
  const tipEl = document.createElement('div'); tipEl.className = 'u-tip'; tipEl.innerHTML = '<span class="ln"></span><div class="bx"><span class="k"></span><span class="v"></span></div>'; overlay.appendChild(tipEl);
  const tipK = tipEl.querySelector('.k') as HTMLElement, tipV = tipEl.querySelector('.v') as HTMLElement;
  let tipKey = '';
  const lbV = new THREE.Vector3(), vv = new THREE.Vector3();
  const lbW = {} as Record<BodyKey, number>;
  const lbPos: { k: BodyKey; x: number; y: number; w: number; on: boolean }[] = [];
  const updLabels = () => {
    const show = S.mode === 'free' && !S.introing;
    lbPos.length = 0;
    for (const k of Object.keys(lbEl) as BodyKey[]) {
      const e = lbEl[k]; if (!show) { e.style.opacity = '0'; continue; }
      if (k === 'coach') sun.getWorldPosition(lbV); else P[k].root.getWorldPosition(lbV);
      lbV.y -= (k === 'coach' ? 7.4 : P[k].r * L.ps) * 1.05; lbV.project(camera);
      lbW[k] ||= e.offsetWidth;
      lbPos.push({ k, x: (lbV.x * .5 + .5) * S.W, y: (-lbV.y * .5 + .5) * S.H + 6, w: lbW[k], on: lbV.z < 1 });
    }
    // Su schermi stretti i nomi possono toccarsi: si sposta in basso quello più in basso.
    lbPos.sort((a, b) => a.y - b.y);
    for (let i = 0; i < lbPos.length; i++) {
      const a = lbPos[i];
      for (let j = 0, n = 0; j < i && n < 12; j++) { const b = lbPos[j]; if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 6 && Math.abs(a.y - b.y) < 13) { a.y = b.y + 14; j = -1; n++; } }
      const e = lbEl[a.k]; e.style.transform = `translate(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px) translateX(-50%)`; e.style.opacity = a.on ? '1' : '0';
    }
  };

  /* ---------- ridimensionamento e qualità ---------- */
  const lastVO = { x: -1, y: -1 };
  const applyQ = () => {
    const Q = qualitySettings(S.q, devicePixelRatio || 1, mobile);
    renderer.setPixelRatio(Q.pixelRatio); PX.value = Q.pixelRatio; composer.setPixelRatio(Q.pixelRatio); composer.setSize(S.W, S.H);
    bloom.resolution.set(S.W * Q.bloomScale, S.H * Q.bloomScale);
    renderer.shadowMap.enabled = Q.shadows; skyU['uLow'].value = Q.low ? 1 : 0; for (const k of PLANET_KEYS) P[k].uni['uLow'].value = Q.low ? 1 : 0;
    dust.geometry.setDrawRange(0, Math.round(dustN * Q.dustFraction)); sky.visible = Q.sky; lastVO.x = -1;
    scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) m.needsUpdate = true; });
  };
  const resize = () => {
    const W = Math.max(1, Math.round(canvas.clientWidth)), H = Math.max(1, Math.round(canvas.clientHeight));
    if (W === S.W && H === S.H) return;
    S.W = W; S.H = H; L = universeLayout(W, H, opt.panelWidth());
    renderer.setSize(W, H, false); composer.setSize(W, H); camera.aspect = W / H;
    for (const k of PLANET_KEYS) { P[k].ring.scale.setScalar(L.rs); P[k].root.scale.setScalar(L.ps); }
    if (CAM.mode === 'free' || CAM.mode === 'out') { S.vo.x = L.baseVO.x; S.vo.y = L.baseVO.y; } else { S.vo.x = L.focusVO.x; S.vo.y = L.focusVO.y; }
    if (CAM.mode === 'free' && !S.introing) { home.pos.set(...L.home); home.tgt.set(0, 0, 0); camera.position.copy(home.pos); controls.target.copy(home.tgt); }
    applyQ(); camera.updateProjectionMatrix(); wake();
  };

  /* ---------- ciclo di rendering ---------- */
  const timer = new THREE.Clock(); let fAcc = 0, fN = 0, mx = 0, my = 0, running = false, paused = false, idle = 0, disposed = false;
  const wp = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3(), dummy = new THREE.Object3D(), qTmp = new THREE.Quaternion();
  function wake() { idle = 0; if (!running && !paused && !disposed && !lost) { running = true; timer.getDelta(); renderer.setAnimationLoop(frame); } }
  function sleep() { running = false; renderer.setAnimationLoop(null); }
  function frame() {
    const raw = timer.getDelta(), dt = Math.min(raw, .05), mdt = RM ? 0 : dt; S.t += mdt; TIME.value = S.t;
    // voli e intro a tempo reale (come GSAP), anche se i fotogrammi sono lenti
    runTweens(Math.min(raw, .25));
    fAcc += dt; fN++;
    if (fAcc > 1.2) { const avg = fAcc / fN; S.fps = Math.round(1 / avg); fAcc = 0; fN = 0; if (!RM && S.mode !== 'in' && S.mode !== 'out') { const r = adaptQuality(S, avg); S.slow = r.slow; if (r.changed) { S.q = r.q; applyQ(); } } }
    if (pend) { const h = pick(pend.x, pend.y); pend = null; S.hover = h && (S.mode === 'free' || S.mode === 'focus') ? h.key : null; S.hoverMoon = h && h.moon != null && S.focus === 'forza' ? h.moon : -1; if (S.mode === 'focus' && (S.focus !== 'forza' || S.hoverMoon < 0)) S.hover = null; canvas.style.cursor = S.hover ? 'pointer' : (S.mode === 'free' ? 'grab' : 'default'); }
    for (const k of PLANET_KEYS) {
      const p = P[k]; p.th += p.spd * mdt * p.sc.v; p.root.position.set(Math.cos(p.th) * p.R * L.rs, 0, Math.sin(p.th) * p.R * L.rs); p.body.rotation.y += mdt * p.rot;
      const on = S.hover === k || S.focus === k; p.hv = lerp(p.hv, on ? 1 : 0, Math.min(1, dt * 6)); p.root.scale.setScalar(L.ps * (1 + p.hv * .06));
      const rm = p.ring.material as THREE.LineBasicMaterial; rm.opacity = lerp(rm.opacity, on ? .6 : .07, Math.min(1, dt * 6));
      p.root.getWorldPosition(p.wp);
    }
    sunMesh.rotation.y += mdt * .03; talkT = lerp(talkT, talking, Math.min(1, dt * 5));
    sunMesh.scale.setScalar(1 + Math.sin(S.t * 1.3) * .006 + talkT * (.02 + Math.sin(S.t * 14) * .012) + (S.hover === 'coach' ? .03 : 0));
    sunU.uPulse.value = Math.max(sunU.uPulse.value, talkT * (.35 + .25 * Math.sin(S.t * 9)));
    corona1.u.uInt.value = 1.25 + talkT * .8 + (S.hover === 'coach' ? .5 : 0);
    moons.forEach((m, i) => { m.piv.rotation.y += mdt * m.spd * (S.focus === 'forza' ? .5 : 1); m.mesh.rotation.y += mdt * .4; const on = S.moon === i || S.hoverMoon === i; m.mat.emissiveIntensity = lerp(m.mat.emissiveIntensity, on ? 1.5 : 0, Math.min(1, dt * 8)); const lm = m.line.material as THREE.LineBasicMaterial; lm.opacity = lerp(lm.opacity, S.moon === i ? .8 : .22, Math.min(1, dt * 6)); });
    progSats.forEach((s) => { s.th += mdt * s.spd; vv.set(Math.cos(s.th) * s.R, 0, Math.sin(s.th) * s.R).applyEuler(s.eu); s.s.position.copy(vv); });
    P.progressi.world.rotation.y += mdt * .08;
    shells.forEach((s, i) => { s.m.rotation.y += mdt * (.05 + i * .02); });
    belt.rotation.y += mdt * .012; belt.scale.setScalar(L.rs);
    EX.forEach((e, i) => {
      e.th += mdt * .012; dummy.position.set(Math.cos(e.th) * e.R * L.rs, e.y, Math.sin(e.th) * e.R * L.rs);
      e.q.premultiply(qTmp.setFromAxisAngle(e.ax, mdt * e.sp)); dummy.quaternion.copy(e.q); dummy.scale.setScalar(e.sc * (L.portrait ? 1.4 : 1)); dummy.updateMatrix(); exMesh.setMatrixAt(i, dummy.matrix);
    });
    exMesh.instanceMatrix.needsUpdate = true;
    CM.forEach((c) => {
      const r = cometPos(c, c.th, wp); c.th += mdt * c.k / (r * r); c.g.position.copy(wp);
      const pa = c.tail.geometry.attributes['position'] as THREE.BufferAttribute, al = c.tail.geometry.attributes['aAlpha'] as THREE.BufferAttribute, sz = c.tail.geometry.attributes['aSize'] as THREE.BufferAttribute;
      for (let j = 0; j < 64; j++) { cometPos(c, c.th - j * (.55 / Math.max(r, 8)), p1); pa.setXYZ(j, p1.x, p1.y, p1.z); const f = 1 - j / 64; al.setX(j, f * f * f * .8); sz.setX(j, 1.2 + f * 4.6); }
      pa.needsUpdate = true; al.needsUpdate = true; sz.needsUpdate = true; c.head.scale.setScalar(.7);
    });
    for (const k of PLANET_KEYS) {
      const f = FL[k], p = P[k]; f.boost *= Math.exp(-dt * .7);
      p1.copy(p.wp).normalize().multiplyScalar(5.3); p2.copy(p.wp).add(p1).multiplyScalar(.5); p2.y += 4 + p.wp.length() * .12;
      const pa = f.pts.geometry.attributes['position'] as THREE.BufferAttribute, al = f.pts.geometry.attributes['aAlpha'] as THREE.BufferAttribute, sz = f.pts.geometry.attributes['aSize'] as THREE.BufferAttribute;
      for (let i = 0; i < f.n; i++) {
        const u = (f.ph[i] + S.t * f.sp[i] * (1 + f.boost * 2.4)) % 1, a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
        pa.setXYZ(i, a * p.wp.x + b * p2.x + c * p1.x, a * p.wp.y + b * p2.y + c * p1.y, a * p.wp.z + b * p2.z + c * p1.z);
        al.setX(i, Math.sin(u * Math.PI) * (.28 + f.boost * .6)); sz.setX(i, 2 + f.boost * 2 + (i % 5) * .3);
      }
      pa.needsUpdate = true; al.needsUpdate = true; sz.needsUpdate = true;
    }
    if (SW.active) {
      TG[SW.tg].pos(SW.c); const u = SW.u, pa = SW.pts.geometry.attributes['position'] as THREE.BufferAttribute, al = SW.pts.geometry.attributes['aAlpha'] as THREE.BufferAttribute, sz = SW.pts.geometry.attributes['aSize'] as THREE.BufferAttribute;
      const e = 1 - Math.pow(1 - u, 2.2);
      for (let i = 0; i < SW.n; i++) { const rr = lerp(SW.r[i] * 4.2, SW.r[i] * 1.05, e) * SW.rad, an = SW.a[i] + u * TAU * (1.1 + SW.s[i]); pa.setXYZ(i, SW.c.x + Math.cos(an) * rr, SW.c.y + SW.h[i] * rr * .45, SW.c.z + Math.sin(an) * rr); al.setX(i, Math.pow(Math.sin(u * Math.PI), .8) * (.5 + .5 * SW.s[i])); sz.setX(i, 2 + SW.s[i] * 3); }
      pa.needsUpdate = true; al.needsUpdate = true; sz.needsUpdate = true;
    }
    mtNext -= mdt;
    if (mtNext < 0 && !RM) {
      mtNext = 2.2 + Math.random() * 3.8; const m = MT.find((x) => x.life <= 0);
      if (m) { const u = Math.random() * 2 - 1, a = Math.random() * TAU, s = Math.sqrt(1 - u * u), R = 120 + Math.random() * 40; m.p.set(s * Math.cos(a) * R, u * R * .6, s * Math.sin(a) * R); m.d.set(Math.random() - .5, (Math.random() - .5) * .5, Math.random() - .5).normalize(); m.sp = 70 + Math.random() * 50; m.max = m.life = 1.2 + Math.random() * .8; m.pts.visible = true; }
    }
    MT.forEach((m) => {
      if (m.life <= 0) return; m.life -= dt; m.p.addScaledVector(m.d, m.sp * dt);
      const pa = m.pts.geometry.attributes['position'] as THREE.BufferAttribute, al = m.pts.geometry.attributes['aAlpha'] as THREE.BufferAttribute, sz = m.pts.geometry.attributes['aSize'] as THREE.BufferAttribute, fade = Math.sin(clamp(m.life / m.max, 0, 1) * Math.PI);
      for (let j = 0; j < 18; j++) { pa.setXYZ(j, m.p.x - m.d.x * j * 1.5, m.p.y - m.d.y * j * 1.5, m.p.z - m.d.z * j * 1.5); const f = 1 - j / 18; al.setX(j, f * f * fade); sz.setX(j, .9 + f * 4.5); }
      pa.needsUpdate = true; al.needsUpdate = true; sz.needsUpdate = true; if (m.life <= 0) m.pts.visible = false;
    });
    mx = lerp(mx, S.nx, Math.min(1, dt * 2)); my = lerp(my, S.ny, Math.min(1, dt * 2));
    sky.position.copy(camera.position);
    layers.forEach((l, i) => { const k = l.userData['k'] as number; l.position.set(camera.position.x - mx * k, camera.position.y - my * k, camera.position.z); l.rotation.y += mdt * .0015 * (i + 1); });
    ray.setFromCamera(ndc.set(S.nx, S.ny), camera); ray.ray.at(Math.max(40, camera.position.length() * .9), dustU.uM.value);
    if (CAM.mode !== 'free') {
      let toP: THREE.Vector3, toT: THREE.Vector3;
      if (CAM.mode === 'out') { toP = home.pos; toT = home.tgt; } else { const d = destPose(S.focus!, S.t); toP = d.pos; toT = d.tgt; }
      const k = CAM.mode === 'focus' ? 1 : CAM.p;
      camera.position.lerpVectors(CAM.from.pos, toP, k); controls.target.lerpVectors(CAM.from.tgt, toT, k);
      if (CAM.mode !== 'focus') camera.position.y += Math.sin(k * Math.PI) * 5;
      camera.lookAt(controls.target);
    } else controls.update();
    if (lastVO.x !== S.vo.x || lastVO.y !== S.vo.y) { camera.setViewOffset(S.W, S.H, S.vo.x, S.vo.y, S.W, S.H); lastVO.x = S.vo.x; lastVO.y = S.vo.y; }
    bloom.strength = lerp(bloom.strength, (S.hover ? .62 : .48) + talkT * .2, Math.min(1, dt * 4));
    if (S.hover && S.mode !== 'in' && S.mode !== 'out') {
      const key = S.hover, h = opt.tipFor(key, S.hoverMoon);
      if (tipKey !== key + S.hoverMoon) { tipKey = key + S.hoverMoon; tipK.textContent = h[0]; tipV.textContent = h[1]; }
      TG[key].pos(vv); if (S.hoverMoon >= 0 && moons[S.hoverMoon]) moons[S.hoverMoon].mesh.getWorldPosition(vv);
      vv.project(camera); const x = (vv.x * .5 + .5) * S.W, y = (-vv.y * .5 + .5) * S.H;
      tipEl.style.transform = `translate(${Math.round(Math.min(x, S.W - 240))}px,${Math.round(Math.max(y, 60))}px)`; tipEl.style.opacity = '1';
    } else { tipEl.style.opacity = '0'; tipKey = ''; }
    updLabels();
    composer.render();
    // «Riduci movimento»: la scena resta ferma; si ridisegna solo durante voli e trascinamenti.
    if (RM && !tweens.length && !controlsActive && !down && ++idle > 3) sleep();
  }

  /* ---------- pausa, contesto perso ---------- */
  // Il browser può togliere il contesto (GPU sotto sforzo, driver, troppi contesti): si aspetta il ripristino
  // a qualità più bassa e solo se non arriva si torna alla stella 2D.
  const onLost = (e: Event) => {
    e.preventDefault(); lost = true; losses++; sleep(); clearTimeout(lostTimer);
    opt.onContextLost?.(`GPU ${gpu} · qualità ${S.q} · ${S.fps} fps · ${S.W}×${S.H} · DPR ${devicePixelRatio} · perdita ${losses}`);
    if (losses > 2) opt.onLost(); else lostTimer = window.setTimeout(() => { if (lost && !disposed) opt.onLost(); }, 4000);
  };
  const onRestored = () => { lost = false; clearTimeout(lostTimer); if (disposed) return; S.q = Math.max(0, S.q - 1); S.slow = 0; applyQ(); wake(); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  /* ---------- avvio ---------- */
  apply(opt.data, false);
  resize();
  home.pos.set(...L.home); S.vo.x = L.baseVO.x; S.vo.y = L.baseVO.y;
  if (RM) { camera.position.copy(home.pos); S.introing = false; }
  else {
    const k = L.portrait ? 1.25 : 1; controls.maxDistance = 460; controls.enabled = false;
    camera.position.set(0, 150 * k, 320 * k);
    tween(camera.position, { x: home.pos.x, y: home.pos.y, z: home.pos.z }, 3.2, E.p3out, { done: () => { controls.maxDistance = 190; controls.enabled = true; S.introing = false; } });
  }
  wake();

  return {
    update(d) { apply(d, true); },
    fly(key, onMid) { fly(key, onMid); wake(); },
    leave() { leave(); wake(); },
    focus: () => S.focus,
    moon(i) { S.moon = i; wake(); },
    talk(on) { talking = on ? 1 : 0; wake(); },
    pulse(key, n = 1) {
      if (key !== 'coach') FL[key].boost = Math.min(2.5, FL[key].boost + n);
      tween(sunU.uPulse, { value: 0 }, 1.2, E.p2out, { from: { value: .8 } });
      if (key === 'sessione') ringU.forEach((u) => tween(u.uFlash, { value: 0 }, .9, E.p2out, { from: { value: 1 } }));
    },
    resize,
    pause() { paused = true; sleep(); },
    resume() { paused = false; wake(); },
    fps: () => S.fps,
    quality: () => S.q,
    dispose() {
      disposed = true; sleep(); clearTimeout(arTimer); clearTimeout(lostTimer);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerleave', onLeave); canvas.removeEventListener('pointercancel', onCancel); canvas.removeEventListener('webglcontextlost', onLost);
      controls.removeEventListener('start', onStart); controls.removeEventListener('end', onEnd); controls.removeEventListener('change', onChange); controls.dispose();
      const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
      scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) geos.add(m.geometry); const mm = m.material; if (Array.isArray(mm)) mm.forEach((x) => mats.add(x)); else if (mm) mats.add(mm); });
      geos.add(moonGeo); mats.add(hitMat); mats.add(rockMat);
      geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose());
      sunLight.shadow.map?.dispose(); dec.dispose(); exMesh.dispose();
      bloom.dispose(); output.dispose(); composer.dispose(); rt.dispose();
      const info = { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0 };
      renderer.renderLists.dispose(); renderer.dispose(); renderer.forceContextLoss();
      for (const k of Object.keys(lbEl) as BodyKey[]) lbEl[k].remove(); tipEl.remove();
      tweens.length = 0; scene.clear();
      return info;
    },
  };
}
