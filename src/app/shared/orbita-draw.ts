import { safeRadius } from './canvas-safe';
/** Colori correnti dello stile «Orbita», letti dalle variabili CSS del body, per disegni SVG e canvas. */
export interface OrbitColors {
  ACC: string; HI: string; LO: string; MU: string; TXT: string; NODE: string; BG: string; TRK: string;
  rgb: [number, number, number]; light: boolean;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#0DD9FF';
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
const toHex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a: [number, number, number], b: [number, number, number], t: number) => toHex(a.map((v, i) => v + (b[i] - v) * t));

export function orbitColors(): OrbitColors {
  const cs = getComputedStyle(document.body), V = (n: string) => cs.getPropertyValue(n).trim();
  const light = document.body.classList.contains('light');
  const acc = V('--accent'), bg = V('--bg') || '#02060C', mu = V('--muted') || '#9DB6CB';
  if (light) {
    // Palette chiara: stessi disegni, con l'accento scelto (la variante «testo» resta leggibile sul bianco).
    const text = V('--accent-text'), rgb = hexToRgb(/^#[0-9a-f]{6}$/i.test(text) ? text : acc), base = hexToRgb(acc);
    return { ACC: toHex(base), HI: mix(base, [255, 255, 255], .45), LO: mix(base, [0, 0, 0], .15), MU: /^#/.test(mu) ? mu : '#6B665D', TXT: toHex(rgb), NODE: /^#/.test(bg) ? bg : '#F6F4EF', BG: /^#/.test(bg) ? bg : '#F6F4EF', TRK: '#20232B', rgb, light };
  }
  const rgb = hexToRgb(acc);
  return {
    ACC: toHex(rgb), HI: mix(rgb, [255, 255, 255], .5), LO: mix(rgb, [0, 0, 0], .2), MU: /^#/.test(mu) ? mu : '#9DB6CB',
    TXT: mix(rgb, [255, 255, 255], .28), NODE: /^#/.test(bg) ? bg : '#02060C', BG: bg, TRK: '#ffffff', rgb, light,
  };
}

let logoSeq = 0;
let dustCache: string[] | null = null;
/** Particelle degli anelli, generate una volta: polvere fine e qualche granello più brillante. */
function ringDust(): string[] {
  if (dustCache) return dustCache;
  let seed = 17; const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const zones: [number, number, number][] = [[21, 24.2, 70], [24.2, 26.2, 90], [27.4, 30.8, 80]];
  dustCache = zones.map(([r0, r1, n]) => {
    let out = '';
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, rad = r0 + (r1 - r0) * r(), big = r() < .12;
      const x = (Math.cos(a) * rad).toFixed(2), y = (Math.sin(a) * rad).toFixed(2), size = (big ? .55 + r() * .35 : .22 + r() * .25).toFixed(2);
      out += `<circle cx="${x}" cy="${y}" r="${size}" opacity="${(big ? .95 : .45 + r() * .45).toFixed(2)}"${big ? ' class="o-grain"' : ''}/>`;
    }
    return out;
  });
  return dustCache;
}
let logoTexture = '';
/**
 * Superficie del pianeta: bande irregolari con piccoli vortici, solo luci e ombre (bianco e nero con
 * trasparenza), così il colore arriva dalla palette. Periodica in orizzontale: scorrendo sembra ruotare.
 */
function planetTexture(): string {
  if (logoTexture || typeof document === 'undefined') return logoTexture;
  const W = 256, H = 128, P = W / 2, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); if (!g) return '';
  const img = g.createImageData(W, H), T = Math.PI * 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / P * T, v = y / H;
    // turbolenza periodica in x che deforma le bande
    const warp = Math.sin(u * 2 + v * 9) * .018 + Math.sin(u * 5 - v * 23) * .008 + Math.sin(u * 9 + v * 41) * .004;
    const w = v + warp;
    let band = Math.sin(w * 31) * .55 + Math.sin(w * 13 + 1.3) * .35 + Math.sin(w * 71) * .12;
    // tempesta ovale nell'emisfero sud
    const dx = Math.atan2(Math.sin(u - 2.1), Math.cos(u - 2.1)) / 0.55, dy = (v - .66) / .05, d = dx * dx + dy * dy;
    if (d < 1) band = band * d + (1 - d) * (.9 - d * .6);
    band *= .85 + .15 * Math.sin(u * 3 + v * 7);
    const k = (y * W + x) * 4, a = Math.min(1, Math.abs(band));
    const c = band > 0 ? 255 : 0;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = c;
    img.data[k + 3] = Math.round(a * (band > 0 ? 70 : 95));
  }
  g.putImageData(img, 0, 0);
  try { logoTexture = cv.toDataURL('image/png'); } catch { logoTexture = ''; }
  return logoTexture;
}

