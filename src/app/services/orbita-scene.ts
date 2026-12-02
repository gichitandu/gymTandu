import { safeRadius } from '../shared/canvas-safe';
/**
 * Scena «Orbita» dello stile 3D: porting del prototipo approvato su canvas 2D.
 * Sfondo (galassia a spirale, Via Lattea, stelle su tre profondità, polvere, stella cadente, grana)
 * ed effetti in primo piano (onda al tocco, scia, buco nero, supernova, comete, scintille).
 * Nessuno stato Angular: riceve colori e opzioni e disegna fuori dalla change detection.
 */
export interface OrbitaColors { background: string; accent: string; light: boolean; /** Palette Nero: stelle, nebulose e polvere senza dominante blu. */ neutral?: boolean; }
export interface OrbitaOptions { colors: OrbitaColors; reducedMotion: boolean; particles: boolean; intensity: 'sobria' | 'standard' | 'piena'; }
export interface Camera { x: number; y: number; s: number; r: number; }

/** Ogni sezione è una regione della galassia: cambiando schermata la telecamera viaggia. */
export const REGIONS: Record<string, Camera> = {
  coach: { x: .45, y: .28, s: 1.9, r: -.35 }, universo: { x: .5, y: .5, s: 2.2, r: .4 }, home: { x: .78, y: .2, s: 1, r: 0 },
  schede: { x: .2, y: .3, s: .85, r: .5 }, catalogo: { x: .12, y: .55, s: .7, r: .8 }, esercizio: { x: .5, y: .12, s: .55, r: 1 },
  calendario: { x: .85, y: .62, s: .9, r: -.4 }, progressi: { x: .3, y: .12, s: 1.25, r: .2 }, seduta: { x: .5, y: -.05, s: .5, r: 0 },
  riepilogo: { x: .5, y: .35, s: 1.5, r: .3 }, pasti: { x: .7, y: .85, s: .8, r: -.7 },
  profilo: { x: .62, y: .48, s: 1.1, r: -.2 }, analisi: { x: .36, y: .7, s: 1.35, r: .15 }, benessere: { x: .9, y: .4, s: 1.05, r: -.55 },
  storico: { x: .7, y: .7, s: .95, r: -.3 }, servizio: { x: .4, y: .9, s: .75, r: .6 },
};

const STARCOL_COOL = ['225,240,255', '255,238,214', '196,216,255', '255,250,242', '214,236,255'];
const STARCOL_NEUTRAL = ['245,245,246', '255,250,242', '236,236,240', '255,255,255', '240,240,242'];
const DEFAULT_TONE = '176,138,62';
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

interface Star { x: number; y: number; z: number; s: number; a: number; tw: number; sp: number; c: string; ox: number; oy: number; vx: number; vy: number; fl: number; px: number; py: number; }
interface Dust { x: number; y: number; s: number; vx: number; vy: number; a: number; }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; decay?: number; s: number; dust?: boolean; }
interface Comet { x0: number; y0: number; x1: number; y1: number; t0: number; q?: boolean; s?: number; }
export interface Hole { x: number; y: number; on: boolean; t0: number; ghost?: boolean; }

export interface OrbitaScene {
  update(options: OrbitaOptions): void;
  region(key: string): void;
  setFocus(focus: boolean): void;
  warp(): void;
  parallax(x: number, y: number): void;
  ripple(x: number, y: number): void;
  kick(x: number, y: number, strength: number, radius: number): void;
  trail(x: number, y: number): void;
  clearTrail(): void;
  holdStart(x: number, y: number, ghost?: boolean): void;
  holdMove(x: number, y: number): void;
  holdEnd(): void;
  holding(): boolean;
  comet(c: Omit<Comet, 't0'>): void;
  sparks(x: number, y: number, n?: number): void;
  supernova(x: number, y: number): void;
  chalk(rect: DOMRect): void;
  well(cx: number, cy: number, n: number): void;
  pause(): void;
  resume(): void;
  dispose(): void;
}

