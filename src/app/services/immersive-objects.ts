/**
 * Oggetti 3D legati ai dati dello stile «3D»: orbita della settimana (Home) e cristallo del rango (Progressi).
 * Caricati con import() come la scena: Three.js resta fuori dal bundle iniziale.
 */
import * as THREE from 'three';
import { isSoftwareRenderer } from './immersive-scene';

// Come la scena: colori del tema senza conversione lineare (aspetto del prototipo approvato).
THREE.ColorManagement.enabled = false;

export interface ObjectColors { accent: string; light: boolean; }
export type OrbitDayState = 'done' | 'today' | 'plan' | 'rest';
export interface OrbitHandle { project(): { x: number; y: number; back: boolean }[]; hover(index: number): void; pointer(x: number, y: number): void; resize(w: number, h: number): void; dispose(): void; }
export interface CrystalHandle { setProgress(value: number): void; flash(): void; spin(): void; pointer(x: number, y: number): void; resize(w: number, h: number): void; dispose(): void; }

function environment(renderer: THREE.WebGLRenderer, light: boolean): THREE.Texture {
  const generator = new THREE.PMREMGenerator(renderer), scene = new THREE.Scene();
  scene.background = new THREE.Color(light ? 0xede3cf : 0x0a0e18);
  ([[0, 6, 0, 0xffffff, 8, 8], [6, 1, 3, light ? 0xf3e2b8 : 0x9fc2ff, 3, 6], [-6, 0, 2, 0xffffff, 2, 5], [0, -6, 0, light ? 0xc9a867 : 0x202840, 8, 8]] as const)
    .forEach(([x, y, z, color, w, h]) => {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      panel.position.set(x, y, z); panel.lookAt(0, 0, 0); scene.add(panel);
    });
  const texture = generator.fromScene(scene, 0.04).texture;
  generator.dispose();
  return texture;
}

/** Un piccolo renderer trasparente con il proprio ciclo, fermo quando la pagina non è visibile. */
function stage(canvas: HTMLCanvasElement, reducedMotion: boolean, draw: (time: number, dt: number, still: boolean) => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  // Con «Riduci movimento» o WebGL software si disegna un fotogramma per volta, su richiesta.
  const still = reducedMotion || isSoftwareRenderer(renderer);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  let raf = 0, last = performance.now(), time = 0, stopped = false;
  const frame = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!still) time += dt;
    draw(time, dt, still);
    if (!still) wake();
  };
  const wake = () => { if (!raf && !stopped && !document.hidden) raf = requestAnimationFrame(frame); };
  const visibility = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else { last = performance.now(); wake(); } };
  document.addEventListener('visibilitychange', visibility);
  return {
    renderer, wake, still,
    stop() { stopped = true; cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', visibility); renderer.dispose(); },
  };
}

const glowMaterial = (color: THREE.Color, light: boolean, strength: number) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.BackSide, blending: light ? THREE.NormalBlending : THREE.AdditiveBlending,
  uniforms: { uColor: { value: color } },
  vertexShader: 'varying vec3 vN;void main(){vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec3 vN;uniform vec3 uColor;void main(){gl_FragColor=vec4(uColor,pow(.7-dot(vN,vec3(0,0,1)),2.)*${strength.toFixed(2)});}`,
});