/**
 * Logo «GT» dello stile 3D: un pianeta vero e proprio. Superficie a bande che ruota piano, luce
 * dall'alto a sinistra con terminatore e atmosfera solo sul lato illuminato, anelli con la divisione
 * di Cassini che proiettano la loro ombra, e una piccola luna che passa dietro e davanti al disco.
 * Marcatura statica senza dati dell'utente: si può scrivere con innerHTML. Colori in style-orbita.css.
 */
export function orbitaLogoMarkup(): string {
  const id = 'ol' + ++logoSeq, tilt = 'rotate(-17 32 32)';
  // anelli: fasce continue tenui come struttura, sopra una scia di particelle luminose
  const bands: [number, number, number][] = [[21.9, .16, 1.1], [23.5, .3, 1.8], [25.2, .42, 1.3], [28.2, .3, 1.8], [29.8, .16, .7]];
  const part = (half: 'b' | 'f') => {
    const u = id + half;
    const rings = `<g transform="${tilt}" clip-path="url(#${u}h)"><g class="o-rings"><ellipse class="o-ring-glow" cx="32" cy="32" rx="25.8" ry="6.97"/><ellipse class="o-ring-glow" cx="32" cy="32" rx="25.8" ry="6.97" stroke-width="2.2"/>${bands.map(([r, o, w]) => `<ellipse class="o-ring" cx="32" cy="32" rx="${r}" ry="${(r * .27).toFixed(2)}" stroke="url(#${u}rg)" stroke-opacity="${o}" stroke-width="${w}" pathLength="100"/>`).join('')}</g></g>`;
    // particelle: tre fasce che girano a velocità diverse (le interne più veloci)
    const dust = `<g transform="${tilt} translate(32 32) scale(1 .27)" clip-path="url(#${u}p)">${ringDust().map((band, i) => `<g class="o-dust o-dust${i}">${band}</g>`).join('')}</g>`;
    const moon = `<g transform="rotate(24 32 32)" clip-path="url(#${u}m)"><g class="o-moon" transform="translate(12 38)"><circle r="2" fill="url(#${u}mn)"/></g></g>`;
    const top = half === 'b';
    return `<svg class="o-${half === 'b' ? 'back' : 'front'}" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><defs>
<clipPath id="${u}h"><rect x="-20" y="${top ? -20 : 32}" width="104" height="52"/></clipPath>
<clipPath id="${u}p"><rect x="-40" y="${top ? -130 : 0}" width="80" height="130"/></clipPath>
<clipPath id="${u}m"><rect x="-20" y="${top ? -20 : 32}" width="104" height="52"/></clipPath>
<linearGradient id="${u}rg" gradientUnits="userSpaceOnUse" x1="2" y1="20" x2="62" y2="44"><stop offset="0" style="stop-color:var(--lg-ring-hi)"/><stop offset=".45" style="stop-color:var(--lg-ring)"/><stop offset="1" style="stop-color:var(--lg-ring)" stop-opacity=".45"/></linearGradient>
<radialGradient id="${u}mn" cx=".32" cy=".3" r=".8"><stop offset="0" style="stop-color:var(--lg-moon)"/><stop offset=".7" style="stop-color:var(--lg-moon)" stop-opacity=".85"/><stop offset="1" stop-color="#000" stop-opacity=".9"/></radialGradient>
${top ? '' : `<radialGradient id="${u}fl"><stop offset="0" stop-color="#fff"/><stop offset=".25" style="stop-color:var(--lg-atmo)" stop-opacity=".7"/><stop offset="1" style="stop-color:var(--lg-atmo)" stop-opacity="0"/></radialGradient>
<linearGradient id="${u}fh" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`}
</defs>
${top ? rings + dust + moon : `<g class="o-letters" transform="translate(32 31) scale(.66) translate(-28 -24.2)" fill="none" stroke-width="4.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21.8 17.8 A8.4 8.4 0 1 0 23.6 24.6 H17.8"/><path d="M27 15.6 H40.4 M33.7 15.6 V32.6"/></g>
${rings}${dust}<g transform="${tilt}" clip-path="url(#${u}h)"><ellipse class="o-glint" cx="32" cy="32" rx="25.3" ry="6.83" pathLength="100"/></g>${moon}
<g transform="translate(19.5 18.5)"><g class="o-flare"><circle r="7.5" fill="url(#${u}fl)"/><rect x="-13" y="-.45" width="26" height=".9" fill="url(#${u}fh)"/><rect x="-7" y="-.35" width="14" height=".7" fill="url(#${u}fh)" transform="rotate(90)"/><circle cx="9" cy="8" r="1.2" fill="#fff" fill-opacity=".35"/><circle cx="15" cy="14" r=".8" fill="#fff" fill-opacity=".25"/></g></g>`}
</svg>`;
  };
  // il pianeta sta su un canvas fra la metà posteriore e quella anteriore degli anelli
  return part('b') + '<canvas class="o-planet" aria-hidden="true"></canvas>' + part('f');
}