export function createOrbitaScene(sky: HTMLCanvasElement, fx: HTMLCanvasElement, initial: OrbitaOptions): OrbitaScene {
  const sx = sky.getContext('2d', { alpha: false })!, fxx = fx.getContext('2d')!;
  let o = initial, light = o.colors.light, neutral = !!o.colors.neutral && !light, STARCOL = neutral ? STARCOL_NEUTRAL : STARCOL_COOL, acc: [number, number, number] = [13, 217, 255];
  // Con le palette chiare polvere e luci prendono l'accento scelto, scurito per restare visibile sul bianco.
  let GOLD = DEFAULT_TONE, TINT = '226,196,130', tone: [number, number, number] = [176, 138, 62];
  const coarse = matchMedia('(pointer: coarse)').matches;
  let DPR = Math.min(coarse ? 2 : 2, devicePixelRatio || 1), VW = 0, VH = 0;
  let stars: Star[] = [], fdust: Dust[] = [], neb: HTMLCanvasElement | null = null, band: HTMLCanvasElement | null = null, galaxy: HTMLCanvasElement | null = null;
  let cam: Camera = { ...REGIONS['home'] }, camT: Camera = { ...cam }, focus = false, calmDrawn = false, warpT = -1, paused = false;
  let raf = 0, fxRaf = 0, shoot: { x: number; y: number; vx: number; vy: number; t: number } | null = null, nextShoot = performance.now() + 3000;
  const par = { x: 0, y: 0, tx: 0, ty: 0 };
  let lastScroll = scrollY || 0, scrollV = 0;
  let trail: { x: number; y: number; t: number }[] = [], ripples: { x: number; y: number; t: number; r: number }[] = [];
  let burst: Particle[] = [], well: Particle[] = [], shocks: { x: number; y: number; t: number }[] = [], comets: Comet[] = [];
  let hold: Hole | null = null;
  // Qualità adattiva: con fotogrammi lenti si riducono risoluzione, polvere e stelle.
  let quality = 2, frameSum = 0, frameN = 0, lastFrame = 0, slow = 0;

  function readAccent() {
    neutral = !!o.colors.neutral && !light; STARCOL = neutral ? STARCOL_NEUTRAL : STARCOL_COOL;
    const h = o.colors.accent;
    acc = /^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number] : [13, 217, 255];
    tone = acc.map((v) => Math.max(70, Math.round(v * .85))) as [number, number, number];
    GOLD = tone.join(',');
    TINT = acc.map((v) => Math.round(v * .45 + 255 * .55)).join(',');
  }

  function resize() {
    VW = innerWidth; VH = innerHeight;
    const ratio = quality >= 2 ? DPR : quality === 1 ? Math.min(DPR, 1.5) : 1;
    for (const c of [sky, fx]) { c.width = Math.round(VW * ratio); c.height = Math.round(VH * ratio); }
    sx.setTransform(ratio, 0, 0, ratio, 0, 0); fxx.setTransform(ratio, 0, 0, ratio, 0, 0);
    build(ratio); calmDrawn = false; wake();
  }

  function build(ratio: number) {
    const r = rnd(7), bgc = o.colors.background;
    stars = [];
    const n = Math.round(VW * VH / (light ? 2400 : 1300) * (quality ? 1 : .6) * (o.intensity === 'sobria' ? .7 : o.intensity === 'piena' ? 1.25 : 1));
    for (let i = 0; i < n; i++) {
      const z = r();
      stars.push({ x: r() * VW, y: r() * VH, z, s: .35 + z * z * 1.7, a: .25 + z * .6, tw: r() * 6.28, sp: .4 + r() * 1.4, c: STARCOL[Math.floor(r() * STARCOL.length)], ox: 0, oy: 0, vx: 0, vy: 0, fl: 0, px: 0, py: 0 });
    }
    neb = document.createElement('canvas'); neb.width = Math.round(VW * ratio); neb.height = Math.round(VH * ratio);
    const g = neb.getContext('2d')!; g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = bgc; g.fillRect(0, 0, VW, VH);
    const blob = (x: number, y: number, rad: number, col: string) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, VW, VH); };
    const [ar, ag, ab] = acc;
    if (light) { blob(VW * .95, VH * .05, VW * .95, `rgba(${TINT},.30)`); blob(0, VH * .55, VW * .85, `rgba(${TINT},.18)`); }
    else { blob(VW * .92, VH * .07, VW * .95, `rgba(${ar},${ag},${ab},.10)`); blob(0, VH * .55, VW * .85, neutral ? 'rgba(255,255,255,.025)' : 'rgba(56,40,150,.22)'); blob(VW * .8, VH * .95, VW * .8, `rgba(${ar},${ag},${ab},.06)`); }
    // Grana fine, cotta nello sfondo: non costa nulla per fotogramma.
    const gn = document.createElement('canvas'); gn.width = gn.height = 256;
    const gc = gn.getContext('2d')!, d = gc.createImageData(256, 256), rr = rnd(3);
    for (let i = 0; i < d.data.length; i += 4) { const v = 128 + (rr() - .5) * 90; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = light ? 10 : 16; }
    gc.putImageData(d, 0, 0);
    g.globalCompositeOperation = 'overlay'; g.fillStyle = g.createPattern(gn, 'repeat')!; g.fillRect(0, 0, VW, VH); g.globalCompositeOperation = 'source-over';
    // Via Lattea: fascia diagonale di polvere e stelle minute, più larga del viewport.
    const bratio = Math.min(ratio, 1.5), B = Math.hypot(VW, VH) * 1.4;
    band = document.createElement('canvas'); band.width = Math.round(B * bratio); band.height = Math.round(B * .5 * bratio);
    const b = band.getContext('2d')!; b.setTransform(bratio, 0, 0, bratio, 0, 0);
    const bc = light ? GOLD : neutral ? '235,235,238' : '150,190,255', bg = b.createLinearGradient(0, 0, 0, B * .5);
    bg.addColorStop(0, `rgba(${bc},0)`); bg.addColorStop(.5, `rgba(${bc},${light ? .10 : .08})`); bg.addColorStop(1, `rgba(${bc},0)`);
    b.fillStyle = bg; b.fillRect(0, 0, B, B * .5);
    const gauss = () => (r() + r() + r() + r() - 2) / 2;
    for (let i = 0; i < (light ? 1400 : 2600); i++) { const x = r() * B, y = B * .25 + gauss() * B * .09, a = (.15 + r() * .5) * (light ? .6 : 1); b.fillStyle = light ? `rgba(${GOLD},${a})` : `rgba(${STARCOL[i % 5]},${a})`; const s = r() < .06 ? 1.4 : .7; b.fillRect(x, y, s, s); }
    for (let i = 0; i < 26; i++) { const x = r() * B, y = B * .25 + gauss() * B * .05, rad = 30 + r() * 90, gr = b.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, light ? `rgba(${GOLD},.10)` : 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); b.fillStyle = gr; b.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
    buildGalaxy(r, bratio);
    fdust = o.particles ? Array.from({ length: quality ? 14 : 6 }, () => ({ x: r() * VW, y: r() * VH, s: 1.5 + r() * 3, vx: (r() - .5) * .08, vy: -.03 - r() * .06, a: .08 + r() * .12 })) : [];
  }

  function buildGalaxy(r: () => number, ratio: number) {
    const R = Math.min(VW, VH) * .7, Gs = Math.ceil(R * 2.2);
    galaxy = document.createElement('canvas'); galaxy.width = Math.round(Gs * ratio); galaxy.height = Math.round(Gs * ratio);
    const g = galaxy.getContext('2d')!; g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const c = Gs / 2, [ar, ag, ab] = acc;
    const core = g.createRadialGradient(c, c, 0, c, c, R * .42);
    core.addColorStop(0, light ? 'rgba(255,248,230,.95)' : 'rgba(255,246,230,.9)'); core.addColorStop(.12, light ? `rgba(${TINT},.55)` : 'rgba(255,225,190,.45)');
    core.addColorStop(.6, `rgba(${ar},${ag},${ab},${light ? .10 : .12})`); core.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = core; g.fillRect(0, 0, Gs, Gs);
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    const N = light ? 4000 : 7000;
    for (let i = 0; i < N; i++) {
      const halo = r() < .18, t = halo ? Math.pow(r(), .9) : Math.pow(r(), .6), arm = Math.floor(r() * 2), rad = t * R, g1 = (r() + r() + r() - 1.5) / 1.5;
      const spread = halo ? r() * 6.28 : g1 * (.75 * (1 - t) + .32), ang = arm * Math.PI + t * 4.6 + spread;
      const x = c + Math.cos(ang) * rad, y = c + Math.sin(ang) * rad, warm = 1 - t, s = r() < .04 ? 1.6 : .6 + r() * .7;
      g.fillStyle = light ? `rgba(${Math.round(tone[0] * (.75 + .25 * warm))},${Math.round(tone[1] * (.75 + .25 * warm))},${Math.round(tone[2] * (.75 + .25 * warm))},${.25 + .5 * r()})`
        : `rgba(${Math.round(ar + (255 - ar) * warm)},${Math.round(ag + (240 - ag) * warm)},${Math.round(ab + (220 - ab) * warm)},${(.18 + .55 * r()) * (1 - t * .4)})`;
      g.fillRect(x, y, s, s);
    }
    for (let i = 0; i < 40; i++) {
      const t = .2 + r() * .75, arm = i % 2, ang = arm * Math.PI + t * 5.2 + (r() - .5) * .3, rad = t * R, x = c + Math.cos(ang) * rad, y = c + Math.sin(ang) * rad, s = 10 + r() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, s); gr.addColorStop(0, light ? `rgba(${GOLD},.10)` : `rgba(${ar},${ag},${ab},.10)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    g.globalCompositeOperation = 'source-over';
  }

  function lensAt(x: number, y: number, now: number): [number, number] {
    if (!hold || !hold.on) return [0, 0];
    const RE = Math.max(0, Math.min(48, (now - hold.t0) / 900 * 48)), dx = x - hold.x, dy = y - hold.y, d = Math.hypot(dx, dy) || 1;
    if (d > 260) return [0, 0];
    const L = Math.min(90, RE * RE / Math.max(d, 8)) * (1 - d / 260);
    return [dx / d * L, dy / d * L];
  }

  function kick(x: number, y: number, str: number, rad: number) {
    for (const s of stars) {
      const dx = s.px + s.ox - x, dy = s.py + s.oy - y, d = Math.hypot(dx, dy) || 1;
      if (d > rad) continue;
      const f = str * (1 - d / rad); s.vx += dx / d * f; s.vy += dy / d * f; s.fl = Math.max(s.fl, 1 - d / rad);
    }
    calmDrawn = false; wake();
  }

  /** Il ciclo dello sfondo resta acceso solo se c'è movimento da mostrare. */
  function wake() { if (!raf && !paused) raf = requestAnimationFrame(frame); }

  function adapt(now: number) {
    if (lastFrame && now - lastFrame < 500) { frameSum += now - lastFrame; frameN++; }
    lastFrame = now;
    if (frameN < 90) return;
    const avg = frameSum / frameN; frameSum = 0; frameN = 0;
    if (avg > 22 && quality > 0) { if (++slow >= 2) { slow = 0; quality--; resize(); } } else slow = 0;
  }

  function frame(now: number) {
    raf = 0;
    const calmNow = focus && warpT < 0;
    if (calmNow && calmDrawn) return;
    if (calmNow) { Object.assign(cam, camT); calmDrawn = true; }
    if (!calmNow && !o.reducedMotion) adapt(now);
    const RM = o.reducedMotion;
    sx.drawImage(neb!, 0, 0, VW, VH);
    par.x += (par.tx - par.x) * .05; par.y += (par.ty - par.y) * .05;
    const px = cam.x, py = cam.y;
    for (const k of ['x', 'y', 's', 'r'] as const) cam[k] += (camT[k] - cam[k]) * (RM ? 1 : .035);
    const vx = (cam.x - px) * VW, vy = (cam.y - py) * VH, camV = Math.hypot(vx, vy);
    const sc = calmNow ? 0 : scrollY || 0; scrollV = scrollV * .85 + (sc - lastScroll) * .15; lastScroll = sc;
    const k = RM ? 0 : now / 1000, w = warpT > 0 ? Math.min(1, (now - warpT) / 700) : -1;
    if (w >= 1) warpT = -1;
    // Via Lattea
    const B = band!.width / band!.width * (Math.hypot(VW, VH) * 1.4);
    sx.save(); sx.globalAlpha = light ? .9 : 1;
    sx.translate(VW / 2 - (cam.x - .5) * VW * .35 + par.x * 10, VH / 2 - (cam.y - .5) * VH * .35 + par.y * 8); sx.rotate(-.55 + cam.r * .15);
    sx.drawImage(band!, -B / 2, -B / 4, B, B / 2); sx.restore();
    // Galassia a spirale inclinata, ruota lentissima
    const Gs = Math.ceil(Math.min(VW, VH) * .7 * 2.2), gx = VW * (1.3 - cam.x * 1.1) + par.x * 22, gy = VH * (1.15 - cam.y * 1.25) + par.y * 16 - sc * .05;
    sx.save(); sx.globalAlpha = (light ? .55 : .8) * (focus ? .6 : 1); sx.translate(gx, gy); sx.rotate(-.35 + cam.r * .3); sx.scale(cam.s, cam.s * .46); sx.rotate(k * .012);
    sx.drawImage(galaxy!, -Gs / 2, -Gs / 2, Gs, Gs); sx.restore();
    const cx = VW / 2, cy = VH * .42, streak = Math.min(40, camV * 3 + Math.abs(scrollV) * .8);
    let moving = false;
    for (const s of stars) {
      let x = (s.x + par.x * s.z * 18 - k * s.z * 4 - (cam.x - .5) * VW * s.z * .9) % VW; if (x < 0) x += VW;
      let y = (s.y + par.y * s.z * 12 - sc * s.z * .15 - (cam.y - .5) * VH * s.z * .9) % VH; if (y < 0) y += VH;
      const L = lensAt(x, y, now);
      s.vx += (L[0] - s.ox) * .07; s.vy += (L[1] - s.oy) * .07; s.vx *= .84; s.vy *= .84; s.ox += s.vx; s.oy += s.vy;
      if (Math.abs(s.ox) + Math.abs(s.oy) > .05 || s.fl > .01) moving = true;
      s.px = x; s.py = y; x += s.ox; y += s.oy;
      const tw = RM ? 1 : .65 + .35 * Math.sin(k * s.sp + s.tw), a = Math.min(1, s.a * tw * (1 + s.fl * 2.2)), col = light ? GOLD : s.c;
      s.fl *= .94;
      if (w >= 0) {
        const e = Math.sin(w * Math.PI), dx = (x - cx) * e * .35 * s.z, dy = (y - cy) * e * .35 * s.z;
        sx.strokeStyle = `rgba(${col},${a})`; sx.lineWidth = s.s; sx.beginPath(); sx.moveTo(x, y); sx.lineTo(x + dx, y + dy); sx.stroke(); continue;
      }
      if (streak > 1.5 && s.z > .4) {
        const Ls = streak * s.z, dx = vx || 0, dy = (vy || 0) + scrollV * 2, m = Math.hypot(dx, dy) || 1;
        sx.strokeStyle = `rgba(${col},${a})`; sx.lineWidth = s.s; sx.beginPath(); sx.moveTo(x, y); sx.lineTo(x + dx / m * Ls, y + dy / m * Ls); sx.stroke(); continue;
      }
      sx.fillStyle = `rgba(${col},${light ? a * .7 : a})`; sx.beginPath(); sx.arc(x, y, safeRadius(s.s * (1 + s.fl * .8)), 0, 7); sx.fill();
    }
    // Polvere cosmica in primo piano, fuori fuoco
    if (!RM && !calmNow) for (const d of fdust) {
      d.x += d.vx - vx * .02; d.y += d.vy - vy * .02;
      if (d.x < -20) d.x += VW + 40; if (d.x > VW + 20) d.x -= VW + 40; if (d.y < -20) d.y += VH + 40; if (d.y > VH + 20) d.y -= VH + 40;
      const gr = sx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.s * 3);
      gr.addColorStop(0, light ? `rgba(${GOLD},${d.a})` : (neutral ? `rgba(240,240,244,${d.a})` : `rgba(200,235,255,${d.a})`)); gr.addColorStop(1, 'rgba(0,0,0,0)');
      sx.fillStyle = gr; sx.fillRect(d.x - d.s * 3, d.y - d.s * 3, d.s * 6, d.s * 6);
    }
    // Stella cadente rara, mai durante la seduta
    if (!RM && !focus && now > nextShoot && !shoot) { const fromL = Math.random() < .5; shoot = { x: fromL ? -40 : VW + 40, y: Math.random() * VH * .4, vx: (fromL ? 1 : -1) * (5 + Math.random() * 3), vy: 1.6 + Math.random() * 1.4, t: 0 }; }
    if (shoot) {
      shoot.t++; shoot.x += shoot.vx; shoot.y += shoot.vy;
      const L = 14, gr = sx.createLinearGradient(shoot.x, shoot.y, shoot.x - shoot.vx * L, shoot.y - shoot.vy * L);
      gr.addColorStop(0, light ? `rgba(${GOLD},.9)` : 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      sx.strokeStyle = gr; sx.lineWidth = 1.6; sx.beginPath(); sx.moveTo(shoot.x, shoot.y); sx.lineTo(shoot.x - shoot.vx * L, shoot.y - shoot.vy * L); sx.stroke();
      if (shoot.t > 70 || shoot.x < -80 || shoot.x > VW + 80) { shoot = null; nextShoot = now + 7000 + Math.random() * 9000; }
    }
    const settling = Math.abs(camT.x - cam.x) + Math.abs(camT.y - cam.y) + Math.abs(camT.s - cam.s) > .0005 || Math.abs(par.tx - par.x) > .001 || Math.abs(scrollV) > .05;
    if (calmNow) return;
    if (!RM || settling || moving || w >= 0 || hold?.on) wake();
  }

  // ---------- Effetti in primo piano ----------
  function wakeFx() { if (!fxRaf && !paused) fxRaf = requestAnimationFrame(fxFrame); }
  function sparks(x: number, y: number, n = 16) {
    if (o.reducedMotion) return;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = 2 + Math.random() * 3.5; burst.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 1, decay: .025 + Math.random() * .02, s: 1.5 + Math.random() * 2 }); }
    wakeFx();
  }
  function supernova(x: number, y: number) {
    if (o.reducedMotion) return;
    shocks.push({ x, y, t: performance.now() });
    for (let i = 0; i < 48; i++) { const a = Math.random() * 6.28, v = 1.5 + Math.random() * 5; burst.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .6, life: 1, decay: .012 + Math.random() * .015, s: 1 + Math.random() * 2.2 }); }
    wakeFx();
  }
  function fxFrame(now: number) {
    fxRaf = 0;
    fxx.clearRect(0, 0, VW, VH);
    const [r, g, b] = acc;
    if (hold && hold.on) {
      if (well.length < 150) for (let i = 0; i < 4; i++) { const ang = Math.random() * 6.28, d = 80 + Math.random() * 90; well.push({ x: hold.x + Math.cos(ang) * d, y: hold.y + Math.sin(ang) * d * .5, vx: -Math.sin(ang) * 1.8, vy: Math.cos(ang) * .9, life: 1, s: .8 + Math.random() * 1.6 }); }
      const k = Math.max(.01, Math.min(1, (now - hold.t0) / 900)), RE = 48 * k, X = hold.x, Y = hold.y, rot = now / 900;
      const gl = fxx.createRadialGradient(X, Y, RE * .4, X, Y, RE * 2.6); gl.addColorStop(0, `rgba(${r},${g},${b},${.35 * k})`); gl.addColorStop(1, 'rgba(0,0,0,0)');
      fxx.fillStyle = gl; fxx.fillRect(X - RE * 2.7, Y - RE * 2.7, RE * 5.4, RE * 5.4);
      const disk = (from: number, to: number, alpha: number) => {
        fxx.save(); fxx.translate(X, Y); fxx.rotate(-.32); fxx.scale(1, .3);
        for (let j = 0; j < 3; j++) { fxx.strokeStyle = j === 1 ? `rgba(255,255,255,${alpha * .8})` : `rgba(${r},${g},${b},${alpha * (j ? .5 : .9)})`; fxx.lineWidth = (j === 1 ? 2 : 6 - j) * k; fxx.beginPath(); fxx.arc(0, 0, safeRadius(RE * (1.25 + j * .28)), from, to); fxx.stroke(); }
        fxx.restore();
      };
      disk(Math.PI, 2 * Math.PI, .75);
      fxx.fillStyle = light ? `rgba(46,34,14,${.9 * k})` : `rgba(1,3,8,${.96 * k})`; fxx.beginPath(); fxx.arc(X, Y, safeRadius(RE * .56), 0, 7); fxx.fill();
      fxx.strokeStyle = light ? `rgba(255,240,200,${.9 * k})` : `rgba(255,255,255,${.85 * k})`; fxx.lineWidth = 1.4; fxx.beginPath(); fxx.arc(X, Y, safeRadius(RE * .62), 0, 7); fxx.stroke();
      disk(0, Math.PI, .95);
      for (let j = 0; j < 3; j++) { const a = rot * 1.6 + j * 2.1; fxx.fillStyle = `rgba(255,255,255,${.8 * k})`; fxx.beginPath(); fxx.arc(X + Math.cos(a) * RE * 1.4, Y + Math.sin(a) * RE * 1.4 * .3, 1.6, 0, 7); fxx.fill(); }
    }
    well = well.filter((p) => {
      if (hold && hold.on) { const dx = hold.x - p.x, dy = hold.y - p.y, d = Math.hypot(dx, dy) || 1, f = Math.min(1.2, 90 / (d * d) * 6); p.vx += dx / d * f + (-dy / d) * .18; p.vy += dy / d * f + (dx / d) * .18; p.vx *= .97; p.vy *= .97; if (d < 8) p.life = 0; }
      else { p.vx *= .98; p.vy *= .98; p.life -= .02; }
      p.x += p.vx; p.y += p.vy; if (p.life <= 0) return false;
      fxx.fillStyle = light ? `rgba(${GOLD},${p.life * .9})` : `rgba(${Math.round(200 + 55 * p.life)},${Math.round(230 + 25 * p.life)},255,${p.life * .9})`; fxx.fillRect(p.x, p.y, p.s, p.s); return true;
    });
    comets = comets.filter((c) => {
      const t = (now - c.t0) / (c.q ? 700 : 560);
      if (t >= 1) { if (!c.q) sparks(c.x1, c.y1, 8); return false; }
      const cs = c.s || 1;
      const P = (u: number) => { const e = ease(Math.min(1, Math.max(0, u))), mx = (c.x0 + c.x1) / 2, my = Math.min(c.y0, c.y1) - 46; return [(1 - e) * (1 - e) * c.x0 + 2 * (1 - e) * e * mx + e * e * c.x1, (1 - e) * (1 - e) * c.y0 + 2 * (1 - e) * e * my + e * e * c.y1]; };
      for (let i = 14; i >= 0; i--) { const [x, y] = P(t - i * .025), f = 1 - i / 15; fxx.fillStyle = `rgba(${r},${g},${b},${f * .8})`; fxx.beginPath(); fxx.arc(x, y, safeRadius((.6 + f * 2.6) * cs), 0, 7); fxx.fill(); }
      const [hx, hy] = P(t), gr = fxx.createRadialGradient(hx, hy, 0, hx, hy, 10 * cs);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, `rgba(${r},${g},${b},.6)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); fxx.fillStyle = gr; fxx.fillRect(hx - 10, hy - 10, 20, 20);
      return true;
    });
    shocks = shocks.filter((q) => {
      const t = (now - q.t) / 1100; if (t >= 1) return false; const e = ease(t);
      if (t < .25) { const gr = fxx.createRadialGradient(q.x, q.y, 0, q.x, q.y, 80); gr.addColorStop(0, `rgba(255,255,255,${(1 - t / .25) * .95})`); gr.addColorStop(.3, `rgba(${r},${g},${b},${(1 - t / .25) * .5})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); fxx.fillStyle = gr; fxx.fillRect(q.x - 80, q.y - 80, 160, 160); }
      fxx.strokeStyle = `rgba(${r},${g},${b},${(1 - t) * .8})`; fxx.lineWidth = 2.5 * (1 - t) + .5; fxx.beginPath(); fxx.ellipse(q.x, q.y, 10 + e * 150, (10 + e * 150) * .55, -.3, 0, 7); fxx.stroke();
      fxx.strokeStyle = `rgba(255,255,255,${(1 - t) * .5})`; fxx.lineWidth = 1; fxx.beginPath(); fxx.ellipse(q.x, q.y, 6 + e * 95, (6 + e * 95) * .55, -.3, 0, 7); fxx.stroke();
      return true;
    });
    while (trail.length && now - trail[0].t > 260) trail.shift();
    if (trail.length > 1) {
      fxx.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) { const p = trail[i - 1], q = trail[i], f = Math.pow(Math.max(0, 1 - (now - q.t) / 260), 1.4) * (i / trail.length); fxx.strokeStyle = `rgba(${r},${g},${b},${f * .9})`; fxx.lineWidth = .6 + f * 3.4; fxx.beginPath(); fxx.moveTo(p.x, p.y); fxx.lineTo(q.x, q.y); fxx.stroke(); }
      const h = trail[trail.length - 1], gr = fxx.createRadialGradient(h.x, h.y, 0, h.x, h.y, 12);
      gr.addColorStop(0, light ? 'rgba(255,250,235,.95)' : 'rgba(255,255,255,.95)'); gr.addColorStop(.3, `rgba(${r},${g},${b},.45)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); fxx.fillStyle = gr; fxx.fillRect(h.x - 14, h.y - 14, 28, 28);
    }
    ripples = ripples.filter((p) => { const t = (now - p.t) / 600; if (t >= 1) return false; const e = ease(t); fxx.strokeStyle = `rgba(${light ? GOLD : `${r},${g},${b}`},${(1 - t) * .4})`; fxx.lineWidth = 1; fxx.beginPath(); fxx.arc(p.x, p.y, safeRadius(6 + e * p.r), 0, 7); fxx.stroke(); return true; });
    burst = burst.filter((p) => {
      p.x += p.vx; p.y += p.vy;
      if (p.dust) { p.vx *= .99; p.vy *= .985; } else { p.vx *= .94; p.vy = p.vy * .94 + .05; }
      p.life -= p.decay ?? .02; if (p.life <= 0) return false;
      fxx.fillStyle = p.dust ? (light ? `rgba(${GOLD},${p.life * .55})` : (neutral ? `rgba(244,244,246,${p.life * .5})` : `rgba(220,240,255,${p.life * .5})`)) : `rgba(${r},${g},${b},${p.life})`;
      fxx.beginPath(); fxx.arc(p.x, p.y, safeRadius(p.s * (p.dust ? 1 : p.life)), 0, 7); fxx.fill();
      if (!p.dust) { fxx.fillStyle = `rgba(255,255,255,${p.life * .8})`; fxx.beginPath(); fxx.arc(p.x, p.y, safeRadius(p.s * .4 * p.life), 0, 7); fxx.fill(); }
      return true;
    });
    if (trail.length || ripples.length || burst.length || well.length || shocks.length || comets.length || hold?.on) wakeFx(); else fxx.clearRect(0, 0, VW, VH);
  }

  const onScroll = () => { if (!focus) wake(); };
  addEventListener('resize', resize, { passive: true });
  addEventListener('scroll', onScroll, { passive: true });
  readAccent(); resize();

  return {
    update(next) {
      const rebuild = next.colors.light !== o.colors.light || !!next.colors.neutral !== !!o.colors.neutral || next.colors.accent !== o.colors.accent || next.colors.background !== o.colors.background || next.intensity !== o.intensity || next.particles !== o.particles;
      o = next; light = o.colors.light; readAccent();
      if (rebuild) resize(); else wake();
    },
    region(key) { const c = REGIONS[key] ?? REGIONS['servizio']; camT = { ...c }; calmDrawn = false; wake(); },
    setFocus(value) { focus = value; calmDrawn = false; if (value) { trail = []; hold = null; } wake(); },
    warp() { if (o.reducedMotion) return; warpT = performance.now(); calmDrawn = false; wake(); },
    parallax(x, y) { par.tx = x; par.ty = y; if (!focus) wake(); },
    ripple(x, y) { if (o.reducedMotion) return; ripples.push({ x, y, t: performance.now(), r: 34 }); kick(x, y, 9, 170); wakeFx(); },
    kick,
    trail(x, y) { if (o.reducedMotion || focus) return; trail.push({ x, y, t: performance.now() }); wakeFx(); },
    clearTrail() { trail = []; },
    holdStart(x, y, ghost) { if (o.reducedMotion || focus) return; hold = { x, y, on: true, t0: performance.now() - (ghost ? 900 : 0), ghost }; wake(); wakeFx(); },
    holdMove(x, y) { if (hold?.on && !hold.ghost) { hold.x = x; hold.y = y; } },
    holding() { return !!hold?.on; },
    holdEnd() {
      if (!hold?.on) return;
      const h = hold; h.on = false; hold = null;
      for (const p of well) { const dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy) || 1; p.vx = dx / d * (3 + Math.random() * 4); p.vy = dy / d * (3 + Math.random() * 4); p.life = Math.min(p.life, .9); }
      if (h.ghost || performance.now() - h.t0 > 700) { supernova(h.x, h.y); kick(h.x, h.y, 16, 280); }
      wake(); wakeFx();
    },
    comet(c) { if (o.reducedMotion) return; comets.push({ ...c, t0: performance.now() }); wakeFx(); },
    sparks,
    supernova,
    chalk(rect) {
      if (o.reducedMotion) return;
      for (let i = 0; i < 46; i++) { const u = Math.random(); burst.push({ x: rect.left + rect.width * (.12 + u * .76), y: rect.top + rect.height * (.62 + Math.random() * .12), vx: (Math.random() - .5) * .5, vy: -.4 - Math.random() * 1.1, life: 1, decay: .006 + Math.random() * .01, s: 1 + Math.random() * 2.2, dust: true }); }
      wakeFx();
    },
    well(cx, cy, n) {
      if (o.reducedMotion) return;
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, d = 120 + Math.random() * 80; well.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * .5, vx: -Math.sin(a) * 1.5, vy: Math.cos(a) * .8, life: 1, s: 1 + Math.random() * 1.4 }); }
      wakeFx();
    },
    pause() { paused = true; cancelAnimationFrame(raf); cancelAnimationFrame(fxRaf); raf = fxRaf = 0; trail = []; },
    resume() { paused = false; lastFrame = 0; calmDrawn = false; wake(); wakeFx(); },
    dispose() {
      paused = true; cancelAnimationFrame(raf); cancelAnimationFrame(fxRaf);
      removeEventListener('resize', resize); removeEventListener('scroll', onScroll);
      fxx.clearRect(0, 0, VW, VH);
    },
  };
}