export function createWeekOrbit(canvas: HTMLCanvasElement, days: OrbitDayState[], colors: ObjectColors, reducedMotion: boolean): OrbitHandle {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100), accent = new THREE.Color(colors.accent), light = colors.light;
  // Su riquadri stretti la camera arretra quanto basta perché l'orbita resti tutta nell'inquadratura.
  const fit = (aspect: number) => { camera.aspect = aspect; camera.position.set(0, 2.1, 6.3).multiplyScalar(Math.max(1, 1.5 / aspect)); camera.lookAt(0, -0.15, 0); camera.updateProjectionMatrix(); };
  fit(1.5);
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let hovered = -1;
  const group = new THREE.Group(); group.rotation.x = 0.12; scene.add(group);
  const radius = 2.6, angle = (i: number) => Math.PI * 0.5 + (i / 7) * Math.PI * 2 + Math.PI * 0.36;
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 4), new THREE.MeshPhysicalMaterial({ color: light ? 0xf2eadb : 0x111826, metalness: 0.6, roughness: 0.25, clearcoat: 1 }));
  group.add(core, new THREE.Mesh(new THREE.SphereGeometry(0.56, 32, 32), glowMaterial(accent, light, 0.35)));
  const arc = (from: number, to: number, n: number) => new THREE.EllipseCurve(0, 0, radius, radius, from, to).getPoints(n).map((v) => new THREE.Vector3(v.x, 0, v.y));
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(arc(0, Math.PI * 2, 160)), new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: light ? 0.35 : 0.3 })));
  const lastDone = days.reduce((last, state, i) => (state === 'done' || state === 'today' ? i : last), -1);
  if (lastDone > 0) group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(arc(angle(0), angle(lastDone), 40)), new THREE.LineBasicMaterial({ color: accent })));
  // granelli che scorrono lungo l'orbita
  const grainCount = 60, grains = new Float32Array(grainCount * 3), phases = Array.from({ length: grainCount }, () => Math.random() * Math.PI * 2);
  const grainGeometry = new THREE.BufferGeometry(); grainGeometry.setAttribute('position', new THREE.BufferAttribute(grains, 3));
  group.add(new THREE.Points(grainGeometry, new THREE.PointsMaterial({ color: accent, size: 0.05, transparent: true, opacity: 0.7, depthWrite: false })));
  const satellites = days.map((state, i) => {
    let mesh: THREE.Mesh;
    if (state === 'done' || state === 'today') mesh = new THREE.Mesh(new THREE.SphereGeometry(state === 'today' ? 0.19 : 0.15, 32, 32), new THREE.MeshPhysicalMaterial({ color: accent, emissive: accent, emissiveIntensity: light ? 0.08 : 0.35, metalness: 0.2, roughness: 0.35, clearcoat: 1, envMapIntensity: 0.6 }));
    else if (state === 'plan') mesh = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 12, 48), new THREE.MeshBasicMaterial({ color: accent }));
    else mesh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 16), new THREE.MeshBasicMaterial({ color: light ? 0xb8ae9c : 0x4a5468 }));
    mesh.position.set(Math.cos(angle(i)) * radius, 0, Math.sin(angle(i)) * radius);
    group.add(mesh);
    return mesh;
  });
  const today = days.indexOf('today');
  const runner = stage(canvas, reducedMotion, (time) => {
    pointer.x += (pointer.tx - pointer.x) * 0.06; pointer.y += (pointer.ty - pointer.y) * 0.06;
    group.rotation.y = -pointer.x * 0.35 + Math.sin(time * 0.15) * 0.08;
    group.rotation.x = 0.12 + pointer.y * 0.12;
    core.rotation.y = time * 0.15;
    for (let i = 0; i < grainCount; i++) { const a = phases[i] + time * 0.12; grains[i * 3] = Math.cos(a) * radius; grains[i * 3 + 1] = Math.sin(a * 7 + i) * 0.02; grains[i * 3 + 2] = Math.sin(a) * radius; }
    (grainGeometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
    satellites.forEach((mesh, i) => {
      if (mesh.geometry.type === 'TorusGeometry') mesh.quaternion.copy(camera.quaternion);
      mesh.scale.setScalar(i === today ? 1 + Math.sin(time * 3) * 0.12 : hovered === i ? 1.35 : 1);
    });
    runner.renderer.render(scene, camera);
  });
  scene.environment = environment(runner.renderer, light);
  scene.add(new THREE.AmbientLight(0xffffff, light ? 0.7 : 0.35));
  const sun = new THREE.DirectionalLight(0xffffff, light ? 1.2 : 1.6); sun.position.set(-3, 4, 5); scene.add(sun);
  runner.wake();
  const v = new THREE.Vector3();
  return {
    project() { return satellites.map((mesh) => { mesh.getWorldPosition(v); const back = v.z < -0.5; v.project(camera); return { x: (v.x + 1) / 2, y: (1 - v.y) / 2, back }; }); },
    hover(index) { hovered = index; runner.wake(); },
    pointer(x, y) { pointer.tx = x; pointer.ty = y; if (!runner.still) runner.wake(); },
    resize(w, h) { runner.renderer.setSize(w, h, false); fit(w / Math.max(1, h)); runner.wake(); },
    dispose() { runner.stop(); scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); }); },
  };
}