const moonLogos = new Set<Element>();
interface LogoState {
  phase: number; speed: number; spin: number; colorsAt: number;
  col?: { base: string; hi: string; warm: string; atmo: string; light: boolean; rgb: [number, number, number]; warmRgb: [number, number, number]; atmoRgb: [number, number, number] };
}
const logoState = new WeakMap<Element, LogoState>();
let moonFrame = 0, moonLast = 0, texImage: HTMLImageElement | null = null;

/** Sciame di particelle sulla superficie: più dense lungo le bande, con qualche punto molto brillante. */
const SHELL = (() => {
  let seed = 31; const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const bandsLat = [-.95, -.62, -.3, .05, .34, .66, .98];
  return Array.from({ length: 340 }, () => {
    const lat = r() < .72 ? bandsLat[Math.floor(r() * bandsLat.length)] + (r() - .5) * .16 : Math.asin(r() * 2 - 1);
    return { lat, lon: r() * Math.PI * 2, s: r() < .1 ? .62 + r() * .3 : .26 + r() * .26, warm: r() < .3, tw: r() * 6.28, b: .45 + r() * .55 };
  });
})();
/** Polvere dell'atmosfera: appena fuori dal bordo, più fitta sul lato illuminato. */
const HALO = (() => {
  let seed = 77; const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  return Array.from({ length: 90 }, () => ({ a: -2.4 + (r() - .5) * 2.6 * (r() < .7 ? 1 : 2.2), d: 17.2 + Math.pow(r(), 2) * 3.2, s: .2 + r() * .32, tw: r() * 6.28, sp: .6 + r() * 1.4 }));
})();

