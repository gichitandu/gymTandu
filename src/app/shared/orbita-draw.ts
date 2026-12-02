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
  if (light) return { ACC: '#B08A3E', HI: '#E8D29C', LO: '#8C6A28', MU: '#6B665D', TXT: '#806024', NODE: '#F6F4EF', BG: '#F6F4EF', TRK: '#3A2C10', rgb: [176, 138, 62], light };
  const acc = V('--accent'), rgb = hexToRgb(acc), bg = V('--bg') || '#02060C', mu = V('--muted') || '#9DB6CB';
  return {
    ACC: toHex(rgb), HI: mix(rgb, [255, 255, 255], .5), LO: mix(rgb, [0, 0, 0], .2), MU: /^#/.test(mu) ? mu : '#9DB6CB',
    TXT: mix(rgb, [255, 255, 255], .28), NODE: /^#/.test(bg) ? bg : '#02060C', BG: bg, TRK: '#ffffff', rgb, light,
  };
}