export function createRankCrystal(canvas: HTMLCanvasElement, progress: number, colors: ObjectColors, reducedMotion: boolean): CrystalHandle {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100), accent = new THREE.Color(colors.accent), light = colors.light;
  camera.position.set(0, 0.2, 7.2); camera.lookAt(0, 0, 0);
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let target = progress, shown = progress, drawn = -1, spin = 0, spinTarget = 0, flash = 0;
  const geometry = new THREE.OctahedronGeometry(1.1, 0); geometry.scale(1, 1.42, 1);
  const material = new THREE.MeshPhysicalMaterial({
    color: light ? new THREE.Color('#E9D3A0').lerp(accent, 0.25) : accent.clone().lerp(new THREE.Color(0x0b0d12), 0.3),
    metalness: light ? 0.85 : 0.6, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08, flatShading: true, envMapIntensity: light ? 1.1 : 1.7, emissive: accent, emissiveIntensity: 0,
  });
  const crystal = new THREE.Group();
  crystal.add(new THREE.Mesh(geometry, material), new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: light ? 0.5 : 0.6 })));
  scene.add(crystal);
  // quattro satelliti: le componenti del punteggio
  const moons = [0, 1, 2, 3].map(() => {
    const moon = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshPhysicalMaterial({ color: accent, emissive: accent, emissiveIntensity: light ? 0.1 : 0.5, metalness: 0.4, roughness: 0.3, flatShading: true }));
    scene.add(moon); return moon;
  });
  const track = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.012, 8, 160), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.22 }));
  track.rotation.x = 1.25; scene.add(track);
  let arc: THREE.Mesh | null = null;
  const drawArc = () => {
    if (arc) { scene.remove(arc); arc.geometry.dispose(); }
    arc = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.032, 8, 160, Math.max(0.001, shown) * Math.PI * 2), new THREE.MeshBasicMaterial({ color: accent }));
    arc.rotation.x = 1.25; arc.rotation.z = Math.PI * 0.5; scene.add(arc); drawn = shown;
  };
  const key = new THREE.PointLight(0xffffff, light ? 1.2 : 2.2, 30); key.position.set(2, 3, 4); scene.add(key);
  const rim = new THREE.PointLight(accent, light ? 1 : 2.5, 30); rim.position.set(-3, -1, -2); scene.add(rim);
  scene.add(new THREE.AmbientLight(0xffffff, light ? 0.55 : 0.25));
  const runner = stage(canvas, reducedMotion, (time, dt, still) => {
    pointer.x += (pointer.tx - pointer.x) * 0.06; pointer.y += (pointer.ty - pointer.y) * 0.06;
    spin = still ? spinTarget : spin + (spinTarget - spin) * 0.05;
    crystal.rotation.y = time * 0.25 + spin + pointer.x * 0.4;
    crystal.rotation.x = pointer.y * 0.25;
    crystal.position.y = Math.sin(time * 0.8) * 0.06;
    moons.forEach((moon, i) => { const a = time * 0.5 + i * Math.PI / 2; moon.position.set(Math.cos(a) * 1.7, Math.sin(a * 1.3 + i) * 0.5, Math.sin(a) * 1.7); moon.rotation.y = time; });
    key.position.set(2 + pointer.x * 4, 3 - pointer.y * 3, 4);
    flash = still ? 0 : Math.max(0, flash - dt * 1.2); material.emissiveIntensity = (light ? 0 : 0.12) + flash * 0.9;
    shown += (target - shown) * (still ? 1 : 0.05);
    if (Math.abs(drawn - shown) > 0.002) drawArc();
    runner.renderer.render(scene, camera);
  });
  scene.environment = environment(runner.renderer, light);
  runner.wake();
  return {
    setProgress(value) { target = Math.max(0, Math.min(1, value)); runner.wake(); },
    flash() { flash = 1; runner.wake(); },
    spin() { spinTarget += Math.PI; runner.wake(); },
    pointer(x, y) { pointer.tx = x; pointer.ty = y; if (!runner.still) runner.wake(); },
    resize(w, h) { runner.renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix(); runner.wake(); },
    dispose() { runner.stop(); if (arc) arc.geometry.dispose(); scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); }); },
  };
}