const hexRgb = (h: string, fb: [number, number, number]): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim()); if (!m) return fb;
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as [number, number, number];
};
/** I colori del logo arrivano dalle variabili CSS (palette): si rileggono ogni due secondi. */
function logoColors(el: Element, st: LogoState, now: number) {
  if (st.col && now - st.colorsAt < 2000) return st.col;
  const cs = getComputedStyle(el), light = document.body.classList.contains('light');
  const probe = (v: string, fb: string) => { const x = cs.getPropertyValue(v).trim(); return x || fb; };
  // le variabili con color-mix vengono risolte disegnandole su un pixel
  const resolve = (value: string, fb: [number, number, number]) => {
    const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); if (!g) return fb;
    g.fillStyle = '#000'; g.fillStyle = value; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]] as [number, number, number];
  };
  const base = probe('--lg-base', '#2E5B70'), atmo = probe('--lg-atmo', '#7FF0FF'), warm = probe('--lg-t2', '#E9B98A'), hi = probe('--lg-t1', '#BFF6FF');
  const rgb = /^#/.test(base) ? hexRgb(base, [46, 91, 112]) : resolve(base, [46, 91, 112]);
  st.col = { base, hi, warm, atmo, light, rgb, warmRgb: /^#/.test(warm) ? hexRgb(warm, [233, 185, 138]) : resolve(warm, [233, 185, 138]), atmoRgb: /^#/.test(atmo) ? hexRgb(atmo, [127, 240, 255]) : resolve(atmo, [127, 240, 255]) };
  st.colorsAt = now;
  return st.col;
}

