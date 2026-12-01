/**
 * Scena spaziale dello stile «3D». Caricata con import() solo quando lo stile è attivo,
 * così Three.js non entra nel bundle iniziale. Nessuno stato Angular: riceve colori e
 * impostazioni, disegna su un canvas e si ferma da sola quando nulla si muove.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

// Colori «così come sono» (come nel prototipo approvato): niente conversione lineare,
// altrimenti stelle, nebulosa e pianeta risultano più spenti dei colori del tema.
THREE.ColorManagement.enabled = false;

export interface SceneColors { background: string; accent: string; text: string; light: boolean; }
export type SceneIntensity = 'sobria' | 'standard' | 'piena';
export interface SceneOptions { colors: SceneColors; intensity: SceneIntensity; particles: boolean; reducedMotion: boolean; small: boolean; }
export interface ImmersiveScene {
  update(options: SceneOptions): void;
  pointer(x: number, y: number): void;
  setFocus(focus: boolean): void;
  warp(): void;
  pause(): void;
  resume(): void;
  dispose(): void;
}

const INTENSITY: Record<SceneIntensity, { count: number; motion: number }> = {
  sobria: { count: 0.5, motion: 0.5 },
  standard: { count: 1, motion: 1 },
  piena: { count: 1.5, motion: 1.3 },
};

function spriteTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.3, 'rgba(255,255,255,.6)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const POINT_VERTEX = `attribute float phase;varying vec3 vColor;varying float vTwinkle;uniform float uTime,uSize,uRatio;
void main(){vColor=color;vTwinkle=.6+.4*sin(uTime*1.3+phase);vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=uSize*uRatio*(300./-mv.z);gl_Position=projectionMatrix*mv;}`;
const POINT_FRAGMENT = `uniform sampler2D uMap;uniform float uOpacity;varying vec3 vColor;varying float vTwinkle;
void main(){gl_FragColor=vec4(vColor,texture2D(uMap,gl_PointCoord).a*vTwinkle*uOpacity);}`;
const NEBULA_FRAGMENT = `varying vec2 vUv;uniform float uTime,uStrength;uniform vec3 uA,uB;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,m=.5;for(int i=0;i<5;i++){s+=m*n(p);p=p*2.03+vec2(1.7,9.2);m*=.5;}return s;}
void main(){vec2 p=vUv*vec2(3.,1.9)+vec2(uTime*.008,-uTime*.004);float q=fbm(p+fbm(p+uTime*.012));float d=smoothstep(.42,.95,q);
vec3 c=mix(uB,uA,smoothstep(.3,.8,fbm(p*1.6-uTime*.006)));float e=smoothstep(0.,.3,vUv.x)*smoothstep(1.,.6,vUv.x)*smoothstep(0.,.3,vUv.y)*smoothstep(1.,.7,vUv.y);
gl_FragColor=vec4(c,d*uStrength*e);}`;
const DUST_VERTEX = `attribute float phase;uniform float uTime,uRatio,uMotion;uniform vec2 uPointer;varying float vAlpha;
void main(){vec3 p=position;p.x+=sin(uTime*.15*uMotion+phase)*8.;p.y+=cos(uTime*.12*uMotion+phase*1.3)*6.;
vec2 d=p.xy-uPointer;float r=length(d);p.xy+=normalize(d+.0001)*exp(-r*r/5200.)*40.;vAlpha=.45+.55*sin(uTime*.7+phase);
vec4 q=modelViewMatrix*vec4(p,1.);gl_PointSize=2.3*uRatio*(300./-q.z);gl_Position=projectionMatrix*q;}`;
const DUST_FRAGMENT = `uniform sampler2D uMap;uniform vec3 uColor;uniform float uOpacity;varying float vAlpha;
void main(){gl_FragColor=vec4(uColor,texture2D(uMap,gl_PointCoord).a*vAlpha*uOpacity);}`;

/** WebGL eseguito sul processore (accelerazione disattivata o GPU esclusa): troppo lento per animare. */
export function isSoftwareRenderer(renderer: THREE.WebGLRenderer) {
  try {
    const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    return /swiftshader|llvmpipe|softpipe|software/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  } catch { return false; }
}