/** Disegna il pianeta luminescente nel canvas del logo (coordinate 0–64 come l'SVG). */
function drawPlanet(el: Element, st: LogoState, now: number, still: boolean) {
  const cv = el.querySelector<HTMLCanvasElement>('canvas.o-planet'); if (!cv) return;
  const size = cv.clientWidth; if (!size) return;
  const ratio = Math.min(3, devicePixelRatio || 1), px = Math.round(size * ratio);
  if (cv.width !== px) { cv.width = cv.height = px; }
  const g = cv.getContext('2d'); if (!g) return;
  const k = px / 64, c = logoColors(el, st, now), [br, bg, bb] = c.rgb, [ar, ag, ab] = c.atmoRgb, [wr, wg, wb] = c.warmRgb;
  const t = now / 1000, R = 17, cx = 32, cy = 32, tilt = -17 * Math.PI / 180, ct = Math.cos(tilt), stl = Math.sin(tilt);
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, 64, 64);
  const add = c.light ? 'source-over' : 'lighter';
  // alone soffuso attorno al pianeta, più forte verso il sole
  let gr = g.createRadialGradient(cx - 4, cy - 4, R * .6, cx, cy, R * 1.75);
  gr.addColorStop(0, `rgba(${ar},${ag},${ab},${c.light ? .0 : .0})`); gr.addColorStop(.55, `rgba(${ar},${ag},${ab},${c.light ? .22 : .28})`); gr.addColorStop(1, `rgba(${ar},${ag},${ab},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip();
  // nucleo: colore della palette con luce interna
  gr = g.createRadialGradient(cx - 6, cy - 7, 1, cx, cy, R * 1.05);
  gr.addColorStop(0, `rgb(${Math.min(255, br + 120)},${Math.min(255, bg + 120)},${Math.min(255, bb + 110)})`);
  gr.addColorStop(.45, `rgb(${br},${bg},${bb})`); gr.addColorStop(1, `rgb(${br * .45 | 0},${bg * .45 | 0},${bb * .5 | 0})`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  // bande della superficie, che scorrono con la rotazione
  if (texImage?.complete && texImage.naturalWidth) {
    g.save(); g.translate(cx, cy); g.rotate(tilt); g.globalAlpha = .9;
    const W = 84, off = ((st.spin * 42) % 42 + 42) % 42;
    g.drawImage(texImage, -24 - off, -21, W, 42); g.drawImage(texImage, -24 - off + 42, -21, W, 42);
    g.restore(); g.globalAlpha = 1;
  }
  // fasce di colore caldo e freddo
  g.save(); g.translate(cx, cy); g.rotate(tilt);
  for (const [y, h, warm, a] of [[-11, 3.5, 0, .25], [-4, 2.6, 1, .32], [3, 3.4, 0, .2], [8.5, 2.2, 1, .28]] as [number, number, number, number][]) {
    const lg = g.createLinearGradient(0, y - h, 0, y + h), col = warm ? `${wr},${wg},${wb}` : `${ar},${ag},${ab}`;
    lg.addColorStop(0, `rgba(${col},0)`); lg.addColorStop(.5, `rgba(${col},${a})`); lg.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = lg; g.fillRect(-R, y - h, R * 2, h * 2);
  }
  g.restore();
  // sciame di particelle in 3D: ruota con il pianeta, la luce arriva dall'alto a sinistra
  g.globalCompositeOperation = add;
  const Lx = -.55, Ly = -.6, Lz = .58;
  for (const p of SHELL) {
    const lon = p.lon + st.spin * Math.PI * 2, cl = Math.cos(p.lat);
    const x0 = R * cl * Math.sin(lon), y0 = -R * Math.sin(p.lat) * .98, z = R * cl * Math.cos(lon);
    if (z < -1) continue;
    const x = x0 * ct - y0 * stl, y = x0 * stl + y0 * ct;
    const lit = Math.max(0, (x * Lx + y * Ly + z * Lz) / R);
    const tw = still ? 1 : .7 + .3 * Math.sin(t * 2.2 + p.tw);
    const a = Math.min(1, p.b * (.34 + .85 * lit) * tw * (z < 2 ? .5 : 1));
    if (a < .04) continue;
    const col = p.warm ? `${Math.min(255, wr + 40)},${Math.min(255, wg + 40)},${Math.min(255, wb + 40)}` : c.light ? '255,250,235' : `${Math.min(255, ar + 60)},${Math.min(255, ag + 30)},${Math.min(255, ab + 20)}`;
    g.fillStyle = `rgba(${col},${a})`;
    g.beginPath(); g.arc(cx + x, cy + y, safeRadius(p.s), 0, 7); g.fill();
    if (p.s > .6 && lit > .35) { g.fillStyle = `rgba(255,255,255,${a * .9})`; g.beginPath(); g.arc(cx + x, cy + y, safeRadius(p.s * .45), 0, 7); g.fill(); }
  }
  g.globalCompositeOperation = 'source-over';
  // ombra degli anelli sul pianeta
  g.save(); g.translate(cx + 1.4, cy + 3.6); g.rotate(tilt); g.beginPath(); g.ellipse(0, 0, 27, 7.4, 0, 0, 7); g.strokeStyle = 'rgba(0,0,0,.34)'; g.lineWidth = 3; g.stroke(); g.restore();
  // ombra della luna quando passa davanti
  const ms = Math.sin(st.phase);
  if (ms > 0) {
    const mx = 32 + 25 * Math.cos(st.phase), my = 32 + 10 * ms, a24 = 24 * Math.PI / 180;
    const rx = 32 + (mx - 32) * Math.cos(a24) - (my - 32) * Math.sin(a24), ry = 32 + (mx - 32) * Math.sin(a24) + (my - 32) * Math.cos(a24);
    g.fillStyle = 'rgba(0,0,0,.42)'; g.beginPath(); g.arc(rx + 1.4, ry + 2.1, 2.1, 0, 7); g.fill();
  }
  // terminatore: il lato notte resta un po' luminoso, come un pianeta che brilla di luce propria
  gr = g.createRadialGradient(cx - 5.5, cy - 6, 2, cx, cy, R * 1.02);
  gr.addColorStop(0, 'rgba(255,255,255,.22)'); gr.addColorStop(.38, 'rgba(255,255,255,0)'); gr.addColorStop(.7, `rgba(0,0,0,${c.light ? .12 : .12})`); gr.addColorStop(1, `rgba(0,0,0,${c.light ? .5 : .46})`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.restore();
  // bordo: atmosfera luminosa sul lato del sole e polvere che la circonda
  g.globalCompositeOperation = add;
  g.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    g.strokeStyle = `rgba(${ar},${ag},${ab},${[.85, .35, .15][i]})`; g.lineWidth = [.9, 2, 3.6][i];
    g.beginPath(); g.arc(cx, cy, R + .2 + i * .6, Math.PI * 1.02, Math.PI * 1.58); g.stroke();
  }
  for (const h of HALO) {
    const a = h.a + (still ? 0 : Math.sin(t * .3 + h.tw) * .03), tw = still ? .7 : .45 + .55 * Math.abs(Math.sin(t * h.sp + h.tw));
    const lit = Math.max(.15, Math.cos(a + 2.35));
    g.fillStyle = `rgba(${ar},${ag},${ab},${(.75 * tw * lit).toFixed(3)})`;
    g.beginPath(); g.arc(cx + Math.cos(a) * h.d, cy + Math.sin(a) * h.d, safeRadius(h.s), 0, 7); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}

/**
 * Anima i loghi presenti con un solo ciclo: pianeta che ruota con il suo sciame di particelle,
 * luna (16 s per un giro) che accelera dopo un tocco, inclinazione 3D che segue il dito.
 * Fermo a scheda nascosta; con «Riduci movimento» il pianeta è disegnato una volta sola.
 */
export function animateOrbitaLogo(root: Element) {
  if (typeof requestAnimationFrame !== 'function') return;
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!texImage) { const tex = planetTexture(); if (tex) { texImage = new Image(); texImage.src = tex; } }
  if (moonLogos.has(root)) return;
  const st: LogoState = { phase: Math.random() * Math.PI * 2, speed: 1, spin: Math.random(), colorsAt: 0 };
  logoState.set(root, st);
  if (still) {
    const once = () => drawPlanet(root, st, performance.now(), true);
    requestAnimationFrame(once); if (texImage) texImage.onload = once;
    return;
  }
  moonLogos.add(root);
  const host = root as HTMLElement;
  const tilt = (e: PointerEvent) => {
    const r = host.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    host.style.setProperty('--lg-ry', (Math.max(-.5, Math.min(.5, x)) * 28).toFixed(1) + 'deg');
    host.style.setProperty('--lg-rx', (Math.max(-.5, Math.min(.5, -y)) * 22).toFixed(1) + 'deg');
  };
  const rest = () => { host.style.setProperty('--lg-ry', '0deg'); host.style.setProperty('--lg-rx', '0deg'); };
  host.addEventListener('pointermove', tilt, { passive: true });
  host.addEventListener('pointerleave', rest, { passive: true });
  host.addEventListener('pointerdown', (e) => {
    tilt(e); st.speed = 9;
    host.classList.remove('o-tap'); void host.getBoundingClientRect(); host.classList.add('o-tap');
  }, { passive: true });
  host.addEventListener('pointerup', rest, { passive: true });
  host.addEventListener('pointercancel', rest, { passive: true });
  if (moonFrame) return;
  moonLast = performance.now();
  const step = (now: number) => {
    const dt = Math.min(.1, (now - moonLast) / 1000); moonLast = now;
    for (const el of moonLogos) if (!el.isConnected) moonLogos.delete(el);
    if (!moonLogos.size) { moonFrame = 0; return; }
    if (!document.hidden && !document.body.classList.contains('immersive-focus')) for (const el of moonLogos) {
      const s = logoState.get(el)!;
      s.speed += (1 - s.speed) * Math.min(1, dt * 1.6);
      s.phase += dt * s.speed * Math.PI * 2 / 16;
      s.spin += dt * (.5 + s.speed * .5) / 40;
      const x = (32 + 25 * Math.cos(s.phase)).toFixed(2), y = (32 + 10 * Math.sin(s.phase)).toFixed(2);
      for (const m of el.querySelectorAll('.o-moon')) m.setAttribute('transform', `translate(${x} ${y})`);
      if ((el as HTMLElement).offsetParent !== null || el.closest('.x3-boot')) drawPlanet(el, s, now, false);
    }
    moonFrame = requestAnimationFrame(step);
  };
  moonFrame = requestAnimationFrame(step);
}