export function createImmersiveScene(canvas: HTMLCanvasElement, initial: SceneOptions): ImmersiveScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const software = isSoftwareRenderer(renderer);
  let ratio = software ? 1 : Math.min(window.devicePixelRatio || 1, initial.small ? 1.5 : 1.75);
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 1, 4000);
  camera.position.set(0, 0, 400);
  const texture = spriteTexture();
  let options = initial, world: THREE.Group | null = null, raf = 0, last = performance.now(), time = 0, warp = 0, paused = false;
  let layers: { object: THREE.Object3D; depth: number; positions?: Float32Array }[] = [];
  let streak: THREE.LineSegments | null = null, dust: THREE.Points | null = null, nebula: THREE.Mesh | null = null;
  let planet: THREE.Group | null = null, planetMaterial: THREE.ShaderMaterial | null = null, ring: THREE.Points | null = null;
  // Bagliore sui punti luce (solo temi scuri; su telefono solo con intensità «Piena»).
  let composer: EffectComposer | null = null, bloom: UnrealBloomPass | null = null;
  // Qualità adattiva: se i fotogrammi restano lenti si toglie il bagliore, poi si abbassa la risoluzione;
  // se il dispositivo non regge comunque, o il WebGL è software, la scena resta un'immagine ferma.
  let still = software, noBloom = software, chained = false, settleUntil = 0, windowSum = 0, windowCount = 0, slowWindows = 0;
  // Stella cadente rara sullo sfondo: una per volta, ogni 9–20 secondi.
  let meteor: { line: THREE.Line; head: THREE.Points; from: THREE.Vector3; dir: THREE.Vector3; start: number; life: number } | null = null;
  let nextMeteor = 6 + Math.random() * 8;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, wx: 9999, wy: 9999 };
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  function setupBloom() {
    const { colors, small, intensity } = options;
    const wanted = !noBloom && !colors.light && intensity !== 'sobria' && (!small || intensity === 'piena');
    if (!wanted) { composer?.dispose(); composer = null; bloom = null; return; }
    if (!composer) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.45, 0.32);
      composer.addPass(bloom);
    }
    composer.setPixelRatio(ratio);
    composer.setSize(innerWidth, innerHeight);
    bloom!.strength = intensity === 'piena' ? 0.8 : 0.55;
  }

  function setRatio(value: number) {
    ratio = value;
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight, false);
    composer?.setPixelRatio(ratio);
    composer?.setSize(innerWidth, innerHeight);
    for (const object of [...layers.map((layer) => layer.object), dust]) {
      const uniforms = ((object as THREE.Points | null)?.material as THREE.ShaderMaterial | undefined)?.uniforms;
      if (uniforms?.['uRatio']) uniforms['uRatio'].value = ratio;
    }
  }

  /** Media degli intervalli tra fotogrammi consecutivi, a finestre di almeno un secondo. */
  function measure(now: number, interval: number) {
    if (!chained || still || now < settleUntil || interval > 4000) return;
    windowSum += interval; windowCount++;
    if (windowSum < 2500 && (windowSum < 1000 || windowCount < 2)) return;
    const average = windowSum / windowCount;
    windowSum = 0; windowCount = 0;
    // Due finestre lente di fila: un singolo intoppo (caricamento di una pagina) non conta.
    if (average <= 45) { slowWindows = 0; return; }
    if (++slowWindows < 2) return;
    slowWindows = 0;
    settleUntil = now + 800;
    if (average > 200 || (!composer && ratio <= 1)) still = true;
    else if (composer) { noBloom = true; composer.dispose(); composer = null; bloom = null; }
    else setRatio(1);
  }

  function disposeMeteor() {
    if (!meteor) return;
    scene.remove(meteor.line, meteor.head);
    meteor.line.geometry.dispose(); (meteor.line.material as THREE.Material).dispose();
    meteor.head.geometry.dispose(); (meteor.head.material as THREE.Material).dispose();
    meteor = null;
  }

  function launchMeteor(now: number) {
    const accent = new THREE.Color(options.colors.accent), head = new THREE.Color(0xffffff).lerp(accent, 0.25);
    const from = new THREE.Vector3((Math.random() - 0.2) * 900, 260 + Math.random() * 160, -500 - Math.random() * 300);
    const dir = new THREE.Vector3(-(0.55 + Math.random() * 0.35), -(0.35 + Math.random() * 0.25), 0).normalize();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    // coda nera in fusione additiva = trasparente: la scia sfuma da sola verso la fine
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array([head.r, head.g, head.b, 0, 0, 0]), 3));
    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    const headGeometry = new THREE.BufferGeometry();
    headGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    const headPoint = new THREE.Points(headGeometry, new THREE.PointsMaterial({ color: head, size: 9, map: texture, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(line, headPoint);
    meteor = { line, head: headPoint, from, dir, start: now, life: 0.9 + Math.random() * 0.4 };
  }

  function updateMeteor(now: number, dt: number) {
    if (options.colors.light || options.reducedMotion || focus) { disposeMeteor(); return; }
    if (!meteor) {
      nextMeteor -= dt;
      if (nextMeteor <= 0) { launchMeteor(now); nextMeteor = 9 + Math.random() * 11; }
      return;
    }
    const t = (now - meteor.start) / 1000 / meteor.life;
    if (t >= 1) { disposeMeteor(); return; }
    const travel = 900 * t, tail = 150 * Math.sin(Math.PI * Math.min(1, t * 1.15));
    const headPos = meteor.from.clone().addScaledVector(meteor.dir, travel), tailPos = headPos.clone().addScaledVector(meteor.dir, -tail);
    const positions = meteor.line.geometry.attributes['position'] as THREE.BufferAttribute;
    positions.setXYZ(0, headPos.x, headPos.y, headPos.z); positions.setXYZ(1, tailPos.x, tailPos.y, tailPos.z); positions.needsUpdate = true;
    const head = meteor.head.geometry.attributes['position'] as THREE.BufferAttribute;
    head.setXYZ(0, headPos.x, headPos.y, headPos.z); head.needsUpdate = true;
    const fade = Math.sin(Math.PI * t);
    (meteor.line.material as THREE.LineBasicMaterial).opacity = fade;
    (meteor.head.material as THREE.PointsMaterial).opacity = fade;
  }

  function disposeWorld() {
    disposeMeteor();
    if (!world) return;
    scene.remove(world);
    world.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      (mesh.material as THREE.Material | undefined)?.dispose?.();
    });
    world = null;
  }

  function build() {
    disposeWorld();
    seed = 11;
    const { colors, small } = options, k = INTENSITY[options.intensity], light = colors.light;
    const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    const accent = new THREE.Color(colors.accent), base = new THREE.Color(colors.background);
    const starColor = light ? accent.clone().lerp(new THREE.Color(colors.text), 0.25) : new THREE.Color(0xdfe8ff).lerp(accent, 0.15);
    renderer.setClearColor(base, 1);
    const group = new THREE.Group();
    layers = [];
    // Stelle su tre strati con parallasse; sulle palette chiare diventano polvere nel colore accento.
    ([[0.9, 1.6, -1600, -900], [0.6, 2.4, -900, -400], [0.35, 3.4, -400, 0]] as const).forEach(([density, size, z0, z1], index) => {
      const count = Math.round((small ? 600 : 1400) * density * k.count);
      const positions = new Float32Array(count * 3), tint = new Float32Array(count * 3), phase = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const z = z0 + (z1 - z0) * random(), spread = (400 - z) * 0.95;
        positions.set([(random() - 0.5) * spread * 2.1, (random() - 0.5) * spread * 1.3, z], i * 3);
        const c = starColor.clone().lerp(accent, random() * 0.35);
        tint.set([c.r, c.g, c.b], i * 3);
        phase[i] = random() * 6.28;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(tint, 3));
      geometry.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending, vertexColors: true,
        uniforms: { uTime: { value: 0 }, uSize: { value: size * (light ? 0.8 : 1) }, uMap: { value: texture }, uOpacity: { value: light ? 0.55 : 1 }, uRatio: { value: ratio } },
        vertexShader: POINT_VERTEX, fragmentShader: POINT_FRAGMENT,
      });
      const points = new THREE.Points(geometry, material);
      group.add(points);
      layers.push({ object: points, depth: [0.15, 0.35, 0.7][index], positions });
    });
    const near = layers[2].positions!;
    const streakGeometry = new THREE.BufferGeometry();
    streakGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(near.length * 2), 3));
    streak = new THREE.LineSegments(streakGeometry, new THREE.LineBasicMaterial({ color: starColor, transparent: true, opacity: 0, blending, depthWrite: false }));
    group.add(streak);
    if (light) {
      // Costellazioni sottili: mai stelle bianche su fondo chiaro.
      const segments: number[] = [], nodes: number[] = [];
      for (let c = 0; c < 8; c++) {
        let x = (random() - 0.5) * 1100, y = (random() - 0.5) * 650;
        const z = -300 - random() * 300, length = 4 + Math.floor(random() * 3);
        for (let j = 0; j < length; j++) {
          const nx = x + (random() - 0.4) * 120, ny = y + (random() - 0.5) * 90;
          segments.push(x, y, z, nx, ny, z); nodes.push(x, y, z); x = nx; y = ny;
        }
        nodes.push(x, y, z);
      }
      const lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3));
      const dots = new THREE.BufferGeometry(); dots.setAttribute('position', new THREE.Float32BufferAttribute(nodes, 3));
      const constellations = new THREE.Group();
      constellations.add(
        new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.24 })),
        new THREE.Points(dots, new THREE.PointsMaterial({ color: accent, size: 7, map: texture, transparent: true, opacity: 0.75, depthWrite: false })),
      );
      group.add(constellations);
      layers.push({ object: constellations, depth: 0.45 });
    }
    nebula = new THREE.Mesh(new THREE.PlaneGeometry(4400, 2700), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending,
      uniforms: { uTime: { value: 0 }, uA: { value: accent.clone() }, uB: { value: accent.clone().lerp(light ? new THREE.Color(0xe8cfc0) : new THREE.Color(0x6a4fc8), 0.6) }, uStrength: { value: light ? 0.35 : 0.3 } },
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: NEBULA_FRAGMENT,
    }));
    nebula.position.z = -1500;
    group.add(nebula);
    // Polvere che si scosta al passaggio del puntatore e poi torna (calcolo nel vertex shader).
    const dustCount = Math.round((small ? 500 : 1400) * k.count), dustPositions = new Float32Array(dustCount * 3), dustPhase = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) { dustPositions.set([(random() - 0.5) * 900, (random() - 0.5) * 560, -80 - random() * 160], i * 3); dustPhase[i] = random() * 6.28; }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    dustGeometry.setAttribute('phase', new THREE.BufferAttribute(dustPhase, 1));
    dust = new THREE.Points(dustGeometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending,
      uniforms: { uTime: { value: 0 }, uPointer: { value: new THREE.Vector2(9999, 9999) }, uColor: { value: accent.clone() }, uMap: { value: texture }, uRatio: { value: ratio }, uOpacity: { value: light ? 0.5 : 0.6 }, uMotion: { value: k.motion } },
      vertexShader: DUST_VERTEX, fragmentShader: DUST_FRAGMENT,
    }));
    group.add(dust);
    // Pianeta all'orizzonte con atmosfera e anello di particelle.
    planet = new THREE.Group();
    planetMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uBase: { value: light ? new THREE.Color(colors.background).lerp(accent, 0.12) : base.clone().lerp(accent, 0.12) }, uRim: { value: accent.clone() }, uLight: { value: light ? 1 : 0 } },
      vertexShader: 'varying vec3 vN;varying vec2 vUv;void main(){vN=normalize(normalMatrix*normal);vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 vN;varying vec2 vUv;uniform float uTime,uLight;uniform vec3 uBase,uRim;void main(){float band=sin(vUv.y*34.+sin(vUv.x*10.+uTime*.05)*1.4)*.5+.5;
        float l=clamp(dot(vN,normalize(vec3(-.55,.6,.6))),0.,1.);float r=pow(1.-abs(vN.z),3.);
        vec3 c=uBase*(mix(.55,.9,uLight)+l*.5)+mix(uBase,uRim,.25)*band*.14+uRim*r*mix(.85,.5,uLight);gl_FragColor=vec4(c,1.);}`,
    });
    planet.add(new THREE.Mesh(new THREE.SphereGeometry(150, 64, 64), planetMaterial));
    planet.add(new THREE.Mesh(new THREE.SphereGeometry(162, 48, 48), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.BackSide, blending,
      uniforms: { uColor: { value: accent.clone() }, uStrength: { value: light ? 0.25 : 0.32 } },
      vertexShader: 'varying vec3 vN;void main(){vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec3 vN;uniform vec3 uColor;uniform float uStrength;void main(){gl_FragColor=vec4(uColor,clamp(pow(.72-dot(vN,vec3(0,0,1.)),3.),0.,1.)*uStrength);}',
    })));
    const ringCount = Math.round((small ? 700 : 1700) * k.count), ringPositions = new Float32Array(ringCount * 3);
    for (let i = 0; i < ringCount; i++) { const a = random() * 6.283, r = 190 + Math.pow(random(), 0.7) * 95; ringPositions.set([Math.cos(a) * r, Math.sin(a) * r, (random() - 0.5) * 3], i * 3); }
    const ringGeometry = new THREE.BufferGeometry(); ringGeometry.setAttribute('position', new THREE.BufferAttribute(ringPositions, 3));
    ring = new THREE.Points(ringGeometry, new THREE.PointsMaterial({ color: accent, size: 2, map: texture, transparent: true, opacity: light ? 0.55 : 0.75, depthWrite: false, blending }));
    ring.rotation.set(1.22, -0.18, 0.1);
    planet.add(ring);
    group.add(planet);
    world = group;
    scene.add(group);
    placePlanet();
    applyFocus();
    setupBloom();
    settleUntil = performance.now() + 1500;
  }

  let focus = false;
  function applyFocus() { if (dust) dust.visible = options.particles && !focus; }

  function placePlanet() {
    if (!planet) return;
    const z = -260, distance = 400 - z, h = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * distance, w = h * camera.aspect, small = innerWidth < 760;
    planet.position.set(w * (small ? 0.62 : 0.86), -h * (small ? 0.86 : 0.78), z);
    planet.scale.setScalar(small ? 0.75 : 1);
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    composer?.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    placePlanet();
    wake();
  }
  addEventListener('resize', resize, { passive: true });

  function wake() { if (!raf && !paused) raf = requestAnimationFrame(frame); }
  function frame(now: number) {
    raf = 0;
    measure(now, now - last);
    const dt = Math.min(0.05, (now - last) / 1000), motion = INTENSITY[options.intensity].motion;
    last = now;
    if (!options.reducedMotion) time += dt;
    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;
    for (const layer of layers) {
      layer.object.position.x = -pointer.x * 40 * layer.depth * motion;
      layer.object.position.y = pointer.y * 26 * layer.depth * motion;
      const material = (layer.object as THREE.Points).material as THREE.ShaderMaterial | undefined;
      if (material?.uniforms?.['uTime']) material.uniforms['uTime'].value = time;
    }
    if (nebula) (nebula.material as THREE.ShaderMaterial).uniforms['uTime'].value = time * motion;
    if (dust) {
      const u = (dust.material as THREE.ShaderMaterial).uniforms;
      u['uTime'].value = time;
      const p = u['uPointer'].value as THREE.Vector2;
      p.set(p.x + (pointer.wx - p.x) * 0.12, p.y + (pointer.wy - p.y) * 0.12);
    }
    if (planetMaterial) planetMaterial.uniforms['uTime'].value = time;
    if (planet) planet.rotation.y = time * 0.02;
    if (ring) ring.rotation.z = time * 0.012;
    if (streak && layers[2]?.positions) {
      const positions = layers[2].positions, lines = streak.geometry.attributes['position'].array as Float32Array;
      if (warp > 0.001) {
        for (let i = 0; i < positions.length / 3; i++) {
          positions[i * 3 + 2] += warp * 30;
          if (positions[i * 3 + 2] > 380) positions[i * 3 + 2] -= 780;
          const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
          lines[i * 6] = x; lines[i * 6 + 1] = y; lines[i * 6 + 2] = z; lines[i * 6 + 3] = x; lines[i * 6 + 4] = y; lines[i * 6 + 5] = z - warp * 160;
        }
        ((layers[2].object as THREE.Points).geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
        (streak.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
        streak.position.copy(layers[2].object.position);
      }
      (streak.material as THREE.LineBasicMaterial).opacity = warp * 0.9;
    }
    camera.fov = 60 + warp * 16;
    camera.updateProjectionMatrix();
    camera.position.x = pointer.x * 6;
    camera.position.y = -pointer.y * 4;
    camera.lookAt(0, 0, -400);
    updateMeteor(now, dt);
    if (composer) composer.render(); else renderer.render(scene, camera);
    // Con «Riduci movimento» si disegna un solo fotogramma per volta, su richiesta;
    // durante la seduta la scena resta ferma (dopo il salto) per non consumare batteria.
    chained = (!options.reducedMotion && !focus && !still) || warp > 0;
    if (chained) wake();
  }

  build();
  wake();

  return {
    update(next) {
      const rebuild = next.intensity !== options.intensity || next.small !== options.small || JSON.stringify(next.colors) !== JSON.stringify(options.colors);
      options = next;
      if (rebuild) build(); else applyFocus();
      wake();
    },
    pointer(x, y) {
      pointer.tx = x / innerWidth * 2 - 1;
      pointer.ty = y / innerHeight * 2 - 1;
      const h = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 560;
      pointer.wx = pointer.tx * h * camera.aspect;
      pointer.wy = -pointer.ty * h;
      if (options.reducedMotion && !still) wake();
    },
    setFocus(value) { focus = value; applyFocus(); last = performance.now(); wake(); },
    warp() {
      if (options.reducedMotion || still) return;
      const start = performance.now();
      const step = (now: number) => {
        const t = (now - start) / 900;
        warp = t < 0.45 ? 1 - Math.pow(1 - t / 0.45, 3) : 1 - (1 - Math.pow(1 - (t - 0.45) / 0.55, 3));
        if (t < 1) requestAnimationFrame(step); else warp = 0;
        wake();
      };
      requestAnimationFrame(step);
    },
    pause() { paused = true; cancelAnimationFrame(raf); raf = 0; },
    resume() { paused = false; last = performance.now(); wake(); },
    dispose() {
      cancelAnimationFrame(raf); raf = 0; paused = true;
      removeEventListener('resize', resize);
      disposeWorld();
      composer?.dispose();
      texture.dispose();
      renderer.dispose();
    },
  };
}
